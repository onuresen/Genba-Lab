import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react'
import Scene from './components/Scene'
import InfoPanel from './components/InfoPanel'
import Sidebar from './components/Sidebar'
import Toolbar from './components/Toolbar'
import ViewCube from './components/ViewCube'
import SequencePlayer from './components/SequencePlayer'
import Celebration from './components/Celebration'
import StartScreen from './components/StartScreen'
import DropOverlay from './components/DropOverlay'
import { useKit } from './components/KitContext'
import { useIfcImport } from './utils/useIfcImport'
import { useKitPlacement } from './utils/useKitPlacement'
import { computeCraneLayout, partBounds } from './utils/craneLayout'
import { estimateFloorArea } from './utils/modelMetrics'
import { windAt } from './utils/windLoad'
import { fireGradeOf, fireRoundResult, spreadFire } from './utils/fireSim'
import { buildStoreyModel, simulateQuake, structureLevels } from './utils/seismic'
import { prefersReducedMotion } from './utils/motion'
import { canRecord, startCanvasRecording } from './utils/videoRecorder'
import { focusBounds, focusContext } from './utils/focus'
import { createScenarioSnapshot } from './utils/scenarioComparison'
import './App.css'

const MetricsPanel = lazy(() => import('./components/MetricsPanel'))
const ShortcutsModal = lazy(() => import('./components/ShortcutsModal'))
const CranePanel = lazy(() => import('./components/CranePanel'))
const EarthquakePanel = lazy(() => import('./components/EarthquakePanel'))
const FloorPlanPanel = lazy(() => import('./components/FloorPlanPanel'))
const FirePanel = lazy(() => import('./components/FirePanel'))
const RainPanel = lazy(() => import('./components/RainPanel'))
const WindPanel = lazy(() => import('./components/WindPanel'))
const ScenarioWorkbench = lazy(() => import('./components/ScenarioWorkbench'))
const KitPlacementPanel = lazy(() => import('./components/KitPlacementPanel'))
const TwoWays = lazy(() => import('./components/TwoWays'))
const ModelReadinessPanel = lazy(() => import('./components/ModelReadinessPanel'))

// Build playback: 1× places the whole model in about 45 s, whatever its size.
const BUILD_SECONDS = 45
function stepMs(maxStep, speed) {
  return Math.min(1200, Math.max(250, (BUILD_SECONDS * 1000) / Math.max(1, maxStep))) / speed
}

