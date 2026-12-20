// Two ways to build the same building: read a Product System document that carries site scenarios,
// repeat its bay over floors, and work out crews, lifts and truck loads. Pure functions, no React, no three.js.
// Hours and weights come from the document. Everything in ASSUMPTIONS is ours, shown on screen.
import { isProductSystem } from '../contracts/productSystem.js'

export const SITE_SCENARIO = 'site-scenario-v1'

export const ASSUMPTIONS = Object.freeze({
  hoursPerDay: 8,
  peoplePerCrew: 2,
  truck: { width: 2.5, height: 2.8, length: 9, kg: 10000 }, // m, kg
  palletKg: 1000,
  palletM3: 2,
  packing: 2, // loose goods take this many times their own volume
  kitPacking: 1.15, // kits are boxes; a little air between them
})

// ── Reading ───────────────────────────────────────────────
export const siteScenarios = doc => (isProductSystem(doc) ? doc.scenarios ?? [] : []).filter(s => s.kind === SITE_SCENARIO && s.site)

export function isWaysDocument(doc) {
  return siteScenarios(doc).length >= 2
}

const isNum = Number.isFinite

// Plain reasons, not a schema dump: the file may come from anywhere.
export function checkWaysDocument(doc) {
  const problems = []
  if (!isProductSystem(doc)) return ['This is not a Product System v1 file.']
  const ways = siteScenarios(doc)
  if (ways.length < 2) return ['This file has no two ways to build to compare.']
  if (!doc.parts.length) problems.push('The file has no parts.')
  if (doc.parts.some(p => !p.partType || !Array.isArray(p.pos) || !Array.isArray(p.size) || ![...p.pos, ...p.size].every(isNum) || Math.min(...p.size) <= 0)) problems.push('A part has no valid type, position or size.')
  const drawn = new Set(doc.parts.map(p => p.partType))
  for (const w of ways) {
    const { bay } = w.inputs ?? {}
    if (!bay || !(bay.width > 0) || !(bay.depth > 0) || !(bay.storey > 0)) { problems.push(`${w.name}: the bay has no size.`); continue }
    const { tasks, kits, partTypes, setting } = w.site
    if (!Array.isArray(tasks) || !Array.isArray(kits) || !partTypes || !isNum(setting?.baseHours) || !isNum(setting?.hoursPerKg)) { problems.push(`${w.name}: the site work is missing.`); continue }
    if (tasks.some(t => !isNum(t.hours) || t.hours < 0 || !isNum(t.step) || !t.actor || !Array.isArray(t.parts))) problems.push(`${w.name}: a task has no valid hours, step or trade.`)
    if (kits.some(k => !(k.units >= 1) || !isNum(k.unitKg) || !Array.isArray(k.ids))) problems.push(`${w.name}: a kit has no units or weight.`)
    if (kits.some(k => Array.isArray(k.ids) && !k.ids.some(id => drawn.has(id)))) problems.push(`${w.name}: a kit has no drawn parts.`)
  }
  return problems
}

// ── Kit units ─────────────────────────────────────────────
// A box is { min: [x, y, z], max: [x, y, z], part }. `part` indexes doc.parts.
const boxOf = (p, part) => ({ min: p.pos.map((v, k) => v - p.size[k] / 2), max: p.pos.map((v, k) => v + p.size[k] / 2), part })
const volume = b => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2])

export function bounds(boxes) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const b of boxes) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], b.min[k]); max[k] = Math.max(max[k], b.max[k]) }
  return { min, max }
}

// Cut boxes at a plane. A box that crosses it becomes two.
function cutAt(boxes, axis, at) {
  const lo = [], hi = []
  for (const b of boxes) {
    if (b.max[axis] <= at + 1e-6) lo.push(b)
    else if (b.min[axis] >= at - 1e-6) hi.push(b)
    else {
      const max = [...b.max], min = [...b.min]
      max[axis] = at; min[axis] = at
      lo.push({ ...b, max }); hi.push({ ...b, min })
    }
  }
  return [lo, hi]
}

