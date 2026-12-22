import { makeKernel } from './constraints.mjs'

const index = (rows, key = 'id') => new Map(rows.map(row => [row[key], row]))
const order = (a, b) => a.start - b.start || a.matchId.localeCompare(b.matchId)
const day = t => Math.floor(t / 1440)
const clock = t => (['Sat', 'Sun'][day(t)] || 'Day ' + (day(t) + 1)) + ' ' +
  (Math.floor(t / 60) % 12 || 12) + ':' + String(t % 60).padStart(2, '0') + (t % 1440 < 720 ? ' AM' : ' PM')
const validMinute = t => Number.isSafeInteger(t) && t >= 0
const same = (a, b) => a && b && a.fieldId === b.fieldId && a.refId === b.refId && a.start === b.start

// Time moves only forward. A weather closure can interrupt an unscored game.
// In that case schedule the entire fixture again, never silently truncate it.
export function applyIncident(e, schedule, incident) {
  const byMatch = index(schedule, 'matchId')
  const locks = { ...e.locks }, closures = [...e.closures], late = { ...e.late }
  const { type, start, end, fieldIds, teamId, matchId, extra } = incident
  let cutoff, interrupted = () => false
  if (type === 'weather' || type === 'field') {
    if (!validMinute(start) || !validMinute(end) || end <= start)
      throw new RangeError('Choose a closure ending after it starts.')
    if (!Array.isArray(fieldIds) || !fieldIds.length || fieldIds.some(id => !e.fields.some(f => f.id === id)))
      throw new RangeError('Choose at least one listed field.')
    for (const fieldId of new Set(fieldIds)) closures.push({ fieldId, start, end })
    cutoff = start
    interrupted = (a, m) => fieldIds.includes(a.fieldId) && a.start + m.duration > start
  } else if (type === 'late') {
    const starts = e.matches.filter(m => m.possible.includes(teamId) && byMatch.has(m.id))
      .map(m => byMatch.get(m.id).start)
    if (!validMinute(start) || !starts.length || !e.teams.some(t => t.id === teamId))
      throw new RangeError('Choose a scheduled team and a valid arrival time.')
    late[teamId] = Math.max(late[teamId] || 0, start)
    cutoff = Math.min(...starts, start)
  } else if (type === 'overrun') {
    const game = e.matches.find(m => m.id === matchId), fixture = byMatch.get(matchId)
    if (!game || !fixture || !validMinute(extra) || !extra)
      throw new RangeError('Choose a scheduled match and a positive number of extra minutes.')
    if (e.scores?.[matchId]) throw new RangeError('A completed game cannot be extended. Choose a game still in progress.')
    cutoff = fixture.start + game.duration
    locks[matchId] ??= { ...fixture }
  } else {
    throw new RangeError('Choose weather, field closure, late arrival or overrun.')
  }
  const matches = e.matches.map(m => {
    const a = byMatch.get(m.id)
    if (a && (e.scores?.[m.id] || (a.start < cutoff && !interrupted(a, m)))) {
      locks[m.id] ??= { ...a }
    }
    return { ...m,
      earliest: locks[m.id] ? m.earliest : Math.max(cutoff, m.earliest),
      duration: m.duration + (type === 'overrun' && m.id === matchId ? extra : 0)
    }
  })
  return { ...e, matches, locks, closures, late }
}

