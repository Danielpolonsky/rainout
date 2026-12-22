import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validate } from '../dist/validate.mjs'

function fixture() {
  const e = {
    teams: Array.from('abcdefgh', id => ({ id, coach: 'Coach ' + id })),
    fields: ['A','B','C','D'].map(id => ({id, venue:id === 'D' ? 'south' : 'north', windows:[[480,660],[700,850]]})),
    venues: [{id:'north',capacity:2},{id:'south',capacity:1}],
    refs: ['R1','R2','R3'].map(id => ({id,windows:[[480,670],[710,870]]})),
    matches: ['ab','cd','ef'].map(id => ({
      id, home:id[0], away:id[1], possible:Array.from(id), duration:45, earliest:480, deps:[]
    })),
    rest:45, travel:20, refRest:10, deadline:850, late:{}, locks:{}, scores:{}, closures:[]
  }
  const s = e.matches.map((m,i) => ({matchId:m.id, fieldId:e.fields[i].id, refId:e.refs[i].id, start:480 + (i * 45)}))
  return [e,s]
}

function expectIssue(code, edit) {
  const [e,s] = fixture()
  assert.deepEqual(validate(e, s), [])
  edit(e, s)
  const issues = validate(e, s)
  assert.ok(issues.some(x => x.code === code && x.message), code + ' missing in ' + JSON.stringify(issues))
}

test('a complete valid schedule has no issues, even out of order and off the search grid', () => {
  const [e,s] = fixture()
  s[1].start += 11
  s.reverse()
  const copy = structuredClone([e,s])
  assert.deepEqual(validate(e, s), [])
  assert.deepEqual([e,s], copy)
})

test('coverage, malformed resources and corrupt times cannot pass', () => {
  expectIssue('duplicate', (_,s) => s.push(s[0]))
  expectIssue('missing', (_,s) => s.pop())
  expectIssue('unknown', (_,s) => s[0].matchId = 'orphan')
  expectIssue('field', (_,s) => s[0].fieldId = 'X')
  expectIssue('referee', (_,s) => delete s[0].refId)
  expectIssue('time', (_,s) => s[0].start = NaN)
  expectIssue('time', e => e.matches[0].duration = -1)
  expectIssue('rule', e => e.travel = -10)
  expectIssue('team', e => e.matches[0].possible.push('unknown'))
  expectIssue('venue', e => e.venues.pop())
  expectIssue('identity', e => e.refs.push(e.refs[0]))
  expectIssue('window', e => e.fields[0].windows.push([500]))
  expectIssue('arrival', e => e.late.ghost = 500)
  expectIssue('closure', e => e.closures.push({fieldId:'D',start:730,end:700}))
  assert.equal(validate(null, [])[0].code, 'format')
})

test('locked assignment preserves every commitment and cannot go missing', () => {
  for (const patch of [{start:481},{refId:'R2'},{fieldId:'D'}]) {
    expectIssue('lock', (e,s) => e.locks.ab = {...s[0], ...patch})
  }
  expectIssue('missing', (e,s) => e.locks.ab = s.shift())
  expectIssue('lock', (e,s) => e.locks.ghost = s[0])
})

test('window, deadline, closure, arrival and release consider both edges', () => {
  const [e,s] = fixture()
  e.deadline = 615
  e.closures = [{fieldId:'B',start:490,end:525},{fieldId:'B',start:570,end:595}]
  e.late.c = 525
  e.matches[1].earliest = 525
  assert.deepEqual(validate(e,s), [])
  expectIssue('closed', e => e.closures.push({fieldId:'B',start:569,end:600}))
  expectIssue('late', e => e.late.c = 526)
  expectIssue('earliest', e => e.matches[0].earliest = 481)
  expectIssue('field-window', (_,s) => s[2].start = 616)
  expectIssue('ref-window', (_,s) => s[2].start = 700)
  expectIssue('deadline', e => e.deadline = 614)
  expectIssue('overlap', (_,s) => Object.assign(s[1],{fieldId:'A',start:524}))
})

test('venue capacity uses peak concurrency instead of pair count', () => {
  const [e,s] = fixture()
  s[1].start = 500
  s[2].start = 525 // B overlaps A and C, but no triple
  assert.deepEqual(validate(e,s), [])
  s[2].start--
  assert.equal(validate(e,s).filter(x => x.code === 'capacity').length, 1)
})

test('end-to-start rest adds venue travel for team, coach and referee', () => {
  for (const [rule, setup, rest] of [
    ['team-rest', e => e.matches[1].possible.push('a'),45],
    ['coach', e => e.teams[2].coach = e.teams[0].coach,0],
    ['ref-rest', (_,s) => s[1].refId = s[0].refId,10]
  ]) {
    for (const [fieldId, travel] of [['B',0],['D',20]]) {
      const [e,s] = fixture()
      setup(e,s)
      Object.assign(s[1], {fieldId,start:525 + rest + travel})
      assert.deepEqual(validate(e,s), [])
      s[1].start--
      const conflict = validate(e,s).find(x => x.code === rule)
      assert.equal(conflict.matchId, 'cd')
      assert.equal(conflict.otherId, 'ab')
    }
  }
})

test('unresolved entrants reserve possible teams and their coaches', () => {
  const [e,s] = fixture()
  Object.assign(e.matches[1], {home:null, away:null, possible:['a','c','d','f']})
  e.teams[2].coach = e.teams[4].coach
  e.late.a = 526
  s[2].start = 569
  const issues = validate(e,s)
  for (const code of ['team-rest','late','coach']) {
    assert.ok(issues.some(x => x.code === code && x.matchId === 'cd' || x.code === code && x.otherId === 'cd'))
  }
})

test('dependency order holds even without common participants and with shuffled rows', () => {
  const [e,s] = fixture()
  e.matches[1].deps.push('ab')
  assert.deepEqual(validate(e,s.reverse()), [])
  s[2].start++
  assert.ok(validate(e,s).some(x => x.code === 'dependency' && x.otherId === 'ab'))
  expectIssue('dependency', e => e.matches[0].deps.push('ghost'))
})
