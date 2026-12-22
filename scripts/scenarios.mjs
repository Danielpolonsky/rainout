// A deterministic, fixture-relative design. Every incident coincides with a
// real kickoff on the original board and a second outage at another field.
export function scenarios(e, schedule) {
  const cases = []
  const fields = e.fields.map(f => f.id)
  const rounds = [...new Set(schedule.map(x => x.start))].sort((a,b) => a-b)
  const sat = rounds.filter(t => t < 1440), sun = rounds.filter(t => t >= 1440)
  if (sat.length !== 12 || sun.length !== 6) throw new Error('Expected the 12 + 6 wave demo fixture.')
  const row = (fieldId, start) => schedule.find(x => x.start === start && x.fieldId === fieldId)
  for (const family of ['weather','field','late','overrun']) {
    for (let i=0; i<16; i++) {
      const sunday = family !== 'late' && i >= 12
      const day = sunday ? sun : sat
      const mainField = fields[(i*5+2) % fields.length]
      let start = day[sunday ? i-12 : (i*7) % 10], impacted = [mainField], incident
      if (family === 'weather') {
        const venue = e.fields.find(f => f.id === mainField).venue
        impacted = e.fields.filter(f => f.venue === venue).map(f => f.id)
        const duration = sunday ? [30,45,75,135][i-12] : 60 + (i%5)*30
        incident = {type:family, fieldIds:impacted, start, end:start+duration}
      } else if (family === 'field') {
        if (i % 3 === 2) impacted.push(fields[(i*5+3) % fields.length])
        incident = {type:family, fieldIds:impacted, start, end:sunday ? e.deadline : 1200}
      } else if (family === 'late') {
        const teamId = e.teams[(i*13+3) % e.teams.length].id
        const games = new Set(e.matches.filter(m => m.possible.includes(teamId)).map(m => m.id))
        const first = schedule.filter(a => games.has(a.matchId)).sort((a,b) => a.start-b.start)[0]
        start = first.start
        impacted = [first.fieldId]
        incident = {type:family, teamId, start:start + 45 + (i%7)*30}
      } else {
        incident = {type:family, matchId:row(mainField,start).matchId, extra:15*(1 + i%5)}
      }
      const free = fields.filter(f => !impacted.includes(f))
      const second = free.splice((i*7+1) % free.length, 1)[0]
      const nextWave = day[day.indexOf(start)+1]
      const closures = [{fieldId:second, start:nextWave, end:nextWave+(sunday ? 30 : 45 + 15*(i%5))}]
      const locks = []
      // Protect a future slot at an unaffected field. On Saturday also
      // reserve a second late weekend commitment, leaving some slack.
      locks.push(row(free[i % free.length], day[day.length-1]).matchId)
      if (!sunday) locks.push(row(free[(i+1) % free.length], sun[sun.length-1]).matchId)
      cases.push({id:family + '-' + String(i+1).padStart(2,'0'), incident, closures, locks})
    }
  }
  return cases
}

export function withCommitments(e, schedule, {closures, locks}) {
  return {...e, closures, locks:Object.fromEntries(locks.map(id => [id,schedule.find(a => a.matchId === id)]))}
}

export function impossibleCases(e, schedule) {
  const first = schedule[0]
  return [
    {id:'weather-lock', locks:[first.matchId], closures:[],
      incident:{type:'weather', fieldIds:[first.fieldId],start:first.start,end:first.start+30}},
    {id:'field-lock', locks:[first.matchId], closures:[],
      incident:{type:'field', fieldIds:[first.fieldId],start:first.start,end:1200}},
    {id:'late-past-deadline', locks:[], closures:[],
      incident:{type:'late', teamId:e.teams[0].id,start:e.deadline+5}},
    {id:'overrun-past-deadline', locks:[], closures:[],
      incident:{type:'overrun', matchId:first.matchId,extra:e.deadline-first.start}}
  ]
}

export function pack(base, schedule) {
  const byId = new Map(schedule.map(a => [a.matchId,a]))
  const edits = []
  for (const {matchId,start,fieldId,refId} of base) {
    const now = byId.get(matchId)
    if (!now) edits.push([matchId])
    else if (now.start !== start || now.fieldId !== fieldId || now.refId !== refId) {
      edits.push([matchId, now.start, now.fieldId, now.refId])
    }
  }
  return edits
}

export function unpack(base, edits) {
  const rows = new Map(base.map(a => [a.matchId,a]))
  for (const [matchId,start,fieldId,refId] of edits) {
    if (start == null) rows.delete(matchId)
    else rows.set(matchId, {matchId,start,fieldId,refId})
  }
  return [...rows.values()]
}