// For unresolved rounds the kernel protects every possible entrant. Report
// conservative rest using the very same participant sets as the schedule.
export function measurePlan(event, before, schedule) {
  const fixtures = index(event.matches), fields = index(event.fields), old = index(before, 'matchId')
  const last = new Map(), credits = new Map()
  let minRest = Infinity
  const data = { changed: 0, finish: 0, fairness: 100, shift: 0, totalDelay: 0,
    maxDelay: 0, fieldChanges: 0, refChanges: 0, venueChanges: 0, spillover: 0 }
  for (const a of [...schedule].sort(order)) {
    const prior = old.get(a.matchId), m = fixtures.get(a.matchId)
    const end = a.start + m.duration, venue = fields.get(a.fieldId).venue
    data.finish = Math.max(data.finish, end)
    if (!same(a, prior)) data.changed++
    if (prior) {
      const shift = a.start - prior.start
      data.shift += Math.abs(shift)
      data.totalDelay += Math.max(0, shift)
      data.maxDelay = Math.max(data.maxDelay, shift)
      data.fieldChanges += +(prior.fieldId !== a.fieldId)
      data.refChanges += +(prior.refId !== a.refId)
      data.venueChanges += +(fields.get(prior.fieldId).venue !== venue)
      data.spillover += +(day(a.start) > day(prior.start))
    }
    for (const id of m.possible) {
      const previous = last.get(id)
      if (previous && day(previous.start) === day(a.start)) {
        const rest = a.start - previous.end - (previous.venue === venue ? 0 : event.travel)
        minRest = Math.min(minRest, rest)
        const record = credits.get(id) || { sum: 0, count: 0 }
        record.sum += event.rest ? Math.max(0, Math.min(100, 50 * rest / event.rest)) : 100
        record.count++
        credits.set(id, record)
      }
      last.set(id, { start: a.start, end, venue })
    }
  }
  const scores = [...credits.values()].map(r => r.sum / r.count)
  if (scores.length) {
    const mean = scores.reduce((x, y) => x + y, 0) / scores.length
    data.fairness = Math.round(10 * (0.75 * mean + 0.25 * Math.min(...scores))) / 10
  }
  data.minRest = Number.isFinite(minRest) ? minRest : null
  return data
}

// Propagate hard latest-start bounds backwards over the dependency DAG.
// This lower bound on tail length omits travel, so it cannot rule out a
// legal same-site finish. Games outside the DAG still compete in the kernel.
function bounds(e, fixtures) {
  const latest = new Map(), visiting = new Set()
  const children = new Map(e.matches.map(m => [m.id, []]))
  for (const m of e.matches) for (const parent of m.deps) children.get(parent).push(m)
  function visit(m) {
    if (visiting.has(m.id)) throw new RangeError('Circular dependency at ' + m.id)
    if (latest.has(m.id)) return latest.get(m.id)
    visiting.add(m.id)
    let end = e.deadline
    for (const c of children.get(m.id)) {
      const shared = c.possible.some(t => m.possible.includes(t))
      end = Math.min(end, visit(c) - (shared ? e.rest : 0))
    }
    const result = Math.min(end - m.duration, e.locks[m.id]?.start ?? Infinity)
    visiting.delete(m.id)
    latest.set(m.id, result)
    return result
  }
  for (const m of fixtures.values()) visit(m)
  return latest
}

function disruptionCost(m) {
  return 90 * m.changed + m.shift + 50 * m.venueChanges + 5 * m.refChanges + 500 * m.spillover
}

function compare(preference) {
  return (x, y) => {
    const a = x.metrics, b = y.metrics
    if (preference === 'finish') return a.finish - b.finish || a.maxDelay - b.maxDelay ||
      a.shift - b.shift || disruptionCost(a) - disruptionCost(b)
    if (preference === 'rest') return b.fairness - a.fairness || disruptionCost(a) - disruptionCost(b)
    return a.spillover - b.spillover || a.changed - b.changed ||
      disruptionCost(a) - disruptionCost(b) || b.fairness - a.fairness || a.finish - b.finish
  }
}

