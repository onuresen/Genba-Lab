import { useCallback, useEffect, useMemo, useState } from 'react'
import { getCachedGeometry, useIfcMeshVersion } from './ifcGeometryStore'
import { findOverlaps, modelLevels, parsePlacement, placeBeside, readKitToPlace, serializePlacement, wrapDegrees } from './kitPlacement'

const KEY = 'genba-lab-placed-kit'

function restore(modelKey) {
  try { return parsePlacement(localStorage.getItem(KEY), modelKey) } catch { return null }
}

// One kit placed inside the open model. It is a guest: the model's parts stay as they are.
// The browser keeps one kit, the last one placed, like it keeps the last model.
export function useKitPlacement(parts, visible, modelKey) {
  const [forModel, setForModel] = useState(modelKey)
  const [placed, setPlaced] = useState(() => restore(modelKey)) // { kit, placement } | null
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(true)

  // Another model opened: the saved kit if it was placed in that model, else none.
  if (forModel !== modelKey) {
    setForModel(modelKey)
    setPlaced(restore(modelKey))
    setPicking(false)
    setError(null)
  }

  useEffect(() => {
    if (!placed) return
    let ok = true
    try { localStorage.setItem(KEY, serializePlacement(modelKey, placed.kit, placed.placement)) } catch { ok = false }
    setSaved(ok)
  }, [placed, modelKey])

  const open = useCallback(async file => {
    if (!file) return false
    try {
      const kit = readKitToPlace(await file.text(), file.name)
      setPlaced({ kit, placement: placeBeside(kit, parts) })
      setError(null)
      return true
    } catch (err) {
      setError(`Could not open the kit: ${err.message}`)
      return false
    }
  }, [parts])

  const update = useCallback(change => {
    setPlaced(p => {
      if (!p) return p
      const next = { ...p.placement, ...(typeof change === 'function' ? change(p.placement) : change) }
      return { ...p, placement: { pos: next.pos.map(v => Math.round(v * 1000) / 1000), rot: wrapDegrees(next.rot) } }
    })
  }, [])

  const pick = useCallback(point => { update({ pos: point }); setPicking(false) }, [update])

  const remove = useCallback(() => {
    setPlaced(null)
    setPicking(false)
    try { localStorage.removeItem(KEY) } catch { /* storage unavailable */ }
  }, [])

  const levels = useMemo(() => modelLevels(parts), [parts])
  const meshVersion = useIfcMeshVersion()
  const overlaps = useMemo(
    () => (placed ? findOverlaps(placed.kit, placed.placement, parts.filter(p => visible[p.id]), p => getCachedGeometry(p.ifcGeometry)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- meshVersion: check again when meshes arrive
    [placed, parts, visible, meshVersion],
  )

  return { kit: placed?.kit ?? null, placement: placed?.placement ?? null, picking, setPicking, error, saved, levels, overlaps, open, update, pick, remove }
}