// Where to cut so that `share` of the volume lies below the plane.
function planeFor(boxes, axis, share) {
  const { min, max } = bounds(boxes)
  let a = min[axis], b = max[axis]
  const total = boxes.reduce((s, x) => s + volume(x), 0)
  for (let i = 0; i < 40; i++) {
    const mid = (a + b) / 2
    const below = boxes.reduce((s, x) => {
      const len = x.max[axis] - x.min[axis]
      const part = Math.max(0, Math.min(len, mid - x.min[axis]))
      return s + volume(x) * (len > 0 ? part / len : 0)
    }, 0)
    if (below < total * share) a = mid
    else b = mid
  }
  return (a + b) / 2
}

const longestAxis = boxes => {
  const { min, max } = bounds(boxes)
  return [0, 1, 2].reduce((best, k) => (max[k] - min[k] > max[best] - min[best] + 1e-9 ? k : best), 0)
}

const boxVolume = boxes => { const b = bounds(boxes); return volume(b) }

// Split a kit into n units of about equal volume, across its longest side.
// Where walls meet at a corner, cut at the corner instead: a unit must not wrap around it.
// The document only says how many units there are; where they are cut is our estimate.
export function splitKit(boxes, n) {
  if (n <= 1) return [boxes]
  const corner = cornerCut(boxes)
  if (corner) {
    const left = Math.min(n - 1, Math.max(1, Math.round(corner.share * n)))
    return [...splitKit(corner.lo, left), ...splitKit(corner.hi, n - left)]
  }
  const left = Math.floor(n / 2), axis = longestAxis(boxes)
  const [lo, hi] = cutAt(boxes, axis, planeFor(boxes, axis, left / n))
  if (!lo.length || !hi.length) return [boxes]
  return [...splitKit(lo, left), ...splitKit(hi, n - left)]
}

// A cut that leaves much less empty space in the two boxes around the halves. Null when there is none.
// Corners lie on the faces of the parts, so those are the planes to try.
function cornerCut(boxes) {
  const all = boxVolume(boxes)
  let best = null
  for (let axis = 0; axis < 3; axis++) {
    for (const at of new Set(boxes.flatMap(b => [b.min[axis], b.max[axis]]).map(v => Math.round(v * 100) / 100))) {
      const [lo, hi] = cutAt(boxes, axis, at)
      if (!lo.length || !hi.length) continue
      const air = boxVolume(lo) + boxVolume(hi)
      if (air < all * 0.6 && (!best || air < best.air - 1e-9)) best = { lo, hi, air }
    }
  }
  if (!best) return null
  const sum = list => list.reduce((s, b) => s + volume(b), 0)
  return { ...best, share: sum(best.lo) / sum(boxes) }
}

// Lying on its best side, does a unit fit a truck?
export function fitsTruck(boxes, truck = ASSUMPTIONS.truck) {
  const { min, max } = bounds(boxes)
  const [a, b, c] = [0, 1, 2].map(k => max[k] - min[k]).sort((x, y) => x - y)
  const [narrow, wide] = [truck.width, truck.height].sort((x, y) => x - y)
  return a <= narrow + 1e-6 && b <= wide + 1e-6 && c <= truck.length + 1e-6
}

// Cut a kit until every unit fits: at corners first, then straight across the side that breaks a limit.
export function cutToFit(boxes, truck = ASSUMPTIONS.truck) {
  if (fitsTruck(boxes, truck)) return [boxes]
  const corner = cornerCut(boxes)
  if (corner) return [...cutToFit(corner.lo, truck), ...cutToFit(corner.hi, truck)]
  const { min, max } = bounds(boxes)
  const side = k => max[k] - min[k]
  const order = [0, 1, 2].sort((p, q) => side(q) - side(p))
  const limits = [truck.length, Math.max(truck.width, truck.height), Math.min(truck.width, truck.height)]
  const n = order.findIndex((k, i) => side(k) > limits[i] + 1e-6)
  const axis = order[n], slices = Math.ceil(side(axis) / limits[n] - 1e-6)
  const out = []
  let rest = boxes
  for (let i = 1; i < slices; i++) {
    const [lo, hi] = cutAt(rest, axis, min[axis] + (side(axis) * i) / slices)
    if (lo.length) out.push(...cutToFit(lo, truck))
    rest = hi
  }
  return rest.length ? [...out, ...cutToFit(rest, truck)] : out
}