// Relax flexible fixtures against one another. The earliest possible start
// against locks alone is an optimistic bound even for off-grid moves. Every
// suffix of games sharing a participant must still fit serially, plus rest.
function capacityProof(event) {
  const kernel = makeKernel({ ...event, step: 1 }, Object.values(event.locks))
  const groups = new Map()
  for (const m of event.matches) {
    const release = Math.min(...event.fields.map(f =>
      kernel.earliest(m.id, f.id, m.earliest)?.start ?? Infinity))
    if (!Number.isFinite(release)) {
      const arrivals = m.possible.map(id => event.late[id] || 0)
      return m.id + ' has no eligible field and referee for ' + m.duration +
        ' minutes between ' + clock(Math.max(m.earliest, ...arrivals)) + ' and the ' +
        clock(event.deadline) + ' deadline, even with all movable games removed.'
    }
    for (const id of m.possible) {
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id).push({ release, duration: m.duration })
    }
  }
  for (const [id, games] of groups) {
    games.sort((a, b) => b.release - a.release)
    let needed = 0
    for (const [i, game] of games.entries()) {
      needed += game.duration + (i > 0 ? event.rest : 0)
      const deficit = game.release + needed - event.deadline
      if (deficit > 0) {
        const name = event.teams.find(t => t.id === id)?.name || id
        return name + ' must be kept available for ' + (i + 1) + ' possible games from ' +
          clock(game.release) + '. Play and rest alone need ' + needed + ' minutes. The ' +
          clock(event.deadline) + ' deadline leaves a shortfall of at least ' + deficit + ' minutes.'
      }
    }
  }
}

function blockerAdvice(event, kernel, missing, latest) {
  const reasons = []
  const proof = capacityProof(event)
  if (proof) reasons.push(proof)
  for (const m of missing.slice(0, 3)) {
    const from = Math.max(m.earliest, ...m.possible.map(id => event.late[id] || 0))
    const until = latest.get(m.id)
    if (from > until) {
      reasons.push(m.id + ' cannot kick off until ' + clock(from) + ', after its latest start of ' +
        clock(until) + '. Revisit arrival times, downstream locks or the event deadline.')
      continue
    }
    const counts = new Map()
    for (const field of event.fields) {
      for (let start = Math.ceil(from / event.step) * event.step; start <= until; start += event.step) {
        const a = { matchId: m.id, fieldId: field.id, refId: event.refs[0]?.id, start }
        if (kernel.candidateRefs(a).length) continue
        const issue = kernel.issues(a)[0]
        const label = issue?.message || 'No referee can cover this kickoff.'
        counts.set(label, (counts.get(label) || 0) + 1)
      }
    }
    const sample = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([msg]) => msg)
    reasons.push(m.id + ' needs ' + m.duration + ' minutes with a kickoff between ' + clock(from) +
      ' and ' + clock(until) + '. ' + sample.join(' '))
  }
  reasons.push('The search found no full repair. Try reopening a field sooner, releasing a future lock or extending the playing window.')
  return reasons
}