export default function App() {
  const { parts, projectSettings, isLoading, undo, redo, canUndo, canRedo } = useKit()
  const ifc = useIfcImport()

  const [exploded, setExploded] = useState(false)
  const [selected, setSelected] = useState(null)
  const [visible, setVisible] = useState({})
  const [selectedVariants, setSelectedVariants] = useState({})
  const [activePreset, setActivePreset] = useState(null)

  // A new model starts fully visible with its imported variants. Edits to the
  // same model (factory order, connections, undo) keep what you hid or switched.
  const modelKey = projectSettings?.source?.modelKey ?? null
  const [viewKey, setViewKey] = useState(null)
  if (parts.length > 0 && modelKey !== viewKey) {
    setViewKey(modelKey)
    setVisible(Object.fromEntries(parts.map(p => [p.id, true])))
    setSelectedVariants(Object.fromEntries(parts.map(p => [p.id, 0])))
    setSelected(null)
    setActivePreset(null)
  }

  // A kit placed inside the model. The file's digest keeps its place when the same IFC is opened again.
  const place = useKitPlacement(parts, visible, projectSettings?.source?.contentDigest ?? modelKey)
  const [showPlaceKit, setShowPlaceKit] = useState(false)

  const [sequenceMode, setSequenceMode] = useState(false)
  const [sequenceStep, setSequenceStep] = useState(0)
  const [seqPlaying, setSeqPlaying] = useState(false)
  const [seqSpeed, setSeqSpeed] = useState(1)

  const [showMetrics, setShowMetrics] = useState(false)
  const [showReadiness, setShowReadiness] = useState(false)
  const [showDimensions, setShowDimensions] = useState(false)
  // Connection lines clutter real models; off by default.
  const [showConnections, setShowConnections] = useState(false)

  const [sectionCutActive, setSectionCutActive] = useState(false)
  const [sectionCutY, setSectionCutY] = useState(3.5)

  const [envSettings, setEnvSettings] = useState({ grass: true, time: 14, clouds: false, stars: false, kenGrid: false, shadows: true, edges: true, focus: true })

  const [factoryMode, setFactoryMode] = useState(false)

  const [cameraCmd, setCameraCmd] = useState(null)

  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('genba-lab-dark') === 'true')
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showCrane, setShowCrane] = useState(false)
  const [showCraneRadius, setShowCraneRadius] = useState(false)
  const [scenarioFocus, setScenarioFocus] = useState('earthquake')
  const [scenarioComparisons, setScenarioComparisons] = useState({})
  const [cinematicMode, setCinematicMode] = useState(false)
  const rendererRef = useRef(null)

  // Result moments: topped out, earthquake verdict, fire out.
  const [celebration, setCelebration] = useState(null)
  const celebrate = useCallback(event => setCelebration({ ...event, ts: Date.now() }), [])
  const clearCelebration = useCallback(() => setCelebration(null), [])

  // ── Gantt / schedule ─────────────────────────────────────
  const [highlightedWeek, setHighlightedWeek] = useState(null)

  // ── Multi-crane ──────────────────────────────────────────
  const [showSecondCrane, setShowSecondCrane] = useState(false)
  const [secondCraneX, setSecondCraneX] = useState(-8)

  // ── Wind arrows ──────────────────────────────────────────
  const [showWindArrows, setShowWindArrows] = useState(false)
  const [windSpeed, setWindSpeed] = useState(34)        // BSL base wind speed V0 (m/s)
  const [windDir, setWindDir] = useState(270)           // blowing from (deg, N = −Z)
  const [windTerrain, setWindTerrain] = useState('suburban')
  const [windResult, setWindResult] = useState(null)    // wind load result (or { busy })

  // ── Water simulation ─────────────────────────────────────
  const [showWaterSim, setShowWaterSim] = useState(false)
  const [rainfall, setRainfall] = useState(50)          // mm/h
  const [waterResult, setWaterResult] = useState(null)  // runoff result (or { busy })

  // ── Group C: Material overlays ───────────────────────────
  const [showThermal, setShowThermal] = useState(false)
  const [showAcoustic, setShowAcoustic] = useState(false)

  // ── Floor plan ───────────────────────────────────────────
  const [showFloorPlan, setShowFloorPlan] = useState(false)

  // ── Mobile panel toggles ─────────────────────────────────
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  // ── Group A: Crane Tools ─────────────────────────────────
  const [liftPlanMode, setLiftPlanMode] = useState(false)
  const [liftStart, setLiftStart] = useState(null)   // {x, z} world coords
  const [liftEnd, setLiftEnd] = useState(null)       // {x, z} world coords
  const [craneCabView, setCraneCabView] = useState(false)

  // ── Group B: Fire & Safety ───────────────────────────────
  const [fireMode, setFireMode] = useState(false)
  const [fireState, setFireState] = useState({})
  const [fireElapsed, setFireElapsed] = useState(0)
  const [fireIntensity, setFireIntensity] = useState(65)
  const [showFireCompartments, setShowFireCompartments] = useState(false)
  const fireBurnStartRef = useRef({})
  const fireStartRef = useRef(0)
  // Latest fire state for the stable click handler and the spread timer.
  const fireStateRef = useRef(fireState)
  useEffect(() => { fireStateRef.current = fireState }, [fireState])

  // ── Earthquake ───────────────────────────────────────────
  const [showEarthquake, setShowEarthquake] = useState(false)
  const [quakePga, setQuakePga] = useState(0.35)         // peak ground acceleration (g)
  const [quakeMotion, setQuakeMotion] = useState('near') // 'near' | 'far'
  const [quakeSystem, setQuakeSystem] = useState('standard')
  const [quakeDir, setQuakeDir] = useState('x')
  const [isShaking, setIsShaking] = useState(false)
  const [hasShaken, setHasShaken] = useState(false)
  const [earthquakeCountdown, setEarthquakeCountdown] = useState(null)

  const sortedParts = useMemo(
    () => [...parts].sort((a, b) => (a.sequence ?? 99) - (b.sequence ?? 99)),
    [parts]
  )
  const currentSequencePart = sequenceMode && sequenceStep > 0 ? sortedParts[sequenceStep - 1] : null
  const currentPartWeight = currentSequencePart
    ? currentSequencePart.variants[selectedVariants[currentSequencePart.id] ?? 0]?.weight_kg ?? 0
    : 0

  useEffect(() => {
    localStorage.setItem('genba-lab-dark', darkMode)
  }, [darkMode])

  useEffect(() => {
    setScenarioComparisons({})
  }, [modelKey])

  // ── Handlers ─────────────────────────────────────────────
  function togglePart(id) {
    setVisible(v => ({ ...v, [id]: !v[id] }))
    setActivePreset(null)
  }

  function setVariant(partId, variantIdx) {
    setSelectedVariants(v => ({ ...v, [partId]: variantIdx }))
    setActivePreset(null)
  }

  function applyPreset(preset) {
    const defaultVariants = Object.fromEntries(parts.map(p => [p.id, 0]))
    const defaultVisible = Object.fromEntries(parts.map(p => [p.id, true]))
    setSelectedVariants({ ...defaultVariants, ...preset.variants })
    setVisible({ ...defaultVisible, ...preset.visible })
    setActivePreset(preset.id)
    setSelected(null)
  }

  // ── Build sequence ───────────────────────────────────────
  const maxStep = parts.length
  const storeyCount = useMemo(() => new Set(parts.map(p => p.fire_compartment).filter(Boolean)).size, [parts])

  const goToStep = useCallback(n => {
    const target = Math.max(0, Math.min(maxStep, n))
    setSequenceStep(target)
    if (target === maxStep && maxStep > 0) {
      setSeqPlaying(false)
      celebrate({
        title: '上棟 · Topped out!',
        subtitle: `${maxStep} parts placed${storeyCount > 1 ? ` · ${storeyCount} storeys` : ''}`,
        tone: 'win',
      })
    }
  }, [maxStep, storeyCount, celebrate])

  // Autoplay: one part per tick; stops at the last part.
  useEffect(() => {
    if (!sequenceMode || !seqPlaying || cinematicMode) return
    const id = setTimeout(() => goToStep(sequenceStep + 1), stepMs(maxStep, seqSpeed))
    return () => clearTimeout(id)
  }, [sequenceMode, seqPlaying, sequenceStep, seqSpeed, maxStep, goToStep, cinematicMode])

  // ── Build video: record the canvas while the build plays ──
  const [recording, setRecording] = useState(false)
  const recorderRef = useRef(null)

  const stopRecording = useCallback(async () => {
    const rec = recorderRef.current
    if (!rec) return
    recorderRef.current = null
    setRecording(false)
    const { fileName } = await rec.stop()
    celebrate({ title: 'Video saved', subtitle: `${fileName} · ready to share`, tone: 'info' })
  }, [celebrate])

  function toggleRecording() {
    if (recording) { stopRecording(); return }
    const canvas = rendererRef.current?.domElement
    if (!canRecord(canvas)) {
      celebrate({ title: 'Recording not supported here', subtitle: 'Try Chrome, Edge or Firefox.', tone: 'warn' })
      return
    }
    recorderRef.current = startCanvasRecording(canvas)
    setRecording(true)
    setSelected(null)
    setSequenceStep(0)
    setSeqPlaying(true)
  }

  // Stop a moment after the last part lands, so the video ends on the full building.
  useEffect(() => {
    if (!recording || sequenceStep < maxStep) return
    const id = setTimeout(stopRecording, 2500)
    return () => clearTimeout(id)
  }, [recording, sequenceStep, maxStep, stopRecording])

  function toggleSequenceMode() {
    setExploded(false)
    setSequenceStep(0)
    if (sequenceMode) {
      if (recording) stopRecording()
      setSequenceMode(false)
      setSeqPlaying(false)
    } else {
      // Entering build mode starts the build right away.
      setSequenceMode(true)
      setSeqPlaying(true)
    }
  }

  function toggleSeqPlay() {
    if (!seqPlaying && sequenceStep >= maxStep) setSequenceStep(0)
    setSeqPlaying(v => !v)
  }

  function stepSequence(delta) {
    setSeqPlaying(false)
    goToStep(sequenceStep + delta)
  }

  function seekSequence(n) {
    setSeqPlaying(false)
    goToStep(n)
  }

  function toggleFactoryMode() {
    if (!factoryMode) {
      setExploded(false)
      setSequenceMode(false)
      setSequenceStep(0)
      setSeqPlaying(false)
      setCinematicMode(false)
      setCraneCabView(false)
      setLiftPlanMode(false)
      setLiftStart(null)
      setLiftEnd(null)
      setSelected(null)
    }
    setFactoryMode(v => !v)
  }

  function toggleSectionCut() {
    // Start at mid-height of the model (the old fixed 3.5 m missed most buildings).
    if (!sectionCutActive) {
      const b = partBounds(parts)
      if (b) setSectionCutY(+((b.min[1] + b.max[1]) / 2).toFixed(2))
    }
    setSectionCutActive(v => !v)
  }

  function handleCameraPreset(preset) {
    setCameraCmd({ type: 'preset', preset, ts: Date.now() })
  }

  // pad > 1 leaves room around a single part; whole-model framing fits tight.
  const handleFramePart = useCallback(({ pos, size, pad = 1 }) => {
    setCameraCmd({ type: 'frame', pos, size, pad, ts: Date.now() })
  }, [])

  // Picking needs the model as built: not pulled apart, not half built.
  function startPicking() {
    setExploded(false)
    if (sequenceMode) toggleSequenceMode()
    place.setPicking(true)
  }

  async function openKit(file) {
    if (await place.open(file)) startPicking()
  }

  if (place.picking && (exploded || sequenceMode)) place.setPicking(false)

  function togglePlaceKit() {
    place.setPicking(false)
    setShowPlaceKit(v => !v)
  }

  function showKit() {
    const { kit, placement } = place
    const wide = Math.hypot(kit.size[0], kit.size[2])
    handleFramePart({ pos: [placement.pos[0], placement.pos[1] + kit.size[1] / 2, placement.pos[2]], size: [wide, kit.size[1], wide], pad: 1.8 })
  }

  // With the wind sim on, the crane reads the sim's speed at jib height.
  const craneJibY = useMemo(() => (parts?.length ? computeCraneLayout(parts).jibY : 0), [parts])
  const craneWind = showWindArrows ? +windAt(craneJibY, windSpeed, windTerrain).toFixed(1) : null

  // Select a part from a simulation panel list (by id).
  const selectPartById = useCallback(id => {
    const p = parts?.find(x => x.id === id)
    if (!p) return
    const variant = p.variants[selectedVariants[p.id] ?? 0] ?? p.variants[0]
    setSelected({ ...p, meta: variant.meta })
  }, [parts, selectedVariants])

  // ── Focus on select ─────────────────────────────────────
  // The selected part and its direct neighbours stay solid; the rest fades.
  // The camera frames them, and returns when the user clears the selection.
  // Off while a simulation, build, tour or Gantt hover owns the view.
  const focusActive = envSettings.focus !== false && !factoryMode && !sequenceMode && !cinematicMode
    && !fireMode && !isShaking && !craneCabView && highlightedWeek == null
  const selectedId = selected?.id ?? null
  const focus = useMemo(
    () => (focusActive ? focusContext(parts, selectedId) : null),
    [focusActive, parts, selectedId]
  )
  const focusFlownRef = useRef(false)
  useEffect(() => {
    if (!focus) { focusFlownRef.current = false; return }
    const box = focusBounds(parts, focus, { visible, exploded })
    if (!box) return
    setCameraCmd({ type: 'focus', ...box, pad: 1.5, fresh: !focusFlownRef.current, ts: Date.now() })
    focusFlownRef.current = true
    // Fly on a new subject only, not on every visibility or explode change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.subject])

  // Clearing by the user (Esc, ground click, close) also returns the camera.
  const clearSelection = useCallback(() => {
    setSelected(null)
    if (focusFlownRef.current) {
      focusFlownRef.current = false
      setCameraCmd({ type: 'restore', ts: Date.now() })
    }
  }, [])

  // IFC models are often far bigger than the default camera view.
  // Frame the whole model once per imported model (also after reload).
  useEffect(() => {
    if (!modelKey || !parts?.length) return
    const b = partBounds(parts)
    handleFramePart({
      pos: b.min.map((v, k) => (v + b.max[k]) / 2),
      size: b.min.map((v, k) => b.max[k] - v),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelKey])

  // The crane stands outside the model: when it is switched on, frame both.
  useEffect(() => {
    if (!showCrane || !parts?.length) return
    const b = partBounds(parts)
    const crane = computeCraneLayout(parts)
    const min = [Math.min(b.min[0], crane.x - 1), 0, Math.min(b.min[2], crane.z - 1)]
    const max = [Math.max(b.max[0], crane.x + crane.ctrLen), crane.apexY, Math.max(b.max[2], crane.z + 1)]
    handleFramePart({
      pos: min.map((v, k) => (v + max[k]) / 2),
      size: min.map((v, k) => max[k] - v),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCrane])

  // ── Earthquake ───────────────────────────────────────────
  // Storey model + response are computed up front; the playback only replays them.
  const quakeModel = useMemo(
    () => (showEarthquake && parts?.length ? buildStoreyModel(parts, selectedVariants, visible) : null),
    [showEarthquake, parts, selectedVariants, visible],
  )
  const quakeResult = useMemo(
    () => (quakeModel ? simulateQuake(quakeModel, { pga: quakePga, system: quakeSystem, type: quakeMotion }) : null),
    [quakeModel, quakePga, quakeSystem, quakeMotion],
  )
  // Damage level per structural part (by storey). Parts show it during and after a shake.
  const quakeLevels = useMemo(
    () => structureLevels(parts ?? [], visible, quakeModel, quakeResult),
    [parts, visible, quakeModel, quakeResult],
  )
  // New inputs: the old verdict no longer applies.
  const quakeInputs = `${quakePga}|${quakeMotion}|${quakeSystem}|${quakeDir}`
  const [shakenInputs, setShakenInputs] = useState(null)
  const quakeDone = hasShaken && shakenInputs === quakeInputs

  function announceQuake(result) {
    const { worst } = result
    const level = worst.level
    const drift = worst.driftRatio > 0 ? `1/${Math.round(1 / worst.driftRatio)}` : '—'
    const shindo = `${quakePga.toFixed(2)} g`
    if (level.key === 'ok') celebrate({ title: `Survived ${shindo}!`, subtitle: `No damage · worst storey drift ${drift}`, tone: 'win' })
    else if (level.key === 'minor') celebrate({ title: `Survived ${shindo}`, subtitle: `Minor cracks on ${worst.name} · drift ${drift}`, tone: 'win' })
    else if (level.key === 'collapse') celebrate({ title: 'Collapse risk', subtitle: `${worst.name} · storey drift ${drift}`, tone: 'fail' })
    else celebrate({ title: 'Standing, but damaged', subtitle: `${level.label} on ${worst.name} · drift ${drift}`, tone: 'warn' })
  }

  function handleShake() {
    if (isShaking || earthquakeCountdown != null || !quakeResult) return
    const result = quakeResult
    const inputs = quakeInputs
    setHasShaken(false)
    setEarthquakeCountdown(3)
    let next = 3
    const countdownId = setInterval(() => {
      next -= 1
      if (next <= 0) {
        clearInterval(countdownId)
        setEarthquakeCountdown(null)
        setIsShaking(true)
        // The full ground motion plays out; reduced motion skips the wait (no sway to watch).
        const duration = prefersReducedMotion() ? 1500 : result.duration * 1000 + 300
        setTimeout(() => {
          setIsShaking(false)
          setHasShaken(true)
          setShakenInputs(inputs)
          announceQuake(result)
        }, duration)
      } else {
        setEarthquakeCountdown(next)
      }
    }, 650)
  }

  // ── Fire ─────────────────────────────────────────────────
  const finishFireRound = useCallback(state => {
    const elapsed = Math.round((Date.now() - fireStartRef.current) / 1000)
    const result = fireRoundResult(state, parts.length, elapsed)
    if (result) celebrate({ title: result.title, subtitle: result.subtitle, tone: result.tone })
  }, [parts.length, celebrate])

  const anyBurning = Object.values(fireState).some(status => status === 'burning')
  useEffect(() => {
    if (!fireMode || !anyBurning || factoryMode) return
    let tick = 0
    const id = setInterval(() => {
      tick += 1
      setFireElapsed(e => e + 1)
      const prev = fireStateRef.current
      const next = spreadFire({
        parts, state: prev, burnStart: fireBurnStartRef.current,
        selectedVariants, intensity: fireIntensity, now: Date.now(), tick,
      })
      if (next !== prev) {
        fireStateRef.current = next
        setFireState(next)
        finishFireRound(next)
      }
    }, 1000)
    return () => clearInterval(id)
  }, [fireMode, anyBurning, parts, selectedVariants, fireIntensity, factoryMode, finishFireRound])

  // New fire round at one part.
  const handleIgnite = useCallback((partId) => {
    const now = Date.now()
    fireBurnStartRef.current = { [partId]: now }
    fireStartRef.current = now
    const next = { [partId]: 'burning' }
    fireStateRef.current = next
    setFireState(next)
    setFireElapsed(0)
  }, [])

  // Click in fire mode: put a burning part out, or set another part on fire.
  const handleFireClick = useCallback((partId) => {
    const state = fireStateRef.current
    const status = state[partId] ?? 'ok'
    if (status === 'burning') {
      const next = { ...state, [partId]: 'out' }
      fireStateRef.current = next
      setFireState(next)
      finishFireRound(next)
      return
    }
    if (!Object.values(state).some(s => s === 'burning')) {
      handleIgnite(partId)
      return
    }
    if (status === 'ok') {
      fireBurnStartRef.current[partId] = Date.now()
      const next = { ...state, [partId]: 'burning' }
      fireStateRef.current = next
      setFireState(next)
    }
  }, [handleIgnite, finishFireRound])

  // A random part among the weakest fire rating, above ground (a burning
  // footing is no test), so every restart is a new scenario.
  function handleIgniteFirst() {
    if (!parts?.length) return
    const rank = { 'non-rated': 0, '1hr': 1, '2hr': 2 }
    const BURIED = new Set(['IfcFooting', 'IfcPile'])
    const pool = parts.filter(p => visible[p.id] !== false && !BURIED.has(p.variants[0]?.ifc_entity))
    const candidates = pool.length ? pool : parts
    const weakest = Math.min(...candidates.map(p => rank[fireGradeOf(p, selectedVariants)] ?? 0))
    const options = candidates.filter(p => (rank[fireGradeOf(p, selectedVariants)] ?? 0) === weakest)
    handleIgnite(options[Math.floor(Math.random() * options.length)].id)
  }

  function handleExtinguish() {
    fireBurnStartRef.current = {}
    fireStateRef.current = {}
    setFireState({})
    setFireElapsed(0)
  }

  function handleToggleFireMode() {
    if (fireMode) { handleExtinguish() }
    if (!fireMode) setScenarioFocus('fire')
    setFireMode(v => !v)
  }

  // ── Lift plan handlers ────────────────────────────────────
  function handleLiftPoint({ x, z }) {
    if (!liftStart) {
      setLiftStart({ x, z })
      setLiftEnd(null)
    } else if (!liftEnd) {
      setLiftEnd({ x, z })
    } else {
      // Reset and start new plan
      setLiftStart({ x, z })
      setLiftEnd(null)
    }
  }

  function handleToggleLiftPlan() {
    setLiftPlanMode(v => !v)
    setLiftStart(null)
    setLiftEnd(null)
  }

  // ── Global keyboard shortcuts ─────────────────────────────
  // The listener is added once and always calls the latest handler, so undo,
  // redo and the mode toggles never read stale state (Ctrl+Z used to do
  // nothing after a factory reorder).
  function onKey(e) {
    if (ifc.ways) return // the comparison has its own keys
    const tag = e.target.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return
    // Space / Enter on a focused button press that button, nothing else.
    if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return }
    if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return }
    if (mod || e.altKey) return
    if (e.key === '?') { setShowShortcuts(s => !s); return }
    if (e.key === 'Escape') {
      if (showShortcuts) setShowShortcuts(false)
      else if (place.picking) place.setPicking(false)
      else if (showFloorPlan) setShowFloorPlan(false)
      else if (showReadiness) setShowReadiness(false)
      else if (selected) clearSelection()
      else if (showMetrics) setShowMetrics(false)
      return
    }
    if (sequenceMode && !cinematicMode) {
      if (e.key === ' ') { e.preventDefault(); toggleSeqPlay(); return }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepSequence(1); return }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepSequence(-1); return }
      if (e.key === 'Home') { seekSequence(0); return }
      if (e.key === 'End') { seekSequence(maxStep); return }
    }
    if (e.repeat) return
    const inModel = !factoryMode
    switch (e.key.toLowerCase()) {
      case 'e': if (inModel && !sequenceMode) setExploded(v => !v); break
      case 'd': if (inModel) setShowDimensions(v => !v); break
      case 'l': if (inModel) setShowConnections(v => !v); break
      case 'm': setShowMetrics(v => !v); break
      case 'x': if (inModel) toggleSectionCut(); break
      case 'f': if (!sequenceMode) toggleFactoryMode(); break
      case 'b': if (inModel) toggleSequenceMode(); break
      case 'c': if (inModel) { setShowCrane(v => !v); setScenarioFocus('crane') } break
      case 'q': if (inModel) { setShowEarthquake(v => !v); setHasShaken(false); setScenarioFocus('earthquake') } break
      case 'w': if (inModel) { setShowWindArrows(v => !v); setScenarioFocus('wind') } break
      case 'r': if (inModel) { setShowWaterSim(v => !v); setScenarioFocus('rain') } break
      case 'i': if (inModel) handleToggleFireMode(); break
      case 't': if (inModel) setShowThermal(v => !v); break
      case 'a': if (inModel) setShowAcoustic(v => !v); break
      case 'k': if (inModel) togglePlaceKit(); break
      case 'p': if (inModel) setShowFloorPlan(v => !v); break
      case '1': handleCameraPreset('front'); break
      case '2': handleCameraPreset('top'); break
      case '3': handleCameraPreset('right'); break
      case '0': handleCameraPreset('home'); break
      case 's':
        if (factoryMode) setFactoryMode(false)
        if (sequenceMode) { setSequenceMode(false); setSequenceStep(0); setSeqPlaying(false) }
        setSelected(null)
        break
      default: break
    }
  }
  const onKeyRef = useRef(onKey)
  useEffect(() => { onKeyRef.current = onKey })
  useEffect(() => {
    const listener = e => onKeyRef.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // ── Share / screenshot ───────────────────────────────────
  const shareMetrics = (() => {
    if (!parts) return { carbon: 0, casbee: 'A', cost: '$0', parts: 0 }
    const activeParts = parts.filter(p => visible[p.id])
    const totalCarbon = activeParts.reduce((s, p) => {
      const v = p.variants[selectedVariants[p.id] ?? 0]
      return s + (v?.carbon_kgco2e ?? 0)
    }, 0)
    const totalCost = activeParts.reduce((s, p) => {
      const v = p.variants[selectedVariants[p.id] ?? 0]
      return s + (v?.unit_cost_usd ?? 0) + (v?.labor_cost_usd ?? 0)
    }, 0)
    const carbonPerM2 = totalCarbon / estimateFloorArea(parts)
    const casbee = carbonPerM2 <= 200 ? 'S' : carbonPerM2 <= 350 ? 'A' : carbonPerM2 <= 500 ? 'B+' : carbonPerM2 <= 700 ? 'B-' : 'C'
    return {
      carbon: Math.round(totalCarbon),
      casbee,
      cost: `$${Math.round(totalCost).toLocaleString()}`,
      parts: activeParts.length,
    }
  })()

  async function handleShare() {
    if (!rendererRef.current) return
    const gl = rendererRef.current
    const src = gl.domElement.toDataURL('image/png')

    const img = new Image()
    img.src = src
    await new Promise(r => { img.onload = r })

    const W = img.width, H = img.height
    const cvs = document.createElement('canvas')
    cvs.width = W; cvs.height = H
    const ctx = cvs.getContext('2d')
    ctx.drawImage(img, 0, 0)

    const pad = Math.round(W * 0.018)
    const bW = Math.round(W * 0.42)
    const bH = Math.round(H * 0.13)
    const bX = pad, bY = H - bH - pad, rr = 10

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(bX + rr, bY); ctx.lineTo(bX + bW - rr, bY)
    ctx.quadraticCurveTo(bX + bW, bY, bX + bW, bY + rr)
    ctx.lineTo(bX + bW, bY + bH - rr)
    ctx.quadraticCurveTo(bX + bW, bY + bH, bX + bW - rr, bY + bH)
    ctx.lineTo(bX + rr, bY + bH)
    ctx.quadraticCurveTo(bX, bY + bH, bX, bY + bH - rr)
    ctx.lineTo(bX, bY + rr)
    ctx.quadraticCurveTo(bX, bY, bX + rr, bY)
    ctx.closePath()
    ctx.fillStyle = 'rgba(20,24,36,0.88)'
    ctx.fill()
    ctx.restore()

    const fs1 = Math.round(bH * 0.28), fs2 = Math.round(bH * 0.22), fs3 = Math.round(bH * 0.18)
    ctx.font = `700 ${fs1}px "Segoe UI",system-ui,sans-serif`
    ctx.fillStyle = '#ffffff'
    ctx.fillText('Genba Lab', bX + pad, bY + bH * 0.34)

    ctx.font = `500 ${fs2}px "Segoe UI",system-ui,sans-serif`
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.fillText(
      `${shareMetrics.carbon} kg CO₂e · CASBEE ${shareMetrics.casbee} · ${shareMetrics.cost} · ${shareMetrics.parts} parts`,
      bX + pad, bY + bH * 0.7
    )

    ctx.font = `400 ${fs3}px "Segoe UI",system-ui,sans-serif`
    ctx.fillStyle = 'rgba(255,255,255,0.45)'
    ctx.fillText('onuresen.github.io/Genba-Lab', bX + pad, bY + bH * 0.92)

    const link = document.createElement('a')
    link.download = 'genba-lab.png'
    link.href = cvs.toDataURL('image/png')
    link.click()

    const caption = `Tested in Genba Lab: a real building model in the browser.

📐 ${shareMetrics.parts} parts
♻️ ${shareMetrics.carbon} kg CO₂e embodied carbon (estimate)
💰 ${shareMetrics.cost} (estimate)

🔗 https://onuresen.github.io/Genba-Lab/`

    try { await navigator.clipboard.writeText(caption) } catch { /* clipboard unavailable */ }
  }

  function captureScenario(scenarioId, slot, snapshot) {
    if (!snapshot) return
    setScenarioComparisons(current => ({
      ...current,
      [scenarioId]: { ...current[scenarioId], [slot]: snapshot },
    }))
  }

  function clearScenarioComparison(scenarioId) {
    setScenarioComparisons(current => {
      const next = { ...current }
      delete next[scenarioId]
      return next
    })
  }

  const activeScenarios = [
    showEarthquake && {
      id: 'earthquake', label: 'Earthquake response', shortLabel: 'Quake',
      question: 'Which storey is most sensitive to this ground motion?',
      stage: quakeDone ? 4 : (isShaking || earthquakeCountdown != null) ? 2 : 1,
      evidence: quakeDone
        ? `${quakeResult.worst.name}: ${quakeResult.worst.level.label.toLowerCase()} at ${quakePga.toFixed(2)} g.`
        : (isShaking || earthquakeCountdown != null) ? 'The selected ground motion is running on the storey model.' : 'Set the motion, direction and structural system, then shake.',
      alternative: quakeSystem === 'standard' ? 'Run the same motion with damping or base isolation.' : 'Return to the standard system with the same motion for a baseline.',
      snapshot: quakeDone ? createScenarioSnapshot({
        scenarioId: 'earthquake', label: 'Earthquake response',
        inputs: { pga: quakePga, motion: quakeMotion, system: quakeSystem, direction: quakeDir },
        metrics: [
          { key: 'drift', label: 'Worst storey drift', value: quakeResult.worst.driftRatio * 100, unit: '%' },
          { key: 'roof', label: 'Top floor movement', value: quakeResult.roofCm, unit: 'cm' },
          { key: 'strength', label: 'Strength used', value: quakeResult.strengthUsed * 100, unit: '%' },
        ],
        affectedIds: Object.entries(quakeLevels ?? {}).filter(([, v]) => v.key !== 'ok').map(([id]) => id),
        caveat: 'Shear-building model; no torsion or soil.',
      }) : null,
    },
    showWindArrows && {
      id: 'wind', label: 'Wind exposure', shortLabel: 'Wind',
      question: 'Where does this wind direction create the strongest pressure or uplift?',
      stage: windResult?.busy ? 2 : windResult ? 4 : 1,
      evidence: windResult?.busy ? 'Wind exposure is being computed on visible model faces.' : windResult
        ? `${Math.round(windResult.baseShearKN).toLocaleString()} kN base shear; ${(windResult.peakPa / 1000).toFixed(2)} kPa peak pressure.`
        : 'Set the base wind, direction and terrain.',
      alternative: 'Keep speed and terrain fixed, then test the opposite wind direction.',
      snapshot: windResult && !windResult.busy ? createScenarioSnapshot({
        scenarioId: 'wind', label: 'Wind exposure',
        inputs: { speed: windSpeed, direction: windDir, terrain: windTerrain },
        metrics: [
          { key: 'shear', label: 'Base shear', value: windResult.baseShearKN, unit: 'kN' },
          { key: 'pressure', label: 'Peak pressure', value: windResult.peakPa / 1000, unit: 'kPa' },
          { key: 'overturning', label: 'Overturning moment', value: windResult.overturnKNm, unit: 'kN·m' },
        ],
        affectedIds: [...windResult.partForces.keys()], caveat: 'Simplified BSL method; no wind tunnel or internal pressure.',
      }) : null,
    },
    showWaterSim && {
      id: 'rain', label: 'Rain and runoff', shortLabel: 'Rain',
      question: 'Where does water collect before it reaches the ground or a drain?',
      stage: waterResult?.busy ? 2 : waterResult ? 4 : 1,
      evidence: waterResult?.busy ? 'Water paths are being traced across visible surfaces.' : waterResult
        ? `${waterResult.pondParts.length} collection areas; ${waterResult.runoffM3h.toFixed(1)} m³/h runoff.`
        : 'Choose a rainfall intensity to trace water across the model.',
      alternative: 'Compare normal rain with a 100 mm/h cloudburst using the same visible model.',
      snapshot: waterResult && !waterResult.busy ? createScenarioSnapshot({
        scenarioId: 'rain', label: 'Rain and runoff', inputs: { rainfall },
        metrics: [
          { key: 'runoff', label: 'Runoff', value: waterResult.runoffM3h, unit: 'm³/h' },
          { key: 'pond', label: 'Ponding share', value: waterResult.share.pond * 100, unit: '%' },
          { key: 'drain', label: 'Drain share', value: waterResult.share.drain * 100, unit: '%' },
        ],
        affectedIds: waterResult.pondParts.map(p => p.partId), caveat: 'Surface tracer; no gutter capacity or soaking-in.',
      }) : null,
    },
    fireMode && {
      id: 'fire', label: 'Fire spread', shortLabel: 'Fire',
      question: 'Which elements and compartments allow this fire to spread?',
      stage: anyBurning ? 2 : Object.keys(fireState).length ? 4 : 1,
      evidence: anyBurning
        ? `${Object.values(fireState).filter(v => v === 'burning').length} burning; ${Object.values(fireState).filter(v => v === 'failed').length} failed.`
        : Object.keys(fireState).length ? 'The active fire is out; inspect failed and protected elements.' : 'Set the intensity, then ignite a test element.',
      alternative: 'Repeat from the same area after inspecting fire ratings and compartment boundaries.',
      snapshot: !anyBurning && Object.keys(fireState).length ? createScenarioSnapshot({
        scenarioId: 'fire', label: 'Fire spread', inputs: { intensity: fireIntensity },
        metrics: [
          { key: 'failed', label: 'Failed elements', value: Object.values(fireState).filter(v => v === 'failed').length, unit: '' },
          { key: 'elapsed', label: 'Elapsed time', value: fireElapsed, unit: 's' },
        ],
        affectedIds: Object.entries(fireState).filter(([, v]) => v !== 'ok').map(([id]) => id), caveat: 'Adjacency spread model; not a fire engineering analysis.',
      }) : null,
    },
    showCrane && {
      id: 'crane', label: 'Crane and lift', shortLabel: 'Crane',
      question: 'Can the current part be lifted safely from the proposed crane position?',
      stage: currentPartWeight > 0 ? 4 : sequenceMode ? 2 : 1,
      evidence: currentPartWeight > 0
        ? `Current lift weighs ${(currentPartWeight / 1000).toFixed(1)} t; inspect reach and utilisation below.`
        : sequenceMode ? 'Advance the build sequence to evaluate a lift.' : 'Start the build sequence or plan a ground-to-installation lift path.',
      alternative: 'Compare a different crane position or installation order with the same part.',
      snapshot: currentSequencePart && currentPartWeight > 0 ? createScenarioSnapshot({
        scenarioId: 'crane', label: 'Crane and lift', inputs: { sequenceStep, partId: currentSequencePart.id },
        metrics: [{ key: 'weight', label: 'Lift weight', value: currentPartWeight / 1000, unit: 't' }],
        affectedIds: [currentSequencePart.id], caveat: 'Capacity remains dependent on the radius shown in the crane panel.',
      }) : null,
    },
  ].filter(Boolean)

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: 'white', background: '#2c3e50' }}>
        Loading…
      </div>
    )
  }

  if (ifc.ways) {
    return (
      <>
        <Suspense fallback={null}><TwoWays key={ifc.ways.doc.id} doc={ifc.ways.doc} pick={ifc.ways.pick} darkMode={darkMode} onClose={ifc.closeWays} /></Suspense>
        <DropOverlay onFile={ifc.importFile} />
      </>
    )
  }

  if (!parts || parts.length === 0) {
    return (
      <>
        <StartScreen ifc={ifc} darkMode={darkMode} />
        <DropOverlay onFile={ifc.importFile} />
      </>
    )
  }

  return (
    <div id="root-container" data-theme={darkMode ? 'dark' : 'light'}>

      <Toolbar
        exploded={exploded}
        onToggleExplode={() => { setExploded(v => !v); setSequenceMode(false) }}
        sectionCutActive={sectionCutActive}
        onToggleSectionCut={toggleSectionCut}
        showDimensions={showDimensions}
        showConnections={showConnections}
        onToggleConnections={() => setShowConnections(v => !v)}
        onToggleDimensions={() => setShowDimensions(v => !v)}
        showMetrics={showMetrics}
        onToggleMetrics={() => setShowMetrics(v => !v)}
        showReadiness={showReadiness}
        onToggleReadiness={() => setShowReadiness(v => !v)}
        factoryMode={factoryMode}
        onToggleFactoryMode={toggleFactoryMode}
        showPlaceKit={showPlaceKit}
        onTogglePlaceKit={togglePlaceKit}
        sequenceMode={sequenceMode}
        onToggleSequence={toggleSequenceMode}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        showCrane={showCrane}
        onToggleCrane={() => { setShowCrane(v => !v); setScenarioFocus('crane') }}
        showEarthquake={showEarthquake}
        onToggleEarthquake={() => { setShowEarthquake(v => !v); setHasShaken(false); setScenarioFocus('earthquake') }}
        showWindArrows={showWindArrows}
        onToggleWindArrows={() => { setShowWindArrows(v => !v); setScenarioFocus('wind') }}
        showWaterSim={showWaterSim}
        onToggleWaterSim={() => { setShowWaterSim(v => !v); setScenarioFocus('rain') }}
        showThermal={showThermal}
        onToggleThermal={() => setShowThermal(v => !v)}
        showAcoustic={showAcoustic}
        onToggleAcoustic={() => setShowAcoustic(v => !v)}
        onShowFloorPlan={() => setShowFloorPlan(true)}
        fireMode={fireMode}
        onToggleFireMode={handleToggleFireMode}
        showFireCompartments={showFireCompartments}
        onToggleFireCompartments={() => setShowFireCompartments(v => !v)}
        mobileSidebarOpen={mobileSidebarOpen}
        onToggleMobileSidebar={() => setMobileSidebarOpen(v => !v)}
        onShare={handleShare}
        shareMetrics={shareMetrics}
        cinematicMode={cinematicMode}
        onToggleCinematic={() => setCinematicMode(v => !v)}
      />

      <Sidebar
        visible={visible}
        onToggle={togglePart}
        selected={selected}
        onSelect={setSelected}
        onFramePart={handleFramePart}
        isOpen={mobileSidebarOpen}
        onClose={() => setMobileSidebarOpen(false)}
        selectedVariants={selectedVariants}
        activePreset={activePreset}
        onApplyPreset={applyPreset}
        factoryMode={factoryMode}
        ifc={ifc}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode(v => !v)}
        onToggleShortcuts={() => setShowShortcuts(v => !v)}
      />

      <Scene
        isExploded={sequenceMode ? false : exploded}
        visible={visible}
        onSelect={setSelected}
        onClearSelect={clearSelection}
        selectedVariants={selectedVariants}
        sequenceMode={sequenceMode}
        sequenceStep={sequenceStep}
        showDimensions={showDimensions}
        showConnections={showConnections}
        sectionCutActive={sectionCutActive}
        sectionCutY={sectionCutY}
        factoryMode={factoryMode}
        envSettings={envSettings}
        cameraCmd={cameraCmd}
        onFramePart={handleFramePart}
        showCrane={showCrane}
        showCraneRadius={showCraneRadius}
        currentPartWeight={currentPartWeight}
        isShaking={isShaking}
        quakePga={quakePga}
        quakeModel={quakeModel}
        quakeResult={quakeResult}
        quakeDir={quakeDir}
        quakeLevels={quakeLevels}
        hasShaken={quakeDone}
        highlightedWeek={highlightedWeek}
        showSecondCrane={showSecondCrane}
        secondCraneX={secondCraneX}
        showWindArrows={showWindArrows}
        windSpeed={windSpeed}
        windDir={windDir}
        windTerrain={windTerrain}
        onWindResult={setWindResult}
        showWaterSim={showWaterSim}
        rainfall={rainfall}
        onWaterResult={setWaterResult}
        showThermal={showThermal}
        showAcoustic={showAcoustic}
        liftPlanMode={liftPlanMode}
        liftStart={liftStart}
        liftEnd={liftEnd}
        onLiftPoint={handleLiftPoint}
        craneCabView={craneCabView}
        fireMode={fireMode}
        fireState={fireState}
        fireIntensity={fireIntensity}
        onFireClick={handleFireClick}
        showFireCompartments={showFireCompartments}
        selectedId={selectedId}
        focus={focus}
        darkMode={darkMode}
        recording={recording}
        place={place}
        onRendererReady={gl => { rendererRef.current = gl }}
        cinematicMode={cinematicMode}
        onCinematicEnd={() => setCinematicMode(false)}
        onSetExploded={setExploded}
        onSetSequenceMode={setSequenceMode}
        onSetSequenceStep={setSequenceStep}
        onSetShowMetrics={setShowMetrics}
        maxStep={maxStep}
      />

      <InfoPanel
        selected={selected}
        onClearSelected={clearSelection}
        onFramePart={handleFramePart}
        selectedVariants={selectedVariants}
        onVariantChange={setVariant}
        sectionCutActive={sectionCutActive}
        sectionCutY={sectionCutY}
        onSectionCutY={setSectionCutY}
        envSettings={envSettings}
        setEnvSettings={setEnvSettings}
        showAcoustic={showAcoustic}
      />

      {sequenceMode && !cinematicMode && (
        <SequencePlayer
          parts={sortedParts}
          step={sequenceStep}
          maxStep={maxStep}
          playing={seqPlaying}
          speed={seqSpeed}
          onTogglePlay={toggleSeqPlay}
          onStep={stepSequence}
          onSeek={seekSequence}
          onSpeed={setSeqSpeed}
          onExit={toggleSequenceMode}
          recording={recording}
          onToggleRecord={toggleRecording}
        />
      )}

      <Suspense fallback={null}>{showMetrics && (
        <MetricsPanel
          selectedVariants={selectedVariants}
          visible={visible}
          onClose={() => setShowMetrics(false)}
          onVariantChange={setVariant}
          highlightedWeek={highlightedWeek}
          onHighlightWeek={w => setHighlightedWeek(w)}
        />
      )}</Suspense>

      <Suspense fallback={null}>{showReadiness && (
        <ModelReadinessPanel onClose={() => setShowReadiness(false)} />
      )}</Suspense>

      <Suspense fallback={null}>{showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}</Suspense>

      {/* Simulation panels stack bottom-right. */}
      <Suspense fallback={null}><div className="sim-dock">
        {activeScenarios.length > 0 && (
          <ScenarioWorkbench scenarios={activeScenarios} activeId={scenarioFocus} onSelect={setScenarioFocus}
            records={scenarioComparisons} onCapture={captureScenario} onClear={clearScenarioComparison} />
        )}
        {showPlaceKit && !factoryMode && (
          <KitPlacementPanel place={place} onOpen={openKit} onPickStart={startPicking} onShowKit={showKit} onSelectPart={selectPartById} onClose={togglePlaceKit} />
        )}
        {showCrane && (
          <CranePanel
            sequenceMode={sequenceMode}
            sequenceStep={sequenceStep}
            currentPartWeight={currentPartWeight}
            showRadius={showCraneRadius}
            onToggleRadius={() => setShowCraneRadius(v => !v)}
            windOverride={craneWind}
            showSecondCrane={showSecondCrane}
            onToggleSecondCrane={() => setShowSecondCrane(v => !v)}
            secondCraneX={secondCraneX}
            onSecondCraneX={setSecondCraneX}
            liftPlanMode={liftPlanMode}
            liftStart={liftStart}
            liftEnd={liftEnd}
            onToggleLiftPlan={handleToggleLiftPlan}
            craneCabView={craneCabView}
            onToggleCabView={() => setCraneCabView(v => !v)}
          />
        )}

        {showWaterSim && (
          <RainPanel
            rainfall={rainfall}
            onRainfall={setRainfall}
            result={waterResult}
            onSelectPart={selectPartById}
          />
        )}

        {fireMode && (
          <FirePanel
            fireState={fireState}
            fireElapsed={fireElapsed}
            fireIntensity={fireIntensity}
            onFireIntensity={setFireIntensity}
            onIgniteFirst={handleIgniteFirst}
            onExtinguish={handleExtinguish}
            selectedVariants={selectedVariants}
          />
        )}

        {showEarthquake && (
          <EarthquakePanel
            pga={quakePga}
            onPga={setQuakePga}
            motion={quakeMotion}
            onMotion={setQuakeMotion}
            system={quakeSystem}
            onSystem={setQuakeSystem}
            dir={quakeDir}
            onDir={setQuakeDir}
            model={quakeModel}
            result={quakeResult}
            isShaking={isShaking}
            countdown={earthquakeCountdown}
            onShake={handleShake}
            hasShaken={quakeDone}
          />
        )}

        {showWindArrows && (
          <WindPanel
            windSpeed={windSpeed}
            onWindSpeed={setWindSpeed}
            windDir={windDir}
            onWindDir={setWindDir}
            terrain={windTerrain}
            onTerrain={setWindTerrain}
            result={windResult}
            parts={parts}
            selectedVariants={selectedVariants}
            onSelectPart={selectPartById}
          />
        )}
      </div></Suspense>

      <Suspense fallback={null}>{showFloorPlan && (
        <FloorPlanPanel
          visible={visible}
          showKenGrid={envSettings.kenGrid}
          onClose={() => setShowFloorPlan(false)}
        />
      )}</Suspense>

      <ViewCube onPreset={handleCameraPreset} darkMode={darkMode} />

      {celebration && <Celebration event={celebration} onDone={clearCelebration} />}
      <DropOverlay onFile={ifc.importFile} />
    </div>
  )
}
