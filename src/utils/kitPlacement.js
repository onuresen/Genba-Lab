// Place a Product System kit inside the open model: position, levels and possible overlaps.
// Pure functions. Metres, y up, like the rest of Genba Lab.
// The kit's own origin is the middle of its footprint at its lowest point.
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { isProductSystem } from '../contracts/productSystem.js'
import { partBounds } from './craneLayout.js'
import { productSystemToKit } from './productFile.js'

// Boxes shrink by this much on every side, so parts that only touch are not listed.
export const TOUCH_GAP = 0.005
// Product System v1 has no unit field. A kit wider than this was probably not drawn in metres.
export const LARGE_KIT = 100

const round = n => Math.round(n * 1000) / 1000
const finite3 = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)

/** Read a Product System file as something to place. A file with several ways to build gives its bay. */
export function readKitToPlace(text, fileName = '') {
  let doc
  try { doc = JSON.parse(text) } catch { throw new Error('the file is not valid JSON.') }
  if (!isProductSystem(doc)) throw new Error('this is not a Product System v1 file.')
  const kit = productSystemToKit(doc, fileName)
  const parts = kit.parts.map(p => ({ id: p.id, pos: p.pos, size: p.size, color: p.variants[0].color }))
  const b = partBounds(parts)
  return { name: kit.projectSettings.name || fileName || 'Kit', parts, size: b.max.map((v, k) => round(v - b.min[k])) }
}

export const wrapDegrees = deg => ((Math.round(deg * 10) / 10) % 360 + 360) % 360

/** First position: on the ground, beside the model, so nothing overlaps before the user picks a place. */
export function placeBeside(kit, modelParts) {
  const b = partBounds(modelParts)
  if (!b) return { pos: [0, 0, 0], rot: 0 }
  return { pos: [round((b.min[0] + b.max[0]) / 2), 0, round(b.max[2] + kit.size[2] / 2 + 1)], rot: 0 }
}

/**
 * Levels a kit can stand on: per storey, the top of its lowest floor slab.
 * A storey without a slab uses its lowest point.
 */
export function modelLevels(parts) {
  const storeys = new Map()
  for (const p of parts ?? []) {
    const name = p.fire_compartment
    if (!name || name === 'Unassigned') continue
    const s = storeys.get(name) ?? { name, slabTop: Infinity, low: Infinity }
    const top = p.pos[1] + p.size[1] / 2
    s.low = Math.min(s.low, p.pos[1] - p.size[1] / 2)
    if (p.variants?.[0]?.ifc_entity === 'IfcSlab') s.slabTop = Math.min(s.slabTop, top)
    storeys.set(name, s)
  }
  return [...storeys.values()]
    .map(s => ({ name: s.name, y: round(Number.isFinite(s.slabTop) ? s.slabTop : s.low) }))
    .sort((a, b) => a.y - b.y)
}

/** Kit space to model space. */
export function placementMatrix({ pos, rot }) {
  return new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(rot)).setPosition(...pos)
}


// ── Possible overlaps ────────────────────────────────────

const shrunk = half => half.map(h => Math.max(h - TOUCH_GAP, h * 0.1))
const trees = new WeakMap() // BufferGeometry → MeshBVH, built once per mesh

function treeOf(geometry) {
  let tree = trees.get(geometry)
  if (!tree) {
    // The tree sorts its index, so it gets a copy: the drawn mesh stays as it is.
    const copy = new THREE.BufferGeometry()
    copy.setAttribute('position', geometry.getAttribute('position'))
    if (geometry.getIndex()) copy.setIndex(geometry.getIndex().clone())
    tree = new MeshBVH(copy)
    trees.set(geometry, tree)
  }
  return tree
}

