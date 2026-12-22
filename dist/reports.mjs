import { label, standings } from './formats.mjs'
import { crest } from './ui.mjs'

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]))
const idMap = list => new Map(list.map(item => [item.id, item]))
const dateBase = event => Date.parse(event.date + 'T00:00:00Z')
const dayAt = (event, minute, long = false) => new Date(dateBase(event) + minute * 60000)
  .toLocaleDateString('en-US', {weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric', timeZone: 'UTC'})
const clock = minute => `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${minute % 1440 < 720 ? 'AM' : 'PM'}`
const shortDate = (event, minute) => new Date(dateBase(event) + minute * 60000).toISOString().slice(0, 10)
const stage = m => m.pool ? `Pool ${m.pool} · Round ${m.round || 1}` : m.stage

/** A single sorted snapshot feeds the roster, print sheets and file exports. */
function rows(event, schedule, scope = {}) {
  const fields = idMap(event.fields), refs = idMap(event.refs), venues = idMap(event.venues)
  const matches = idMap(event.matches)
  return schedule.flatMap(a => {
    const m = matches.get(a.matchId)
    if (!m || (scope.teamId && ![m.home, m.away].includes(scope.teamId)) ||
        (scope.refId && a.refId !== scope.refId)) return []
    const field = fields.get(a.fieldId)
    const venue = venues.get(field?.venue)?.name ?? 'Venue pending'
    const location = [venue, field?.name || 'Field pending'].join(' · ')
    const ref = refs.get(a.refId)?.name || 'Unassigned'
    const home = label(event, m, 'home'), away = label(event, m, 'away')
    const score = event.scores[m.id]
    return [{ ...a, m, home, away, score, ref, location, venue, field: field?.name, end: a.start + m.duration }]
  }).sort((a,b) => a.start - b.start || a.fieldId.localeCompare(b.fieldId) || a.matchId.localeCompare(b.matchId))
}

function csvValue(value) {
  const s = String(value ?? '')
  const text = /^[\t\r\n]|^\s*[=+@-]/.test(s) ? "'" + s : s
  return '"' + text.replaceAll('"', '""') + '"'
}

export function scheduleCSV(event, schedule, scope) {
  const values = [['Match ID','Date (Pacific)','Start','End','Duration (min)','Venue','Field','Division','Stage','Home','Away','Referee','Score','Status','Locked']]
  for (const a of rows(event, schedule, scope)) {
    values.push([a.matchId, shortDate(event, a.start), clock(a.start), clock(a.end), a.m.duration,
      a.venue, a.field, a.m.division, stage(a.m), a.home, a.away, a.ref,
      a.score?.join('–'), a.score ? 'Completed' : a.m.home && a.m.away ? 'Scheduled' : 'Awaiting results',
      event.locks[a.matchId] ? 'Yes' : 'No'])
  }
  return values.map(row => row.map(csvValue).join(',')).join('\r\n') + '\r\n'
}

const icsText = value => String(value).replaceAll('\\','\\\\').replace(/\r\n|\n|\r/g,'\\n').replace(/([;,])/g,'\\$1')
const utcStamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0,15) + 'Z'

// Tournament start and end times are Pacific wall-clock readings. Export in
// UTC so an importing device's own time zone cannot change the instant.
const pacific = new Intl.DateTimeFormat('en-US', {timeZone:'America/Los_Angeles', timeZoneName:'longOffset'})
function instant(event, minute) {
  const local = dateBase(event) + minute * 60000
  const offset = pacific.formatToParts(local + 7 * 3600000).find(p => p.type === 'timeZoneName').value
  const [hours, minutes] = offset.slice(4).split(':').map(Number)
  return utcStamp(local + (offset[3] === '-' ? 1 : -1) * (hours * 60 + minutes) * 60000)
}

// RFC 5545 folds physical lines after at most 75 UTF-8 octets.
function foldLine(line) {
  let folded = '', length = 0
  for (const char of line) {
    const cp = char.codePointAt(0)
    const bytes = cp <= 127 ? 1 : cp <= 2047 ? 2 : cp <= 65535 ? 3 : 4
    if (length + bytes > 75) {
      folded += '\r\n '
      length = 1
    }
    folded += char
    length += bytes
  }
  return folded
}

export function scheduleICS(event, schedule, scope, now = Date.now()) {
  const content = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Rainout//Tournament Schedule//EN','CALSCALE:GREGORIAN',
    'X-WR-CALNAME:' + icsText(event.name)]
  for (const a of rows(event, schedule, scope)) {
    const known = Boolean(a.m.home && a.m.away)
    content.push('BEGIN:VEVENT',
      'UID:' + encodeURIComponent([event.name,event.date,a.matchId].join('/')) + '@rainout.local',
      'DTSTAMP:' + utcStamp(now),
      'DTSTART:' + instant(event, a.start),
      'DTEND:' + instant(event, a.end),
      'SUMMARY:' + icsText(`${a.m.division} · ${a.home} vs ${a.away}`),
      'LOCATION:' + icsText(a.location),
      'DESCRIPTION:' + icsText(`${event.name} · ${stage(a.m)} · ${a.matchId}\nReferee: ${a.ref}${a.score ? '\nScore: ' + a.score.join('–') : ''}`),
      'STATUS:' + (known ? 'CONFIRMED' : 'TENTATIVE'),
      'END:VEVENT')
  }
  return [...content,'END:VCALENDAR',''].map(foldLine).join('\r\n')
}

