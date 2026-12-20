import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Play, Pause, SkipBack, Minus, Plus, Maximize } from 'lucide-react'
import { ASSUMPTIONS, bayPlan, buildingPlan, peoplePerDay, siteScenarios, stateAt } from '../utils/waysToBuild'
import { createWaysScene, pieceRows } from '../utils/waysScene'
import { firstPair } from '../utils/receiveProduct'
import './TwoWays.css'

const PLAY_SECONDS = 45 // the slower way plays in this time at 1×
const SPEEDS = [1, 2, 4]
const num = v => Math.round(v).toLocaleString('en')
const plural = (n, one, many = `${one}s`) => `${num(n)} ${Math.round(n) === 1 ? one : many}`

const ROWS = [
  { key: 'days', label: 'Working days on site' },
  { key: 'siteHours', label: 'Site hours' },
  { key: 'factoryHours', label: 'Factory hours' },
  { key: 'handled', label: 'Pieces handled on site' },
  { key: 'lifts', label: 'Lifts' },
  { key: 'trucks', label: 'Truck loads' },
  { key: 'visits', label: 'Crew visits to a bay' },
  { key: 'peakPeople', label: 'Most people at once' },
]

function change(a, b) {
  if (Math.round(a) === Math.round(b)) return 'same'
  if (Math.round(a) === 0) return `+${num(b)}`
  const r = b / a
  if (r >= 2) return `${r.toFixed(1)}×`
  const pct = Math.round((r - 1) * 100)
  return pct === 0 ? 'about the same' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`
}

// One plain sentence: what gets shorter, then what it costs.
function finding(a, b) {
  const [fast, slow] = a.metrics.days <= b.metrics.days ? [a, b] : [b, a]
  const f = fast.metrics, s = slow.metrics
  if (Math.round(f.days) === Math.round(s.days)) return `Both ways take about ${plural(f.days, 'working day')}.`
  const more = [['lifts', 'lifts'], ['trucks', 'truck loads'], ['factoryHours', 'factory hours']]
    .filter(([k]) => f[k] > s[k] * 1.02).map(([k, name]) => `${name} ${change(s[k], f[k])}`)
  return `${fast.bay.name} takes ${plural(f.days, 'working day')}, ${slow.bay.name} takes ${num(s.days)}.${more.length ? ` The price: ${more.join(', ')}.` : ''}`
}

function Stepper({ label, value, min, max, onChange }) {
  return (
    <div className="ways-stepper" role="group" aria-label={label}>
      <span>{label}</span>
      <button onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Fewer: ${label}`}><Minus size={13} /></button>
      <strong aria-live="polite">{value}</strong>
      <button onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`More: ${label}`}><Plus size={13} /></button>
    </div>
  )
}

// People on site per working day, both ways on one axis. Drag on it to move the clock.
function PeopleChart({ plans, time, end, onSeek }) {
  const [hover, setHover] = useState(null)
  const W = 600, H = 140
  const series = useMemo(() => plans.map(p => peoplePerDay(p)), [plans])
  const days = Math.max(1, Math.ceil(end / ASSUMPTIONS.hoursPerDay - 1e-9))
  const top = Math.ceil(Math.max(4, ...series.flat()) / 10) * 10
  const x = d => (d / days) * W, y = v => H - (v / top) * H
  const path = s => `M0,${H}${s.map((v, d) => `L${x(d)},${y(v)}L${x(d + 1)},${y(v)}`).join('')}L${x(s.length)},${H}`
  const dayAt = e => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(days, ((e.clientX - r.left) / r.width) * days))
  }
  const d = hover == null ? null : Math.min(days - 1, Math.floor(hover))
  return (
    <div className="ways-chart">
      <div className="ways-chart__head">
        <span>People on site, average per working day</span>
        <span className="ways-legend">{plans.map((p, i) => <span key={i}><i className={`ways-key ways-key--${i}`} />{p.bay.name}</span>)}</span>
      </div>
      <div
        className="ways-chart__plot"
        onPointerMove={e => { const v = dayAt(e); setHover(v); if (e.buttons === 1) onSeek(v * ASSUMPTIONS.hoursPerDay) }}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); onSeek(dayAt(e) * ASSUMPTIONS.hoursPerDay) }}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <line className="ways-grid" x1="0" x2={W} y1={y(top / 2)} y2={y(top / 2)} />
          <line className="ways-grid" x1="0" x2={W} y1={H} y2={H} />
          {series.map((s, i) => <path key={i} className={`ways-line ways-line--${i}`} d={path(s)} />)}
          <line className="ways-now" x1={x(time / ASSUMPTIONS.hoursPerDay)} x2={x(time / ASSUMPTIONS.hoursPerDay)} y1="0" y2={H} />
        </svg>
        <span className="ways-tick" style={{ top: `${(y(top / 2) / H) * 100}%` }}>{top / 2}</span>
        {d != null && (
          <div className="ways-tip" style={{ left: `${Math.min(82, Math.max(12, (hover / days) * 100))}%` }}>
            <b>Day {d + 1}</b>
            {plans.map((p, i) => <span key={i}><i className={`ways-key ways-key--${i}`} />{p.bay.name}: {d < series[i].length ? plural(series[i][d], 'person', 'people') : 'finished'}</span>)}
          </div>
        )}
      </div>
      <div className="ways-axis"><span>Day 1</span><span>Day {days}</span></div>
    </div>
  )
}

