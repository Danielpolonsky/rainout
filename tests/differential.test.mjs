import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../dist/formats.mjs'
import { schedule } from '../dist/schedule.mjs'
import { validate } from '../dist/validate.mjs'
import { makeKernel } from '../dist/constraints.mjs'

// The complete schedule starts valid. Replacing one assignment means any new
// failure must involve the moved match. The batch checker knows nothing about
// the indexed code path, its jump bounds, or the move recommendation ranking.
test('single-match decisions agree with independent whole-weekend validation', t => {
  const base = createDemo()
  const { schedule: rows, unscheduled } = schedule(base)
  assert.deepEqual(unscheduled, [])
  const e = { ...base, locks: Object.fromEntries(rows.filter((_,i) => i % 11 === 0).map(a => [a.matchId,a])) }
  assert.deepEqual(validate(e, rows), [])
  const index = makeKernel(e, rows)
  let accepted = 0, rejected = 0
  function compare(i, proposed) {
    const amended = rows.slice()
    amended[i] = proposed
    const findings = validate(e, amended)
    const expected = findings.length === 0
    const actual = index.canPlace(proposed)
    if (actual !== expected) {
      assert.fail(JSON.stringify({ proposed, original: rows[i], indexed: index.issues(proposed), findings }))
    }
    if (actual) accepted++
    else rejected++
  }
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i]
    const other = rows[(i + 7) % rows.length]
    // Existing times and fields test self-exclusion and referee substitution.
    const nextRef = index.candidateRefs(a).find(id => id !== a.refId)
    compare(i, { ...a, refId: nextRef ?? a.refId })
    // Busy field collisions, including future rounds.
    compare(i, { ...a, fieldId: other.fieldId, start: other.start })
    // Boundary cases and off-grid minutes on same and different venues.
    const shift = [-90,-45,-1,1,10,15,30,44,45,60,89,90,110,120,1440][i % 15]
    compare(i, { ...a, fieldId: i % 2 ? a.fieldId : e.fields[(i * 5) % e.fields.length].id, start: a.start + shift })
    // A legal lower-bound search proposal or, when the domain is empty,
    // a deliberately impossible finish at the weekend cutoff.
    const alt = index.earliest(a.matchId, other.fieldId, a.start + 1)
    compare(i, alt ?? { ...a, start: e.deadline })
  }
  assert.ok(accepted >= rows.length)
  assert.ok(rejected >= rows.length)
  t.diagnostic(accepted + ' accepted and ' + rejected + ' rejected moves agreed')
})