function changeLine(event, a) {
  return `${dayAt(event, a.start)}, ${clock(a.start)}–${clock(a.end)} · ${a.location} · Referee ${a.ref}`
}

/** Removed officials must see changes to their former assignments as well. */
export function draftSummary(event, schedule, previous, scope = {}, previousEvent = event) {
  const before = previousEvent || event
  const oldRows = rows(before, previous || []), newRows = rows(event, schedule)
  const oldById = new Map(oldRows.map(a => [a.matchId,a]))
  const newById = new Map(newRows.map(a => [a.matchId,a]))
  const relevant = a => Boolean(a && (!scope.teamId || [a.m.home,a.m.away].includes(scope.teamId)) && (!scope.refId || a.refId === scope.refId))
  const changes = []
  for (const id of new Set([...newById.keys(), ...oldById.keys()])) {
    const a = oldById.get(id), b = newById.get(id)
    if (!relevant(a) && !relevant(b)) continue
    const current = b || a
    const title = `${current.m.division} · ${id} · ${current.home} vs ${current.away}`
    if (!previous) {
      changes.push(title + '\n' + changeLine(event,b))
    } else if (!a || !b || a.start !== b.start || a.end !== b.end || a.fieldId !== b.fieldId ||
               a.refId !== b.refId || a.home !== b.home || a.away !== b.away) {
      const oldTeams = a && b && (a.home !== b.home || a.away !== b.away) ? a.home + ' vs ' + a.away + ' · ' : ''
      changes.push(title + '\nPreviously: ' + oldTeams + (a ? changeLine(before,a) : 'Unscheduled') +
        '\nNow: ' + (b ? changeLine(event,b) : 'Removed from the schedule') +
        ((scope.refId || scope.teamId) && !relevant(b) ? '\nYou are no longer assigned to this match.' : ''))
    }
  }
  const recipient = scope.teamId ? event.teams.find(t => t.id === scope.teamId)?.name :
    scope.refId ? event.refs.find(r => r.id === scope.refId)?.name : 'teams and officials'
  const intro = previous ? 'Please review the following schedule changes.' : 'Here is your tournament schedule.'
  const text = !changes.length ? previous ? 'No schedule changes for this selection.' : 'No confirmed assignments.' :
    [`Subject: ${event.name} · ${previous ? 'Schedule update' : 'Match schedule'}`,
      `Hello ${recipient},\n\n${intro} All times are Pacific.`, ...changes, 'Thank you,\nTournament operations'].join('\n\n')
  return {count:changes.length,text}
}