export default function TwoWays({ doc, pick: asked, darkMode, onClose }) {
  const ways = useMemo(() => siteScenarios(doc), [doc])
  const [picked, setPicked] = useState(() => firstPair(ways.map(w => w.id), asked))
  const [floors, setFloors] = useState(3)
  const [bays, setBays] = useState(4)
  const [crews, setCrews] = useState(1)
  const [cut, setCut] = useState(false)
  const [open, setOpen] = useState(false)
  const [material, setMaterial] = useState(false)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const canvasRef = useRef(null), sceneRef = useRef(null)

  const plans = useMemo(() => picked.map(id => {
    const bay = bayPlan(doc, ways.find(w => w.id === id), { cutToFitTruck: cut })
    return buildingPlan(bay, { floors, bays, crews })
  }), [doc, ways, picked, floors, bays, crews, cut])
  const end = Math.max(...plans.map(p => p.end))
  const now = Math.min(time, end)
  const rate = end / PLAY_SECONDS // working hours per second at 1×

  useEffect(() => {
    const scene = createWaysScene(canvasRef.current)
    sceneRef.current = scene
    return () => { sceneRef.current = null; scene.dispose() }
  }, [])
  useEffect(() => {
    const { width, storey } = ways[0].inputs.bay
    plans.forEach((p, i) => sceneRef.current.setSide(i, pieceRows(doc, p), { floors, width: bays * width, height: floors * storey }))
  }, [doc, ways, plans, floors, bays])
  // Pieces fly in only while the clock runs. Paused, the picture shows what is really in place.
  useEffect(() => { sceneRef.current.setTravel(playing ? rate * speed * 0.9 : 0) }, [playing, rate, speed])
  useEffect(() => { sceneRef.current.setDark(darkMode) }, [darkMode])
  useEffect(() => { sceneRef.current.setOpen(open) }, [open])
  useEffect(() => { sceneRef.current.setMaterial(material) }, [material])
  useEffect(() => { sceneRef.current.setTime(now) }, [now])

  useEffect(() => {
    if (!playing) return
    let last = performance.now(), id
    const tick = at => {
      const step = (Math.min(200, Math.max(0, at - last)) / 1000) * rate * speed
      last = at
      setTime(t => Math.min(end, t + step))
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, rate, speed, end])
  if (playing && now >= end) setPlaying(false)

  const togglePlay = () => { if (!playing && now >= end) setTime(0); setPlaying(v => !v) }
  const seek = t => { setPlaying(false); setTime(Math.max(0, Math.min(end, t))) }
  const pick = (i, id) => setPicked(p => p.map((v, n) => (n === i ? id : v)))

  useEffect(() => {
    const key = e => {
      if (/INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY/.test(e.target.tagName)) return
      if (e.code === 'Space') { e.preventDefault(); togglePlay() }
      if (e.code === 'ArrowRight') seek(now + ASSUMPTIONS.hoursPerDay)
      if (e.code === 'ArrowLeft') seek(now - ASSUMPTIONS.hoursPerDay)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const states = plans.map(p => stateAt(p, now))
  const working = p => {
    if (now >= p.end) return 'All crews have left'
    const jobs = p.jobs.filter(j => j.start <= now && j.end > now)
    const names = [...new Set(jobs.map(j => p.bay.trades[j.actor] ?? j.actor))]
    return names.slice(0, 2).join(', ') + (names.length > 2 ? ` and ${names.length - 2} more` : '')
  }
  const tooBig = plans.flatMap(p => p.bay.kits.filter(k => k.tooBig).map(k => ({ way: p.bay.name, ...k })))
    .filter((k, i, all) => all.findIndex(o => o.way === k.way && o.index === k.index) === i)

  return (
    <div className="ways" data-theme={darkMode ? 'dark' : 'light'}>
      <header className="ways-top">
        <button className="ways-btn" onClick={onClose}><ArrowLeft size={14} /> Back</button>
        <h1>Two ways to build</h1>
        <div className="ways-inputs">
          <Stepper label="Floors" value={floors} min={1} max={6} onChange={setFloors} />
          <Stepper label="Bays per floor" value={bays} min={1} max={6} onChange={setBays} />
          <Stepper label="Crews per trade" value={crews} min={1} max={3} onChange={setCrews} />
        </div>
        {doc.provenance?.status === 'draft' && <p className="ways-draft">Draft numbers. Nobody on site has checked them.</p>}
      </header>

      <div className="ways-stage">
        <canvas ref={canvasRef} aria-label="The same building, built two ways at the same time" />
        {plans.map((p, i) => (
          <div key={i} className={`ways-pane ways-pane--${i}`}>
            <div className="ways-pane__head">
              <i className={`ways-key ways-key--${i}`} />
              <select value={picked[i]} onChange={e => pick(i, e.target.value)} aria-label={i ? 'Right way' : 'Left way'}>
                {ways.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
              <span>{p.bay.note}</span>
            </div>
            <div className="ways-pane__now">
              <b>{states[i].done ? `Finished on day ${Math.ceil(p.metrics.days - 1e-9)}` : `Day ${Math.floor(now / ASSUMPTIONS.hoursPerDay) + 1}`}</b>
              <span>{plural(states[i].lifts, 'lift')} · {plural(states[i].trucks, 'truck')} · {plural(states[i].hours, 'hour')}</span>
              <span>{working(p)}</span>
            </div>
          </div>
        ))}
        {!material && (
          <div className="ways-colours">
            <span><i className="ways-swatch ways-swatch--kit" />Kit</span>
            <span><i className="ways-swatch ways-swatch--loose" />Loose part</span>
            <span><i className="ways-swatch ways-swatch--pallet" />Pallet</span>
          </div>
        )}
        <div className="ways-view">
          <label><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /> Open the floors</label>
          <label><input type="checkbox" checked={material} onChange={e => setMaterial(e.target.checked)} /> Real colours</label>
          <button className="ways-btn" onClick={() => sceneRef.current.fit()} title="Fit the building"><Maximize size={13} /> Fit</button>
        </div>
      </div>

      <div className="ways-bottom">
        <section aria-label="Clock">
          <div className="ways-controls">
            <button className="ways-btn" onClick={() => seek(0)} aria-label="Back to start"><SkipBack size={14} /></button>
            <button className="ways-play" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
            <input type="range" min={0} max={end} step={end / 1000} value={now} onChange={e => seek(Number(e.target.value))} aria-label="Working day" aria-valuetext={`Day ${Math.floor(now / ASSUMPTIONS.hoursPerDay) + 1}`} />
            <div className="ways-speed" role="group" aria-label="Speed">
              {SPEEDS.map(s => <button key={s} className={s === speed ? 'is-on' : ''} aria-pressed={s === speed} onClick={() => setSpeed(s)}>{s}×</button>)}
            </div>
          </div>
          <PeopleChart plans={plans} time={now} end={end} onSeek={seek} />
        </section>

        <section className="ways-results" aria-label="Results">
          <p className="ways-finding">{finding(...plans)}</p>
          {tooBig.length > 0 && (
            <div className="ways-flag">
              {tooBig.map(k => <p key={`${k.way}-${k.index}`}><b>{k.way}:</b> the kit with {k.name.toLowerCase()} does not fit a truck in {plural(k.plannedUnits, 'unit')} per bay. It needs about {k.neededUnits}.</p>)}
              <label><input type="checkbox" checked={cut} onChange={e => setCut(e.target.checked)} /> Cut these kits to fit</label>
            </div>
          )}
          <table>
            <thead>
              <tr><th scope="col">Whole building</th>{plans.map((p, i) => <th key={i} scope="col"><i className={`ways-key ways-key--${i}`} />{p.bay.name}</th>)}<th scope="col">Change</th></tr>
            </thead>
            <tbody>{ROWS.map(r => (
              <tr key={r.key}><th scope="row">{r.label}</th>{plans.map((p, i) => <td key={i}>{num(p.metrics[r.key])}</td>)}<td>{change(plans[0].metrics[r.key], plans[1].metrics[r.key])}</td></tr>
            ))}</tbody>
          </table>
          <details>
            <summary>What we assume</summary>
            <ul>
              <li>Hours and weights come from the file ({doc.provenance?.authoredIn ?? 'unknown source'}). They are {doc.provenance?.calibrated ? 'scaled to real site hours' : 'estimates, not real site hours'}.</li>
              <li>The concrete frame is already standing. It is the same both ways and not counted.</li>
              <li>A crew is {ASSUMPTIONS.peoplePerCrew} people. A day is {ASSUMPTIONS.hoursPerDay} hours.</li>
              <li>In a bay, a step starts when the step before it is finished. Drying, weather and inspection waits are left out.</li>
              <li>A truck is {ASSUMPTIONS.truck.length} × {ASSUMPTIONS.truck.width} × {ASSUMPTIONS.truck.height} m and takes {ASSUMPTIONS.truck.kg / 1000} t. Each trade sends its own, floor by floor.</li>
              <li>A pallet holds {ASSUMPTIONS.palletM3} m³ or {num(ASSUMPTIONS.palletKg)} kg. The number of lifts depends on this: with smaller pallets, loose parts need more lifts.</li>
              <li>Factory work is done before day 1. It is counted, but it is not on the clock.</li>
              <li>Safety, tolerance and rework are not in this test. There is no real data for them yet.</li>
            </ul>
          </details>
        </section>
      </div>
    </div>
  )
}
