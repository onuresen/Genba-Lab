// The 3D side of "Two ways to build": two copies of the building, one camera, one clock.
// Plain three.js in one canvas with two viewports. Every piece is an instanced box whose arrival time
// sits in an attribute, so scrubbing the clock only changes a uniform.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { bounds } from './waysToBuild.js'

const KIT = ['#00a888', '#1fbf9f', '#008f74', '#45cdb2'] // shades of one hue: neighbours stay readable
const LOOSE = '#c9c1b2'
const FRAME = '#aeb4ba'
const PALLET = '#b98a55'
const ROAD_Z = 13
const TRUCK_STAY = 4 // hours a truck stands on the road (drawing only)
const ALWAYS = -1e6, NEVER = 1e9
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// aTime: arrival, leaving (hours). aFrom: where the piece comes from, relative to its place. aFloor: for the open view.
// aKind: 0 always there, 1 loose piece, 2 kit unit, 3 pallet or truck.
const VERTEX_HEAD = `
attribute vec2 aTime; attribute vec3 aFrom; attribute float aFloor; attribute float aKind; attribute vec3 aMaterial;
uniform float uTime; uniform float uTravel; uniform float uGap; uniform float uMaterial;
varying float vMoving;
`
const VERTEX_BODY = `
float travel = aKind > 2.5 ? uTravel * 0.6 : aKind > 1.5 ? uTravel : uTravel * 0.45;
float p = travel > 0.0 ? clamp((uTime - aTime.x + travel) / travel, 0.0, 1.0) : step(aTime.x, uTime);
float seen = aKind < 0.5 ? 1.0 : step(1e-4, p) * step(uTime, aTime.y);
float up = smoothstep(0.0, 0.45, p), over = smoothstep(0.4, 1.0, p);
vec3 off = vec3(aFrom.x * (1.0 - over), aFrom.y * (1.0 - up), aFrom.z * (1.0 - over));
off.y += aFloor * uGap;
vMoving = aKind > 0.5 && aKind < 2.5 ? (1.0 - p) : 0.0;
vec4 mvPosition = instanceMatrix * vec4(transformed * seen, 1.0);
mvPosition.xyz += off;
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`

function pieceMaterial(uniforms) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff' })
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = VERTEX_HEAD + s.vertexShader
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, aMaterial, uMaterial);')
      .replace('#include <project_vertex>', VERTEX_BODY)
    s.fragmentShader = 'varying float vMoving;\n' + s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.72, 0.2), min(0.55, vMoving));')
  }
  return m
}

// Lowest free place in a row, so pallets and trucks do not stand inside each other.
function slots() {
  const busy = []
  return (from, to) => {
    let n = busy.findIndex(until => until <= from + 1e-9)
    if (n < 0) n = busy.length
    busy[n] = to
    return n
  }
}

