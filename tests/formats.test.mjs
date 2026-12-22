import test from 'node:test'
import assert from 'node:assert/strict'
import {roundRobin,createDemo,resolve,standings,label,elimination,recordResult} from '../dist/formats.mjs'

const single = () => createDemo({divisions:1})
function drawnPools() {
  const e = single()
  for (const m of e.matches.filter(m => m.pool)) e.scores[m.id] = [1,1]
  return resolve(e)
}

test('circle method covers every unordered pair once and balances home, away and byes', () => {
  for (let n=2; n<=48; n++) {
    const ids = Array.from({length:n},(_,i)=>i)
    const draw = roundRobin(ids)
    assert.equal(draw.length,n-1+n%2)
    const seen = new Set(), home = ids.map(()=>0)
    for (const round of draw) {
      assert.equal(round.length,Math.floor(n/2))
      assert.equal(new Set(round.flat()).size,2*round.length)
      for (const [a,b] of round) {
        const pair = Math.min(a,b)+'/'+Math.max(a,b)
        assert.ok(!seen.has(pair))
        seen.add(pair)
        home[a]++
      }
    }
    assert.equal(seen.size,n*(n-1)/2)
    assert.ok(Math.max(...home) - Math.min(...home) <= 1)
    const returnLeg = roundRobin(ids,2).slice(draw.length)
    assert.deepEqual(returnLeg,draw.map(round => round.map(([a,b])=>[b,a])))
  }
  assert.throws(()=>roundRobin(['a','a']))
  assert.throws(()=>roundRobin(['a']))
  assert.throws(()=>roundRobin(['a','b'],0))
})

test('weekend demo is deterministic, isolated and complete', () => {
  const e = createDemo()
  assert.deepEqual(e,createDemo())
  assert.equal(e.teams.length,48)
  assert.equal(new Set(e.teams.map(t => t.name)).size,48)
  assert.equal(new Set(e.teams.map(t => t.coach)).size,42)
  assert.equal(e.matches.length,108)
  assert.equal(new Set(e.matches.map(m => m.id)).size,108)
  assert.equal(e.matches.filter(m=>m.stage==='Pool').length,72)
  for (const t of e.teams) {
    const poolGames = e.matches.filter(m => m.possible.includes(t.id) && m.pool)
    assert.equal(poolGames.length,3)
    assert.equal(new Set(poolGames.map(m => m.round)).size,3)
    assert.equal(new Set(poolGames.flatMap(m => m.possible)).size,4)
  }
  for (const m of e.matches.filter(m => !m.pool)) {
    assert.equal(m.possible.length,8)
    assert.equal(m.home,null)
    assert.equal(m.away,null)
    assert.equal(m.deps.length,m.round===1 ? 12 : 2)
    assert.ok(m.deps.every(id=>e.matches.find(a=>a.id===id).division === m.division))
  }
  const custom = createDemo({divisions:2,name:'May Cup',teamNames:['Northgate FC']})
  assert.equal(custom.teams.length,16)
  assert.equal(custom.teams[0].name,'Northgate FC')
  assert.equal(custom.name,'May Cup')
  assert.notEqual(e.teams[0].name,custom.teams[0].name)
  assert.throws(()=>createDemo({divisions:0}))
})

test('pool rankings use head-to-head before goal difference, even if adverse', () => {
  const e = single()
  // T01 beats T02 directly but loses by 10 to T03. Both end with six points.
  const results = {'T01/T02':[1,0],'T01/T03':[0,10],'T01/T04':[1,0],
    'T02/T03':[9,0],'T02/T04':[5,0],'T03/T04':[0,0]}
  for (const m of e.matches.filter(m=>m.pool==='A')) {
    e.scores[m.id] = results[m.home+'/'+m.away] ?? [...results[m.away+'/'+m.home]].reverse()
  }
  const [a,b,c,d] = standings(e,'U10','A')
  assert.deepEqual([a,b,c,d].map(r=>r.points),[6,6,4,1])
  assert.equal(a.teamId,'T01')
  assert.equal(a.headToHead,3)
  assert.equal(b.headToHead,0)
  assert.ok(a.gf-a.ga < b.gf-b.ga)
  assert.deepEqual([c.played,c.wins,c.draws,c.losses,c.gf,c.ga],[3,1,1,1,10,9])
  assert.deepEqual(standings(drawnPools(),'U10','A').map(t=>t.teamId),['T01','T02','T03','T04'])
})

