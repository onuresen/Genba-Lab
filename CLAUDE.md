# Genba Lab

> Real building models, real what-ifs. A BIM simulation playground in the browser.
> Load an IFC file; every element becomes a part that all simulations read.
> Grew out of the project formerly named Kit-of-Parts, now [Assembly Lab](https://github.com/onuresen/Assembly-Lab) (commit `7ed9eab`). Block-kit features were removed; see Key decisions.

## Work on `main`

- Commit and push straight to `main`. No session branches, no pull requests.
- This also holds for cloud sessions and worktrees that start on another branch. Push them with `git push origin HEAD:main`.
- Before each push, run `git pull --rebase origin main`. If it conflicts, keep both sides' work. Never force-push.
- Use a branch only when Onur asks for one. If a change looks risky, say so before you start.
- A push to `main` updates the live site. Run `npm test` and `npm run build` first.

## Keeping This File Up to Date

After every session that adds, removes, or significantly changes a feature, update this file:
the Component Map, the App state table, the Backlog, and any implementation notes.
A future session should not need to re-read the codebase to understand the project.

---

## gstack

Use the `/browse` skill from gstack for all web browsing. Never use `mcp__claude-in-chrome__*` tools.

---

## Project Overview

**Dev server:** `npm run dev` (Vite, localhost:5173)
**Build:** `npm run build` → `dist/`
**Tests:** `npm test` (all) · `npm run test:ifc` (web-ifc headless) · `npm run test:crane` · `npm run test:render-gate`
**Deploy:** GitHub Pages via `.github/workflows/deploy.yml` on push to `main` (runs `npm test`, then build). `vite.config.js` base is `./`, so the build works at any path.
**Live:** https://onuresen.github.io/Genba-Lab/

Focus: architects and engineers, with Japanese context (耐震等級, fire ratings, Ken grid, CASBEE).

## Tech Stack

| Layer | Library | Version |
|---|---|---|
| UI | React | 19.2 |
| 3D | Three.js + @react-three/fiber | 0.183 / 9.6 |
| 3D helpers | @react-three/drei | 10.7 |
| Animation | GSAP | 3.15 |
| Icons | lucide-react | 1.8 |
| IFC | OpenBIM Core + web-ifc (WASM, Web Worker) | 0.1.1 / 0.0.78 |
| Raycasting | three-mesh-bvh | 0.9 |
| Build | Vite | 8 |

No Tailwind. Styles live in `src/App.css` plus inline styles. Dark mode via `[data-theme="dark"]` on `#root-container`.

---

## Architecture

### Group 0 product spine

- `src/contracts/productSystem.js` is the versioned interchange envelope shared with Assembly Lab and Assembly Intelligence. Keep the three copies byte-identical; `tests/sharedCode.test.mjs` pins its hash (see Shared code). Genba Lab reads the contract through `productFile.js` (see Product files).
- Role in the stack: Test — what happens to a real building. The start screen says "Test real buildings".
- Genba Lab remains the real-model testing environment; it does not absorb the Assembly Lab authoring runtime.
- The toolbar is workspace-led: Explore, Factory to Site, Test, and Review. Existing shortcuts continue to work across workspaces.
- Secondary panels are loaded on first use with React lazy boundaries. See `docs/GROUP-0-FOUNDATION.md` for the performance budgets and loading policy.

### Group 1 scenario workbench

- `ScenarioWorkbench.jsx` gives earthquake, wind, rain, fire, and crane tests one investigation structure: question, inputs, run, evidence, and alternative.
- Progress and evidence are projections of the existing simulation state; the workbench never creates a second result model or treats an input change as a verified redesign.
- Multiple active simulations expose compact tabs. Toolbar buttons and keyboard shortcuts focus the matching investigation.
- The workbench is lazy-loaded, collapsible, responsive, and adds no render loop or persisted data. See `docs/GROUP-1-SCENARIO-WORKBENCH.md`.

### Group 2 model readiness

- `modelReadiness.js` measures evidence coverage from the projected IFC parts: geometry, identity, storeys, materials, quantities, structure, fire ratings, and external classification.
- `ModelReadinessPanel.jsx` maps that evidence to earthquake, wind, rain, fire, and crane readiness without turning it into a generic quality score.
- The Review workspace opens the lazy panel. It reports declared/inferred boundaries plus source schema, OpenBIM Core version, and digest when available.
- Readiness is an explanation of Genba's inputs, not IFC certification or engineering approval. See `docs/GROUP-2-MODEL-READINESS.md`.

### Group 3 scenario comparison

- The Scenario Workbench captures completed runs as Baseline and Alternative snapshots of the same scenario type.
- `scenarioComparison.js` compares numeric metrics and element IDs, returning newly affected, relieved, and unchanged elements.
- Snapshots keep inputs, metrics, affected IDs, capture time, and the existing caveat. They are session-only and reset on model change.
- Delta direction is not labelled good or bad: interpretation depends on the metric. See `docs/GROUP-3-SCENARIO-COMPARISON.md`.

### Product files and two ways to build

- `productFile.js` opens a `.json` in the shared contract. Two or more scenarios of kind `site-scenario-v1`: the file opens in `TwoWays.jsx`. Anything else: its parts become an ordinary model (a cylinder becomes the box around it; the variant chosen in the design comes first).
- `receiveProduct.js`: a tool that opens Genba Lab in a new tab can hand its product over by message, without a file. Genba Lab posts `genba-lab:ready` to its opener; the opener answers with `{ type: 'product-system', text, pick }`. Only the opener is heard, once, and the text goes through `productFile.js` like any file. `pick` is the pair of ways to show first.
- `waysToBuild.js` repeats the file's bay over floors × bays and works out crews, lifts and truck loads. Hours and weights come from the file. Every assumption of ours is in `ASSUMPTIONS` and is listed on screen.
- A crew moves bay to bay, floor by floor. In a bay, a step starts when the step before it is finished.
- `planUnits` cuts a kit into the number of units the file counts. A kit is called too big for a truck only when no cut we tried fits in that number.
- `waysScene.js` is plain three.js: one canvas, two viewports, one camera, one clock. Every piece is an instanced box whose arrival time is an attribute, so moving the clock only changes a uniform. Pieces fly only while the clock runs; paused, the picture shows what is in place.
- The file stays in the browser and is not saved. The repo holds no such file: tests use a made-up bay.

### A kit placed inside the model

- `useKitPlacement.js` holds one placed kit: `{ kit, placement: { pos, rot } }`. Position is the middle of the kit's footprint at its lowest point. Metres, y up, turn in degrees about y.
- It is a guest. `parts[]` does not change, so simulations, metrics and the build sequence do not include the kit. The panel says so.
- `kitPlacement.js` (pure, tested): read the file, levels (top of the lowest slab per storey), the placement matrix, possible overlaps, save and restore.
- Overlaps: kit parts are boxes shrunk 5 mm a side; model parts use their mesh (three-mesh-bvh), or the box around them when no mesh is loaded. Visible parts only. Wording stays "possible overlaps to check", never pass or fail.
- `insideMesh` counts faces with a sign, not odd/even: one IFC part can hold several touching solids.
- Saved in localStorage `genba-lab-placed-kit` with the IFC digest. One kit, the last one placed. Opening the same IFC again brings it back.
- Contract gaps in Product System v1, worked around here: no unit field and no up-axis field (metres and y up are assumed; over 100 m shows a warning), and no anchor point or host level.
- Opening a `.json` anywhere else (start screen, sidebar, drop, message from another tool) still replaces the model.

### Data model: the "kit"
Every simulation reads one array of **parts**. IFC import builds it (`ifcToKit.js`).

```json
{
  "id": "Basic Wall:150 Concrete:677469",
  "shape": "ifc",
  "ifcGeometry": "ifc-abc123:42",
  "pos": [x, y, z], "exp": [x, y, z], "size": [w, h, d],
  "sequence": 12,
  "structural_role": "primary",
  "factory_work": true,
  "fire_compartment": "Level 1",
  "is_external": true,
  "connections": [{ "to": "Column 232", "type": "bolted" }],
  "variants": [
    { "label": "Concrete, Cast-in-Place gray", "material_class": "Concrete",
      "color": "#c0c0c0", "meta": "From IFC: … Estimated: …",
      "weight_kg": 3048, "unit_cost_usd": 508, "labor_cost_usd": 152, "carbon_kgco2e": 457,
      "lead_time_days": 21, "assembly_time_min": 25,
      "seismic_grade": 2, "fire_resistance_grade": "1hr",
      "thermal_conductivity_wpmk": 1.7, "stc_rating": 48,
      "ifc_entity": "IfcWall", "ifc_property_set": { "GlobalId": "…", "Material": "…" },
      "ifc_psets": { "Pset_WallCommon": { "LoadBearing": true } } },
    { "label": "Timber (what-if)", "what_if": true, "…": "…" }
  ]
}
```

- `variants[0]` is the model as imported. Structural parts also get what-if variants (other materials).
- `selectedVariants[partId]` (App state) picks the active variant everywhere.
- Meshes are not in the kit. `ifcGeometry` is a key into IndexedDB (`ifcGeometryStore.js`).

### State (3 layers)

**1. `KitContext.jsx`** — persistent
- `parts[]` (undo/redo, 30 steps), `presets[]`, `projectSettings` (`currency`, `source.modelKey`, …)
- Starts empty. Restores the last IFC model from localStorage `genba-lab-model` (only if `projectSettings.source.type === 'ifc'`).
- Exposes `loadKitData`, `updatePartSequences`, `addConnection`, `removeConnection`, `savePreset`, `removePreset`, `undo`, `redo`, `canUndo`, `canRedo`, `formatCurrency`.

**2. `App.jsx`** — session state

| State | Purpose |
|---|---|
| `exploded`, `selected`, `visible`, `selectedVariants`, `activePreset` | View + selection |
| `sequenceMode`, `sequenceStep` | Assembly sequence |
| `showMetrics`, `showDimensions`, `showConnections` (default off) | Overlays |
| `sectionCutActive`, `sectionCutY` | Section cut |
| `envSettings` `{ grass, time, clouds, stars, kenGrid, shadows, edges, focus }` | Environment (`focus`: focus on selection, default on) |
| `factoryMode` | Prefab factory planner |
| `cameraCmd` `{ type: 'preset'\|'frame'\|'focus'\|'restore', …, ts }` | Camera commands (change `ts` to re-fire) |
| `focus` (derived) `{ subject, context:Set }` | Focus on selection; `null` while fire, quake, build, factory, tour, cab view or Gantt hover is on |
| `darkMode` (localStorage `genba-lab-dark`), `showShortcuts`, `mobileSidebarOpen` | UI |
| `showCrane`, `showCraneRadius`, `showSecondCrane`, `secondCraneX`, `liftPlanMode`, `liftStart`, `liftEnd`, `craneCabView` | Crane |
| `showWindArrows` (wind sim on), `windSpeed` (BSL V0, m/s), `windDir` (from, deg), `windTerrain`, `windResult` | Wind |
| `showWaterSim`, `rainfall` (mm/h), `waterResult` | Rain & water flow |
| `showThermal`, `showAcoustic` | Material overlays |
| `fireMode`, `fireState`, `fireElapsed`, `fireIntensity`, `showFireCompartments` | Fire |
| `showEarthquake`, `quakePga` (g), `quakeMotion` (`near`\|`far`), `quakeSystem` (`standard`\|`damped`\|`isolated`), `quakeDir` (`x`\|`z`), `isShaking`, `hasShaken`, `earthquakeCountdown` | Earthquake. Derived (useMemo): `quakeModel`, `quakeResult`, `quakeLevels` (structural part → storey damage level). A result shows only while its inputs are unchanged (`quakeDone`). |
| `highlightedWeek` | Gantt hover |
| `cinematicMode`, `rendererRef` | Demo tour, screenshots |
| `showFloorPlan` | Floor plan modal |
| `scenarioFocus` | Which active physical investigation the shared workbench explains |
| `showReadiness` | Model Readiness panel open |
| `showPlaceKit`, `place` (`useKitPlacement`) | Place a kit panel; the placed kit, picking, levels, overlaps |
| `scenarioComparisons` | Session-only Baseline/Alternative captures keyed by scenario type |

**3. Component-level** — hover, refs, panel tabs.

### Scale: everything follows the model
Real models are 20–100 m, not the 5 m Assembly Lab sample kit. Never hard-code world sizes.
- `utils/modelMetrics.js`: `modelFrame(parts)` (centre, size, radius), `cameraViews(frame)` (presets + home), `estimateFloorArea(parts)` (Σ storey footprints).
- `utils/craneLayout.js`: crane position, jib, height, capacity from the model.
- `utils/factoryLayout.js`: bay grid sized to the part count.
- Scene passes `frame` to the camera, demo tour, earthquake ground effects, Ken grid and ground shadow.

### Visual state and motion
- `Part.jsx` never picks colours itself. `resolvePartVisual` decides, strongest first: fire > earthquake (flash while shaking, collapse red, then the storey's damage colour) > selection > Gantt week > acoustic tint > hover > model colour. A selected or focused part is never dimmed. See-through parts don't write depth.
- Focus on selection: the part and its direct neighbours stay solid, the rest fades to 12 %. The camera keeps its viewing direction and frames them. Clearing by the user (Esc, ground click, panel close) flies back to the earlier view, unless the camera moved since the flight landed. Other code that clears the selection (mode changes, model load) does not move the camera.
- Any drag, zoom or click on the canvas stops a running camera flight (`OrbitControls onStart`). A drag that ends on the ground does not clear the selection.
- `prefers-reduced-motion: reduce`: camera flights, explode and build moves become cuts; no storey sway (the shake waits 1.5 s instead of the full motion), camera rumble or click pulse; the demo tour cuts between views and keeps its timing. Results and colours are the same.

### Camera
- `setCameraCmd({ type: 'preset', preset: 'front', ts: Date.now() })`. Presets: `front`, `back`, `top`, `bottom`, `right`, `left`, `home`.
- Views come from `cameraViews(frame)`; distance = max(14 m, radius × 2.6).
- Commands run last, use `overwrite: true`, and re-run when drei swaps the camera on mount.
- App frames the model once per `projectSettings.source.modelKey`, and frames model + crane when the crane turns on.

---

## IFC Import

- `IfcLoadButton` → `importIfcFile` → OpenBIM Core in the worker → `openBimProjection` → `ifcToKit` → `KitContext.loadKitData`.
- OpenBIM Core 0.1.1 is consumed as the exact committed package artifact in `vendor/`, built from Vibe_Coding source commit `d8a490fd`; `package-lock.json` pins its integrity and keeps the existing `npm ci` deployment reproducible.
- The core owns lossless entities, source identity, complete facts, native relationships and geometry packets. Genba's projection deliberately retains its existing display/simulation choices: class skipping, one merged mesh per element, grouping over 120 elements, estimates and touching-box connections.
- The exact IFC digest and OpenBIM Core version are retained in `projectSettings.source`; no file content is uploaded.
- One part per element. Over 120 elements: one part per storey + IFC class (`MAX_INDIVIDUAL_PARTS`).
- Sequence: storey → build order (footing, slab, column, beam, wall, …) → height. `fire_compartment` = storey.
- Connections: touching bounding boxes (2 cm), max 6 per part.
- From IFC when present: material, FireRating, LoadBearing, IsExternal, AcousticRating, NetVolume/NetWeight, SeismicGrade.
- Estimated: cost, carbon, weight/volume fallback (mesh volume × density), seismic grade (structural → 2, other → 1).
- Each variant's `meta` lists "From IFC" vs "Estimated".
- What-if variants (`ifcProperties.whatIfVariants`): structural classes get the other two of Concrete / Steel / Timber. Volume × equivalence factor (steel 0.06, timber 1.4 vs concrete). Indicative.

## Component Map

### 3D
| File | Role |
|---|---|
| `Scene.jsx` | Canvas host, camera controller, ground, all overlays. On-demand render loop (see Performance). |
| `Part.jsx` | One part: IFC mesh (box fallback), explode/sequence tweens, earthquake sway shader (mesh + outline), damage lean, hover, clipping. Looks come from `resolvePartVisual`. |
| `Connection.jsx` | Lines between connected parts (toggle `showConnections`). |
| `Crane.jsx` | Tower crane from `craneLayout`; slews to parts in sequence mode; lift-plan sweep. |
| `CinematicMode.jsx` | Scripted demo tour, scaled by `frame`. |
| `FactoryGrid.jsx` | Prefab bay planner: real meshes, transport-size/weight/lead-time warnings, drag to resequence. |
| `DimensionLines.jsx` | Model width/height/depth. |
| `WindLoad.jsx` | Wind on real surfaces: pressure heat map (blue in / red out), pressure arrows, streamlines around the model, peak labels. |
| `WaterFlow.jsx` | Rain runoff on real surfaces: flow lines, moving droplets, ponds, drip zones, rain streaks. Recomputes on visibility / rainfall change. |
| `FireEffects.jsx`, `FireCompartments.jsx` | Fire visuals; compartment boxes by storey vs BSL 500 m². |
| `EarthquakeEffects.jsx` | Camera rumble, ground rings/faults (scaled), damage markers on structure in damaged storeys. |
| `QuakePlayback.jsx` | Replays the computed response: writes floor displacements (× sway scale) into the shader uniforms each frame. Off under reduced motion. |
| `ThermalOverlay.jsx` | Thermal bridge nodes at connections. |
| `ViewCube.jsx` | Navigation cube. |
| `PlacedKit.jsx` | The placed kit (one instanced mesh, overlapping pieces in orange) and `PointPicker` (next click gives a point). |
| `RenderDiagnostics.jsx` | `?perf` render-loop diagnostics. |

### Panels
| File | Role |
|---|---|
| `Toolbar.jsx` | All toggles. |
| `ScenarioWorkbench.jsx` | Shared question → inputs → run → evidence → alternative journey for physical investigations. |
| `TwoWays.jsx`, `TwoWays.css` | Full-screen comparison of two ways to build the same building: 3D side by side, clock, people per day, results table, assumptions. Lazy. |
| `ModelReadinessPanel.jsx` | IFC evidence coverage and investigation-readiness explanation. |
| `KitPlacementPanel.jsx` | Open, pick a point, level, move, turn, remove; possible overlaps. Lazy. |
| `Sidebar.jsx` | Presets, layers, factory summary, `IfcLoadButton`. |
| `IfcLoadButton.jsx` | Open a file (`.ifc` or `.json`) + progress. Also on the empty start screen. |
| `InfoPanel.jsx` | Selected part: IFC data, variants (incl. what-if), stats, connections, environment. |
| `MetricsPanel.jsx` | Tabs: cost, carbon (per m² of estimated floor area, RIBA, CASBEE), BOM (CSV export), prefab, structural, supply, AI, schedule. BSL/JIS UI hides when the model has no such data. |
| `AIOptimiserPanel.jsx` | Lowest-carbon variant per part that keeps the seismic grade. |
| `SupplyRiskPanel.jsx` | Lead-time risk, shortage simulation. |
| `GanttPanel.jsx` | Schedule by week; highlights parts in 3D. |
| `CranePanel.jsx` | Crane specs, live lift load, wind (gusty demo, or the wind sim's speed at jib height), lift path planner, cab view, second crane. |
| `EarthquakePanel.jsx` | PGA + 震度 presets, near / far motion, X / Z, 耐震 / 制振 / 免震; building (storeys, mass, period, 耐震等級); verdict, drift, top movement, floor shaking, strength used, isolator movement, traces, storey table. |
| `FirePanel.jsx` | Simulation controls + verdicts. |
| `WindPanel.jsx` | V0 + presets (to super typhoon 46), direction (8), terrain; top speed, push (base shear), peak pressure/suction, overturning, force by height, parts lifted more than their weight. |
| `RainPanel.jsx` | Rainfall (mm/h, presets up to ゲリラ豪雨 100), catchment, runoff, pond/ground/drain shares, where water collects. |
| `FloorPlanPanel.jsx` | 2D plan, SVG export. |
| `ShortcutsModal.jsx`, `ShareButton.jsx` | Shortcuts (E D L M X F S 0-3 ?), screenshot share. |

### Utils
| File | Role |
|---|---|
| `openBimProjection.js` | Lossless OpenBIM Core result → Genba element records; owns class filtering, flat psets and per-element mesh merging. |
| `ifcProperties.js` | Material table, rating parsers, `combineFacts`, `estimateSeismicGrade`, `whatIfVariants`. |
| `ifcToKit.js` | Elements → kit. |
| `ifcImport.js`, `../workers/ifcWorker.js` | Browser import pipeline. |
| `productFile.js` | Reads a Product System file: two ways to build, or a plain kit as a model. Pure, tested. |
| `kitPlacement.js`, `useKitPlacement.js` | Place a kit inside the model (see above). Maths pure and tested; the hook holds state and saving. |
| `receiveProduct.js` | Takes a product from the tab that opened this one. Pure, tested. |
| `waysToBuild.js` | Crews, lifts, truck loads and kit units for two ways to build. Pure, tested. |
| `waysScene.js` | The 3D side of the comparison (see Product files). |
| `ifcGeometryStore.js` | Mesh store (memory + IndexedDB `genba-lab-meshes`), `useIfcGeometry`, `getCachedGeometry` (non-hook read for simulations). |
| `worldMesh.js` | `partWorldEntries`: world-space triangles of visible parts (assembled positions) for raycast simulations. |
| `windLoad.js` | Wind engine: BSL `heightFactor`, `gustFactor`, `velocityPressure`, `windVector`, `computeWindLoad`, `windStreamlines`. Pure, tested. |
| `waterFlow.js` | Runoff engine (three-mesh-bvh): `buildCollisionMesh`, `traceDrop`, `simulateRunoff`, `isDrainPart`. Pure, tested. |
| `modelMetrics.js`, `craneLayout.js`, `factoryLayout.js` | Model-scale helpers (see Scale). |
| `materialMetrics.js` | Default thermal / supply-risk / STC values and colours. |
| `renderActivity.js` | Which effects need a continuous render loop. |
| `seismic.js` | Earthquake engine: `buildStoreyModel`, `groundMotion`, `simulateQuake`, `driftLevel`, `jmaIntensity`, `swayScale`, `storeyIndexOf`; `seismicParts` (structure only), `structureLevels`. Pure, tested. |
| `quakeDeform.js` | Shared sway uniforms + `quakeCompile` (onBeforeCompile) for part and outline materials. |
| `partVisual.js` | `resolvePartVisual`: the one place that decides a part's tint, opacity and outline (see Visual state). |
| `focus.js` | `focusContext` (part + direct neighbours, both directions), `focusRole`, `focusBounds`. |
| `motion.js` | `prefersReducedMotion`, `motionDuration` (0 = a cut when motion is reduced). |

---

## 2026-10-20 improvement pass (summary)

- **New files:** `StartScreen.jsx` (sample + open + drop), `DropOverlay.jsx`, `SequencePlayer.jsx` (build player + video), `Celebration.jsx` (result moments), `utils/useIfcImport.js`, `utils/edges.js` (cached GL-line outlines), `utils/shadowSync.js`, `utils/sun.js`, `utils/fireSim.js`, `utils/seismic.js`, `utils/videoRecorder.js`, `utils/connectionTypes.js`, `scripts/make-sample-ifc.mjs` → `public/samples/genba-sample-office.ifc` (`npm run sample:ifc`).
- **New App state:** `seqPlaying`, `seqSpeed`, `recording`, `celebration`; `envSettings.shadows`, `envSettings.edges`. Fire status adds `'out'` (put out by a click).
- **Keys:** B build, Space/←/→ in build, C crane, Q quake, W wind, R rain & water flow, I fire, T thermal, A acoustics, P plan (plus the old ones).
- **Render:** no drei `<Edges>` (fat lines) on parts; no HDR download (in-scene Lightformers); sun shadows re-render only when something moves (`markShadowsDirty`). `recording` is a continuous-render reason.

## Wind

- BSL method, simplified (告示1454): Er(z) = 1.7 (max(z, Zb)/ZG)^α, q = 0.6 Er² Gf V0². Terrain II/III/IV = open/suburban/city.
- Cp: windward +0.8 (q at its height), leeward −0.4, side −0.7, flat roof −1.0, steep windward roof +0.3, sheltered −0.3 (q at the top).
- Per triangle of the merged mesh. Skipped: undersides, faces touching or inside another part (ray parity per part), roofs with something above.
- Windward faces with something upwind are sheltered.
- Outputs: base shear, overturning, peak pressure/suction, force by height (10 bands), force per part (uplift vs weight).
- Streamlines: march downwind; when blocked, step up or sideways; drift back once clear. Reduced motion: beads hold still.
- North = −Z of the model. Indicative: no wind tunnel, no internal pressure.
- Sim panels (crane, rain, fire, earthquake, wind) live in `.sim-dock` (bottom-right stack).

## Earthquake

- Shear building. Storeys = IFC storeys (`fire_compartment`), merged under 2 m, max 23. Part weight lumped at the two levels around its centre.
- Period T = H (0.02 + 0.01 α), α = steel/timber share of structural weight (BSL). Storey stiffness shaped for uniform drift, scaled to T. 耐震等級 2/3 = 1.25×/1.5× stiffer and stronger.
- Systems: 耐震 ζ 5 % (−3 % × α), 制振 ζ 15 %, 免震 isolation layer T 3.5 s, ζ 20 %, 60 cm gap.
- Ground motion: Kanai-Tajimi sum of sines × envelope, seeded, scaled to PGA. Near fault (16 s, pulse) / long and far (26 s).
- Newmark average acceleration, dt 0.01 s. Output: frames (0.02 s), drift ratio, floor accel, storey shear, roof / isolator movement, base shear coefficient.
- Yield: strength coefficient 0.35 (RC) … 0.30 (steel) × grade factor. Demand above it raises drift (equal energy for short periods) and sets at least "Minor cracks" (> 2×: "Damage").
- Damage by drift: 1/200, 1/100, 1/50, 1/30. Structure in a storey at "Severe" or worse flashes while shaking; at "Collapse risk" it leans and settles after.
- Playback: vertex shader moves each vertex (mesh and outline) by the displacement at its world height (columns lean). Sway enlarged to ~6 % of height (×1–100), shown in the panel. Shadows do not sway.
- Results are computed when inputs change; Shake only replays them. The result banner reads the worst storey. Indicative: linear + yield correction, no torsion, no soil.

## Rain & water flow

- Rain falls straight down on a grid (≤ 2500 samples) over the visible model; first surface hit = landing.
- Water runs downhill along the surface (gravity projected on the face). At an edge it drips to the next surface or the ground (y = 0).
- Stops: pond (slope < 0.5 %, or stuck in a low point), drain (bbox of a drain part), ground.
- Flow per sample = cell area × rainfall. Results grouped into pools; shares by pond / ground / drain.
- Part lookup uses the hit triangle's first **vertex** (`vertexPart`): MeshBVH reorders the index buffer.
- Simulates assembled positions of visible parts. Uses loaded meshes (`getCachedGeometry`), box fallback.
- Reduced motion: droplets, rain streaks and ponds hold still.
- Indicative: no infiltration, gutter capacity, or pond overflow.

## Key decisions

- **Decision:** Wind load uses the BSL formula on the real mesh, with ray-based shelter.
  - **Why:** Real numbers (kN, kPa) a Japanese engineer recognises, on any IFC, in about a second.
  - **Alternative:** CFD. Rejected: far too slow for the browser.
  - **Revisit when:** tall or odd-shaped buildings need real Cp (wind tunnel data).
  - **Confidence:** med
- **Decision:** Water flow is a raycast drop tracer on the real meshes (three-mesh-bvh), not a fluid solver.
  - **Why:** Shows where water lands, flows and collects on any IFC in < 0.2 s. A fluid solver would be slow and need a watertight mesh.
  - **Alternative:** Heightfield / shallow-water grid. Deferred: loses overhangs and multi-level roofs.
  - **Revisit when:** pond depth or overflow timing matters.
  - **Confidence:** med

- **Decision:** One resolver for part looks, focus on selection, reduced motion and input-interrupted camera flights (ported from CDI's IFC viewer work, 2026-10-27).
  - **Why:** the old if-else chain in `Part.jsx` let a Gantt hover hide the selection, and every new effect would add another branch. Focus keeps orientation where a click only tinted the part.
  - **Alternative:** hide unrelated parts (loses orientation), or fly back on every selection clear (fought the factory and model-load cameras).
  - **Revisit when:** a simulation needs its own see-through state; add it to `resolvePartVisual`, not to `Part.jsx`.
  - **Confidence:** med (ghost opacity and flight speed are taste; check on big Revit models)

- **Decision:** Fire spreads one neighbour per tick with longer delays (non-rated 2.5 s / fail 9 s, 1hr 6 s / 22 s); clicking a burning part puts it out.
  - **Why:** the old rules burned a whole house in 4 s: nothing to see or play.
  - **Alternative:** keep old timings. Rejected: no time to react.
  - **Confidence:** med (indicative only)
- **Decision:** Earthquake tints, markers and leans apply to primary structure only (`seismicParts`); every visible part still adds mass to the storey model.
  - **Why:** IFC windows/doors have no structural role and counted as primary, so most models "failed" above M3.
  - **Confidence:** high
- **Decision:** Earthquake = shear-building time history from IFC storeys and weights; sway via a vertex shader.
  - **Why:** Real drift / acceleration per storey that reacts to materials, 耐震等級 and 免震, in milliseconds. The shader shows true storey deformation with no React re-render.
  - **Alternative:** Random GSAP shake per part (old). Rejected: no physics. Full FEM: too heavy, needs member data.
  - **Revisit when:** torsion or soft storeys from real stiffness matter.
  - **Confidence:** med

- **Decision:** Consume the exact pinned OpenBIM Core package and keep Genba's simulation projection local.
  - **Why:** CDI and Genba can improve one source-faithful IFC parser without sharing viewers, product state or simulation assumptions.
  - **Alternative:** Keep Genba's private parser or import a sibling source folder. Rejected: both recreate drift and make clean clones depend on another checkout.
  - **Revisit when:** OpenBIM Core has an approved public package/repository release; replace the committed tarball without changing the projection contract.
  - **Confidence:** high
- **Decision:** IFC elements become normal kit parts; meshes live outside the kit JSON.
  - **Why:** Every simulation already works on parts. Mesh data is too big for localStorage.
  - **Alternative:** A separate read-only viewer layer. Rejected: no simulation would see it.
  - **Revisit when:** a model needs real cost or carbon data (cost pset, EPD link).
  - **Confidence:** med
- **Decision:** Removed block-kit features (sample kits, kit JSON I/O, window/door/cylinder/GLB, Builder, Site, Game) and the PDF/IFC exports.
  - **Why:** Genba Lab is for real models. The box IFC export downgraded the user's own file; the per-part PDF was 100+ pages.
  - **Alternative:** Hide behind flags. Rejected: dead code for no user.
  - **Revisit when:** a feature is needed again; port it from Assembly Lab.
  - **Confidence:** high
- **Decision:** Crane, camera, factory, ground effects and per-m² metrics scale from the model.
  - **Why:** Fixed 5 m-kit numbers put the camera and crane inside real buildings and divided carbon by 16 m².
  - **Confidence:** high
- **Decision:** What-if material variants use volume equivalence factors, not re-design.
  - **Why:** Gives instant, comparable what-ifs from IFC data alone.
  - **Alternative:** Structural sizing per material. Deferred: needs loads and spans.
  - **Revisit when:** results drive real decisions.
  - **Confidence:** low (indicative only; labelled in the UI)

---

## Conventions

- Panel styles in `src/App.css`, grouped by `/* ─── Component ─── */` headers. Dark mode: `[data-theme="dark"] .class`.
- Toolbar: `.tb-btn`, `.tb-btn--active`. Metrics tabs: `.metrics-tab`.
- UI text: short, simple English. Label every estimate as an estimate.

## Performance

- **On-demand render loop.** `frameloop={continuousActive ? 'always' : 'demand'}`. GSAP tweens pump frames via `<GsapBridge>`. A component with a continuous (non-GSAP) `useFrame` must add its flag to `getContinuousRenderReasons` (`renderActivity.js`) or it freezes.
- `<Html>` reprojects every frame. Big models: explode labels hide above 30 parts (`COMPACT_LABEL_LIMIT`), factory bay labels and earthquake stress labels show on hover / below 30.
- `Part` is `React.memo`; per-part handlers from App must be `useCallback`-stable.
- Headless test note: in swiftshader, GSAP lag smoothing stretches 1 s camera tweens over many slow frames. Wait 20–30 s before screenshots.

- **Decision:** A placed kit stays outside `parts[]`.
  - **Why:** The model stays exactly as imported, removing the kit is safe, and 1,000 kit pieces draw as one mesh.
  - **Alternative:** Merge kit parts into the model. Rejected for now: ids can clash, and every simulation would change without the user asking.
  - **Revisit when:** a crane lift or build sequence has to include the kit.
  - **Confidence:** med
  - **Prediction:** the next request is for the crane or the build sequence to include the kit.
- **Decision:** Two ways to build run in their own lightweight view, not in the main scene.
  - **Why:** Twelve bays hold about 14,000 boxes a side. The main scene makes one React component per part.
  - **Alternative:** Instancing in the main scene. Deferred: every simulation reads single parts.
  - **Revisit when:** a kit has to be placed in a real IFC building.
  - **Confidence:** med
- **Decision:** Safety, tolerance and rework are left out of the comparison and the screen says so.
  - **Why:** There is no real data for them. A made-up number would look like a result.
  - **Alternative:** Rough scores. Rejected.
  - **Revisit when:** real site hours or defect records arrive.
  - **Confidence:** high

---

## Backlog (Phase 3 ideas, not started)

Build it
1. Construction timeline scrubber (day-by-day build, crews, crane lifts). Done for two ways to build; open for IFC models.
2. ~~Time-lapse video recording~~ ✅ shipped as the build player's Video button.
3. Site logistics (deliveries in sequence order, laydown areas, crane reach).

Stress it
4. Shadow study / 日影規制 (sun by date + location, shadow on neighbours).
5. "Remove this column" load-path check (indicative, from connections).
6. Flood level + typhoon wind (reuse water flow for ground ponding).
7. Evacuation agents (doors and storeys from IFC).

Decide
8. Material what-if in bulk (all slabs → CLT; carbon, weight, crane load update).
9. Model compare (two IFC versions, diff by GlobalId).

Future
10. Digital-twin sensors (virtual IoT heatmaps).
11. Drone facade inspection path (IsExternal parts).
12. WebXR walk-through.

---

## Shared code with Assembly Lab

These files are the same in Assembly Lab and Genba Lab, copied, not linked: `contracts/productSystem.js`, `utils/materialMetrics.js`, and the components `AIOptimiserPanel`, `DimensionLines`, `FireCompartments`, `GanttPanel`, `RenderDiagnostics`, `SupplyRiskPanel`, `ViewCube`.
`tests/sharedCode.test.mjs` (also identical in both) pins each file's hash. To change one: change it in both apps, then update its hash in both copies of the test. Every other file is each app's own, even when the name is the same.

## Decision Log Convention
When a non-obvious choice is made, record it (here under Key decisions, or in the commit body) with:
**Decision**, **Why**, **Alternative**, **Revisit when** (optional), **Confidence** (low / med / high).
Only for decisions that are hard to reverse or likely to recur.
