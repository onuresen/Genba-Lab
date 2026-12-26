import { useState } from 'react'
import { Crosshair, FolderOpen, Move3d, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import { LARGE_KIT } from '../utils/kitPlacement'

const STEPS = [0.01, 0.1, 1]
const AXES = [[0, 'X'], [2, 'Z'], [1, 'Height']]
const MAX_ROWS = 8
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// Keeps half-typed values ("-", "1.") until they are a number.
function NumberField({ label, value, onChange, step }) {
  const [draft, setDraft] = useState(null)
  return (
    <input
      type="number" aria-label={label} step={step}
      value={draft ?? value}
      onChange={e => {
        setDraft(e.target.value)
        if (e.target.value !== '' && Number.isFinite(e.target.valueAsNumber)) onChange(e.target.valueAsNumber)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

export default function KitPlacementPanel({ place, onOpen, onPickStart, onShowKit, onSelectPart, onClose }) {
  const { kit, placement, picking, error, saved, levels, overlaps } = place
  const [step, setStep] = useState(0.1)
  const move = (axis, value) => place.update(p => ({ pos: p.pos.map((v, k) => (k === axis ? value : v)) }))
  const turn = deg => place.update(p => ({ rot: p.rot + deg }))
  const level = kit ? levels.findIndex(l => Math.abs(l.y - placement.pos[1]) < 0.001) : -1

  return (
    <div className="metrics-panel place-panel" role="region" aria-label="Place a kit">
      <div className="metrics-header place-panel__head">
        <div className="place-panel__title">Place a kit</div>
        <button type="button" onClick={onClose} aria-label="Close place a kit"><X size={15} /></button>
      </div>

      <div className="ipr-section place-panel__section">
        <button type="button" className="tool-btn ifc-load-btn">
          <FolderOpen size={14} />
          {kit ? 'Open another kit' : 'Open a kit'}
          <input type="file" accept=".json" aria-label="Open a kit" onChange={e => { onOpen(e.target.files[0]); e.target.value = '' }} />
        </button>
        {error && <div className="ifc-status ifc-status--error" role="alert">{error}</div>}
        {!kit && <div className="rain-panel__note">Puts a Product System file (.json) inside this model. The model stays open.</div>}
        {kit && (
          <>
            <div className="place-panel__name">{kit.name}</div>
            <div className="rain-panel__note">
              {kit.parts.length} parts · {kit.size[0].toFixed(2)} × {kit.size[2].toFixed(2)} m, {kit.size[1].toFixed(2)} m high
            </div>
            {Math.max(...kit.size) > LARGE_KIT && <div className="ifc-status ifc-status--error">This kit is very large. Product System files are read in metres.</div>}
          </>
        )}
      </div>

      {kit && (
        <>
          <div className="ipr-section place-panel__section">
            <div className="ipr-section-label">Position</div>
            <button type="button" className={`tool-btn${picking ? ' tool-btn--active' : ''}`} aria-pressed={picking} onClick={() => (picking ? place.setPicking(false) : onPickStart())}>
              <Crosshair size={14} /> {picking ? 'Click a floor or the ground' : 'Pick a point'}
            </button>
            {levels.length > 0 && (
              <label className="place-panel__row">
                <span>Level</span>
                <select value={level} onChange={e => move(1, levels[e.target.value].y)}>
                  {level < 0 && <option value={-1}>Other height</option>}
                  {levels.map((l, i) => <option key={l.name} value={i}>{l.name} ({l.y.toFixed(2)} m)</option>)}
                </select>
              </label>
            )}
            {AXES.map(([k, label]) => (
              <div className="place-panel__row" key={label}>
                <span>{label} (m)</span>
                <button type="button" aria-label={`${label} minus ${step} m`} onClick={() => move(k, placement.pos[k] - step)}>−</button>
                <NumberField label={`${label} in metres`} step={step} value={placement.pos[k]} onChange={v => move(k, v)} />
                <button type="button" aria-label={`${label} plus ${step} m`} onClick={() => move(k, placement.pos[k] + step)}>+</button>
              </div>
            ))}
            <div className="place-panel__row">
              <span>Step</span>
              {STEPS.map(s => <button type="button" key={s} className={s === step ? 'active' : ''} aria-pressed={s === step} onClick={() => setStep(s)}>{s} m</button>)}
            </div>
            <div className="place-panel__row">
              <span>Turn (°)</span>
              <button type="button" aria-label="Turn 15° left" onClick={() => turn(15)}><RotateCcw size={12} /></button>
              <NumberField label="Turn in degrees" step={1} value={placement.rot} onChange={v => place.update({ rot: v })} />
              <button type="button" aria-label="Turn 15° right" onClick={() => turn(-15)}><RotateCw size={12} /></button>
              <button type="button" onClick={() => turn(90)}>90°</button>
            </div>
            <div className="place-panel__row">
              <button type="button" onClick={onShowKit}><Move3d size={12} /> Show kit</button>
              <button type="button" onClick={place.remove}><Trash2 size={12} /> Remove kit</button>
            </div>
            {!saved && <div className="ifc-status ifc-status--error">Browser storage is full. This position will not be kept.</div>}
          </div>

          <div className="ipr-section place-panel__section" aria-live="polite">
            <div className="ipr-section-label">Possible overlaps to check</div>
            {overlaps.pairs.length === 0
              ? <div className="rain-panel__note">None found with the visible parts.</div>
              : (
                <>
                  <div className="rain-panel__note">{count(overlaps.kitParts.size, 'kit part')} may overlap {count(overlaps.modelParts.length, 'model part')}. Orange marks the kit parts.</div>
                  {overlaps.modelParts.slice(0, MAX_ROWS).map(m => (
                    <button type="button" key={m.id} className="rain-pond-row place-panel__overlap" onClick={() => onSelectPart(m.id)} title="Select part">
                      <span>{m.id}</span><strong>{m.count}</strong>
                    </button>
                  ))}
                  {overlaps.modelParts.length > MAX_ROWS && <div className="rain-panel__note">And {overlaps.modelParts.length - MAX_ROWS} more model parts.</div>}
                </>
              )}
            <div className="rain-panel__note">
              Kit parts are checked as boxes. Contact under 5 mm is left out. Hidden parts are not checked.
              {overlaps.boxOnly > 0 && ` Checked as boxes in the model too: ${count(overlaps.boxOnly, 'part')}.`}
              {' '}Simulations do not include the kit.
            </div>
          </div>
        </>
      )}
    </div>
  )
}
