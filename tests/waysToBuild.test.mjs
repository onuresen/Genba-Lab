import test from 'node:test'
import assert from 'node:assert/strict'
import { productSystemEnvelope } from '../src/contracts/productSystem.js'
import {
  ASSUMPTIONS, SITE_SCENARIO, bayPlan, bounds, buildingPlan, checkWaysDocument, fitsTruck, isWaysDocument, peoplePerDay, planUnits, splitKit, stateAt,
} from '../src/utils/waysToBuild.js'

// A made-up bay: a slab, four wall panels and one wide duct. Round numbers, so results can be checked by hand.
const part = (id, partType, pos, size, extra = {}) => ({ id, partType, pos, exp: pos, size, sequence: 1, connections: [], variants: [{ label: partType, color: '#888888', weight_kg: 1 }], ...extra })
const parts = [
  part('Slab', 'S', [3, -0.1, -3], [6, 0.2, 6], { cast_in: true }),
  ...[0, 1, 2, 3].map(n => part(`Panel ${n + 1}`, 'P', [0.5 + n, 1.5, -0.05], [1, 3, 0.1])),
  part('Duct', 'D', [3, 3, -3], [6, 0.4, 5]),
]
const partTypes = { S: { name: 'Slab', installer: 'frame', pieces: 1, kg: 9000 }, P: { name: 'Panel', installer: 'wall', pieces: 4, kg: 400 }, D: { name: 'Duct', installer: 'air', pieces: 1, kg: 100 } }
const base = { partTypes, setting: { baseHours: 1, hoursPerKg: 0.01 }, trades: { frame: 'Frame', wall: 'Walls', air: 'Air', paint: 'Paint', 'kit-crew': 'Kit crew' } }
const inputs = { bay: { width: 6, depth: 6, storey: 3.5 } }
const cast = { id: 'cast', kind: 'embed', step: 0, actor: 'frame', name: 'Cast', hours: 99, parts: ['S'] }
const paint = { id: 'paint', kind: 'work', step: 3, actor: 'paint', name: 'Paint', hours: 4, parts: ['P'] }
const loose = { id: 'loose', name: 'Loose', kind: SITE_SCENARIO, inputs, site: { ...base, factoryHours: 0, kits: [], tasks: [
  cast, { id: 'p', kind: 'install', step: 1, actor: 'wall', name: 'Panels', hours: 8, parts: ['P'] }, { id: 'd', kind: 'install', step: 2, actor: 'air', name: 'Duct', hours: 6, parts: ['D'] }, paint,
] } }
const kitted = { id: 'kits', name: 'Kits', kind: SITE_SCENARIO, inputs, site: { ...base, factoryHours: 5, kits: [{ index: 0, ids: ['D'], units: 1, unitKg: 100, owner: null, sender: 'air', trades: ['air'], name: 'Duct' }], tasks: [
  cast, { id: 'p', kind: 'install', step: 1, actor: 'wall', name: 'Panels', hours: 8, parts: ['P'] }, { id: 'kit-0-0', kind: 'kit', step: 2, actor: 'kit-crew', name: 'Set', hours: 2, parts: [], kit: 0, unit: 0 }, paint,
] } }
const doc = productSystemEnvelope({ id: 'test', name: 'Test bay', parts, scenarios: [loose, kitted] })

test('a document with two site scenarios is recognised; others get a plain reason', () => {
  assert.equal(isWaysDocument(doc), true)
  assert.deepEqual(checkWaysDocument(doc), [])
  assert.match(checkWaysDocument({ parts: [] })[0], /not a Product System/)
  assert.match(checkWaysDocument({ ...doc, scenarios: [loose] })[0], /no two ways/)
  const broken = { ...doc, scenarios: [loose, { ...kitted, site: { ...kitted.site, tasks: [{ ...paint, hours: 'x' }] } }] }
  assert.match(checkWaysDocument(broken).join(' '), /valid hours/)
})

test('the frame is not counted: no hours, no pieces, no loads', () => {
  const b = bayPlan(doc, loose)
  assert.equal(b.hours, 18)
  assert.equal(b.handled, 5) // 4 panels + 1 duct
  assert.equal(b.loose.has('frame'), false)
})

test('splitting a kit keeps its volume and gives the asked number of units', () => {
  const box = [{ min: [0, 0, 0], max: [8, 1, 1], part: 0 }, { min: [0, 1, 0], max: [2, 2, 1], part: 1 }]
  const vol = u => u.reduce((s, b) => s + (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]), 0)
  const units = splitKit(box, 5)
  assert.equal(units.length, 5)
  assert.ok(Math.abs(units.reduce((s, u) => s + vol(u), 0) - 10) < 1e-6)
  assert.ok(units.every(u => Math.abs(vol(u) - 2) < 0.01))
})

test('two walls that meet at a corner split into flat panels, not into corner pieces', () => {
  const walls = [{ min: [0, 0, 0], max: [7, 3, 0.1], part: 0 }, { min: [0, 0, 0.1], max: [0.1, 3, 7], part: 1 }]
  const units = splitKit(walls, 12)
  assert.equal(units.length, 12)
  for (const u of units) {
    const { min, max } = bounds(u)
    assert.ok(Math.min(max[0] - min[0], max[2] - min[2]) < 0.25, 'a unit wraps around the corner')
    assert.ok(fitsTruck(u))
  }
})