// A small box can sit wholly inside a solid without touching a face, so count the faces above it:
// +1 where the ray leaves a solid, -1 where it enters one. An IFC part can hold several solids that
// touch or overlap, which an odd/even count gets wrong.
const RAYS = [[0.0123, 1, 0.0077], [-0.0211, 1, 0.0163]].map(v => new THREE.Vector3(...v).normalize())
function insideMesh(tree, point) {
  return RAYS.some(dir => {
    const seen = new Set()
    let sum = 0
    for (const h of tree.raycast(new THREE.Ray(point, dir), THREE.DoubleSide)) {
      const sign = Math.sign(h.face.normal.dot(dir))
      // A ray through the shared edge of two triangles hits both: count that once.
      const key = `${sign}:${h.distance.toFixed(6)}`
      if (seen.has(key)) continue
      seen.add(key)
      sum += sign
    }
    return sum !== 0
  })
}

/**
 * Model parts that a placed kit may overlap.
 * Kit parts are boxes (that is what the file holds). Model parts use their mesh when `geometryOf`
 * finds one, else the box around them.
 * @returns {{ pairs: [{ kitPart, modelPart }], kitParts: Set, modelParts: [{ id, count }], boxOnly: number }}
 */
export function findOverlaps(kit, placement, modelParts, geometryOf = () => null) {
  const matrix = placementMatrix(placement)
  const cos = Math.abs(Math.cos(THREE.MathUtils.degToRad(placement.rot)))
  const sin = Math.abs(Math.sin(THREE.MathUtils.degToRad(placement.rot)))
  const boxes = kit.parts.map(p => {
    const half = shrunk(p.size.map(s => s / 2))
    const c = new THREE.Vector3(...p.pos).applyMatrix4(matrix)
    // Reach of the turned box along the model's axes.
    return { id: p.id, half, c, reach: [half[0] * cos + half[2] * sin, half[1], half[0] * sin + half[2] * cos] }
  })
  const pairs = []
  const counts = new Map()
  const kitParts = new Set()
  let boxOnly = 0
  const toMesh = new THREE.Matrix4()
  const box = new THREE.Box3()

  for (const m of modelParts) {
    const mc = m.pos
    const near = boxes.filter(b => [b.c.x, b.c.y, b.c.z].every((v, k) => Math.abs(v - mc[k]) < b.reach[k] + m.size[k] / 2))
    if (!near.length) continue
    const mesh = geometryOf(m)
    if (!mesh) boxOnly++
    const tree = treeOf(mesh ?? new THREE.BoxGeometry(...m.size))
    for (const b of near) {
      const local = new THREE.Vector3(b.c.x - mc[0], b.c.y - mc[1], b.c.z - mc[2])
      toMesh.makeRotationY(THREE.MathUtils.degToRad(placement.rot)).setPosition(local)
      box.min.set(-b.half[0], -b.half[1], -b.half[2])
      box.max.set(...b.half)
      if (!tree.intersectsBox(box, toMesh) && !insideMesh(tree, local)) continue
      pairs.push({ kitPart: b.id, modelPart: m.id })
      kitParts.add(b.id)
      counts.set(m.id, (counts.get(m.id) ?? 0) + 1)
    }
  }
  const list = [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
  return { pairs, kitParts, modelParts: list, boxOnly }
}

// ── Save and restore ─────────────────────────────────────

export function serializePlacement(modelKey, kit, placement) {
  return JSON.stringify({ version: 1, modelKey, kit, placement })
}

/** The saved kit for this model, or null when it belongs to another model or is damaged. */
export function parsePlacement(text, modelKey) {
  try {
    const d = JSON.parse(text ?? 'null')
    if (d?.version !== 1 || !modelKey || d.modelKey !== modelKey) return null
    const { kit, placement } = d
    if (!finite3(placement?.pos) || !Number.isFinite(placement.rot)) return null
    if (!kit?.parts?.length || !finite3(kit.size)) return null
    if (!kit.parts.every(p => p?.id && finite3(p.pos) && finite3(p.size) && Math.min(...p.size) > 0)) return null
    return { kit, placement }
  } catch {
    return null
  }
}
