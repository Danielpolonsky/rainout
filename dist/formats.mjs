/**
 * Deterministic circle draw. Each returned round contains [home, away] pairs.
 * The extra chair in an odd draw is a bye. Alternate legs reverse home fields.
 */
export function roundRobin(ids, legs = 1) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.some(id => id == null) ||
      new Set(ids).size !== ids.length || !Number.isSafeInteger(legs) || legs < 1) {
    throw new RangeError('Provide at least two distinct entrants and a positive leg count.')
  }
  const ring = [...ids], rounds = []
  if (ring.length % 2) ring.unshift(null)
  for (let r = 0; r < ring.length - 1; r++) {
    const pairs = []
    for (let i = 0; i < ring.length / 2; i++) {
      const a = ring[i], b = ring[ring.length - 1 - i]
      if (a != null && b != null) pairs.push((i ? i : r) % 2 ? [b,a] : [a,b])
    }
    rounds.push(pairs)
    ring.splice(1, 0, ring.pop())
  }
  const result = []
  for (let l = 0; l < legs; l++) {
    for (const round of rounds) result.push(round.map(([a,b]) => l % 2 ? [b,a] : [a,b]))
  }
  return result
}

const names = [
  'Cedar Foxes', 'Tidewater FC', 'Rain City', 'Pine United', 'Bay Rovers', 'Cascade Blue', 'North Stars', 'Summit FC',
  'Sound Wolves', 'Alder Athletic', 'Twin Peaks', 'Fircrest FC', 'River Hawks', 'Evergreen SC', 'Crown City', 'Orca United',
  'Bridge FC', 'Saltwater SC', 'Juniper FC', 'Ridge Rovers', 'Steelhead FC', 'Hilltop FC', 'Quartz City', 'Willow SC',
  'Cloudbreak', 'Harbor Lions', 'Forest Town', 'Mt. Baker FC', 'Stonebridge', 'Westward FC', 'Beacon Hill', 'Sound Rapids',
  'Alpine FC', 'Pacific Rush', 'Forest United', 'Redwood SC', 'Lakewood FC', 'Driftwood', 'Rainier City', 'Stormbirds',
  'Greenlake SC', 'Timber Town', 'Cobalt City', 'Bayside FC', 'Ballard Blue', 'Oak Valley', 'Capital SC', 'Seaport FC'
]
const officials = ['Avery Chen', 'Mateo Ruiz', 'Kay Patel', 'Jules Harris', 'Robin Kim', 'Sofia Ramos', 'Jordan Bell', 'Maya Costa',
  'Rene Silva', 'Sam Osei', 'Casey Moss', 'Noor Khan', 'Alex Okafor', 'Jamie Lee', 'Cam Nguyen', 'Iris Wells', 'Reed Jones', 'Dana Ito']
const coaches = [
  'Mo Blake','Ty Kim','Ivy Liu','Kai Moss','Kira Sand','Lori Patel','Cory Jones',
  'Yuri Wilson','Theo Kane','Alex Park','Ana Rossi','Jo Novak','Micah Lu','Lin Chen',
  'Theo Kang','Ian Boyd','Vera Jones','Sara Moss','Dylan Flores','Bo Choi','Tia Cook',
  'Keira Khan','Jane Ortiz','Lee Moon','Cam Stone','Jai Singh','Akira Ren','John Gold',
  'Jamie Gray','Sam Lee','Max Garcia','Rita Xu','Tom Cruz','Nicole Ash','Drew Allen',
  'June Bates','Ira King','Taylor Hall','Mike West','David Ross','Stella Diaz','Omar Rose'
]

function scorePair(value, playoff) {
  if (!Array.isArray(value) || value.length !== 2 ||
      ![value[0],value[1]].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new RangeError('Enter two whole, non-negative goal totals.')
  }
  if (playoff && value[0] === value[1]) throw new RangeError('Playoff scores need a winner. Include the shootout result.')
  return value
}

