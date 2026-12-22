import { makeKernel } from './constraints.mjs'

// This solver compares deterministic list schedules. A release is a lower bound
// on search, never a preassigned kickoff. The same kernel checks every candidate.
const day = t => Math.floor(t / 1440)
const byMatch = rows => new Map(rows.map(row => [row.matchId, row]))
const keyed = rows => new Map(rows.map(row => [row.id, row]))
const sortTime = (a,b) => a.start - b.start || (a.fieldId < b.fieldId ? -1 : a.fieldId > b.fieldId ? 1 : 0)
const same = (a,b) => a.start === b.start && a.fieldId === b.fieldId && a.refId === b.refId
function push(map, key, row) {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(row)
}

// Allocate soft home fields in the listed venue order. Some trials use pairs
// of adjacent fields, so both games of a pool round can play in parallel while
// other trials avoid putting a field-heavy division ahead of everyone else.
function buildPreferences(e, variant) {
  const rows = new Map()
  const divisions = [...new Set(e.matches.map(m => m.division))]
  const seen = new Map(), pair = variant === 2 || variant === 3
  const reverse = variant === 3 || variant === 5
  const fields = reverse ? [...e.fields].reverse() : e.fields
  for (const [index,m] of e.matches.entries()) {
    const d = divisions.indexOf(m.division)
    const home = d % Math.max(1,fields.length)
    const round = m.round || 1
    const isPool = m.stage === 'Pool'
    const key = JSON.stringify([m.division, round, isPool])
    const n = seen.get(key) || 0
    seen.set(key,n+1)
    let field = fields[home], group = 0, slot = n
    const startPair = home - home%2
    if (pair && isPool && fields[startPair+1] &&
        fields[startPair].venue === fields[startPair+1].venue) {
      field = fields[startPair+n%2]
      group = home%2
      slot = Math.floor(n/2)
    }
    rows.set(m.id, { field, group, slot, round, index, division: d })
  }
  return rows
}

// DFS visits prerequisites first even if imported matches are out of order.
// Cycles and missing prerequisites stay unscheduled.
function orderMatches(e, matches, prior, prefs, variant, basic) {
  const sorted = [...e.matches].sort((a,b) => {
    if (basic || variant === 6) return (prior.get(a.id)?.start ?? a.earliest) -
      (prior.get(b.id)?.start ?? b.earliest)
    const u = prefs.get(a.id), v = prefs.get(b.id)
    return a.earliest - b.earliest || u.group - v.group ||
      (variant === 5 ? u.division - v.division : 0) ||
      u.round - v.round || (variant === 4 ? 0 : u.slot - v.slot) ||
      (variant === 3 ? v.division - u.division : u.division - v.division) ||
      u.index - v.index
  })
  const visited = new Set(), ordered = []
  function visit(m) {
    if (!m || visited.has(m.id)) return
    visited.add(m.id)
    for (const id of m.deps) visit(matches.get(id))
    ordered.push(m)
  }
  for (const match of sorted) visit(match)
  return ordered
}

function extend(e, matches, fields, prior, variant, basic, reserve) {
  const prefs = buildPreferences(e, variant)
  const order = orderMatches(e, matches, prior, prefs, variant, basic)
  const kernel = makeKernel(e), rows = new Map(), officials = new Map(), entrants = new Map()
  const reasons = [], failedLocks = new Set()
  function commit(a) {
    kernel.add(a)
    rows.set(a.matchId, a)
    push(officials, a.refId, a)
    for (const t of matches.get(a.matchId).possible) push(entrants, t, a)
  }
  for (const m of e.matches) {
    const lock = e.locks[m.id]
    if (!lock) continue
    if (lock.matchId !== m.id || !kernel.canPlace(lock)) {
      failedLocks.add(m.id)
      reasons.push(...kernel.issues(lock).map(issue => m.id + ' · ' + issue.message))
      continue
    }
    commit({ ...lock })
  }
  if (reserve) {
    for (const a of [...prior.values()].sort(sortTime)) {
      if (!matches.has(a.matchId) || e.locks[a.matchId]) continue
      if (kernel.canPlace(a)) commit({ ...a })
    }
  }

  for (const m of order) {
    if (rows.has(m.id) || failedLocks.has(m.id)) continue
    if (!m.deps.every(id => rows.has(id))) {
      reasons.push(m.id + ' · A prerequisite is unavailable.')
      continue
    }
    const old = prior.get(m.id), pref = prefs.get(m.id)
    const release = Math.max(m.earliest, ...m.deps.map(id => rows.get(id).start + matches.get(id).duration))
    // A referee-only repair can leave all team commitments intact.
    if (old && !basic && reserve) {
      const ids = kernel.candidateRefs(old)
      if (ids.length) {
        commit({ ...old, refId: ids.includes(old.refId) ? old.refId : ids[0] })
        continue
      }
    }
    let best, bestCost = Infinity
    for (const f of e.fields) {
      const a = kernel.earliest(m.id, f.id, release, bestCost)
      if (!a) continue
      let cost = a.start
      if (!basic) {
        // All terms are nonnegative so a field whose earliest free slot
        // exceeds bestCost cannot beat the incumbent.
        if (variant !== 4 && variant !== 6 && pref.field && pref.field.id !== f.id)
          cost += pref.field.venue !== f.venue ? 95 : 35
        let low = Infinity, high = -Infinity
        for (const t of m.possible) {
          let last
          for (const prev of entrants.get(t) || []) {
            if (day(prev.start) === day(a.start) && prev.start < a.start &&
                (!last || prev.start > last.start)) last = prev
          }
          if (!last) continue
          const gap = a.start - last.start - matches.get(last.matchId).duration
          low = Math.min(low, gap)
          high = Math.max(high, gap)
          if (fields.get(last.fieldId).venue !== f.venue) cost += e.travel
        }
        if (high >= low) cost += (high - low) * .25
        if (old && reserve) cost += Math.abs(old.start - a.start) + (old.fieldId === f.id ? 0 : 20)
      }
      if (cost < bestCost) {
        bestCost = cost
        best = a
      }
    }
    if (!best) {
      reasons.push(m.id + ' · No free field and official on this time grid before the deadline with the existing assignments.')
      continue
    }
    if (!basic) {
      // Balance minutes, counting a same-day venue transfer as extra work.
      let least = Infinity
      for (const refId of kernel.candidateRefs(best)) {
        const work = officials.get(refId) || []
        let load = 0
        for (const other of work) {
          const today = day(other.start) === day(best.start)
          load += matches.get(other.matchId).duration * (today ? 2 : 1)
          if (today && fields.get(other.fieldId).venue !== fields.get(best.fieldId).venue) load += e.travel
        }
        if (load < least) {
          least = load
          best.refId = refId
        }
      }
    }
    commit(best)
  }
  return {
    schedule: [...rows.values()].sort(sortTime),
    unscheduled: e.matches.filter(m => !rows.has(m.id)).map(m => m.id),
    reasons
  }
}