// The units of one kit. `asked` is the number the document counts.
// planned: that many units. fitted: units that all fit a truck, as few as we can find, never fewer than asked.
// A kit is only too big when no cut we tried fits in `asked` units, so an unlucky cut is not reported as a problem.
export function planUnits(boxes, asked, truck = ASSUMPTIONS.truck) {
  const planned = splitKit(boxes, asked)
  if (planned.every(u => fitsTruck(u, truck))) return { planned, fitted: planned, tooBig: 0 }
  const whole = cutToFit(boxes, truck), each = planned.flatMap(u => cutToFit(u, truck))
  const fitted = whole.length <= each.length ? whole : each
  if (fitted.length > asked) return { planned, fitted, tooBig: planned.filter(u => !fitsTruck(u, truck)).length }
  // It fits in fewer units: halve the largest until the number matches.
  const units = [...fitted]
  while (units.length < asked) {
    units.sort((a, b) => boxVolume(b) - boxVolume(a))
    const halves = splitKit(units[0], 2)
    if (halves.length < 2) break
    units.splice(0, 1, ...halves)
  }
  return { planned: units, fitted: units, tooBig: 0 }
}

// ── One bay, one way ──────────────────────────────────────
// The frame (cast-in parts) is already standing, the same in every way, and is not counted.
export function bayPlan(doc, scenario, { cutToFitTruck = false, assume = ASSUMPTIONS } = {}) {
  const { site } = scenario
  const castIn = new Set(doc.parts.filter(p => p.cast_in).map(p => p.partType))
  const kitOf = new Map()
  site.kits.forEach((k, i) => k.ids.forEach(id => kitOf.set(id, i)))

  const units = []
  let tooBig = 0
  const kits = site.kits.map((k, i) => {
    const ids = new Set(k.ids)
    const boxes = doc.parts.flatMap((p, n) => (ids.has(p.partType) ? [boxOf(p, n)] : []))
    const { planned, fitted, tooBig: wrong } = planUnits(boxes, k.units, assume.truck)
    tooBig += wrong
    const real = cutToFitTruck ? fitted : planned
    // Volumes cannot always be cut into as many pieces as the document counts: keep its count then.
    const count = Math.max(k.units, real.length)
    const kg = (k.unitKg * k.units) / count
    const hours = site.setting.baseHours + kg * site.setting.hoursPerKg
    const step = Math.min(...site.tasks.filter(t => t.kind === 'kit' && t.kit === k.index).map(t => t.step))
    const actor = site.tasks.find(t => t.kind === 'kit' && t.kit === k.index)?.actor
    for (let n = 0; n < count; n++) units.push({ kit: i, boxes: real[n] ?? [], kg, hours, step, actor, sender: k.sender })
    return { ...k, plannedUnits: k.units, neededUnits: Math.max(k.units, fitted.length), count, tooBig: wrong }
  })

  const tasks = site.tasks.filter(t => t.kind !== 'embed' && t.kind !== 'kit').map(t => ({ id: t.id, name: t.name, step: t.step, actor: t.actor, hours: t.hours, kind: t.kind, parts: t.parts }))
  units.forEach((u, n) => tasks.push({ id: `unit-${n}`, name: `Set ${kits[u.kit].name}`, step: u.step, actor: u.actor, hours: u.hours, kind: 'kit', parts: [], unit: n }))

  // A loose piece shows up when its part is installed; with no install task, at the first task that names it.
  const shownBy = new Map()
  for (const kind of ['install', 'work']) {
    for (const t of [...tasks].sort((a, b) => a.step - b.step)) {
      if (t.kind !== kind) continue
      for (const id of t.parts) if (!shownBy.has(id) && !kitOf.has(id) && !castIn.has(id)) shownBy.set(id, t.id)
    }
  }

  // Loose goods per trade: weight and packed volume.
  const loose = new Map()
  const looseFor = who => loose.get(who) ?? loose.set(who, { kg: 0, m3: 0 }).get(who)
  for (const [id, t] of Object.entries(site.partTypes)) if (!kitOf.has(id) && !castIn.has(id)) looseFor(t.installer).kg += t.kg
  for (const p of doc.parts) if (!kitOf.has(p.partType) && !castIn.has(p.partType)) looseFor(site.partTypes[p.partType].installer).m3 += p.size[0] * p.size[1] * p.size[2] * assume.packing

  const installed = new Set(tasks.filter(t => t.kind === 'install').flatMap(t => t.parts))
  const loosePieces = [...installed].filter(id => !castIn.has(id)).reduce((s, id) => s + (site.partTypes[id]?.pieces ?? 0), 0)
  const extraHours = units.reduce((s, u) => s + u.hours, 0) - site.tasks.filter(t => t.kind === 'kit').reduce((s, t) => s + t.hours, 0)

  return {
    id: scenario.id, name: scenario.name, note: scenario.note, trades: site.trades,
    tasks, units, kits, shownBy, loose, tooBig,
    hours: tasks.reduce((s, t) => s + t.hours, 0),
    extraHours,
    factoryHours: site.factoryHours,
    handled: loosePieces + units.length,
  }
}

