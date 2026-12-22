import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alternatives, makeKernel } from '../dist/constraints.mjs'

const slot = (matchId, fieldId, refId, start) => ({ matchId, fieldId, refId, start })
const fixture = () => ({
  rest: 45, refRest: 10, travel: 20, step: 15, deadline: 600, locks: {}, late: {}, closures: [],
  venues: [{ id: 'v', name: 'Valley', capacity: 2 }, { id: 'w', name: 'West', capacity: 1 }],
  fields: ['1','2','3','4'].map(id => ({
    id, name: 'Field ' + id, windows: [[0,120], [135, 660]], venue: id === '4' ? 'w' : 'v'
  })),
  refs: ['a','b','c','d'].map(id => ({
    id, name: 'Ref ' + id, windows: id === 'd' ? [[300, 600]] : [[0,660]]
  })),
  teams: [...'ABCDEFGHIJKL'].map(id => ({ id, name: id, coach: id === 'G' ? 'A' : id })),
  matches: ['AB','CD','EF','GH','IJ','KL','AC','ABCD'].map(id => ({
    id, possible: [...id], earliest: 0, deps: id === 'KL' ? ['AB'] : [], stage: 'Pool', duration: 45
  }))
})
const first = slot('AB','1','a',0)
const codes = (index, a) => index.issues(a).map(x => x.code)

test('field edges, window gaps, closures, deadline, late arrival and minimum kickoff', () => {
  const e = fixture()
  e.closures.push({ fieldId:'1', start:135, end:180 })
  e.late.E = 165
  e.matches.find(m => m.id === 'EF').earliest = 120
  const k = makeKernel(e, [first])
  assert.equal(k.canPlace(first),true)
  assert.deepEqual(codes(k,slot('CD','1','b',44)),['field'])
  assert.equal(k.canPlace(slot('CD','1','b',45)),true)
  assert.deepEqual(codes(k,slot('EF','1','b',100)).sort(),['closure','earliest','late','window'])
  assert.deepEqual(codes(k,slot('EF','1','b',179)),['closure'])
  assert.equal(k.canPlace(slot('EF','1','b',180)),true)
  assert.deepEqual(codes(k,slot('EF','1','b',556)),['deadline'])
  assert.equal(k.canPlace(slot('EF','1','b',555)),true)
})

test('overlap with two disjoint host games does not exhaust a two-field venue', () => {
  const k = makeKernel(fixture(),[first,slot('CD','2','b',45)])
  const proposal = slot('EF','3','c',20)
  assert.equal(k.canPlace(proposal),true)
  k.add(slot('CD','2','b',44))
  assert.deepEqual(codes(k,proposal),['capacity'])
  k.remove('AB')
  assert.equal(k.canPlace(proposal),true)
  k.add(proposal)
  assert.equal(k.canPlace(proposal),true)
})

test('unresolved entrants, coach travel, referee shift, cooldown and cross-venue travel', () => {
  const e = fixture()
  e.fields.forEach(f => { f.windows = [[0,600]] })
  const k = makeKernel(e,[first])
  assert.deepEqual(codes(k,slot('ABCD','4','b',109)),['rest'])
  assert.equal(k.canPlace(slot('ABCD','4','b',110)),true)
  assert.equal(k.canPlace(slot('AC','2','b',90)),true)
  assert.deepEqual(codes(k,slot('GH','4','a',64)),['coach','refRest'])
  assert.equal(k.canPlace(slot('GH','4','b',65)),true)
  assert.deepEqual(k.candidateRefs(slot('IJ','4','a',74)),['b','c'])
  assert.deepEqual(k.candidateRefs(slot('IJ','4','a',75)),['a','b','c'])
  assert.deepEqual(codes(k,slot('CD','1','d',299)),['refWindow'])
  assert.equal(k.canPlace(slot('CD','1','d',300)),true)
})

test('stage ordering is checked both ways, locks freeze all three placement coordinates', () => {
  const e = fixture()
  const k = makeKernel(e,[first,slot('KL','2','b',60)])
  assert.deepEqual(codes(k,slot('KL','2','b',44)),['dependency'])
  assert.deepEqual(codes(k,slot('AB','1','a',16)),['dependency'])
  assert.equal(k.canPlace(slot('AB','1','a',15)),true)
  e.locks.AB = first
  const pinned = makeKernel(e,[first])
  assert.deepEqual(pinned.candidateRefs(first),['a'])
  assert.deepEqual(codes(pinned,{ ...first, refId:'c' }),['lock'])
  assert.deepEqual(codes(pinned,{ ...first, fieldId:'2' }),['lock'])
  assert.deepEqual(codes(pinned,{ ...first, start:1 }),['lock'])
  assert.equal(pinned.earliest('AB','1',1),null)
  assert.deepEqual(pinned.earliest('AB','1',0,0),first)
  assert.deepEqual(alternatives(e,[first],first),[])
})

test('earliest agrees with exhaustive scanning on both sides of busy intervals', () => {
  const e = fixture()
  e.closures.push({ fieldId:'1', start:148, end:177 })
  e.late.C = 60
  const rows = [first,slot('CD','3','b',75),slot('GH','1','c',210),slot('EF','2','a',197),
    slot('KL','4','d',312),slot('IJ','4','b',436)]
  const k = makeKernel(e,rows)
  for (const m of e.matches) for (const f of e.fields) {
    for (const from of [0,1,44,86,126,177,201,280,388,527,558]) {
      let expected = null
      for (let t = Math.ceil(from / e.step) * e.step; t <= 540 && !expected; t += e.step) {
        for (const r of e.refs) {
          const a = slot(m.id,f.id,r.id,t)
          assert.equal(k.canPlace(a), k.issues(a).length === 0)
          if (k.canPlace(a)) { expected = a; break }
        }
      }
      assert.deepEqual(k.earliest(m.id,f.id,from,540),expected)
    }
  }
})

test('move recommendations prefer a referee-only fix, skip current placement and stay legal', () => {
  const e = fixture(), rows = [first,slot('CD','3','b',210)]
  const wanted = slot('CD','2','a',30)
  const proposals = alternatives(e,rows,wanted)
  const k = makeKernel(e,rows)
  assert.equal(proposals.length,4)
  assert.deepEqual(proposals[0],{...wanted,refId:'b'})
  assert.ok(proposals.every(x => k.canPlace(x)))
  assert.ok(proposals.every(x => x.start !== 210 || x.fieldId !== '3'))
  assert.deepEqual(rows,[first,slot('CD','3','b',210)])
})
