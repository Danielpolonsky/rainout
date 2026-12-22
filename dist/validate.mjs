// Whole-schedule audit, deliberately independent of the search engine. No
// candidate lists, occupancy caches, sorting assumptions or solver imports.
const minute = n => Number.isSafeInteger(n) && n >= 0
const includes = (windows, start, end) =>
  windows?.some(([from, to]) => from <= start && end <= to)
const common = (a, b) => {
  for (const id of a) if (b.has(id)) return id
}

/** Return every detected issue. An empty array certifies a complete schedule. */
export function validate(event, schedule) {
  const issues = []
  const fail = (code, message, matchId, otherId) =>
    issues.push({code, message, matchId, ...(otherId != null ? {otherId} : {})})

  if (!Array.isArray(schedule) || !event ||
      !['teams','matches','fields','venues','refs'].every(k => Array.isArray(event[k]))) {
    fail('format', 'Expected a tournament and a list of assignments.')
    return issues
  }
  for (const rule of ['rest','travel','refRest','deadline']) {
    if (!minute(event[rule])) fail('rule', 'Set ' + rule + ' to a nonnegative number of whole minutes.')
  }
  const tables = {}
  for (const key of ['teams','matches','fields','venues','refs']) {
    const table = tables[key] = new Map()
    for (const item of event[key]) {
      if (!item?.id || table.has(item.id)) {
        fail('identity', key + ' contains a missing or repeated ID (' + item?.id + ').')
      } else table.set(item.id, item)
    }
  }
  const {matches, fields, venues, refs, teams} = tables
  const {late = {}, locks = {}, closures = []} = event
  for (const v of venues.values()) {
    if (!minute(v.capacity)) fail('capacity', 'Invalid venue capacity for ' + v.id + '.')
  }
  for (const f of fields.values()) {
    if (!venues.has(f.venue)) fail('venue', f.id + ' refers to an unknown venue.')
  }
  for (const resource of [...fields.values(), ...refs.values()]) {
    if (!Array.isArray(resource.windows) || resource.windows.some(w =>
      !Array.isArray(w) || !minute(w[0]) || !minute(w[1]) || w[0] >= w[1])) {
      fail('window', 'Invalid availability interval for ' + resource.id + '.')
    }
  }
  for (const block of closures) {
    if (!fields.has(block?.fieldId) || !minute(block.start) || !minute(block.end) || block.start >= block.end) {
      fail('closure', 'Check the field and times of the closure for ' + block?.fieldId + '.')
    }
  }
  for (const [id, arrival] of Object.entries(late)) {
    if (!teams.has(id) || !minute(arrival)) fail('arrival', 'Invalid late arrival for ' + id + '.')
  }
  for (const id of Object.keys(locks)) {
    if (!matches.has(id)) fail('lock', 'Unknown locked match ' + id + '.', id)
  }
  if (issues.length) return issues // Invalid rules make comparisons unreliable.

  const seen = new Set()
  const games = new Map()
  for (const row of schedule) {
    const id = row?.matchId
    const m = matches.get(id)
    if (!m) {
      fail('unknown', 'No match with ID ' + id + ' exists.', id)
      continue
    }
    if (seen.has(id)) {
      fail('duplicate', id + ' appears more than once.', id)
      continue
    }
    seen.add(id)
    const {start, fieldId, refId} = row
    const field = fields.get(fieldId), ref = refs.get(refId)
    if (!field) fail('field', id + ' has no valid field.', id)
    if (!ref) fail('referee', id + ' has no valid referee.', id)
    const pinned = locks[id]
    if (pinned && (start !== pinned.start || fieldId !== pinned.fieldId ||
        refId !== pinned.refId || (pinned.matchId != null && pinned.matchId !== id))) {
      fail('lock', id + ' must keep the locked kickoff, field and referee.', id)
    }
    if (!minute(start) || !minute(m.duration) || !m.duration || !minute(m.earliest ?? 0)) {
      fail('time', 'Check kickoff, duration and release time for ' + id + '.', id)
      continue
    }
    const end = start + m.duration
    if (end > event.deadline) fail('deadline', id + ' ends ' + (end - event.deadline) + ' minutes past the deadline.', id)
    if (start < m.earliest) fail('earliest', id + ' starts ' + (m.earliest - start) + ' minutes before release.', id)
    if (field && !includes(field.windows, start, end)) {
      fail('field-window', id + ' falls outside ' + (field.name ?? fieldId) + ' availability.', id)
    }
    if (ref && !includes(ref.windows, start, end)) {
      fail('ref-window', (ref.name ?? refId) + ' is unavailable for all or part of ' + id + '.', id)
    }
    if (closures.some(c => c.fieldId === fieldId && c.start < end && start < c.end)) {
      fail('closed', (field?.name ?? fieldId) + ' is closed during ' + id + '.', id)
    }
    // Include known entrants even if the input accidentally omitted one from
    // the possibility list. Unknown bracket entrants still reserve resources.
    const participants = new Set([...(m.possible ?? []), m.home, m.away].filter(x => x != null))
    const coaches = new Set()
    if (!participants.size || (m.home != null && m.home === m.away)) {
      fail('participants', 'Check eligible opponents for ' + id + '.', id)
    }
    for (const teamId of participants) {
      const team = teams.get(teamId)
      if (!team) fail('team', 'Unknown team ' + teamId + ' in ' + id + '.', id)
      if (team?.coach) coaches.add(team.coach)
      if (start < late[teamId]) {
        fail('late', (team?.name ?? teamId) + ' arrives ' + (late[teamId] - start) + ' minutes after kickoff.', id)
      }
    }
    games.set(id, {id, start, end, fieldId, venue: field?.venue, refId, participants, coaches, deps:m.deps ?? []})
  }
  for (const id of matches.keys()) {
    if (!seen.has(id)) fail('missing', id + ' has no assignment.', id)
  }
  const ordered = [...games.values()].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
  for (let i = 0; i < ordered.length; i++) {
    const game = ordered[i]
    for (const dep of game.deps) {
      const previous = games.get(dep)
      if (!previous || previous.end > game.start) {
        fail('dependency', game.id + ' requires a completed ' + dep + ' before kickoff.', game.id, dep)
      }
    }
    // Occupancy can only increase at a kickoff. Count all intervals covering
    // this instant, including the game itself, with finishes excluded.
    let occupied = 1
    const venue = venues.get(game.venue)
    for (let j = 0; j < i; j++) {
      const prior = ordered[j]
      const gap = game.start - prior.end
      if (gap < 0 && prior.venue === game.venue) occupied++
      if (gap < 0 && prior.fieldId === game.fieldId) {
        fail('overlap', game.id + ' shares a field with ' + prior.id + ' during play.', game.id, prior.id)
      }
      const travel = game.venue === prior.venue ? 0 : event.travel
      const check = (code, who, rest) => {
        const short = rest + travel - gap
        if (short > 0) fail(code, who + ' needs ' + short + ' more minutes between ' + prior.id +
          ' and ' + game.id + (travel ? ' including venue travel.' : '.'), game.id, prior.id)
      }
      if (game.refId === prior.refId) check('ref-rest', refs.get(game.refId)?.name ?? 'Referee', event.refRest)
      if (gap < event.rest + travel) {
        const teamId = common(game.participants, prior.participants)
        if (teamId != null) check('team-rest', teams.get(teamId)?.name ?? teamId, event.rest)
      }
      if (gap < travel) {
        const coach = common(game.coaches, prior.coaches)
        if (coach != null) check('coach', 'Coach ' + coach, 0)
      }
    }
    if (venue && occupied > venue.capacity) {
      fail('capacity', (venue.name ?? venue.id) + ' would host ' + occupied + ' games at kickoff. Capacity is ' +
        venue.capacity + '.', game.id)
    }
  }
  return issues
}