// ── The whole building ────────────────────────────────────
// One crew set per trade moves from bay to bay, floor by floor. Inside a bay, work goes step by step:
// a step starts when the step before it is finished. Trades in the same step may overlap.
export function buildingPlan(bay, { floors, bays, crews = 1, assume = ASSUMPTIONS }) {
  const visits = new Map() // step|actor → { step, actor, tasks, hours }
  for (const t of bay.tasks) {
    const key = `${t.step}|${t.actor}`
    const v = visits.get(key) ?? visits.set(key, { step: t.step, actor: t.actor, tasks: [], hours: 0 }).get(key)
    v.tasks.push(t)
    v.hours += t.hours
  }
  const steps = [...new Set([...visits.values()].map(v => v.step))].sort((a, b) => a - b)
  const byStep = steps.map(s => [...visits.values()].filter(v => v.step === s))

  const places = []
  for (let floor = 0; floor < floors; floor++) for (let b = 0; b < bays; b++) places.push({ floor, bay: b, next: 0, ready: 0, left: 0, doneAt: 0 })
  const crewFree = new Map() // actor → time each crew is free
  const freeFor = actor => crewFree.get(actor) ?? crewFree.set(actor, Array(crews).fill(0)).get(actor)

  // Waiting visits. Earliest possible start wins; ties go to the lower floor and bay.
  const waiting = []
  const open = (place, i) => { if (place.next < byStep.length) { place.left = byStep[place.next].length; for (const v of byStep[place.next]) waiting.push({ place, i, v }) } }
  places.forEach(open)
  const jobs = []
  while (waiting.length) {
    let pick = 0, pickStart = Infinity
    for (let n = 0; n < waiting.length; n++) {
      const start = Math.max(waiting[n].place.ready, Math.min(...freeFor(waiting[n].v.actor)))
      if (start < pickStart - 1e-9 || (Math.abs(start - pickStart) <= 1e-9 && waiting[n].i < waiting[pick].i)) { pick = n; pickStart = start }
    }
    const [{ place, i, v }] = waiting.splice(pick, 1)
    const crew = freeFor(v.actor)
    const c = crew.indexOf(Math.min(...crew))
    const end = pickStart + v.hours / assume.peoplePerCrew
    crew[c] = end
    jobs.push({ floor: place.floor, bay: place.bay, actor: v.actor, step: v.step, start: pickStart, end, hours: v.hours, tasks: v.tasks })
    place.doneAt = Math.max(place.doneAt, end)
    if (--place.left === 0) { place.next++; place.ready = place.doneAt; open(place, i) }
  }
  jobs.sort((a, b) => a.start - b.start || a.floor - b.floor || a.bay - b.bay)
  const end = Math.max(0, ...jobs.map(j => j.end))

  // Timed tasks inside each job, one after another.
  const timed = []
  for (const j of jobs) {
    let at = j.start
    for (const t of j.tasks) { const to = at + t.hours / assume.peoplePerCrew; timed.push({ ...t, floor: j.floor, bay: j.bay, start: at, end: to }); at = to }
  }

  // Trucks: every sender (the trade that owns the goods, or leads the kit) sends its own, one batch per floor.
  const { truck } = assume
  const truckM3 = truck.width * truck.height * truck.length
  const firstOn = (floor, actors) => Math.min(...jobs.filter(j => j.floor === floor && actors.has(j.actor)).map(j => j.start))
  const senders = new Map() // sender → { kg, m3, actors }
  const senderFor = s => senders.get(s) ?? senders.set(s, { kg: 0, m3: 0, actors: new Set() }).get(s)
  for (const [who, g] of bay.loose) { const s = senderFor(who); s.kg += g.kg; s.m3 += g.m3; s.actors.add(who) }
  for (const u of bay.units) {
    const s = senderFor(u.sender)
    s.kg += u.kg
    if (u.boxes.length) { const b = bounds(u.boxes); s.m3 += (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]) * assume.kitPacking }
    s.actors.add(u.actor)
  }
  const trucks = []
  for (let floor = 0; floor < floors; floor++) {
    for (const [sender, s] of senders) {
      const n = Math.max(1, Math.ceil((s.kg * bays) / truck.kg), Math.ceil((s.m3 * bays) / truckM3))
      let at = firstOn(floor, s.actors)
      if (!Number.isFinite(at)) at = 0
      for (let k = 0; k < n; k++) trucks.push({ floor, sender, at })
    }
  }

  // Lifts: one per kit unit, when its crew sets it; pallets of loose goods when the trade first comes to the bay.
  const lifts = timed.filter(t => t.kind === 'kit').map(t => ({ kind: 'kit', floor: t.floor, bay: t.bay, unit: t.unit, at: t.start, end: t.end }))
  for (let floor = 0; floor < floors; floor++) for (let b = 0; b < bays; b++) {
    for (const [who, g] of bay.loose) {
      const mine = jobs.filter(j => j.floor === floor && j.bay === b && j.actor === who)
      const first = mine.length ? Math.min(...mine.map(j => j.start)) : 0
      const n = Math.max(1, Math.ceil(g.kg / assume.palletKg), Math.ceil(g.m3 / assume.palletM3))
      for (let k = 0; k < n; k++) lifts.push({ kind: 'pallet', floor, bay: b, sender: who, at: first, end: mine.length ? Math.max(...mine.map(j => j.end)) : 0 })
    }
  }
  lifts.sort((a, b) => a.at - b.at)
  trucks.sort((a, b) => a.at - b.at)

  // Peak people: each running job is one crew.
  const events = jobs.flatMap(j => (j.end > j.start ? [[j.start, 1], [j.end, -1]] : [])).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let now = 0, peak = 0
  for (const [, d] of events) { now += d; peak = Math.max(peak, now) }

  const places2 = floors * bays
  return {
    bay, floors, bays, end, jobs, timed, trucks, lifts,
    metrics: {
      days: end / assume.hoursPerDay,
      siteHours: bay.hours * places2,
      factoryHours: bay.factoryHours * places2,
      handled: bay.handled * places2,
      lifts: lifts.length,
      trucks: trucks.length,
      visits: jobs.length,
      peakPeople: peak * assume.peoplePerCrew,
      tooBig: bay.tooBig * places2,
    },
  }
}