test('three tied teams use one mini-table and then goal difference and goals scored', () => {
  const e = single()
  const results = {'T01/T02':[1,0],'T01/T03':[1,2],'T01/T04':[3,0],
    'T02/T03':[2,1],'T02/T04':[2,0],'T03/T04':[3,0]}
  for (const m of e.matches.filter(m=>m.pool==='A')) {
    e.scores[m.id] = results[m.home+'/'+m.away] ?? [...results[m.away+'/'+m.home]].reverse()
  }
  const table = standings(e,'U10','A')
  assert.deepEqual(table.map(r=>r.headToHead),[3,3,3,0])
  assert.deepEqual(table.map(r=>r.teamId),['T03','T01','T02','T04'])
})

test('unresolved placeholders narrow one pool at a time, then finals advance winners only', () => {
  const e = single()
  assert.equal(label(e,e.matches[12],'home'),'Pool A #1')
  assert.equal(label(e,e.matches[16],'away'),'Winner G014')
  for (const m of e.matches.filter(m=>m.pool==='A')) e.scores[m.id] = [0,0]
  const partial = resolve(e)
  assert.equal(partial.matches[12].home,'T01')
  assert.equal(partial.matches[12].away,null)
  assert.equal(partial.matches[12].possible.length,5)
  assert.equal(e.matches[12].home,null)
  const group = drawnPools()
  assert.deepEqual(group.matches.slice(12,16).map(m=>[m.home,m.away]),
    [['T01','T06'],['T05','T02'],['T03','T08'],['T07','T04']])
  assert.deepEqual(group.matches.slice(16).map(m=>m.possible.length),[4,4])
  Object.assign(group.scores,{G013:[3,2],G014:[0,1],G015:[2,0],G016:[3,0]})
  const finals = resolve(group)
  assert.deepEqual(finals.matches.slice(16).map(m=>[m.home,m.away]),[['T01','T02'],['T03','T07']])
  assert.equal(label(finals,finals.matches[16],'home'),finals.teams[0].name)
  assert.deepEqual(resolve(finals),finals)
  delete finals.scores.G016
  const reopened = resolve(finals)
  assert.equal(reopened.matches[17].away,null)
  assert.equal(reopened.matches[17].possible.length,3)
  assert.equal(reopened.matches[16].possible.length,2)
})

test('corrupt source graph, unplayed opponents and invalid scores fail explicitly', () => {
  const e = single()
  for (const score of [[1,-2],[1,1.3],[1],['1',0],null]) {
    assert.throws(()=>resolve({...e,scores:{G001:score}}),/goal totals/)
  }
  assert.throws(()=>resolve({...e,scores:{G013:[2,1]}}),/earlier games/)
  assert.throws(()=>resolve({...e,scores:{G999:[2,1]}}),/Unknown/)
  const cup = drawnPools()
  cup.scores.G013 = [1,1]
  assert.throws(()=>resolve(cup),/winner/)
  e.matches[16].sources.home.matchId = 'G017'
  assert.throws(()=>resolve(e),/Circular/)
})

test('full-event random scoring never duplicates a knockout entrant or loses a potential participant', () => {
  for (let seed=1;seed<=16;seed++) {
    let e = createDemo(), state = seed
    const draw = () => (state = (Math.imul(state,1664525)+1013904223)>>>0) % 5
    for (const group of [0,1,2]) {
      for (const m of e.matches.filter(m => (m.pool ? 0 : m.round) === group)) {
        const x = draw(), y = draw()
        assert.ok(m.home && m.away)
        e.scores[m.id] = [x,group && x===y ? y+1 : y]
      }
      const next = resolve(e)
      for (const [i,m] of next.matches.entries()) {
        assert.ok(m.possible.every(id=>e.matches[i].possible.includes(id)))
      }
      e = next
    }
    for (const d of e.divisions) {
      for (const round of [1,2]) {
        const games = e.matches.filter(m=>m.division===d.id && !m.pool && m.round===round)
        const teams = games.flatMap(m=>[m.home,m.away])
        assert.equal(new Set(teams).size,round===1 ? 8 : 4)
      }
    }
  }
})