// Deterministic large-neighborhood search. Start by moving only broken
// fixtures, then relax chains of later commitments, finally allow a full
// forward rebuild. Never relax historical games or explicit locks.
export function recover(input, before, incident) {
  let event
  try { event = applyIncident(input, before, incident) }
  catch (error) {
    if (error instanceof RangeError) return { event: input, plans: [], reasons: [error.message] }
    throw error
  }
  const e = event, base = index(before, 'matchId'), fixtures = index(e.matches), fields = index(e.fields)
  const fixed = Object.values(e.locks), pinned = makeKernel(e, fixed)
  const failures = []
  for (const a of fixed) {
    for (const issue of pinned.issues(a)) {
      failures.push('Locked match ' + a.matchId + ' · ' + issue.message)
    }
  }
  if (failures.length) {
    failures.push('Existing commitments conflict with the incident. Change the incident or release only future, unplayed locks before trying again.')
    return { event, plans: [], reasons: failures }
  }
  const latest = bounds(e, fixtures)
  const affected = new Set(), flexible = []
  for (const a of [...before].sort(order)) {
    if (e.locks[a.matchId]) continue
    flexible.push(a)
    if (pinned.canPlace(a)) pinned.add(a)
    else affected.add(a.matchId)
  }
  for (const m of e.matches) if (!base.has(m.id)) affected.add(m.id)
  const chain = new Set(affected)
  const affectedGroups = new Map()
  for (const id of affected) {
    const m = fixtures.get(id)
    affectedGroups.set(m.division, Math.min(affectedGroups.get(m.division) ?? Infinity, base.get(id)?.start ?? 0))
  }
  for (const a of flexible) {
    const m = fixtures.get(a.matchId)
    if (a.start >= affectedGroups.get(m.division) || m.deps.some(id => chain.has(id))) chain.add(m.id)
  }
  const candidates = [], seen = new Set()
  let bestFailure
  function remember(rows) {
    const schedule = [...rows].sort(order)
    const key = JSON.stringify(schedule.map(a => [a.matchId, a.start, a.fieldId, a.refId]))
    if (seen.has(key)) return
    seen.add(key)
    candidates.push({ schedule, metrics: measurePlan(e, before, schedule), unscheduled: [] })
  }

  function attempt(neighborhood, style, variant = 0) {
    const rows = [...fixed, ...flexible.filter(a => !neighborhood.has(a.matchId))]
    const engine = makeKernel(e, rows)
    const remaining = new Set(neighborhood), missing = []
    const loads = new Map()
    for (const a of rows) loads.set(a.refId, (loads.get(a.refId) || 0) + 1)
    const jobs = [...remaining].map(id => fixtures.get(id))
    const priority = m => {
      const start = base.get(m.id)?.start ?? m.earliest
      if (variant === 1) return Math.max(start, m.earliest, ...m.possible.map(id => e.late[id] || 0))
      if (variant === 2) return latest.get(m.id) + start / 10000
      return start
    }
    jobs.sort((a, b) => priority(a) - priority(b) || (variant % 2 ? -1 : 1) * a.id.localeCompare(b.id))
    while (remaining.size) {
      const m = jobs.find(m => remaining.has(m.id) && m.deps.every(id => !remaining.has(id)))
      if (!m) break
      remaining.delete(m.id)
      const old = base.get(m.id)
      const until = latest.get(m.id)
      let chosen = null, bestCost = Infinity
      if (style === 'keep' && old && old.start <= until && engine.canPlace(old)) {
        chosen = old
      } else {
        const refLoad = id => (loads.get(id) || 0) - (id === old?.refId ? 1000 : 0)
        const from = m.earliest, target = old?.start ?? from
        for (const f of e.fields) {
          const starts = [from]
          if (style !== 'fast' && target > from) starts.push(target)
          if (style === 'balance') starts.push(Math.max(from, target + e.rest))
          let previousStart = -1
          for (const lower of starts) {
            const a = engine.earliest(m.id, f.id, lower, until)
            if (!a || a.start === previousStart) continue
            previousStart = a.start
            const refs = engine.candidateRefs(a)
            a.refId = refs.reduce((best, id) => refLoad(id) < refLoad(best) ? id : best, a.refId)
            const delta = a.start - target
            const relocation = old?.fieldId === f.id ? 0 : fields.get(old?.fieldId)?.venue === f.venue ? 4 : 20
            let cost = style === 'fast' ? a.start + relocation / 100 :
              Math.abs(delta) + (delta < 0 ? 1.2 * -delta : 0) + relocation + (a.refId === old?.refId ? 0 : 5)
            if (style === 'balance') {
              for (const b of rows) {
                if (day(a.start) !== day(b.start)) continue
                const other = fixtures.get(b.matchId)
                if (!other.possible.some(t => m.possible.includes(t))) continue
                const gap = a.start > b.start ? a.start - b.start - other.duration : b.start - a.start - m.duration
                const travel = fields.get(b.fieldId).venue === f.venue ? 0 : e.travel
                cost += 1.5 * Math.max(0, 2 * e.rest - gap + travel)
              }
            }
            if (cost < bestCost) { chosen = a; bestCost = cost }
          }
        }
      }
      // A cancelled pitch can leave one division with many games and no
      // space except the end of the day. Trade an occupied slot for a legal
      // later one on another division's schedule. Both changes are checked
      // together and committed atomically in this trial.
      if (style === 'swap' && old && (!chosen || chosen.start - old.start > e.rest * 2)) {
        const victims = rows.filter(a => !e.locks[a.matchId] && !affected.has(a.matchId) &&
          same(a, base.get(a.matchId)) && a.start >= old.start &&
          a.start <= Math.min(until, old.start + 2 * m.duration))
        victims.sort((a, b) => a.start - b.start ||
          Number(fields.get(a.fieldId).venue !== fields.get(old.fieldId).venue) -
          Number(fields.get(b.fieldId).venue !== fields.get(old.fieldId).venue))
        for (const victim of victims) {
          engine.remove(victim.matchId)
          const replacement = { ...victim, matchId: m.id }
          const officials = engine.candidateRefs(replacement)
          if (officials.length) {
            replacement.refId = officials.includes(old.refId) ? old.refId : officials[0]
            engine.add(replacement)
            let landing
            for (const f of e.fields) {
              const next = engine.earliest(victim.matchId, f.id, victim.start, latest.get(victim.matchId))
              if (next && day(next.start) === day(victim.start) && (!landing || next.start < landing.start))
                landing = next
            }
            engine.remove(m.id)
            if (landing) {
              if (engine.canPlace({ ...landing, refId: victim.refId }) && victim.refId !== replacement.refId)
                landing.refId = victim.refId
              rows[rows.indexOf(victim)] = landing
              loads.set(victim.refId, loads.get(victim.refId) - 1)
              loads.set(landing.refId, (loads.get(landing.refId) || 0) + 1)
              engine.add(landing)
              chosen = replacement
              break
            }
          }
          engine.add(victim)
        }
      }
      if (!chosen) {
        missing.push(m)
      } else {
        rows.push(chosen)
        engine.add(chosen)
        loads.set(chosen.refId, (loads.get(chosen.refId) || 0) + 1)
      }
    }
    if (!missing.length && !remaining.size && rows.length === e.matches.length) {
      remember(rows)
    } else if (!bestFailure || rows.length > bestFailure.count) {
      bestFailure = { engine, missing, count: rows.length }
    }
  }

  if (!affected.size) remember([...fixed, ...flexible])
  else {
    const all = new Set([...affected, ...flexible.map(a => a.matchId)])
    attempt(affected, 'keep')
    attempt(affected, 'fast')
    attempt(affected, 'balance')
    attempt(affected, 'swap')
    attempt(chain, 'keep')
    attempt(chain, 'fast')
    attempt(chain, 'balance')
    attempt(all, 'keep')
    attempt(all, 'fast')
    attempt(all, 'fast', 1)
    if (candidates.length < 3) {
      attempt(all, 'balance')
      attempt(all, 'fast', 2)
      attempt(chain, 'fast', 1)
    }
  }
  if (!candidates.length) return {
    event, plans: [], reasons: blockerAdvice(e, bestFailure.engine, bestFailure.missing, latest)
  }
  const plans = []
  for (const goal of ['keep', 'finish', 'rest']) {
    candidates.sort(compare(goal))
    const best = candidates.find(c => !plans.some(p => JSON.stringify(p.metrics) === JSON.stringify(c.metrics)))
    if (!best) break
    const m = best.metrics, current = plans[0]?.metrics
    const name = goal === 'keep' ? 'Least disruption' :
      goal === 'rest' ? (m.fairness > current.fairness ? 'Balanced rest' : 'Alternate layout') :
      m.finish < current.finish ? 'Earliest finish' :
      m.maxDelay < current.maxDelay ? 'Shorter delays' :
      m.shift < current.shift ? 'Less time shifted' : 'Alternate timing'
    plans.push({ ...best, name })
  }
  return { event, plans, reasons: [] }
}
