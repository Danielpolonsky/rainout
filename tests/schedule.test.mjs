import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../dist/formats.mjs'
import { schedule } from '../dist/schedule.mjs'
import { validate } from '../dist/validate.mjs'

function full(e, options) {
  const result = schedule(e, options)
  assert.deepEqual(result.unscheduled, [])
  assert.deepEqual(validate(e, result.schedule), [])
  return result.schedule
}

test('Weekend optimizer is deterministic, pure and dense with balanced referee shifts', () => {
  const e = createDemo(), copy = structuredClone(e)
  const s = full(e)
  assert.deepEqual(s,full(e))
  assert.deepEqual(e,copy)
  assert.equal(s.length,108)
  // For this fixture, no schedule can finish the 72 Saturday pool matches
  // earlier than 12 consecutive waves of 45 minutes across 6 fields.
  for (let i=0; i<12; i++)
    assert.equal(s.filter(a => a.start === 480+i*45).length,6)
  for (const ref of e.refs) assert.equal(s.filter(a => a.refId === ref.id).length,6)
  // Alternate the direction of rotation at neighboring venues.
  for (const [division,expected] of [['U10',['F1','F2','F3']],['U13',['F4','F6','F5']]]) {
    const ids = new Set(e.matches.filter(m => m.division === division).map(m => m.id))
    const games = s.filter(a => ids.has(a.matchId))
    assert.deepEqual(games.slice(0,3).map(a => a.fieldId),expected)
    for (const fieldId of expected) assert.equal(games.filter(a => a.fieldId === fieldId).length,6)
  }
  assert.equal(s.at(-1).start+45,2415)
})

test('Both simple baselines cover the undisrupted event and preserve locks', () => {
  const e = createDemo(), s = full(e)
  for (const a of s.slice(0,6)) e.locks[a.matchId] = {...a}
  for (const mode of ['greedy','sequential']) {
    const rebuilt = full(e,{mode,base:s})
    for (const lock of Object.values(e.locks))
      assert.deepEqual(rebuilt.find(a => a.matchId === lock.matchId),lock)
  }
  assert.deepEqual(full(e,{mode:'greedy',base:s}),s)
  assert.deepEqual(full(e,{base:s}),s)
})

test('Retain assignments when a single referee is unavailable for one opening game', () => {
  const e = createDemo(), s = full(e), old = s[0]
  const ref = e.refs.find(r => r.id === old.refId)
  ref.windows[0][0] = old.start+45
  const copy = structuredClone(s), after = full(e,{base:s})
  assert.deepEqual(s,copy)
  assert.deepEqual(after.slice(1),s.slice(1))
  assert.notEqual(after[0].refId,old.refId)
  assert.deepEqual({...after[0],refId:old.refId},old)
})

test('A closed locked field is reported and never relocated', () => {
  const e = createDemo({divisions:1}), s = full(e)
  const old = s[0]
  e.locks[old.matchId] = old
  e.closures.push({fieldId:old.fieldId,start:old.start,end:old.start+1})
  const partial = schedule(e,{base:s})
  assert.ok(partial.unscheduled.includes(old.matchId))
  assert.ok(partial.reasons.some(r => r.includes(old.matchId)))
  assert.ok(!partial.schedule.some(a => a.matchId === old.matchId))
})

test('Topological scheduling accepts reversed match order and rejects impossible windows', () => {
  const e = createDemo({divisions:2})
  e.matches.reverse()
  full(e)
  e.deadline = 520
  const failed = schedule(e)
  assert.equal(failed.unscheduled.length,e.matches.length)
  assert.equal(failed.schedule.length,0)
})

test('No eligible officials, cyclic dependencies and empty draws fail cleanly', () => {
  const e = createDemo({divisions:1})
  e.matches = e.matches.slice(0,2)
  assert.equal(schedule({...e,refs:[]}).unscheduled.length,2)
  e.matches[0].deps = [e.matches[1].id]
  e.matches[1].deps = [e.matches[0].id]
  assert.equal(schedule(e).unscheduled.length,2)
  assert.deepEqual(full({...e,matches:[]}),[])
  assert.throws(() => schedule(e,{mode:'magic'}),RangeError)
})
