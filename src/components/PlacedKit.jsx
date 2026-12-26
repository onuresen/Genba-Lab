// A Product System kit standing inside the open model, and the click that puts it there.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { markShadowsDirty } from '../utils/shadowSync'

const OVERLAP = '#f59e0b'
const FRAME = '#0f766e'
const noRaycast = () => null

// The twelve edges of every box, as one line geometry.
function boxEdges(boxes) {
  const unit = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1))
  const src = unit.getAttribute('position').array
  const out = new Float32Array(src.length * boxes.length)
  boxes.forEach(({ pos, size }, n) => {
    for (let i = 0; i < src.length; i++) out[n * src.length + i] = src[i] * size[i % 3] + pos[i % 3]
  })
  unit.dispose()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(out, 3))
  return g
}

export function PlacedKit({ kit, placement, overlapping }) {
  const meshRef = useRef()

  useLayoutEffect(() => {
    const mesh = meshRef.current
    const m = new THREE.Matrix4()
    const color = new THREE.Color()
    kit.parts.forEach((p, i) => {
      mesh.setMatrixAt(i, m.makeScale(...p.size).setPosition(...p.pos))
      mesh.setColorAt(i, color.set(overlapping?.has(p.id) ? OVERLAP : p.color))
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [kit, overlapping])

  useEffect(() => { markShadowsDirty() }, [placement, kit])

  const frame = useMemo(() => boxEdges([{ pos: [0, kit.size[1] / 2, 0], size: kit.size }]), [kit])
  const marks = useMemo(() => boxEdges(kit.parts.filter(p => overlapping?.has(p.id))), [kit, overlapping])
  useEffect(() => () => frame.dispose(), [frame])
  useEffect(() => () => marks.dispose(), [marks])

  return (
    <group position={placement.pos} rotation={[0, THREE.MathUtils.degToRad(placement.rot), 0]}>
      <instancedMesh key={kit.parts.length} ref={meshRef} args={[null, null, kit.parts.length]} castShadow receiveShadow raycast={noRaycast}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.75} />
      </instancedMesh>
      <lineSegments geometry={frame} raycast={noRaycast} renderOrder={2}>
        <lineBasicMaterial color={FRAME} depthTest={false} transparent />
      </lineSegments>
      {/* Overlapping pieces are often hidden inside a wall: their outline shows through. */}
      <lineSegments geometry={marks} raycast={noRaycast} renderOrder={3}>
        <lineBasicMaterial color={OVERLAP} depthTest={false} transparent />
      </lineSegments>
    </group>
  )
}

/**
 * While active, the next click on the model or the ground gives a point.
 * It listens before the parts do, so the click does not also select a part. A drag still orbits.
 */
export function PointPicker({ targetsRef, cutY, onPick }) {
  const { gl, camera } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    let down = null
    const onDown = e => { down = [e.clientX, e.clientY] }
    const onClick = e => {
      e.stopPropagation()
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
      const r = canvas.getBoundingClientRect()
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      const meshes = targetsRef.current?.children.filter(o => o.isMesh && o.visible) ?? []
      // Parts above the section cut are not drawn, so a click goes through them.
      const hit = ray.intersectObjects(meshes, false).find(h => cutY == null || h.point.y <= cutY)
      // A part can still be flying back from an explode: use the point it will have once it is home.
      if (hit?.object.userData.home) hit.point.sub(hit.object.position).add(new THREE.Vector3(...hit.object.userData.home))
      const point = hit?.point ?? ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
      if (point) onPick([point.x, point.y, point.z])
    }
    canvas.addEventListener('pointerdown', onDown, true)
    canvas.addEventListener('click', onClick, true)
    canvas.classList.add('picking-point')
    return () => {
      canvas.removeEventListener('pointerdown', onDown, true)
      canvas.removeEventListener('click', onClick, true)
      canvas.classList.remove('picking-point')
    }
  }, [gl, camera, targetsRef, cutY, onPick])
  return null
}