const symbols = {
  calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
  file:'M6 3h8l5 5v13H6zM14 3v5h5M9 12h7m-7 4h7',
  print:'M6 9V3h12v6M6 17H3V9h18v8h-3m-12-3h12v7H6zm11-2h1',
  copy:'M9 8h11v13H9zM6 16H4V3h11v2',
  pin:'M12 22c3-4 8-9 8-13a8 8 0 1 0-16 0c0 4 5 9 8 13ZM15 9a3 3 0 1 1-6 0a3 3 0 1 1 6 0Z',
  down:'M6 9l6 6 6-6',
  cup:'M7 4h10v6a5 5 0 0 1-10 0ZM7 6H3c0 4 1 6 5 6m9-6h4c0 4-1 6-5 6m-4 3v5m-4 0h8'
}
const icon = name => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[name]}"/></svg>`
const buttons = (items, primary) => `<div class="rp-tools rp-screen">${items.map(([name, text]) =>
  `<button type="button" data-run="${name}" class="rp-btn ${name === primary ? 'rp-blue' : ''}">${icon(name)}${text}</button>`).join('')}</div>`
const initials = name => esc(name.split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase())
const countText = n => `${n} match${n === 1 ? '' : 'es'}`
const options = (list, selected) => list.map(x => `<option value="${esc(x.id)}" ${x.id === selected ? 'selected' : ''}>${esc(x.name)}</option>`).join('')
const dropdown = (name, label, opts) => `<label class="rp-select rp-screen"><select aria-label="${label}" data-set="${name}">${opts}</select>${icon('down')}</label>`
const title = (event, heading, controls) => `<div class="rp-heading"><div><h1>${heading}</h1>
  <div class="rp-meta">${esc(event.name)} · ${dayAt(event,0)} – ${dayAt(event,1440)}, ${esc(event.date.slice(0,4))} · Pacific time</div></div>${controls}</div>`

function itinerary(event, list, isTeam, id) {
  const days = [...new Set(list.map(a => Math.floor(a.start / 1440)))]
  if (!days.length) return '<p class="rp-note">No assignments in this schedule.</p>'
  return days.map(day => {
    const games = list.filter(a => Math.floor(a.start / 1440) === day)
    return `<section class="rp-day"><h3>${dayAt(event,day*1440,true)} <span>${countText(games.length)}</span></h3>
      ${games.map((a,i) => {
        const opp = a.m.home === id ? a.away : a.home
        const result = !a.score ? '' : isTeam && a.m.away === id ? [...a.score].reverse().join('–') : a.score.join('–')
        const prev = games[i-1]
        const transit = id && prev && prev.venue !== a.venue ? `<p class="rp-transit">${icon('pin')}${a.start-prev.end} min between matches · allow ${event.travel} min for travel to ${esc(a.venue)}</p>` : ''
        return `${transit}<button type="button" class="rp-game" data-match="${esc(a.matchId)}">
          <span class="rp-time"><strong>${clock(a.start)}</strong><small>${clock(a.end)}</small></span>
          <span class="rp-opponent"><strong>${isTeam ? '<em>vs</em> ' + esc(opp) : esc(a.home) + ' <em>vs</em> ' + esc(a.away)}
            ${result ? '<b class="rp-score">' + esc(result) + '</b>' : ''}</strong>
            <small>${esc(a.m.division)} · ${esc(stage(a.m))} · ${esc(a.matchId)}</small></span>
          <span class="rp-site"><strong>${esc(a.location)}</strong><small>${isTeam ? 'Referee · ' + esc(a.ref) : esc(a.m.duration) + ' min'}</small></span>
        </button>`
      }).join('')}</section>`
  }).join('')
}

