// Dynamic constraint index. The event is fixed for the lifetime of a kernel.
// add and remove operate only on the index, never on the supplied schedule.
const keyed = rows => new Map(rows.map(row => [row.id, row]))
const put = (map, id, item) => {
  if (!map.has(id)) map.set(id, new Set())
  map.get(id).add(item)
}
const describeTime = minute => {
  const day = Math.floor(minute / 1440)
  const hr = Math.floor(minute / 60) % 24
  return (['Sat', 'Sun'][day] || 'Day ' + (day + 1)) + ' ' + (hr % 12 || 12) + ':' +
    String(minute % 60).padStart(2, '0') + (hr < 12 ? ' AM' : ' PM')
}

// Either return the proposed kickoff, or a sound lower bound on the next
// possible one. Windows may be unsorted or contain gaps.
function nextWindow(windows, start, duration) {
  let best = Infinity
  for (const [open, close] of windows) {
    const t = Math.max(start, open)
    if (t + duration <= close) {
      if (start === t) return t
      best = Math.min(best, t)
    }
  }
  return best
}

// Build a sparse graph of all potentially shared resources, including every
// unresolved entrant. A shared team supersedes a shared coach for the pair.
function buildGraph(e, teams) {
  const entrants = new Map(), coaches = new Map(), children = new Map()
  for (const m of e.matches) {
    for (const id of m.possible) {
      put(entrants, id, m.id)
      const coach = teams.get(id)?.coach
      if (coach) put(coaches, coach, m.id)
    }
    for (const id of m.deps) put(children, id, m.id)
  }
  return new Map(e.matches.map(m => {
    const adjacent = new Map()
    for (const id of m.possible) {
      const coach = teams.get(id)?.coach
      if (coach) for (const other of coaches.get(coach)) {
        if (other !== m.id && !adjacent.has(other)) adjacent.set(other, { other, coach })
      }
      for (const other of entrants.get(id)) {
        if (other !== m.id) adjacent.set(other, { other, teamId: id })
      }
    }
    return [m.id, { edges: [...adjacent.values()], children: children.get(m.id) || [] }]
  }))
}

// A venue can host several simultaneous games. Counting all games that touch
// the candidate overestimates load if one finishes before another starts.
// Only segment starts can increase the concurrent count.
function saturation(rows, matchId, start, end, capacity) {
  if (capacity < 1) return Infinity
  if (!rows || rows.size < capacity) return 0
  let overlaps = 0
  for (const r of rows) {
    if (r.matchId !== matchId && start < r.end && r.start < end && ++overlaps >= capacity) {
      for (const pivot of rows) {
        if (pivot.matchId === matchId || pivot.start >= end || pivot.end <= start) continue
        const at = Math.max(pivot.start, start)
        let count = 0, firstFree = Infinity
        for (const x of rows) {
          if (x.matchId !== matchId && x.start <= at && x.end > at) {
            firstFree = Math.min(firstFree, x.end)
            if (++count >= capacity) return firstFree
          }
        }
      }
      break
    }
  }
  return 0
}