// Everything one way needs, as flat rows.
export function pieceRows(doc, plan) {
  const { bay, floors, bays } = plan
  const { width, storey } = doc.scenarios.find(s => s.id === bay.id).inputs.bay
  const originX = -(bays * width) / 2
  const rows = []
  const add = (min, max, o) => rows.push({ min, max, floor: 0, from: [0, 0, 0], at: ALWAYS, until: NEVER, kind: 0, color: FRAME, material: FRAME, ...o })
  const shift = (b, floor, n) => {
    const d = [originX + n * width, floor * storey, 0]
    return [b.min.map((v, k) => v + d[k]), b.max.map((v, k) => v + d[k])]
  }
  const boxes = doc.parts.map(p => ({
    min: p.pos.map((v, k) => v - p.size[k] / 2), max: p.pos.map((v, k) => v + p.size[k] / 2),
    type: p.partType, castIn: p.cast_in, color: p.variants?.[0]?.color ?? LOOSE,
  }))
  const inKit = new Set(bay.kits.flatMap(k => k.ids))
  const byType = new Map()
  for (const b of boxes) (byType.get(b.type) ?? byType.set(b.type, []).get(b.type)).push(b)

  // Frame: once per place. The slab over the top floor is left out, so you can look in.
  const placed = new Set()
  for (let floor = 0; floor < floors; floor++) for (let n = 0; n < bays; n++) for (const b of boxes) {
    if (!b.castIn || (floor === floors - 1 && b.min[1] > storey * 0.75)) continue
    const [min, max] = shift(b, floor, n)
    const key = [...min, ...max].map(v => v.toFixed(2)).join()
    if (placed.has(key)) continue
    placed.add(key)
    // The slab over a floor moves with the floor above it.
    add(min, max, { floor: b.min[1] > storey * 0.9 ? floor + 1 : floor, material: b.color })
  }
  // Landing deck along the front of every floor.
  for (let floor = 0; floor < floors; floor++) {
    add([originX, floor * storey - 0.2, 0.06], [originX + bays * width, floor * storey - 0.02, 2.4], { floor, color: '#bcc2c7', material: '#bcc2c7' })
  }

  const brings = new Map() // task id → part types it brings
  for (const [type, id] of bay.shownBy) (brings.get(id) ?? brings.set(id, []).get(id)).push(type)
  for (const t of plan.timed) {
    if (t.kind === 'kit') {
      const u = bay.units[t.unit]
      if (!u.boxes.length) continue
      const [lo, hi] = shift(bounds(u.boxes), t.floor, t.bay)
      const from = [0, 1.2 - lo[1], ROAD_Z - (lo[2] + hi[2]) / 2]
      for (const b of u.boxes) {
        const [min, max] = shift(b, t.floor, t.bay)
        add(min, max, { floor: t.floor, from, at: t.end, kind: 2, color: KIT[t.unit % KIT.length], material: boxes[b.part].color })
      }
    } else {
      const mine = (brings.get(t.id) ?? []).filter(type => !inKit.has(type)).flatMap(type => byType.get(type) ?? [])
      mine.forEach((b, n) => {
        const [min, max] = shift(b, t.floor, t.bay)
        add(min, max, { floor: t.floor, from: [0, 0.5, 1.6], at: t.start + ((n + 1) / mine.length) * (t.end - t.start), kind: 1, color: LOOSE, material: b.color })
      })
    }
  }
  // Pallets wait on the deck until their trade leaves the bay.
  const deck = new Map()
  for (const l of plan.lifts) {
    if (l.kind !== 'pallet' || l.end <= l.at) continue
    const key = `${l.floor}|${l.bay}`
    const n = (deck.get(key) ?? deck.set(key, slots()).get(key))(l.at, l.end)
    if (n >= 15) continue
    const x = originX + l.bay * width + 0.5 + (n % 5) * 1.35, y = l.floor * storey + Math.floor(n / 5) * 1.05
    add([x, y, 0.75], [x + 1.1, y + 0.95, 1.95], { floor: l.floor, from: [0, -y, ROAD_Z - 2], at: l.at, until: l.end, kind: 3, color: PALLET, material: PALLET })
  }
  const road = slots()
  for (const t of plan.trucks) {
    const n = road(t.at, t.at + TRUCK_STAY)
    if (n >= 6) continue
    const x = -14 + n * 10.5, z = ROAD_Z + 1
    const o = { from: [-30, 0, 0], at: t.at, until: t.at + TRUCK_STAY, kind: 3 }
    add([x, 0.7, z], [x + 7.2, 3.2, z + 2.5], { ...o, color: '#f2f4f5', material: '#f2f4f5' })
    add([x + 7.4, 0.3, z], [x + 9.2, 2.7, z + 2.5], { ...o, color: '#4d6272', material: '#4d6272' })
  }
  return rows
}

function buildMesh(rows, uniforms) {
  const n = rows.length
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const mesh = new THREE.InstancedMesh(geometry, pieceMaterial(uniforms), n)
  mesh.frustumCulled = false // pieces move in the shader
  const time = new Float32Array(n * 2), from = new Float32Array(n * 3), floor = new Float32Array(n), kind = new Float32Array(n), material = new Float32Array(n * 3)
  const m = new THREE.Matrix4(), c = new THREE.Color()
  rows.forEach((r, i) => {
    m.makeScale(r.max[0] - r.min[0], r.max[1] - r.min[1], r.max[2] - r.min[2])
    m.setPosition((r.min[0] + r.max[0]) / 2, (r.min[1] + r.max[1]) / 2, (r.min[2] + r.max[2]) / 2)
    mesh.setMatrixAt(i, m)
    mesh.setColorAt(i, c.set(r.color))
    c.set(r.material).toArray(material, i * 3)
    time.set([r.at, r.until], i * 2)
    from.set(r.from, i * 3)
    floor[i] = r.floor
    kind[i] = r.kind
  })
  const attr = (name, a, size) => geometry.setAttribute(name, new THREE.InstancedBufferAttribute(a, size))
  attr('aTime', time, 2)
  attr('aFrom', from, 3)
  attr('aFloor', floor, 1)
  attr('aKind', kind, 1)
  attr('aMaterial', material, 3)
  return mesh
}

