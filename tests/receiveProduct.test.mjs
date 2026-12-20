import assert from 'node:assert/strict'
import test from 'node:test'
import { firstPair, receiveFromOpener } from '../src/utils/receiveProduct.js'

function fakeWindow(opener) {
  const listeners = new Set()
  return {
    opener, listeners,
    addEventListener: (_, f) => listeners.add(f),
    removeEventListener: (_, f) => listeners.delete(f),
    send: e => [...listeners].forEach(f => f(e)),
  }
}

test('a page opened on its own waits for nothing', () => {
  const win = fakeWindow(null)
  receiveFromOpener(win, assert.fail)
  assert.equal(win.listeners.size, 0)
})

test('only the opener can hand over a product, and only once', () => {
  const asked = [], got = []
  const opener = { postMessage: (...a) => asked.push(a) }
  const win = fakeWindow(opener)
  receiveFromOpener(win, (...a) => got.push(a))
  assert.deepEqual(asked, [[{ type: 'genba-lab:ready' }, '*']])
  win.send({ source: {}, data: { type: 'product-system', text: 'stranger' } })
  win.send({ source: opener, data: { type: 'other', text: 'x' } })
  win.send({ source: opener, data: { type: 'product-system', text: { not: 'text' } } })
  win.send({ source: opener, data: null })
  assert.deepEqual(got, [])
  win.send({ source: opener, data: { type: 'product-system', text: '{}', pick: ['a', 'b'] } })
  win.send({ source: opener, data: { type: 'product-system', text: '{}' } })
  assert.deepEqual(got, [['{}', ['a', 'b']]])
})

test('the pair asked for opens first; an unknown pair falls back to first and last', () => {
  const ids = ['asis', 'small', 'modules']
  assert.deepEqual(firstPair(ids, ['small', 'modules']), ['small', 'modules'])
  assert.deepEqual(firstPair(ids, ['small', 'gone']), ['asis', 'modules'])
  assert.deepEqual(firstPair(ids), ['asis', 'modules'])
})
