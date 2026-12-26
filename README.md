# Genba Lab

**Real building models, real what-ifs.**
A BIM simulation playground in the browser.

[**→ Open Genba Lab**](https://onuresen.github.io/Genba-Lab/)

![Genba Lab: a real IFC model with a tower crane lift in sequence mode](public/og-preview.png)

*Genba (現場) is Japanese for "the actual site".*

---

## What it does

Load an IFC file. Each element becomes a part you can test.

- **Assembly sequence.** Watch the model go up, storey by storey.
- **Scenario workbench.** Frame earthquake, wind, rain, fire and crane checks as a question, inputs, evidence and a controlled next comparison.
- **Model readiness.** See which IFC facts are declared, inferred or missing before trusting a test.
- **Scenario comparison.** Capture baseline and alternative runs, compare metrics, and trace which model elements changed.
- **Two ways to build.** Open a product file with more than one way to build the same bay. Watch both on one clock. Compare days, hours, lifts and truck loads.
- **Kits.** Open a product file from [Assembly Lab](https://github.com/onuresen/Assembly-Lab) as a model.
- **Place a kit.** Put a product file inside the open IFC model. Pick a point or a level, move it, turn it, and see possible overlaps to check.
- **Tower crane.** Sized and placed from the model. Lift checks per part. Lift path planner. Cab view.
- **Earthquake.** Storeys from IFC sway in a real time history. Drift, floor shaking and damage per storey. 震度 presets, 耐震 / 制振 / 免震.
- **Fire.** Spread by fire rating. Fire compartments per storey.
- **Rain & water flow.** Rain lands on the real surfaces, runs downhill, drips off edges and collects. Shows ponds, drip zones and runoff per mm/h.
- **Wind.** BSL wind load on the real facades: pressure map, arrows, streamlines, base shear, roof uplift. Speed, direction and terrain.
- **Thermal and acoustic.** Overlays from material and IFC data.
- **Metrics.** Cost, carbon per m², BOM (CSV), schedule, supply risk.
- **Material what-if.** Switch a wall or slab to steel or timber. See weight, carbon and cost change.
- **Factory layout.** Lay parts out by production bay.
- **Floor plan, section cut, explode view.**

Click a part to see its IFC data and all property sets.
Press `?` for keyboard shortcuts.

## Your data

- The file is read in your browser. Nothing is uploaded.
- The last model is kept in browser storage for next time.

## Read before trusting numbers

- Material, fire rating, load bearing and quantities come from IFC when present.
- Cost, carbon and seismic grade are estimates unless the IFC says otherwise.
- What-if materials use rough volume factors. They are for comparing, not design.
- Two ways to build uses the hours in the file. The screen says if they are estimates, and lists our own assumptions.
- Simulations are visual and indicative. They are not engineering checks.
- Each part says what came from IFC and what is estimated.

## Run locally

Needs Node 20.19+ or 22.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # IFC import, crane layout, render gate
npm run build    # output in dist/
```

## How it works

1. Pinned OpenBIM Core + `web-ifc` parse the file losslessly in a Web Worker; Genba then projects simulation parts.
2. Elements become parts (over 120 elements: grouped by storey + type).
3. Meshes go to IndexedDB. Part data goes to localStorage.
4. Every simulation reads the same part data.

More detail for contributors: `CLAUDE.md`.

## Built with

React · Three.js · React Three Fiber · three-mesh-bvh · GSAP · OpenBIM Core · web-ifc · Vite

## Origin

Genba Lab grew out of the project formerly named Kit-of-Parts, now [Assembly Lab](https://github.com/onuresen/Assembly-Lab), a modular building configurator.
Assembly Lab plays with authored product systems. Genba Lab tests real models.

## License

MIT. See `LICENSE`.
Bundled libraries keep their own licenses. See `THIRD_PARTY_NOTICES.md`.