export function createWaysScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.setScissorTest(true)
  const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 600)
  const controls = new OrbitControls(camera, canvas)
  controls.maxPolarAngle = Math.PI * 0.495
  const shared = { uTravel: { value: 0 }, uGap: { value: 0 }, uMaterial: { value: 0 } }
  const flat = (w, d, y, z) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial())
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(0, y, z)
    return mesh
  }
  const sides = [0, 1].map(() => {
    const scene = new THREE.Scene()
    const sun = new THREE.DirectionalLight('#fff4e0', 2.1)
    sun.position.set(-18, 34, 26)
    const ground = flat(400, 400, -0.35, 0), road = flat(400, 4.4, -0.28, ROAD_Z + 2.2)
    scene.add(new THREE.HemisphereLight('#ffffff', '#9aa0a6', 1.9), sun, ground, road)
    return { scene, ground, road, mesh: null, uniforms: { ...shared, uTime: { value: 0 } } }
  })
  let frame = 0, disposed = false, gapTarget = 0, size = null

  const stacked = () => canvas.clientWidth < 640
  function draw() {
    frame = 0
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (disposed || !w || !h) return
    const gap = shared.uGap
    if (Math.abs(gap.value - gapTarget) > 0.01 && !reduced()) {
      gap.value += (gapTarget - gap.value) * 0.18
      request()
    } else gap.value = gapTarget
    const tall = stacked()
    const vw = tall ? w : w / 2, vh = tall ? h / 2 : h
    camera.aspect = vw / vh
    camera.updateProjectionMatrix()
    sides.forEach((s, i) => {
      const x = tall ? 0 : i * vw, y = tall ? (1 - i) * vh : 0
      renderer.setViewport(x, y, vw, vh)
      renderer.setScissor(x, y, vw, vh)
      renderer.render(s.scene, camera)
    })
  }
  const request = () => { if (!frame && !disposed) frame = requestAnimationFrame(draw) }
  controls.addEventListener('change', request)
  const observer = new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    request()
  })
  observer.observe(canvas)

  function fit() {
    if (!size) return
    const w = canvas.clientWidth || 800, h = canvas.clientHeight || 400
    const aspect = stacked() ? w / (h / 2) : w / 2 / h
    const height = size.height + gapTarget * (size.floors - 1)
    const target = new THREE.Vector3(0, height * 0.4, 5)
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const dist = Math.max((size.width / 2 + 5) / (half * aspect), (height / 2 + 8) / half) + 8
    camera.position.copy(target).add(new THREE.Vector3(0.4, 0.55, 0.9).normalize().multiplyScalar(dist))
    controls.target.copy(target)
    controls.update()
    request()
  }

  return {
    setSide(i, rows, dims) {
      const s = sides[i]
      if (s.mesh) {
        s.scene.remove(s.mesh)
        s.mesh.geometry.dispose()
        s.mesh.material.dispose()
        s.mesh.dispose()
      }
      s.mesh = buildMesh(rows, s.uniforms)
      s.scene.add(s.mesh)
      const changed = !size || dims.width !== size.width || dims.height !== size.height
      size = dims
      if (changed) fit()
      request()
    },
    setTime(t) { sides.forEach(s => { s.uniforms.uTime.value = t }); request() },
    setTravel(hours) { shared.uTravel.value = reduced() ? 0 : hours; request() },
    setOpen(on) {
      const next = on ? 4.5 : 0
      if (next === gapTarget) return
      gapTarget = next
      fit()
    },
    setMaterial(on) { shared.uMaterial.value = on ? 1 : 0; request() },
    setDark(dark) {
      for (const s of sides) {
        s.scene.background = new THREE.Color(dark ? '#1a1f28' : '#e9eef1')
        s.ground.material.color.set(dark ? '#222934' : '#dde3e2')
        s.road.material.color.set(dark ? '#2f3844' : '#c3cacd')
      }
      request()
    },
    fit,
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      for (const s of sides) s.scene.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.() })
      renderer.dispose()
    },
  }
}