export function makeKernel(e, schedule = []) {
  const teams = keyed(e.teams), matches = keyed(e.matches), refs = keyed(e.refs)
  const venues = keyed(e.venues), fields = keyed(e.fields), graph = buildGraph(e, teams)
  const assigned = new Map(), byField = new Map(), byVenue = new Map(), byRef = new Map()
  const closed = new Map()
  for (const outage of e.closures) put(closed, outage.fieldId, outage)

  function remove(matchId) {
    const row = assigned.get(matchId)
    if (!row) return
    assigned.delete(matchId)
    byField.get(row.fieldId).delete(row)
    byVenue.get(row.venue).delete(row)
    byRef.get(row.refId).delete(row)
  }
  function add(a) {
    const m = matches.get(a.matchId)
    if (!m) throw new Error('Unknown match ' + a.matchId)
    remove(a.matchId)
    const row = { ...a, venue: fields.get(a.fieldId)?.venue, end: a.start + m.duration }
    assigned.set(a.matchId, row)
    put(byField, row.fieldId, row)
    put(byVenue, row.venue, row)
    put(byRef, row.refId, row)
  }
  for (const a of schedule) add(a)

  // In search mode 0 means legal, otherwise the return value skips a provably
  // blocked interval. Diagnostic mode visits every rule to explain a failure.
  function checkSlot(a, out) {
    const { matchId, fieldId, start } = a
    const m = matches.get(matchId), field = fields.get(fieldId)
    if (!m || !field || !Number.isSafeInteger(start) || start < 0) {
      out?.push({ code: 'assignment', matchId, message: !m ? 'Unknown match.' :
        !field ? 'Choose an existing field.' : 'Kickoff must be a whole minute from Saturday onward.' })
      return Infinity
    }
    const end = start + m.duration
    const lock = e.locks[matchId]
    if (lock && (start !== lock.start || fieldId !== lock.fieldId)) {
      if (!out) return Infinity
      out.push({ code: 'lock', matchId, message: 'Locked at ' + describeTime(lock.start) +
        ' on ' + (fields.get(lock.fieldId)?.name || lock.fieldId) + '.' })
    }
    if (start < m.earliest) {
      if (!out) return m.earliest
      out.push({ code: 'earliest', matchId, message: m.stage + ' starts no earlier than ' + describeTime(m.earliest) + '.' })
    }
    if (end > e.deadline) {
      if (!out) return Infinity
      out.push({ code: 'deadline', matchId, message: 'Finish at ' + describeTime(end) +
        ' exceeds the ' + describeTime(e.deadline) + ' deadline.' })
    }
    const open = nextWindow(field.windows, start, m.duration)
    if (open !== start) {
      if (!out) return open
      out.push({ code: 'window', matchId, message: field.name + ' cannot host all ' + m.duration +
        ' minutes.' + (Number.isFinite(open) ? ' Next opening ' + describeTime(open) + '.' : ' No later opening fits.') })
    }
    for (const x of closed.get(fieldId) || []) {
      if (start < x.end && end > x.start) {
        if (!out) return x.end
        out.push({ code: 'closure', matchId, message: field.name + ' is closed from ' +
          describeTime(x.start) + ' to ' + describeTime(x.end) + '.' })
      }
    }
    for (const x of byField.get(fieldId) || []) {
      if (matchId !== x.matchId && start < x.end && end > x.start) {
        if (!out) return x.end
        out.push({ code: 'field', matchId, otherId: x.matchId, message: field.name + ' hosts ' +
          x.matchId + ' from ' + describeTime(x.start) + ' to ' + describeTime(x.end) + '.' })
      }
    }
    const venue = venues.get(field.venue)
    const free = saturation(byVenue.get(venue.id), matchId, start, end, venue.capacity)
    if (free) {
      if (!out) return free
      out.push({ code: 'capacity', matchId, message: venue.name + ' can host at most ' + venue.capacity +
        ' simultaneous games.' + (Number.isFinite(free) ? ' At capacity until at least ' + describeTime(free) + '.' : '') })
    }
    for (const id of m.possible) {
      if (start < e.late[id]) {
        if (!out) return e.late[id]
        out.push({ code: 'late', matchId, message: (teams.get(id)?.name || id) + ' cannot start before ' + describeTime(e.late[id]) + '.' })
      }
    }
    for (const id of m.deps) {
      const x = assigned.get(id)
      if (x && x.end > start) {
        if (!out) return x.end
        out.push({ code: 'dependency', matchId, otherId: id, message: 'Wait for ' + id + ' to finish at ' + describeTime(x.end) + '.' })
      }
    }
    const node = graph.get(matchId)
    for (const id of node.children) {
      const x = assigned.get(id)
      if (x && x.start < end) {
        if (!out) return Infinity
        out.push({ code: 'dependency', matchId, otherId: id, message: id + ' needs this result by ' + describeTime(x.start) + '.' })
      }
    }
    for (const edge of node.edges) {
      const x = assigned.get(edge.other)
      if (!x) continue
      const travel = x.venue === field.venue ? 0 : e.travel
      const gap = (edge.teamId ? e.rest : 0) + travel
      if (start < x.end + gap && x.start < end + gap) {
        if (!out) return x.end + gap
        const who = edge.teamId ? (teams.get(edge.teamId)?.name || edge.teamId) : 'Shared coach ' + edge.coach
        const why = edge.teamId ? e.rest + ' min rest' : 'no overlap'
        out.push({ code: edge.teamId ? 'rest' : 'coach', matchId, otherId: x.matchId,
          message: who + ' needs ' + why + (travel ? ' + ' + travel + ' min travel' : '') +
            ' around ' + x.matchId + ' (' + describeTime(x.start) + ' to ' + describeTime(x.end) + ').' })
      }
    }
    return 0
  }

  function checkRef(a, ref, out) {
    const { matchId, fieldId, start } = a
    if (!ref) {
      out?.push({ code: 'ref', matchId, message: 'Assign a listed referee.' })
      return Infinity
    }
    const duration = matches.get(matchId).duration
    const lock = e.locks[matchId]
    if (lock && ref.id !== lock.refId) {
      if (!out) return Infinity
      out.push({ code: 'lock', matchId, message: 'Referee assignment is locked to ' + (refs.get(lock.refId)?.name || lock.refId) + '.' })
    }
    const open = nextWindow(ref.windows, start, duration)
    if (open !== start) {
      if (!out) return open
      out.push({ code: 'refWindow', matchId, message: ref.name + ' is off shift for at least part of this match.' })
    }
    for (const x of byRef.get(ref.id) || []) {
      if (x.matchId === matchId) continue
      const travel = x.venue === fields.get(fieldId).venue ? 0 : e.travel
      const gap = e.refRest + travel
      if (start < x.end + gap && x.start < start + duration + gap) {
        if (!out) return x.end + gap
        out.push({ code: 'refRest', matchId, otherId: x.matchId, message: ref.name + ' needs ' + e.refRest +
          ' min rest' + (travel ? ' + ' + travel + ' min travel' : '') + ' around ' + x.matchId +
          ' (' + describeTime(x.start) + ' to ' + describeTime(x.end) + ').' })
      }
    }
    return 0
  }
  function issues(a) {
    const out = []
    if (checkSlot(a, out) === 0) checkRef(a, refs.get(a.refId), out)
    return out
  }
  function canPlace(a) {
    return checkSlot(a) === 0 && checkRef(a, refs.get(a.refId)) === 0
  }
  function candidateRefs(a) {
    if (checkSlot(a)) return []
    const ids = []
    for (const ref of e.refs) if (!checkRef(a, ref)) ids.push(ref.id)
    return ids
  }
  function earliest(matchId, fieldId, from = 0, latestStart = Infinity) {
    const match = matches.get(matchId)
    if (!match || !fields.has(fieldId)) return null
    const lock = e.locks[matchId]
    if (lock) return lock.fieldId === fieldId && lock.start >= from &&
      lock.start <= latestStart && canPlace(lock) ? { ...lock } : null
    const step = e.step || 1
    const last = Math.min(latestStart, e.deadline - match.duration)
    const a = { matchId, fieldId, refId: '', start: 0 }
    let t = Math.max(0, from, match.earliest)
    while ((a.start = Math.ceil(t / step) * step) <= last) {
      const blocked = checkSlot(a)
      if (blocked) { t = blocked; continue }
      t = Infinity
      for (const ref of e.refs) {
        const retry = checkRef(a, ref)
        if (!retry) {
          a.refId = ref.id
          return a
        }
        t = Math.min(t, retry)
      }
    }
    return null
  }
  return { add, remove, issues, canPlace, candidateRefs, earliest }
}