test('seeded knockout draws award high-seed byes and yield one winner for 2-48 teams', () => {
  for (let n = 2; n <= 48; n++) {
    const ids = Array.from({length:n},(_,i)=>'T'+(i+1))
    const matches = elimination(ids,{division:'A'})
    assert.equal(matches.length,n-1)
    const draw = resolve({matches,scores:{}})
    const final = draw.matches.at(-1)
    assert.equal(final.stage,'Final')
    assert.equal(new Set(final.possible).size,n)
    const byes = 2 ** Math.ceil(Math.log2(n)) - n
    const opening = draw.matches.filter(m=>m.round===1).flatMap(m=>m.possible)
    assert.deepEqual(new Set(opening),new Set(ids.slice(byes)))
    const scores = {}
    for (const match of draw.matches) scores[match.id] = [1,0]
    const all = resolve({matches,scores})
    assert.ok(all.matches.every(m=>m.home && m.away))
    assert.equal(all.matches.at(-1).home,ids[0])
    assert.equal(all.matches.at(-1).away,ids[1])
  }
  assert.throws(()=>elimination(['T1','T1']))
})

test('recording, correcting and clearing results preserves unrelated commitments', () => {
  const e = single()
  const s = e.matches.map((m,i)=>({matchId:m.id,start:480+i*60,refId:'R1',fieldId:'F1'}))
  e.locks.G002 = s[1]
  const a = recordResult(e,s,'G001',[1,2])
  assert.deepEqual(a.locks.G001,s[0])
  assert.deepEqual(e.scores,{})
  assert.equal(e.locks.G001,undefined)
  const b = recordResult(recordResult(a,s,'G002',[0,0]),s,'G001',[2,1])
  assert.deepEqual(b.scores.G001,[2,1])
  assert.deepEqual(a.scores.G001,[1,2])
  const c = recordResult(recordResult(b,s,'G001',null),s,'G002',null)
  assert.deepEqual(c.locks,{G002:s[1]})
  assert.deepEqual(c.scores,{})
  assert.throws(()=>recordResult(e,[],'G001',[2,1]),/Schedule/)
  assert.throws(()=>recordResult(a,[{...s[0],refId:'R2'}],'G001',[2,1]),/lock/)
  const d = recordResult(drawnPools(),s,'G013',[2,0])
  assert.throws(()=>recordResult(d,s,'G001',[0,3]),/changes a team/)
  assert.throws(()=>recordResult(d,s,'G001',null),/earlier games/)
  assert.deepEqual(recordResult(d,s,'G001',[2,0]).scores.G001,[2,0])
})

test('all alternate formats advance to a resolved tournament', () => {
  for (const [format,count] of [['elimination',7],['pools',12],['cup',18],['round-robin',28]]) {
    const e = createDemo({format})
    assert.equal(e.format,format)
    assert.equal(e.matches.length,6*count)
    const scores = Object.fromEntries(e.matches.map(m=>[m.id,[2,1]]))
    const resolved = resolve({...e,scores})
    assert.ok(resolved.matches.every(m=>m.home && m.away))
    if (format === 'round-robin') {
      const table = standings(resolved,'U10','A')
      assert.equal(table.length,8)
      assert.ok(table.every(t=>t.played===7))
    }
  }
  assert.throws(()=>createDemo({format:'custom'}))
})

test('all 24 built-in draw sizes schedule completely and remain valid after all results', async () => {
  const {schedule} = await import('../dist/schedule.mjs')
  const {validate} = await import('../dist/validate.mjs')
  for (const format of ['cup','pools','round-robin','elimination']) {
    for (let divisions=1; divisions<=6; divisions++) {
      const e = createDemo({format,divisions})
      const plan = schedule(e)
      assert.deepEqual(plan.unscheduled,[],format+' '+divisions)
      assert.deepEqual(validate(e,plan.schedule),[])
      let complete = e
      for (const row of [...plan.schedule].sort((a,b)=>a.start-b.start)) {
        complete = recordResult(complete,plan.schedule,row.matchId,[1,0])
      }
      assert.equal(Object.keys(complete.locks).length,e.matches.length)
      assert.deepEqual(validate(complete,plan.schedule),[])
    }
  }
})