/**
 * Soccer scoring. Treat a tie as a group, not a series of pairwise comparisons.
 * Count only fixtures within that group for the first head-to-head tiebreak.
 * If the mini-table is still tied, use overall goal difference, goals for, seed.
 */
export function standings(e, division, pool) {
  const rows = new Map()
  for (const t of e.teams) {
    if (t.division === division && t.pool === pool) rows.set(t.id, {
      teamId: t.id, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, points: 0,
      seed: t.seed ?? rows.size + 1, headToHead: 0
    })
  }
  const results = []
  for (const m of e.matches) {
    if (m.stage !== 'Pool' || m.division !== division || m.pool !== pool || !Object.hasOwn(e.scores, m.id)) continue
    const [x,y] = scorePair(e.scores[m.id], false)
    const a = rows.get(m.home), b = rows.get(m.away)
    if (!a || !b || a === b) throw new Error('Invalid pool entrants in ' + m.id)
    const p = x > y ? 3 : x === y ? 1 : 0
    const q = y > x ? 3 : x === y ? 1 : 0
    a.gf += x; b.gf += y; a.ga += y; b.ga += x
    a.played++; b.played++
    a.points += p; b.points += q
    if (p > q) { a.wins++; b.losses++ }
    else if (q > p) { b.wins++; a.losses++ }
    else { a.draws++; b.draws++ }
    results.push({a,b,p,q})
  }
  for (const {a,b,p,q} of results) {
    if (a.points === b.points) { a.headToHead += p; b.headToHead += q }
  }
  return [...rows.values()].sort((a,b) => b.points - a.points || b.headToHead - a.headToHead ||
    (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.seed - b.seed ||
    (a.teamId === b.teamId ? 0 : a.teamId < b.teamId ? -1 : 1))
}

function sourceLabel(src) {
  if (src.pool) return 'Pool ' + src.pool + ' #' + src.rank
  return (src.loser ? 'Loser ' : 'Winner ') + src.matchId
}

export function label(e, m, side) {
  const id = m[side]
  if (id != null) return e.teams.find(t => t.id === id)?.name ?? id
  const source = m.sources?.[side]
  return source ? sourceLabel(source) : 'TBD'
}

/**
 * Resolve a draw in dependency order. No ranking is committed until the
 * entire pool has scored. All candidates stay reserved in the meantime.
 */
export function resolve(e) {
  const byId = new Map(e.matches.map(m => [m.id,m])), done = new Map(), visiting = new Set(), pools = new Map()
  if (byId.size !== e.matches.length) throw new Error('Duplicate game ID')
  for (const id of Object.keys(e.scores)) if (!byId.has(id)) throw new Error('Unknown scored game ' + id)
  function slot(src, division) {
    if (typeof src === 'string') return [src]
    if (src.pool) {
      const key = JSON.stringify([division, src.pool])
      if (!pools.has(key)) {
        const fixtures = e.matches.filter(x => x.stage === 'Pool' && x.division === division && x.pool === src.pool)
        if (!fixtures.length) throw new Error('Missing pool ' + src.pool)
        pools.set(key, {
          closed: fixtures.every(m => Object.hasOwn(e.scores,m.id)),
          order: standings(e,division,src.pool).map(t => t.teamId)
        })
      }
      const {closed, order} = pools.get(key)
      if (!order[src.rank - 1]) throw new Error('Invalid position in pool ' + src.pool)
      return closed ? [order[src.rank - 1]] : order
    }
    const game = visit(src.matchId)
    if (!Object.hasOwn(e.scores,game.id)) return game.possible
    const [x,y] = scorePair(e.scores[game.id],true)
    return [(x > y) !== Boolean(src.loser) ? game.home : game.away]
  }
  function visit(id) {
    if (done.has(id)) return done.get(id)
    if (visiting.has(id)) throw new Error('Circular bracket at ' + id)
    const m = byId.get(id)
    if (!m) throw new Error('Unknown feeder ' + id)
    visiting.add(id)
    const a = slot(m.sources?.home ?? m.home,m.division), b = slot(m.sources?.away ?? m.away,m.division)
    const home = a.length === 1 ? a[0] : null, away = b.length === 1 ? b[0] : null
    if (home != null && home === away) throw new Error('Duplicate team in ' + id)
    if (Object.hasOwn(e.scores,id)) {
      if (home == null || away == null) throw new RangeError('Resolve the earlier games before scoring ' + id + '.')
      scorePair(e.scores[id],m.stage !== 'Pool')
    }
    const resolved = {...m, home, away, possible:[...new Set([...a,...b])]}
    done.set(id,resolved)
    visiting.delete(id)
    return resolved
  }
  return {...e, matches:e.matches.map(m => visit(m.id))}
}

/** Commit one result and its assignment together. Clearing a result removes
 * only the automatic result lock and preserves an existing manual lock.
 * A correction must never transfer a played result to a different team.
 */
export function recordResult(e,s,id,pair) {
  const match = e.matches.find(m=>m.id===id)
  if (!match) throw new RangeError('Unknown game ' + id)
  const scores = {...e.scores}, locks = {...e.locks}, scoreLocks = {...e.scoreLocks}
  if (pair === null) {
    delete scores[id]
    if (scoreLocks[id]) delete locks[id]
    delete scoreLocks[id]
  } else {
    const row = s.find(a=>a.matchId===id)
    if (!row) throw new RangeError('Schedule ' + id + ' before recording a result.')
    const pinned = locks[id]
    if (pinned && (pinned.start !== row.start || pinned.fieldId !== row.fieldId || pinned.refId !== row.refId)) {
      throw new RangeError('The assignment for ' + id + ' differs from its lock.')
    }
    scores[id] = [...scorePair(pair,match.stage !== 'Pool')]
    if (!pinned) scoreLocks[id] = true
    locks[id] = {...row}
  }
  const result = resolve({...e,scores,locks,scoreLocks})
  const previous = new Map(e.matches.map(m=>[m.id,m]))
  for (const m of result.matches) {
    const old = previous.get(m.id)
    if (scores[m.id] && (old.home !== m.home || old.away !== m.away)) {
      throw new RangeError('This changes a team in ' + m.id + '. Clear its result first.')
    }
  }
  return result
}

/** Seeded knockout draw. High seeds receive byes before lower seeds, and
 * the two highest seeds are in opposite halves. Entrants must be team IDs
 * in seed order. Resolve the returned matches as part of their event.
 */
export function elimination(ids, {division, prefix = 'K', duration = 45, earliest = 480, later = earliest} = {}) {
  if (!Array.isArray(ids) || ids.length < 2 || new Set(ids).size !== ids.length ||
      !ids.every(id=>typeof id === 'string' && id)) throw new RangeError('Provide distinct seeded team IDs.')
  let seeds = [1,2]
  while (seeds.length < ids.length) {
    const next = seeds.length * 2 + 1
    seeds = seeds.flatMap(seed => [seed,next-seed])
  }
  let draw = seeds.map(seed=>ids[seed-1] ?? null)
  const games = []
  for (let round = 1; draw.length > 1; round++) {
    const next = []
    const stage = ({2:'Final',4:'Semifinal',8:'Quarterfinal'})[draw.length] || 'Round of ' + draw.length
    for (let i = 0; i < draw.length; i += 2) {
      const a = draw[i], b = draw[i+1]
      if (!a || !b) { next.push(a ?? b); continue }
      const id = prefix + String(games.length + 1).padStart(3,'0')
      games.push({
        id,division,pool:null,bracket:'Championship',stage,round,duration,
        earliest:round===1 ? earliest : later,
        deps:[a,b].flatMap(slot => typeof slot === 'string' ? [] : [slot.matchId]),
        sources:{home:a,away:b}
      })
      next.push({matchId:id})
    }
    draw = next
  }
  return games
}

/** Create a complete weekend draw with editable team names and 1-6 divisions. */
export function createDemo({divisions: count = 6, teamNames = [], name = 'Cascadia Cup', date = '2027-06-12', format = 'cup'} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 6) throw new RangeError('Choose one to six divisions.')
  if (!['cup','pools','round-robin','elimination'].includes(format)) throw new RangeError('Choose a supported tournament format.')
  const fullDraw = format === 'round-robin' || format === 'elimination'
  const divisions = Array.from({length:count}, (_,i) => ({id:'U'+(10+i),name:'U'+(10+i)}))
  const teams = names.slice(0,count*8).map((n,i) => ({
    id:'T'+String(i+1).padStart(2,'0'), name:teamNames[i]?.trim() || n, division:divisions[i >> 3].id,
    pool:format === 'elimination' ? null : (fullDraw || i%8 < 4 ? 'A' : 'B'), seed:i%(fullDraw ? 8 : 4)+1,
    coach:coaches[(i >> 3)*7 + (i%4 === 0 ? 0 : i%8 < 4 ? i%4 : i%8-1)]
  }))
  const venues = [{id:'V1',name:'Cedar Park',capacity:3},{id:'V2',name:'Harbor Point',capacity:3}]
  const fields = Array.from({length:6}, (_,i) => ({
    id:'F'+(i+1),name:'Field '+(i+1),venue:venues[i<3 ? 0 : 1].id,
    windows:[[480,i===2 ? 1110 : i===5 ? 1140 : 1200],[1920,2520]]
  }))
  const refs = officials.map((name,i) => ({name,id:'R'+(i+1),
    windows:[[i<16 ? 480 : 690,i<2 ? 990 : 1200],[i<16 ? 1920 : 2130,i<2 ? 2370 : 2520]]
  }))
  const matches = []
  function game(spec) {
    const id = 'G'+String(matches.length+1).padStart(3,'0')
    matches.push({id,duration:45,pool:null,bracket:null,earliest:1920,deps:[], ...spec})
    return id
  }
  const pools = format === 'elimination' ? [] : fullDraw ? ['A'] : ['A','B']
  if (format === 'elimination') {
    for (const {id:division} of divisions) {
      const ids = teams.filter(t=>t.division===division).map(t=>t.id)
      matches.push(...elimination(ids,{division,prefix:division+'-',later:1920}))
    }
  }
  const draws = divisions.flatMap(({id:division}) => pools.map(pool => {
    const ids = teams.filter(t => t.division === division && t.pool === pool).map(t => t.id)
    return {division,pool,rounds:roundRobin(ids)}
  }))
  for (let r = 0; r < (draws[0]?.rounds.length ?? 0); r++) {
    for (const {division,pool,rounds} of draws) {
      for (const [home,away] of rounds[r]) {
        game({division,pool,round:r+1,stage:'Pool',home,away,earliest:r < 4 ? 480 : 1920})
      }
    }
  }
  if (format === 'cup') for (const {id:division} of divisions) {
    const deps = matches.filter(m => m.division === division && m.stage === 'Pool').map(m => m.id)
    const finals = []
    for (const [bracket,prefix,rank] of [['Championship','',1],['Consolation','Consolation ',3]]) {
      const semis = ['A','B'].map(pool => game({
        division,bracket,deps:[...deps],round:1,stage:prefix ? prefix+'semifinal' : 'Semifinal',
        sources:{home:{pool,rank},away:{pool:pool === 'A' ? 'B' : 'A',rank:rank+1}}
      }))
      finals.push({
        division,bracket,deps:semis,round:2,stage:prefix ? prefix+'final' : 'Final',
        sources:{home:{matchId:semis[0]},away:{matchId:semis[1]}}
      })
    }
    finals.forEach(game)
  }
  return resolve({name,date,format,teams,divisions,fields,venues,refs,matches,rest:45,travel:20,refRest:10,
    deadline:2520,step:15,closures:[],late:{},locks:{},scores:{}})
}