// Enumerate a legal replacement per time and field. Referee-only swaps are
// offered first if the requested field/time could be saved that way.
export function alternatives(e, s, a, limit = 4) {
  const m = e.matches.find(x => x.id === a.matchId)
  if (!m || e.locks[a.matchId] || limit <= 0 || !Number.isFinite(a.start)) return []
  const kernel = makeKernel(e, s), options = []
  const original = s.find(x => x.matchId === a.matchId)
  const venue = e.fields.find(x => x.id === a.fieldId)?.venue
  const step = e.step || 1
  for (const field of e.fields) {
    const times = new Set([a.start])
    for (let t = Math.ceil(m.earliest / step) * step; t + m.duration <= e.deadline; t += step) times.add(t)
    for (const start of times) {
      if (original && original.fieldId === field.id && original.start === start &&
          (a.start !== start || a.fieldId !== field.id)) continue
      const move = { matchId: a.matchId, fieldId: field.id, refId: a.refId, start }
      const exact = a.start === start && a.fieldId === field.id
      const ids = kernel.candidateRefs(move)
      if (exact && ids.includes(a.refId)) continue
      if (!ids.includes(a.refId)) move.refId = ids.find(id => !original ||
        start !== original.start || field.id !== original.fieldId || id !== original.refId)
      if (!move.refId) continue
      const cost = Math.abs(start - a.start) + (field.id === a.fieldId ? 0 : field.venue === venue ? 4 : 12) +
        (move.refId === a.refId ? 0 : 2) + (start < a.start ? 1 : 0)
      options.push({ cost, move })
    }
  }
  return options.sort((x,y) => x.cost - y.cost).slice(0, limit).map(row => row.move)
}
