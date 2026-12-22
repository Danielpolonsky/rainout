import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemo } from '../dist/formats.mjs'
import { schedule } from '../dist/schedule.mjs'
import { applyIncident, recover, measurePlan } from '../dist/recovery.mjs'
import { validate } from '../dist/validate.mjs'

const e = createDemo(), s = schedule(e).schedule
const fields = e.fields.map(f => f.id)
const weather = { type: 'weather', fieldIds: fields.slice(0, 3), start: 660, end: 720 }
const first = s[0]
const teamId = e.matches.find(m => m.id === first.matchId).home
const exercise = (event, incident, source = s) => {
  const originals = JSON.stringify([event, source, incident])
  const result = recover(event, source, incident)
  assert.equal(JSON.stringify([event, source, incident]), originals)
  assert.deepEqual(result.reasons, [])
  assert.ok(result.plans.length >= 1 && result.plans.length <= 3)
  assert.deepEqual(result.event, applyIncident(event, source, incident))
  const unique = new Set()
  for (const p of result.plans) {
    assert.deepEqual(p.unscheduled, [])
    assert.deepEqual(validate(result.event, p.schedule), [])
    assert.deepEqual(p.metrics, measurePlan(result.event, source, p.schedule))
    assert.ok(p.metrics.fairness >= 0 && p.metrics.fairness <= 100)
    assert.ok(p.metrics.finish <= event.deadline)
    assert.ok(p.metrics.minRest >= event.rest)
    assert.ok(p.metrics.maxDelay <= p.metrics.shift)
    unique.add(JSON.stringify(p.schedule))
  }
  assert.equal(unique.size, result.plans.length)
  return result
}

test('weather alternatives preserve scored games, historical times and future locks', () => {
  const future = s.at(-1)
  const event = { ...e, scores: { [first.matchId]: [1, 2] }, locks: { [future.matchId]: future } }
  const { plans, event: after } = exercise(event, weather)
  assert.ok(plans.length >= 2)
  assert.deepEqual(after.locks[first.matchId], first)
  assert.deepEqual(after.locks[future.matchId], future)
  for (const p of plans) {
    assert.ok(p.schedule.every(a => a.start >= weather.start || after.locks[a.matchId]))
    assert.equal(p.metrics.changed >= plans[0].metrics.changed, true)
  }
  assert.deepEqual(recover(event, s, weather).plans, plans)
})

test('interruption restarts an affected game after the incident cutoff', () => {
  const incident = { type: 'field', fieldIds: [first.fieldId], start: first.start + 20, end: 1110 }
  const { plans, event } = exercise(e, incident)
  for (const p of plans) {
    const changed = p.schedule.find(a => a.matchId === first.matchId)
    assert.ok(changed.start >= incident.start)
  }
  assert.equal(event.matches[0].duration, 45)
  assert.ok(!event.locks[first.matchId])
})

test('overruns pin the kickoff and extend only the named fixture', () => {
  const { event } = exercise(e, { type: 'overrun', matchId: first.matchId, extra: 40 })
  for (const [i, m] of event.matches.entries())
    assert.equal(m.duration, e.matches[i].duration + (m.id === first.matchId ? 40 : 0))
  assert.deepEqual(event.locks[first.matchId], first)
})

test('late arrival and a second outage accumulate without releasing prior commitments', () => {
  const a = exercise(e, { type: 'late', teamId, start: 795 })
  assert.equal(a.event.late[teamId], 795)
  const b = exercise(a.event, weather, a.plans[0].schedule)
  assert.equal(b.event.late[teamId], 795)
  assert.equal(b.event.closures.length, 3)
})

test('incompatible lock and field cancellation yield an explicit conflict', () => {
  const event = { ...e, locks: { [first.matchId]: first } }
  const result = recover(event, s, { type: 'field', fieldIds: [first.fieldId], start: first.start, end: 1200 })
  assert.deepEqual(result.plans, [])
  assert.match(result.reasons[0], /Locked match.*closed/i)
})

test('Sunday rain leaves a provable participant time deficit', () => {
  const result = recover(e, s, { type: 'weather', fieldIds: fields, start: 1920, end: 2070 })
  assert.deepEqual(result.plans, [])
  assert.match(result.reasons[0], /shortfall of at least 45 minutes/)
  assert.match(result.reasons.at(-1), /reopening a field/)
})

test('a harmless closure keeps every assignment, invalid requests do not modify the event', () => {
  const result = exercise(e, { type: 'field', fieldIds: [first.fieldId], start: 0, end: 90 })
  assert.equal(result.plans[0].metrics.changed, 0)
  assert.equal(result.plans.length, 1)
  for (const incident of [
    { ...weather, end: 600 }, { ...weather, fieldIds: [] }, { type: 'overrun', matchId: first.matchId, extra: -1 },
    { type: 'late', teamId: 'unknown', start: 0 }, { type: 'unknown' }
  ]) {
    const failed = recover(e, s, incident)
    assert.deepEqual(failed.plans, [])
    assert.equal(failed.event, e)
    assert.equal(failed.reasons.length, 1)
  }
})

test('rest score deducts travel, gives worst-team weight and excludes overnight gaps', () => {
  const event = { ...e, matches: [
    { id: 'A', duration: 45, possible: ['T01', 'T02'] },
    { id: 'B', duration: 45, possible: ['T01'] },
    { id: 'C', duration: 45, possible: ['T02'] },
    { id: 'D', duration: 45, possible: ['T01'] }
  ] }
  const rows = [
    { matchId: 'A', start: 480, fieldId: 'F1' },
    { matchId: 'B', start: 590, fieldId: 'F4' },
    { matchId: 'C', start: 615, fieldId: 'F2' },
    { matchId: 'D', start: 1920, fieldId: 'F1' }
  ]
  const metrics = measurePlan(event, rows, rows)
  assert.equal(metrics.minRest, 45)
  assert.equal(metrics.fairness, 68.8)
  assert.equal(metrics.finish, 1965)
})