// People on site for each working day: hours worked that day ÷ day length.
export function peoplePerDay(plan, assume = ASSUMPTIONS) {
  const days = Math.ceil(plan.end / assume.hoursPerDay - 1e-9)
  const out = Array(Math.max(0, days)).fill(0)
  for (const j of plan.jobs) {
    for (let d = Math.floor(j.start / assume.hoursPerDay); d < out.length && d * assume.hoursPerDay < j.end; d++) {
      const overlap = Math.min(j.end, (d + 1) * assume.hoursPerDay) - Math.max(j.start, d * assume.hoursPerDay)
      if (overlap > 0) out[d] += (overlap * assume.peoplePerCrew) / assume.hoursPerDay
    }
  }
  return out
}

const upTo = (list, t) => list.filter(x => x.at <= t).length

// Counters at a moment on the clock (working hours since the start).
export function stateAt(plan, t) {
  let hours = 0
  for (const j of plan.jobs) if (j.start < t) hours += j.hours * Math.min(1, (t - j.start) / Math.max(1e-9, j.end - j.start))
  return {
    hours, trucks: upTo(plan.trucks, t), lifts: upTo(plan.lifts, t),
    people: plan.jobs.filter(j => j.start <= t && j.end > t).length * ASSUMPTIONS.peoplePerCrew,
    done: t >= plan.end - 1e-9,
  }
}
