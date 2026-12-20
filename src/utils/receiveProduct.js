// Receive a Product System file from the window that opened this one, so nobody has to save and open a file.
// We say we are ready; the opener answers with { type: 'product-system', text, pick }.
// The text goes through the same checks as an opened file. Nothing is sent back.
export function receiveFromOpener(win, onProduct) {
  const { opener } = win
  if (!opener) return () => {}
  const stop = () => win.removeEventListener('message', listen)
  function listen({ source, data }) {
    if (source !== opener || data?.type !== 'product-system' || typeof data.text !== 'string') return
    stop()
    onProduct(data.text, Array.isArray(data.pick) ? data.pick : undefined)
  }
  win.addEventListener('message', listen)
  opener.postMessage({ type: 'genba-lab:ready' }, '*') // holds no data, so any opener may read it
  return stop
}

// The two ways to show first: the pair asked for, or the first and the last in the file.
export function firstPair(ids, pick) {
  return pick?.length === 2 && pick.every(id => ids.includes(id)) ? [...pick] : [ids[0], ids[ids.length - 1]]
}
