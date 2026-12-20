import assert from 'node:assert/strict'
import test from 'node:test'
import { productSystemEnvelope } from '../src/contracts/productSystem.js'
import { readProductFile } from '../src/utils/productFile.js'

const variant = (label, more) => ({ label, color: '#888888', weight_kg: 100, ...more })
const part = (id, more) => ({ id, pos: [5, 1, 5], size: [2, 2, 2], sequence: 1, connections: [], variants: [variant('A'), variant('B')], ...more })
const text = (parts, more) => JSON.stringify(productSystemEnvelope({ id: 'kit', name: 'Test kit', parts, ...more }))

test('a plain kit opens as a model: centred, on the ground, in build order', () => {
  const { kit } = readProductFile(text([
    part('Roof', { pos: [5, 5, 5], sequence: 2 }),
    part('Post', { shape: 'cylinder', size: [0.4, 3], pos: [5, 2.5, 5], connections: [{ to: 'Roof', type: 'bolted' }, { to: 'Gone', type: 'bolted' }] }),
  ]), 'kit.json')
  assert.deepEqual(kit.parts.map(p => [p.id, p.sequence]), [['Post', 1], ['Roof', 2]])
  assert.deepEqual(kit.parts[0].size, [0.4, 3, 0.4])
  assert.deepEqual(kit.parts[0].pos, [0, 1.5, 0])
  assert.deepEqual(kit.parts[0].connections, [{ to: 'Roof', type: 'bolted' }])
  assert.equal(kit.projectSettings.source.type, 'product-system')
})

test('the variant chosen in the design opens first', () => {
  const { kit } = readProductFile(text([part('Wall', { selected_variant: 1 })]), 'kit.json')
  assert.deepEqual(kit.parts[0].variants.map(v => v.label), ['B', 'A'])
})

test('a bad file gives a plain reason', () => {
  assert.throws(() => readProductFile('{', 'x.json'), /not valid JSON/)
  assert.throws(() => readProductFile('{"parts":[]}', 'x.json'), /not a Product System/)
  assert.throws(() => readProductFile(text([]), 'x.json'), /no parts/)
  assert.throws(() => readProductFile(text([part('A'), part('A')]), 'x.json'), /its own id/)
  assert.throws(() => readProductFile(text([part('A', { size: [1, 0, 1] })]), 'x.json'), /position or size/)
  assert.throws(() => readProductFile(text([part('A', { variants: [] })]), 'x.json'), /no variant/)
})
