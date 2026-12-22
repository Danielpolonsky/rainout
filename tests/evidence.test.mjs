import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createDemo } from '../dist/formats.mjs'
import { validate } from '../dist/validate.mjs'
import { scenarios, unpack } from '../scripts/scenarios.mjs'

const evidence = JSON.parse(readFileSync(new URL('../docs/benchmark.json',import.meta.url),'utf8'))
const {base,cases,summary} = evidence
const original = new Map(base.map(a => [a.matchId,a]))

// Reconstruct disruptions without invoking the scheduler or its incident
// transformation. These cases have aligned waves, so no game straddles
// the instant a closure begins.
function buildEvent(c) {
  const e = createDemo(), i = c.incident
  const games = new Map(e.matches.map(m => [m.id,m]))
  let freeze = i.start
  e.closures = [...c.closures]
  if (i.type === 'late') {
    e.late[i.teamId] = i.start
    const teamGames = base.filter(a => games.get(a.matchId).possible.includes(i.teamId))
    freeze = Math.min(...teamGames.map(a => a.start))
  } else if (i.type === 'overrun') {
    const game = games.get(i.matchId)
    freeze = original.get(i.matchId).start + game.duration
    game.duration += i.extra
  } else {
    for (const fieldId of i.fieldIds) e.closures.push({fieldId,start:i.start,end:i.end})
  }
  for (const a of base) {
    const m = games.get(a.matchId)
    if (a.start < freeze || c.locks.includes(m.id)) e.locks[m.id] = a
    else m.earliest = Math.max(m.earliest,freeze)
  }
  return e
}

function auditRest(e,rows) {
  // Per-person itinerary calculation, independent of the planner's
  // chronological scan of the whole board.
  const byId = new Map(rows.map(a => [a.matchId,a]))
  const field = id => e.fields.find(f => f.id === id).venue
  const teamCredits = []
  let minimum = Infinity
  for (const team of e.teams) {
    const games = e.matches.filter(m => m.possible.includes(team.id)).map(m => (
      {...byId.get(m.id),duration:m.duration}
    )).sort((a,b) => a.start-b.start)
    const credits = []
    for (let i=1; i<games.length; i++) {
      const previous = games[i-1], next = games[i]
      if (previous.start < 1440 && next.start >= 1440) continue
      const travel = field(previous.fieldId) === field(next.fieldId) ? 0 : e.travel
      const breakMinutes = next.start - previous.start - previous.duration - travel
      minimum = Math.min(minimum,breakMinutes)
      credits.push(Math.min(100,50*breakMinutes/e.rest))
    }
    if (credits.length) teamCredits.push(credits.reduce((n,x) => n+x,0) / credits.length)
  }
  const average = teamCredits.reduce((n,x) => n+x,0)/teamCredits.length
  return {minimum,fairness:Math.round((3*average+Math.min(...teamCredits))*2.5)/10}
}

test('benchmark covers 64 unique compound incidents and four rejection controls', () => {
  const e = createDemo()
  assert.deepEqual(validate(e,base),[])
  assert.equal(cases.length,64)
  assert.equal(evidence.controls.length,4)
  assert.ok(evidence.controls.every(c => c.reasons.length))
  assert.equal(new Set(cases.map(c => JSON.stringify([c.incident,c.closures]))).size, cases.length)
  assert.deepEqual(cases.map(({results,...inputs}) => inputs), scenarios(e,base))
  for (const c of cases) {
    assert.ok(c.locks.length && c.closures.length)
    const input = buildEvent(c)
    const violations = validate(input,base)
    assert.ok(violations.some(x => x.code === 'closed'), c.id + ' must invalidate the old board')
    const affected = new Set(violations.flatMap(x => [x.matchId,x.otherId]).filter(Boolean))
    assert.ok(affected.size >= 2, c.id + ' must affect multiple games')
  }
})

test('independent replay of every proposed schedule and baseline rejection', t => {
  let proposals = 0
  const results = new Map()
  for (const c of cases) {
    const e = buildEvent(c)
    const durations = new Map(e.matches.map(m => [m.id,m.duration]))
    for (const [name,record] of Object.entries(c.results)) {
      const totals = results.get(name) ?? {valid:0,offered:0}
      assert.ok(Number.isFinite(record.ms) && record.ms >= 0)
      assert.equal(record.valid,Boolean(record.proposals[0]?.metrics))
      for (const [index,plan] of record.proposals.entries()) {
        const rows = unpack(base,plan.edits)
        const issues = validate(e,rows)
        proposals++
        if (plan.issues) {
          assert.notEqual(name,'recovery')
          assert.ok(issues.length)
          assert.deepEqual(issues.map(x => [x.code,x.matchId]).sort(),[...plan.issues].sort())
          continue
        }
        assert.deepEqual(issues,[],c.id + ' ' + name)
        const m = plan.metrics
        const changes = key => rows.filter(a => a[key] !== original.get(a.matchId)[key]).length
        assert.equal(changes('fieldId'),m.fieldChanges)
        assert.equal(changes('refId'),m.refChanges)
        assert.equal(Math.max(...rows.map(a => a.start+durations.get(a.matchId))),m.finish)
        assert.equal(rows.filter(a => ['start','fieldId','refId'].some(k => a[k] !== original.get(a.matchId)[k])).length,m.changed)
        assert.equal(rows.reduce((n,a) => n + Math.abs(a.start-original.get(a.matchId).start),0),m.shift)
        assert.equal(rows.reduce((n,a) => n + Math.max(0,a.start-original.get(a.matchId).start),0),m.totalDelay)
        const {minimum,fairness} = auditRest(e,rows)
        assert.equal(m.minRest,minimum)
        assert.equal(m.fairness,fairness)
        if (index === 0) totals.valid++
        totals.offered++
      }
      results.set(name,totals)
    }
  }
  assert.equal(results.size,3)
  for (const [name,actual] of results) {
    assert.equal(actual.valid,summary[name].valid)
    assert.equal(actual.offered,summary[name].offered)
  }
  const common = cases.filter(c => Object.values(c.results).every(r => r.valid))
  assert.equal(evidence.pairedCount,common.length)
  for (const [name,data] of Object.entries(summary)) {
    for (const [metric,value] of Object.entries(data.pairedMeans)) {
      const total = common.reduce((n,c) => n + c.results[name].proposals[0].metrics[metric],0)
      assert.equal(Math.round(total*100/common.length)/100,value)
    }
  }
  t.diagnostic('Replayed ' + proposals + ' proposed boards without solver imports.')
})
