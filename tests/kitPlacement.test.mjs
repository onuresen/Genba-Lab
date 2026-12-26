import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { parseIfc, sha256Digest } from '@onuresen/openbim-core'
import { openWebIfc } from './ifcTestHelpers.mjs'
import { productSystemEnvelope } from '../src/contracts/productSystem.js'
import { projectOpenBimResultToGenba } from '../src/utils/openBimProjection.js'
import { ifcToKit } from '../src/utils/ifcToKit.js'
import {
  findOverlaps, modelLevels, parsePlacement, placeBeside, placementMatrix, readKitToPlace, serializePlacement, wrapDegrees,
} from '../src/utils/kitPlacement.js'

const part = (id, more) => ({ id, pos: [5, 1, 5], size: [2, 2, 2], sequence: 1, connections: [], variants: [{ label: 'A', color: '#888888', weight_kg: 100 }], ...more })
const text = parts => JSON.stringify(productSystemEnvelope({ id: 'kit', name: 'Test kit', parts }))
const kitOf = (...parts) => readKitToPlace(text(parts), 'kit.json')
const cube = (size = [1, 1, 1]) => kitOf(part('Box', { size }))
const solid = (id, pos, size, more) => ({ id, pos, size, ...more })
const at = (pos, rot = 0) => ({ pos, rot })
const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`)
const boxMesh = m => new THREE.BoxGeometry(...m.size)

let samplePromise
const sample = () => (samplePromise ??= (async () => {
  const { api, WebIFC } = await openWebIfc()
  const bytes = readFileSync(new URL('../public/samples/genba-sample-office.ifc', import.meta.url))
  const result = parseIfc(api, WebIFC, new Uint8Array(bytes), {
    bindingId: 'genba-sample', assetRef: 'samples/genba-sample-office.ifc',
    contentDigest: await sha256Digest(new Uint8Array(bytes)), parserVersion: '0.0.78',
  })
  const { kit, geometries } = ifcToKit(projectOpenBimResultToGenba(result), { fileName: 'genba-sample-office.ifc' })
  const meshes = new Map([...geometries].map(([key, g]) => {
    const mesh = new THREE.BufferGeometry()
    mesh.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.positions), 3))
    mesh.setIndex(new THREE.BufferAttribute(new Uint32Array(g.indices), 1))
    return [key, mesh]
  }))
  return { parts: kit.parts, geometryOf: p => meshes.get(p.ifcGeometry) ?? null }
})())
const entity = p => p.variants[0].ifc_entity

// ── Reading ──────────────────────────────────────────────

test('a kit is read centred, on y = 0, with its size', () => {
  const kit = kitOf(part('A', { pos: [5, 3, 5] }), part('B', { pos: [9, 5, 6] }))
  assert.equal(kit.name, 'Test kit')
  assert.deepEqual(kit.size, [6, 4, 3])
  for (const k of [0, 1, 2]) {
    const min = Math.min(...kit.parts.map(p => p.pos[k] - p.size[k] / 2))
    const max = Math.max(...kit.parts.map(p => p.pos[k] + p.size[k] / 2))
    near(min, k === 1 ? 0 : -kit.size[k] / 2)
    near(max, k === 1 ? kit.size[k] : kit.size[k] / 2)
  }
})

test('a cylinder becomes the box around it', () => {
  const kit = kitOf(part('Post', { shape: 'cylinder', size: [0.4, 3] }))
  assert.deepEqual(kit.parts[0].size, [0.4, 3, 0.4])
  assert.deepEqual(kit.size, [0.4, 3, 0.4])
})

test('bad files are refused with a reason', () => {
  assert.throws(() => readKitToPlace('{'), /not valid JSON/)
  assert.throws(() => readKitToPlace('null'), /not a Product System/)
  assert.throws(() => readKitToPlace('{"parts":[]}'), /not a Product System/)
  assert.throws(() => readKitToPlace(text([])), /no parts/)
  assert.throws(() => readKitToPlace(text([part('A', { size: [1, 0, 1] })])), /position or size/)
})

// ── Position ─────────────────────────────────────────────

test('degrees stay in 0 to 360', () => {
  for (const [input, want] of [[0, 0], [360, 0], [-90, 270], [450, 90], [-720, 0], [359.96, 0], [12.34, 12.3]]) near(wrapDegrees(input), want, 1e-9)
  for (let d = -800; d < 800; d += 7.3) assert.ok(wrapDegrees(d) >= 0 && wrapDegrees(d) < 360)
})

test('the first position is beside the model, without overlaps', () => {
  const model = [solid('a', [10, 1, 4], [4, 2, 6]), solid('b', [20, 3, -5], [2, 6, 2])]
  const kit = cube([30, 2, 8])
  const placed = placeBeside(kit, model)
  assert.equal(placed.pos[1], 0)
  assert.deepEqual(findOverlaps(kit, placed, model).pairs, [])
  assert.deepEqual(placeBeside(kit, []), at([0, 0, 0]))
})

test('a 90 degree turn goes the same way as three.js rotation.y', () => {
  const o = new THREE.Object3D()
  o.position.set(3, 1, 2)
  o.rotation.y = Math.PI / 2
  o.updateMatrix()
  const m = placementMatrix(at([3, 1, 2], 90))
  m.elements.forEach((v, i) => near(v, o.matrix.elements[i], 1e-9))
  const x = new THREE.Vector3(1, 0, 0).applyMatrix4(m)
  near(x.x, 3); near(x.y, 1); near(x.z, 1)
})

test('a storey without a slab uses its lowest point; unassigned parts are ignored', () => {
  const p = (storey, cls, y, h) => ({ ...solid(`${storey}${cls}${y}`, [0, y, 0], [1, h, 1]), fire_compartment: storey, variants: [{ ifc_entity: cls }] })
  assert.deepEqual(modelLevels([
    p('2F', 'IfcWall', 5.5, 3), p('2F', 'IfcBeam', 6.5, 0.5),
    p('1F', 'IfcSlab', -0.1, 0.2), p('1F', 'IfcSlab', 2, 0.2), p('1F', 'IfcFooting', -1, 1),
    p('Unassigned', 'IfcSlab', -9, 1),
  ]), [{ name: '1F', y: 0 }, { name: '2F', y: 4 }])
  assert.deepEqual(modelLevels(undefined), [])
})

test('sample: one level per storey, ascending, at the real slab tops', async t => {
  const { parts, geometryOf } = await sample()
  const levels = modelLevels(parts)
  t.diagnostic(JSON.stringify(levels))
  assert.deepEqual(levels.map(l => l.name).sort(), [...new Set(parts.map(p => p.fire_compartment))].sort())
  levels.forEach((l, i) => i && assert.ok(l.y > levels[i - 1].y))
  for (const l of levels) {
    const tops = parts.filter(p => p.fire_compartment === l.name && entity(p) === 'IfcSlab').map(p => {
      const g = geometryOf(p)
      g.computeBoundingBox()
      return p.pos[1] + g.boundingBox.max.y
    })
    assert.ok(tops.length, `no slab on ${l.name}`)
    near(l.y, Math.min(...tops), 2e-3)
  }
})

// ── Overlaps ─────────────────────────────────────────────

test('a clear overlap is listed and counted', () => {
  const kit = kitOf(part('L', { pos: [0, 0.5, 0], size: [1, 1, 1] }), part('R', { pos: [1, 0.5, 0], size: [1, 1, 1] }))
  const r = findOverlaps(kit, at([0, 0, 0]), [solid('one', [0.9, 0.5, 0], [0.4, 1, 1]), solid('both', [0, 0.5, 0], [1, 1, 1]), solid('far', [9, 0, 0], [1, 1, 1])], boxMesh)
  assert.deepEqual(r.modelParts, [{ id: 'both', count: 2 }, { id: 'one', count: 1 }])
  assert.deepEqual([...r.kitParts].sort(), ['L', 'R'])
  assert.equal(r.pairs.length, 3)
  assert.equal(r.boxOnly, 0)
})

test('faces that only touch are not listed', () => {
  const model = [solid('floor', [0, -0.5, 0], [10, 1, 10]), solid('wall', [1, 0.5, 0], [1, 1, 4])]
  for (const geometryOf of [boxMesh, () => null]) {
    assert.deepEqual(findOverlaps(cube(), at([0, 0, 0]), model, geometryOf).pairs, [])
    assert.deepEqual(findOverlaps(cube(), at([0, 0, 0], 90), model, geometryOf).pairs, [])
  }
})

test('a small box wholly inside a solid is listed', () => {
  const r = findOverlaps(cube([0.2, 0.2, 0.2]), at([0.7, 3, -0.4], 30), [solid('mass', [0, 3, 0], [6, 6, 6])], boxMesh)
  assert.deepEqual(r.pairs, [{ kitPart: 'Box', modelPart: 'mass' }])
})

test('turning a long thin box changes the result', () => {
  const kit = cube([6, 1, 0.2])
  const model = [solid('post', [0, 0.5, 2], [0.4, 1, 0.4])]
  assert.equal(findOverlaps(kit, at([0, 0, 0], 0), model, boxMesh).pairs.length, 0)
  assert.equal(findOverlaps(kit, at([0, 0, 0], 90), model, boxMesh).pairs.length, 1)
  // At 45 degrees the box runs along x = -z, so only one diagonal is hit.
  const diagonals = [solid('hit', [1.5, 0.5, -1.5], [0.4, 1, 0.4]), solid('miss', [1.5, 0.5, 1.5], [0.4, 1, 0.4])]
  assert.deepEqual(findOverlaps(kit, at([0, 0, 0], 45), diagonals, boxMesh).modelParts.map(m => m.id), ['hit'])
})

test('a part without a mesh uses its box and is counted', () => {
  const model = [solid('meshed', [0, 0.5, 0], [1, 1, 1]), solid('plain', [0.5, 0.5, 0], [1, 1, 1]), solid('far', [9, 0, 0], [1, 1, 1])]
  const r = findOverlaps(cube(), at([0, 0, 0]), model, m => (m.id === 'meshed' ? boxMesh(m) : null))
  assert.equal(r.pairs.length, 2)
  assert.equal(r.boxOnly, 1)
})

test('a box in the notch of an L-shaped mesh is not listed', () => {
  const shape = new THREE.Shape([[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]].map(p => new THREE.Vector2(...p)))
  const mesh = new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false }).center()
  const model = [solid('L', [0, 2, 0], [4, 4, 2])]
  const notch = at([1, 2.5, 0])
  assert.equal(findOverlaps(cube(), notch, model).pairs.length, 1) // the bounding box alone says yes
  assert.equal(findOverlaps(cube(), notch, model, () => mesh).pairs.length, 0)
  assert.equal(findOverlaps(cube(), at([-1.5, 2.5, 0]), model, () => mesh).pairs.length, 1)
})

test('the source geometry index is not modified', () => {
  const mesh = new THREE.SphereGeometry(2, 24, 16)
  const index = mesh.getIndex()
  const before = [...index.array]
  assert.equal(findOverlaps(cube(), at([1.8, 0, 0]), [solid('ball', [0, 0, 0], [4, 4, 4])], () => mesh).pairs.length, 1)
  assert.equal(mesh.getIndex(), index)
  assert.deepEqual([...index.array], before)
})

test('sample: a kit at a real column is listed against it; a kit beside the model lists nothing', async () => {
  const { parts, geometryOf } = await sample()
  const column = parts.find(p => entity(p) === 'IfcColumn')
  const kit = cube()
  const hit = findOverlaps(kit, at([column.pos[0], column.pos[1] - 0.5, column.pos[2]], 20), parts, geometryOf)
  assert.ok(hit.modelParts.some(m => m.id === column.id))
  assert.equal(hit.boxOnly, 0)
  assert.deepEqual(findOverlaps(kit, placeBeside(kit, parts), parts, geometryOf).pairs, [])
})

// ── Save and restore ─────────────────────────────────────

test('a placement survives save and restore, for its own model only', () => {
  const kit = cube()
  const placement = at([1.5, 4, -2], 45)
  const saved = serializePlacement('model-a', kit, placement)
  assert.deepEqual(parsePlacement(saved, 'model-a'), { kit, placement })
  assert.equal(parsePlacement(saved, 'model-b'), null)
  assert.equal(parsePlacement(saved, ''), null)
})

test('damaged saved text gives null', () => {
  const kit = cube()
  const good = serializePlacement('m', kit, at([0, 0, 0]))
  const damaged = [null, undefined, '', '{', 'null', '[]', '7', good.slice(0, -5),
    serializePlacement('m', kit, at([0, null, 0])), serializePlacement('m', kit, { pos: [0, 0, 0] }),
    serializePlacement('m', { ...kit, parts: [] }, at([0, 0, 0])),
    serializePlacement('m', { ...kit, parts: [{ ...kit.parts[0], size: [1, 0, 1] }] }, at([0, 0, 0]))]
  for (const d of damaged) assert.equal(parsePlacement(d, 'm'), null, String(d))
})

// One IFC part can hold several solids merged into one mesh.
function mergedBoxes(boxes) {
  const pos = [], idx = []
  for (const [y, h] of boxes) {
    const g = new THREE.BoxGeometry(2, h, 2).translate(0, y, 0)
    const base = pos.length / 3
    pos.push(...g.getAttribute('position').array)
    idx.push(...[...g.getIndex().array].map(i => i + base))
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return g
}

test('a kit part buried in one of several merged solids is listed', () => {
  const small = { name: 'k', size: [0.2, 0.2, 0.2], parts: [{ id: 'k', pos: [0, 0.1, 0], size: [0.2, 0.2, 0.2] }] }
  const model = [{ id: 'Wall', pos: [0, 0, 0], size: [2, 4, 2] }]
  const pairs = (boxes, y) => findOverlaps(small, { pos: [0.3, y, 0.2], rot: 20 }, model, () => mergedBoxes(boxes)).pairs.length
  assert.equal(pairs([[-1, 2], [1, 2]], -1), 1, 'stacked and touching, in the lower solid')
  assert.equal(pairs([[-0.5, 3], [0.5, 3]], 0), 1, 'in the volume two solids share')
  assert.equal(pairs([[-1.5, 1], [1.5, 1]], -0.1), 0, 'in the gap between two solids')
})
