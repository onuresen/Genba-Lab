import { useCallback, useEffect, useRef, useState } from 'react'
import { useKit } from '../components/KitContext'
import { importIfcFile } from './ifcImport'
import { readProductFile } from './productFile'
import { receiveFromOpener } from './receiveProduct'

// Served from public/: written by scripts/make-sample-ifc.mjs.
export const SAMPLE_URL = './samples/genba-sample-office.ifc'
const SAMPLE_NAME = 'genba-sample-office.ifc'

// One import state for the start screen, the sidebar and drag-and-drop.
// status: null | { busy, text, progress (0–1), error }
// ways: { doc, pick } for a file that holds several ways to build the same thing, or null
export function useIfcImport() {
  const { loadKitData } = useKit()
  const [status, setStatus] = useState(null)
  const [ways, setWays] = useState(null)
  const busyRef = useRef(false)

  const run = useCallback(async (getFile, firstText, pick) => {
    if (busyRef.current) return
    busyRef.current = true
    setStatus({ busy: true, text: firstText, progress: 0 })
    try {
      const file = await getFile()
      if (/\.json$/i.test(file.name)) {
        const opened = readProductFile(await file.text(), file.name)
        if (opened.ways) {
          setWays({ doc: opened.ways, pick })
          setStatus(null)
        } else {
          loadKitData(opened.kit)
          setWays(null)
          setStatus({ busy: false, text: `${opened.kit.parts.length} parts` })
        }
        return
      }
      if (!/\.ifc$/i.test(file.name)) throw new Error('please choose an .ifc or .json file.')
      setStatus({ busy: true, text: `Reading ${file.name}…`, progress: 0.05 })
      const { kit, summary } = await importIfcFile(file, (done, total) => {
        setStatus({ busy: true, text: `Building parts ${done} / ${total}`, progress: 0.1 + 0.85 * (done / Math.max(1, total)) })
      })
      loadKitData(kit)
      setWays(null)
      const groupedNote = summary.grouped ? ' (grouped by storey + type)' : ''
      setStatus({ busy: false, text: `${summary.elements} elements → ${summary.parts} parts${groupedNote}` })
    } catch (err) {
      console.error(err)
      setStatus({ busy: false, error: true, text: `Could not open the model: ${err.message}` })
    } finally {
      busyRef.current = false
    }
  }, [loadKitData])

  const importFile = useCallback(file => {
    if (file) run(async () => file, `Opening ${file.name}…`)
  }, [run])

  const importSample = useCallback(() => run(async () => {
    const res = await fetch(SAMPLE_URL)
    if (!res.ok) throw new Error(`sample not found (HTTP ${res.status})`)
    return new File([await res.blob()], SAMPLE_NAME)
  }, 'Loading the sample building…'), [run])

  // Another tool can open this page in a new tab and hand its product over, without a file.
  useEffect(() => receiveFromOpener(window, (text, pick) => {
    run(async () => new File([text], 'product.json'), 'Opening…', pick)
  }), [run])

  const closeWays = useCallback(() => setWays(null), [])

  return { status, importFile, importSample, ways, closeWays }
}