// Score only complete comparisons. Missing assignments and then changed
// commitments are lexicographically more important than convenience costs.
function objective(e, matches, fields, prior, candidate) {
  const byTeam = new Map(), byDay = new Map(), refs = new Map()
  let changes = 0, shift = 0, transfers = 0, wait = 0, late = 0, longest = 0
  for (const a of candidate.schedule) {
    const m = matches.get(a.matchId), old = prior.get(a.matchId)
    if (old && !same(a,old)) {
      changes++
      shift += Math.abs(old.start - a.start)
    }
    const d = day(a.start)
    if (d > day(m.earliest)) late++
    byDay.set(d, Math.max(a.start + m.duration - d*1440, byDay.get(d) || 0))
    refs.set(a.refId, (refs.get(a.refId) || 0) + m.duration)
    for (const t of m.possible) {
      const prev = byTeam.get(t)
      if (prev && day(prev.start) === d) {
        const extra = Math.max(0, a.start - prev.start - matches.get(prev.matchId).duration - e.rest)
        wait += extra
        longest = Math.max(longest, extra)
        if (fields.get(prev.fieldId).venue !== fields.get(a.fieldId).venue) transfers++
      }
      byTeam.set(t,a)
    }
  }
  const loads = e.refs.map(r => refs.get(r.id) || 0)
  const spread = loads.length ? Math.max(...loads)-Math.min(...loads) : 0
  const dayEnds = [...byDay.values()].reduce((sum,t) => sum+t,0)
  return [candidate.unscheduled.length, changes, late,
    shift + dayEnds*4 + longest*2 + wait/Math.max(1,e.teams.length) +
    transfers*e.travel + spread*.5]
}

function better(a,b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]
  return false
}

// Equal-time, equal-length games can exchange pitches within a park without
// moving people or changing any rest intervals. Rotate opposite ways at
// adjacent venues, and only commit a complete, legal permutation.
function rotatePitches(e, matches, fields, result) {
  const kernel = makeKernel(e,result.schedule)
  const rows = byMatch(result.schedule)
  for (const [i,venue] of e.venues.entries()) {
    const pitches = e.fields.filter(f => f.venue === venue.id)
    if (pitches.length < 2) continue
    const groups = new Map()
    for (const a of result.schedule) {
      if (fields.get(a.fieldId).venue === venue.id) push(groups,a.start,a)
    }
    let wave = 0
    for (const games of groups.values()) {
      if (games.length !== pitches.length ||
          games.some(a => matches.get(a.matchId).duration !== matches.get(games[0].matchId).duration)) continue
      const offset = wave++ % pitches.length
      if (!offset) continue
      for (const a of games) kernel.remove(a.matchId)
      const rotated = games.map(a => {
        const from = pitches.findIndex(f => f.id === a.fieldId)
        const to = (from + (i%2 ? -offset : offset) + pitches.length) % pitches.length
        return {...a, fieldId:pitches[to].id}
      })
      let legal = true
      for (const a of rotated) {
        if (!kernel.canPlace(a)) { legal = false; break }
        kernel.add(a)
      }
      if (legal) for (const a of rotated) rows.set(a.matchId,a)
      else for (const a of games) kernel.add(a)
    }
  }
  return {...result, schedule:[...rows.values()].sort(sortTime)}
}

/**
 * Sequential reconstructs in kickoff order. Greedy additionally reserves
 * every still-legal original assignment. Both choose first available referee
 * at the earliest legal kickoff. Optimized compares seven list strategies.
 * The caller must inspect unscheduled before accepting a solution.
 */
export function schedule(e, {mode = 'optimized', base = []} = {}) {
  const matches = keyed(e.matches), fields = keyed(e.fields), prior = byMatch(base)
  if (mode === 'sequential' || mode === 'greedy')
    return extend(e,matches,fields,prior,0,true,mode === 'greedy')
  if (mode !== 'optimized') throw new RangeError('Unknown scheduling mode ' + mode)
  let winner, best
  for (let i=0; i<7; i++) {
    const run = extend(e,matches,fields,prior,i,false,prior.size > 0 && i < 4)
    const score = objective(e,matches,fields,prior,run)
    if (!winner || better(score,best)) {
      winner = run
      best = score
    }
    if (prior.size === e.matches.length && !best[0] && !best[1]) break
  }
  if (!prior.size && !winner.unscheduled.length && !Object.keys(e.locks).length &&
      !e.closures.length && !Object.keys(e.late).length && !Object.keys(e.scores || {}).length)
    return rotatePitches(e, matches, fields, winner)
  return winner
}