test('a 6 × 5 m duct unit is too big for a truck; cutting it to fit adds units and site hours', () => {
  const planned = bayPlan(doc, kitted)
  assert.equal(planned.tooBig, 1)
  assert.equal(planned.units.length, 1)
  assert.equal(planned.extraHours, 0)
  const cut = bayPlan(doc, kitted, { cutToFitTruck: true })
  assert.equal(cut.units.length, 2) // 5 m wide → 2 × 2.5 m
  assert.ok(cut.units.every(u => fitsTruck(u.boxes)))
  assert.equal(cut.extraHours, 1) // one more unit at 1 base hour; the weight is the same
  assert.equal(cut.hours, planned.hours + 1)
})

test('a kit that is too long gets the fewest units that fit', () => {
  const long = [{ min: [0, 0, 0], max: [20, 1, 1], part: 0 }]
  const { fitted, tooBig } = planUnits(long, 1)
  assert.equal(tooBig, 1)
  assert.equal(fitted.length, 3) // 20 m on a 9 m truck
  assert.ok(fitted.every(u => fitsTruck(u)))
  assert.deepEqual(bounds(fitted.flat()), { min: [0, 0, 0], max: [20, 1, 1] })
})

test('a kit that can fit in the number of units asked for is never called too big', () => {
  const flat = [{ min: [0, 0, 0], max: [7, 0.8, 7], part: 0 }, { min: [0, 0.8, 0], max: [7, 0.9, 0.1], part: 1 }]
  for (const n of [3, 4, 5, 9, 14]) {
    const { planned, tooBig } = planUnits(flat, n)
    assert.equal(tooBig, 0, `${n} units`)
    assert.equal(planned.length, n)
    assert.ok(planned.every(u => fitsTruck(u)))
  }
  assert.equal(planUnits(flat, 2).tooBig > 0, true)
})

test('one bay takes the sum of its steps; two bays overlap because crews move on', () => {
  const b = bayPlan(doc, loose)
  const one = buildingPlan(b, { floors: 1, bays: 1 })
  assert.equal(one.end, 9) // 18 h ÷ 2 people
  const two = buildingPlan(b, { floors: 1, bays: 2 })
  assert.equal(two.end, 13) // walls 0–4–8, air 4–7 and 8–11, paint 7–9 and 11–13
  assert.equal(two.metrics.siteHours, 36)
  assert.equal(two.metrics.visits, 6)
})

test('no crew is in two places and no step starts before the one before it ends', () => {
  const b = bayPlan(doc, kitted)
  for (const crews of [1, 2]) {
    const p = buildingPlan(b, { floors: 3, bays: 3, crews })
    for (const j of p.jobs) {
      assert.ok(p.jobs.filter(o => o.actor === j.actor && o.start < j.end - 1e-9 && o.end > j.start + 1e-9).length <= crews)
      for (const o of p.jobs) if (o.floor === j.floor && o.bay === j.bay && o.step < j.step) assert.ok(o.end <= j.start + 1e-9)
    }
    assert.equal(p.jobs.length, 27)
  }
})

test('more crews never take longer here, and hours stay the same', () => {
  const b = bayPlan(doc, loose)
  const a = buildingPlan(b, { floors: 3, bays: 4, crews: 1 }), c = buildingPlan(b, { floors: 3, bays: 4, crews: 2 })
  assert.ok(c.end < a.end)
  assert.equal(a.metrics.siteHours, c.metrics.siteHours)
})

test('lifts: one per kit unit, plus pallets of loose goods per trade and bay', () => {
  const p = buildingPlan(bayPlan(doc, kitted), { floors: 2, bays: 2 })
  assert.equal(p.lifts.filter(l => l.kind === 'kit').length, 4)
  // Panels: 400 kg and 1.2 m³ × 2 = 2.4 m³ → 2 pallets per bay.
  assert.equal(p.lifts.filter(l => l.kind === 'pallet').length, 8)
})

test('trucks: each sender brings its own, at least one per floor, when its crew starts', () => {
  const p = buildingPlan(bayPlan(doc, loose), { floors: 2, bays: 1 })
  // air: 12 m³ × 2 = 24 m³ → 1 truck of 63 m³; wall: 1. Two floors → 4.
  assert.equal(p.metrics.trucks, 4)
  for (const t of p.trucks) assert.ok(p.jobs.some(j => j.floor === t.floor && j.actor === t.sender && j.start === t.at))
})

test('people per day and the clock add up to the site hours', () => {
  const p = buildingPlan(bayPlan(doc, loose), { floors: 2, bays: 3 })
  const perDay = peoplePerDay(p)
  assert.ok(Math.abs(perDay.reduce((s, v) => s + v, 0) * ASSUMPTIONS.hoursPerDay - p.metrics.siteHours) < 1e-6)
  const end = stateAt(p, p.end)
  assert.ok(end.done && Math.abs(end.hours - p.metrics.siteHours) < 1e-6)
  assert.equal(end.lifts, p.metrics.lifts)
  assert.equal(stateAt(p, 0).hours, 0)
})
