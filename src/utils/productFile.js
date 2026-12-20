// Open a Product System file (.json, the shared contract in contracts/productSystem.js).
// Two or more site scenarios: compare ways to build. Otherwise: its parts become an ordinary model.
// Pure functions: the file may come from anywhere, so every number is checked here.
import { isProductSystem } from '../contracts/productSystem.js'
import { checkWaysDocument, isWaysDocument } from './waysToBuild.js'

const numbers = (v, n) => Array.isArray(v) && v.length >= n && v.slice(0, n).every(Number.isFinite)

// A cylinder's size is [diameter, height]. Genba draws boxes, so it becomes the box around it.
const boxSize = p => (p.shape === 'cylinder' && numbers(p.size, 2) ? [p.size[0], p.size[1], p.size[0]] : p.size)

export function readProductFile(text, fileName) {
  let doc
  try { doc = JSON.parse(text) } catch { throw new Error('the file is not valid JSON.') }
  if (!isProductSystem(doc)) throw new Error('this is not a Product System v1 file.')
  if (isWaysDocument(doc)) {
    const problems = checkWaysDocument(doc)
    if (problems.length) throw new Error(problems.slice(0, 3).join(' '))
    return { ways: doc }
  }
  return { kit: productSystemToKit(doc, fileName) }
}

export function productSystemToKit(doc, fileName = '') {
  if (!doc.parts.length) throw new Error('the file has no parts.')
  const ids = new Set()
  for (const p of doc.parts) {
    const size = p && boxSize(p)
    if (!p?.id || ids.has(p.id)) throw new Error('every part needs its own id.')
    if (!numbers(p.pos, 3) || !numbers(size, 3) || Math.min(...size.slice(0, 3)) <= 0) throw new Error(`“${p.id}” has no valid position or size.`)
    if (!Array.isArray(p.variants) || !p.variants.length) throw new Error(`“${p.id}” has no variant.`)
    ids.add(p.id)
  }
  // Centre the model on the ground, like an IFC import.
  const low = [0, 1, 2].map(k => Math.min(...doc.parts.map(p => p.pos[k] - boxSize(p)[k] / 2)))
  const high = [0, 1, 2].map(k => Math.max(...doc.parts.map(p => p.pos[k] + boxSize(p)[k] / 2)))
  const shift = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2]
  const move = v => v.slice(0, 3).map((n, k) => Math.round((n - shift[k]) * 1e4) / 1e4)

  const order = doc.parts.map((p, i) => ({ p, i })).sort((a, b) => (a.p.sequence ?? 1e9) - (b.p.sequence ?? 1e9) || a.i - b.i)
  const picked = p => Math.min(p.variants.length - 1, Math.max(0, Math.trunc(p.selected_variant) || 0))
  const parts = order.map(({ p }, n) => ({
    ...p,
    shape: 'box',
    pos: move(p.pos),
    exp: move(numbers(p.exp, 3) ? p.exp : p.pos),
    size: boxSize(p).slice(0, 3),
    sequence: n + 1,
    factory_work: Boolean(p.factory_work),
    structural_role: p.structural_role ?? 'secondary',
    fire_compartment: p.fire_compartment ?? 'Unassigned',
    connections: (p.connections ?? []).filter(c => ids.has(c?.to)),
    // The variant chosen in the design comes first: a new model opens on variant 0.
    variants: [p.variants[picked(p)], ...p.variants.filter((_, i) => i !== picked(p))].map(v => ({
      unit_cost_usd: 0, labor_cost_usd: 0, carbon_kgco2e: 0, weight_kg: 0, color: '#c9c1b2', ...v,
    })),
  }))
  return {
    parts,
    presets: [{
      id: 'all', label: 'All', description: 'Every part',
      variants: Object.fromEntries(parts.map(p => [p.id, 0])), visible: Object.fromEntries(parts.map(p => [p.id, true])),
    }],
    projectSettings: {
      name: doc.name ?? fileName,
      source: { type: 'product-system', fileName, schema: 'Product System v1', modelKey: `${doc.id ?? fileName}:${parts.length}:${doc.provenance?.exportedAt ?? ''}` },
    },
  }
}