function directory(event, schedule, state, isTeam) {
  const list = isTeam ? event.teams : event.refs
  const key = isTeam ? 'teamId' : 'refId'
  const selected = list.find(x => x.id === state[key]) || list[0]
  const filtered = isTeam ? list.filter(x => x.division === selected.division) : list
  const games = rows(event, schedule, {[key]: selected.id})
  const pending = isTeam ? event.matches.filter(m => m.possible.includes(selected.id) && m.home !== selected.id && m.away !== selected.id) : []
  const counts = new Map()
  if (!isTeam) for (const a of schedule) counts.set(a.refId, (counts.get(a.refId) || 0) + 1)
  const nav = `<aside class="rp-side rp-card rp-screen">
    <div class="rp-rail-head"><h2>${isTeam ? 'Teams' : 'Referees'} <span>${list.length}</span></h2>
    ${isTeam ? dropdown('teamDivision','Team division',options(event.divisions, selected.division)) : ''}</div>
    <div class="rp-narrow">${dropdown(key, isTeam ? 'Choose team' : 'Choose referee', options(filtered, selected.id))}</div>
    <div class="rp-list">${filtered.map(x =>
      `<button type="button" data-person="${esc(x.id)}" aria-pressed="${x.id===selected.id}">${isTeam ? crest(x.id,24) : '<span class="rp-mini">'+initials(x.name)+'</span>'}
        <strong>${esc(x.name)}</strong><small>${isTeam ? (x.pool ? 'Pool ' + esc(x.pool) : 'Seed ' + esc(x.seed)) : countText(counts.get(x.id) || 0)}</small></button>`
    ).join('')}</div>
  </aside>`
  const record = isTeam && selected.pool ? standings(event, selected.division, selected.pool).find(r => r.teamId === selected.id) : null
  const identity = isTeam ? `${esc(selected.division)} · ${selected.pool ? 'Pool ' + esc(selected.pool) : 'Seed ' + esc(selected.seed)} · ${countText(games.length)}` :
    `Referee · ${countText(games.length)} · ${games.reduce((t,a)=>t+a.m.duration,0)} min on field`
  return title(event, isTeam ? 'Team schedules' : 'Referee assignments', buttons([['print','Print sheet'],['calendar','Calendar (.ics)']], 'calendar')) +
    `<div class="rp-split">${nav}<div class="rp-card rp-main"><div class="rp-identity">
      ${isTeam ? crest(selected.id,46) : '<span class="rp-avatar">'+initials(selected.name)+'</span>'}<div><h2>${esc(selected.name)}</h2><div class="rp-meta">${identity}</div></div>
      ${record ? `<div class="rp-record"><strong>${record.wins}–${record.draws}–${record.losses}</strong><small>Pool W–D–L</small></div>` : ''}
    </div>${itinerary(event,games,isTeam,selected.id)}
    ${pending.length ? `<details class="rp-pending"><summary>Potential playoff matches <span>(${pending.length})</span></summary>
      <p>Only confirmed assignments appear in this team’s calendar. Earlier results determine which games apply.</p>
      ${itinerary(event, rows(event,schedule).filter(a => pending.some(m => m.id===a.matchId)), false)}
    </details>` : ''}</div></div>`
}

function ladder(event, division, pool) {
  const rankings = standings(event, division, pool), names = idMap(event.teams)
  const played = rankings.reduce((sum, r) => sum + r.played,0) / 2
  const total = event.matches.filter(m => m.division === division && m.pool === pool).length
  return `<section class="rp-card rp-ladder"><div class="rp-rail-head"><h2>Pool ${esc(pool)}</h2><span>${played} of ${total} played</span></div>
    <table><thead><tr><th>Team</th><th title="Played">P</th><th title="Wins">W</th><th title="Draws">D</th><th title="Losses">L</th><th title="Goal difference">GD</th><th>Pts</th></tr></thead>
      <tbody>${rankings.map((r,i) => `<tr><td><span class="rp-rank ${i<2 ? 'rp-top' : ''}">${i+1}</span>${esc(names.get(r.teamId)?.name)}</td>
      <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.gf-r.ga}</td><td><strong>${r.points}</strong></td></tr>`).join('')}</tbody></table>
  </section>`
}

