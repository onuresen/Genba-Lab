// Shared code: these files are the same in Assembly Lab and Genba Lab (copied, not linked).
// This test file is identical in both repositories too.
// If it fails, a shared file changed here: copy it to the other app, then update its hash in both copies of this test.
// productSystem.js is also shared with Assembly Intelligence (built-lab), which pins the same hash.
// Line endings are normalised, so Windows checkouts pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const SHARED = {
  'contracts/productSystem.js': '4b5ab80541c11305026928f9bd64f7e14c3275e5b2ad27b0bbdcf8a9cbbc6f9c',
  'utils/materialMetrics.js': 'e2373bce79d55a893041ccbbe8ec9420e0df6e30891dda37c0dad27cc05e04d3',
  'components/AIOptimiserPanel.jsx': '496e9d99d4a979064cc1d5321713e7b5a335f8b9b8473200b00aa3a4380a455b',
  'components/DimensionLines.jsx': 'fe5eaef20578fd8d0e21a03b7ecd9a3babc1a3b367dd40e76042590ad1809b0c',
  'components/FireCompartments.jsx': '7e4a27b9801875093055b452f43f1ffafcb0d0659d301afcb725102dec79304f',
  'components/GanttPanel.jsx': 'df4021d1e3c16de1e25557d042ac73b68390b1f4859af7872f72d6b70fbc945c',
  'components/RenderDiagnostics.jsx': 'b301fa29bb21cc00451279f682ab67ce713b2df9008c04ac065e0baa7a8c9b14',
  'components/SupplyRiskPanel.jsx': '0757f0aa79c6be4e29001e9ae2fdf99c83d35d160ca728e506c67cb793d10068',
  'components/ViewCube.jsx': '05da7e98bd6cc07eefa400a37073da78545e7406dcb0313e8a6ff2e0a29d0517',
}

for (const [file, pinned] of Object.entries(SHARED)) {
  test(`shared file ${file} matches the copy in the other app`, () => {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(createHash('sha256').update(text).digest('hex'), pinned, `${file} differs from the shared copy`)
  })
}
