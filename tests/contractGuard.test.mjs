// Contract guard: productSystem.js must stay identical in Assembly Intelligence, Assembly Lab and Genba Lab.
// If this fails, the contract changed here. Copy the file to the other two repositories,
// then update CONTRACT_SHA256 in all three guard tests. Line endings are normalised (Windows checkouts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const CONTRACT_SHA256 = '4b5ab80541c11305026928f9bd64f7e14c3275e5b2ad27b0bbdcf8a9cbbc6f9c'

test('productSystem contract matches the pinned shared copy', () => {
  const text = readFileSync(new URL('../src/contracts/productSystem.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const hash = createHash('sha256').update(text).digest('hex')
  assert.equal(hash, CONTRACT_SHA256, 'productSystem.js differs from the shared copy: sync all three repositories and update the pinned hash')
})