function tree(event, division, bracket, byId) {
  const games = event.matches.filter(m => m.division === division && m.bracket === bracket)
  const endRound = Math.max(...games.map(m => m.round))
  const last = games.find(m => m.round===endRound)
  const semis = games.filter(m => m.round===endRound-1)
  const quarters = games.filter(m => m.round===endRound-2)
  function card(m) {
    const a = byId.get(m.id), score = event.scores[m.id]
    return `<button type="button" data-match="${esc(m.id)}" class="rp-slot"><small>${esc(m.id)} · ${esc(m.stage)}</small>
      ${['home','away'].map((side,i) => `<span class="${score && score[i]>score[1-i] ? 'rp-win' : ''}">${esc(label(event,m,side))}<b>${esc(score?.[i] ?? '–')}</b></span>`).join('')}
      <small>${a ? dayAt(event,a.start).split(',')[0] + ' ' + clock(a.start) + ' · ' + esc(a.location) : 'Unscheduled'}</small></button>`
  }
  if (!last) return ''
  return `<section class="rp-card rp-tree"><h2>${icon('cup')}${esc(bracket)}</h2>
    <div class="rp-path ${quarters.length ? 'rp-three' : ''}">${quarters.length ? '<div class="rp-quarters"><div class="rp-semis">'+quarters.slice(0,2).map(card).join('')+'</div><div class="rp-semis">'+quarters.slice(2).map(card).join('')+'</div></div>' : ''}<div class="rp-semis">${semis.map(card).join('')}</div>
      <div class="rp-final">${card(last)}</div></div></section>`
}

function brackets(event, schedule, state) {
  const division = state.division
  const byId = new Map(rows(event,schedule).map(a => [a.matchId,a]))
  const pools = [...new Set(event.teams.filter(t => t.division===division && t.pool).map(t => t.pool))]
  const hasCup = event.format === 'cup' || !event.format
  const knockout = event.format === 'elimination'
  const nav = `<div class="rp-bracket-tools">${dropdown('division','Division',options(event.divisions,division))}${buttons([['print','Print bracket']], 'print')}</div>`
  return title(event, 'Standings & brackets', nav) +
    `<h2 class="rp-paper">${esc(division)} division</h2>${knockout ? '' : `<div class="rp-pairs">${pools.map(pool => ladder(event,division,pool)).join('')}</div>
    <p class="rp-rule">${hasCup ? 'Top two in each pool advance to the championship. Other teams enter consolation. ' : ''}Wins earn 3 points and draws earn 1. Ties use head-to-head group points, goal difference, goals scored, then seed.</p>`}
    ${hasCup || knockout ? `<div class="rp-pairs">${['Championship','Consolation'].map(bracket => tree(event,division,bracket,byId)).join('')}</div>
    <div class="rp-note rp-screen">Select a playoff match to review its details. ${knockout ? 'Quarterfinal winners advance to the semifinals.' : 'Enter pool scores on the schedule to determine the semifinal lineups.'}</div>` :
    '<div class="rp-card">' + itinerary(event,[...byId.values()].filter(a=>a.m.division===division),false) + '</div>'}`
}

function exportView(event, schedule, previous, previousEvent, state) {
  const scope = exportScope(state)
  const groups = [['team',event.teams],['ref',event.refs]].map(([kind,list]) => {
    const opts = list.map(t => ({id:kind + '/' + t.id,name:t.division ? t.division + ' · ' + t.name : t.name}))
    return `<optgroup label="${kind==='team'?'Teams':'Referees'}">${options(opts,state.target)}</optgroup>`
  }).join('')
  const select = dropdown('target','Export for','<option value="">Entire tournament</option>'+groups)
  const games = rows(event,schedule,scope)
  const draft = draftSummary(event,schedule,previous,scope,previousEvent)
  const cards = [
    ['calendar','Calendar file','Download .ics','A calendar snapshot for your phone or desktop. Unresolved playoff fixtures are marked tentative.'],
    ['file','Spreadsheet','Download CSV','A match-by-match list with locations, referees, results and lock status.'],
    ['print','Schedule sheet','Print','A chronological list for the field desk. Choose your printer or save a PDF.']
  ]
  const target = scope.teamId ? event.teams.find(t=>t.id===scope.teamId) : event.refs.find(r=>r.id===scope.refId)
  return title(event,'Exports & updates','') +
    `<div class="rp-split rp-screen"><section class="rp-card rp-downloads">
      <h2>Export for</h2>${select}
      <p class="rp-meta">${countText(games.length)}${scope.teamId ? ' · Possible playoff slots excluded' : ''}</p>
      ${cards.map(([name, title, cta, details]) => `<div class="rp-option"><h3>${icon(name)}${title}</h3>
        <p>${details}</p><button class="rp-btn" type="button" data-run="${name}" ${games.length ? '' : 'disabled'}>${cta}</button></div>`).join('')}
    </section>
    <section class="rp-card rp-drafts">
      <div class="rp-rail-head"><h2>Notification draft</h2><span>Draft only</span></div>
      <p class="rp-meta">${previous ? countText(draft.count)+' changed since the last edit.' : 'Full schedule for your selection.'} Edit and copy the text below. Nothing is sent.</p>
      <textarea aria-label="Notification draft" spellcheck="false" rows="14">${esc(draft.text)}</textarea>
      <div class="rp-draft-actions">${buttons([['copy','Copy draft']], 'copy')}<span aria-live="polite"></span></div>
    </section></div>
    <div class="rp-paper"><h2>${esc(target?.name || 'All matches')}</h2>${itinerary(event,games,false,target?.id)}</div>`
}

function exportScope(state) {
  const [kind,id] = (state.target || '').split('/')
  return id ? {[kind+'Id']:id} : {}
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], {type}))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

const states = new WeakMap()
export function renderReport(container, view, context) {
  const {event, schedule, previous, previousEvent, openMatch} = context
  const state = states.get(container) || {}
  if (!event.divisions.some(d => d.id === state.division)) state.division = event.divisions[0].id
  if (!event.teams.some(t => t.id === state.teamId)) state.teamId = event.teams[0].id
  if (!event.refs.some(r => r.id === state.refId)) state.refId = event.refs[0].id
  const scope = exportScope(state)
  if ((scope.teamId && !event.teams.some(t=>t.id===scope.teamId)) ||
      (scope.refId && !event.refs.some(r=>r.id===scope.refId))) state.target = ''
  states.set(container,state)
  const html = view === 'exports' ? exportView(event,schedule,previous,previousEvent,state) :
    view === 'brackets' ? brackets(event,schedule,state) : directory(event,schedule,state,view==='teams')
  container.innerHTML = '<div class="rp">' + html + '</div>'
  const root = container.querySelector('.rp')
  const refresh = () => renderReport(container, view, context)
  root.addEventListener('change', e => {
    const key = e.target.dataset.set
    if (!key) return
    if (key==='teamDivision') state.teamId = event.teams.find(t=>t.division===e.target.value).id
    else state[key] = e.target.value
    refresh()
    container.querySelector(`[data-set="${key}"]`)?.focus({preventScroll:true})
  })
  root.addEventListener('click', async e => {
    const btn = e.target.closest('button')
    if (!btn) return
    const {match,person,run} = btn.dataset
    if (match) return openMatch(match)
    if (person) {
      const scroll = root.querySelector('.rp-list').scrollTop
      state[view==='teams'?'teamId':'refId'] = person
      refresh()
      container.querySelector('.rp-list').scrollTop = scroll
      container.querySelector('[data-person][aria-pressed=true]')?.focus({preventScroll:true})
      return
    }
    if (run==='print') return window.print()
    if (run==='copy') {
      const box = root.querySelector('textarea')
      const status = root.querySelector('[aria-live]')
      try {
        await navigator.clipboard.writeText(box.value)
        status.textContent = 'Copied'
      } catch {
        box.focus()
        box.select()
        status.textContent = 'Text selected. Use your device’s Copy command.'
      }
      return
    }
    const filter = view==='teams'? {teamId:state.teamId} : view==='referees' ? {refId:state.refId} : exportScope(state)
    const base = 'Rainout-' + event.date + '-' + (filter.teamId || filter.refId || 'all')
    if (run==='calendar') download(base+'.ics', scheduleICS(event,schedule,filter),'text/calendar;charset=utf-8')
    if (run==='file') download(base+'.csv', '\ufeff' + scheduleCSV(event,schedule,filter),'text/csv;charset=utf-8')
  })
}
