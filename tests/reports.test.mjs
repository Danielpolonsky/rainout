import test from 'node:test'
import assert from 'node:assert/strict'
import {createDemo, resolve} from '../dist/formats.mjs'
import {scheduleCSV,scheduleICS,draftSummary,renderReport} from '../dist/reports.mjs'

const e = createDemo()
const assignment = {matchId:'G001', start:480, fieldId:'F1', refId:'R1'}
const future = {matchId:'G073', start:1920, fieldId:'F6', refId:'R2'}
const s = [future, assignment]
const unfold = str => str.replaceAll('\r\n ','')

test('ICS UTC instants, immutable UID, sorted fixtures, provisional status and no invitations', () => {
  const text = scheduleICS(e, s, {}, 0)
  assert.ok(text.endsWith('END:VCALENDAR\r\n'))
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2)
  assert.match(text,/DTSTAMP:19700101T000000Z/)
  assert.match(text,/DTSTART:20270612T150000Z\r\nDTEND:20270612T154500Z/)
  assert.match(text,/DTSTART:20270613T150000Z/)
  assert.ok(text.indexOf('STATUS:CONFIRMED') < text.indexOf('STATUS:TENTATIVE'))
  assert.equal(unfold(text).match(/UID:.+/)[0],unfold(scheduleICS(e,[{...assignment,start:810}])).match(/UID:.+/)[0])
  assert.doesNotMatch(text,/ATTENDEE|ORGANIZER|METHOD:/)
  assert.match(scheduleICS({...e,date:'2027-01-02'},[assignment]), /DTSTART:20270102T160000Z/)
})

test('Calendar scopes include definite assignments only and follow bracket resolution', () => {
  const team = {teamId:'T01'}
  assert.equal(scheduleICS(e,s,team).match(/BEGIN:VEVENT/g).length,1)
  assert.doesNotMatch(scheduleICS(e,s,team),/TENTATIVE/)
  assert.doesNotMatch(scheduleICS(e,s,{refId:'R2'}), /G001/)
  assert.doesNotMatch(scheduleICS(e,s,{teamId:'T12'}), /BEGIN:VEVENT/)
  const scores = Object.fromEntries(e.matches.filter(m=>m.stage==='Pool' && m.division==='U10').map(m=>[m.id,[1,1]]))
  const scored = resolve({...e,scores})
  assert.equal(scheduleICS(scored,s,team).match(/BEGIN:VEVENT/g).length,2)
  assert.doesNotMatch(scheduleICS(scored,s,team),/TENTATIVE/)
})

test('ICS protects delimiters and newlines and folds UTF-8 at 75 octets', () => {
  const demo = createDemo({teamNames:['Å'.repeat(83) + ',A;B\\C\r\nX-TEST:bad']})
  const output = scheduleICS(demo,s)
  for (const line of output.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75)
  assert.ok(unfold(output).includes('Å'.repeat(83) + '\\,A\\;B\\\\C\\nX-TEST:bad'))
  assert.doesNotMatch(unfold(output),/\r\nX-TEST:bad/)
})

test('CSV exports ordered Pacific schedule rows and escapes formulas and quotes', () => {
  const demo = createDemo({teamNames:['=SUM(1,2)"']})
  const text = scheduleCSV(demo,s)
  const lines = text.trimEnd().split('\r\n')
  assert.equal(lines.length,3)
  assert.ok(lines[1].includes('"\'=SUM(1,2)"""'))
  assert.match(lines[1],/^"G001","2027-06-12","8:00 AM","8:45 AM"/)
  assert.match(lines[2],/Awaiting results/)
  assert.doesNotMatch(scheduleCSV(e,s,{teamId:'T01'}),/G073/)
})

test('Draft covers both former and new officials, venue switches and overruns', () => {
  assert.equal(draftSummary(e,s,s).count,0)
  assert.equal(draftSummary(e,s,null).count,2)
  const moved = [{...assignment,refId:'R3',fieldId:'F5',start:660},future]
  const old = draftSummary(e,moved,s,{refId:'R1'})
  assert.equal(old.count,1)
  assert.match(old.text,/no longer assigned/)
  assert.match(old.text,/Cedar Park/)
  assert.match(old.text,/Harbor Point/)
  assert.equal(draftSummary(e,moved,s,{refId:'R3'}).count,1)
  assert.equal(draftSummary(e,moved,s,{teamId:'T12'}).count,0)
  const overrun = structuredClone(e)
  overrun.matches[0].duration += 30
  assert.match(draftSummary(overrun,s,s,{},e).text,/9:15 AM/)
})

test('Report markup supports all four draw structures with click targets and escaped team text', () => {
  for (const format of ['cup','elimination','pools','round-robin']) {
    const event = createDemo({format,divisions:1,teamNames:['<Team A>']})
    const schedule = event.matches.map((m,i) => ({...assignment,matchId:m.id,start:480 + i*45}))
    const container = {querySelector:() => ({addEventListener(){}})}
    for (const view of ['teams','referees','brackets','exports']) {
      renderReport(container,view,{event,schedule})
      assert.doesNotMatch(container.innerHTML, /<Team A>|undefined|NaN/)
      if (view==='brackets') {
        const fixtures = container.innerHTML.match(/data-match=/g)
        assert.equal(fixtures.length,format==='cup' ? 6 : schedule.length)
        if (format==='cup') assert.match(container.innerHTML,/Consolation final/)
        if (format==='elimination') assert.match(container.innerHTML,/Quarterfinal/)
      } else assert.match(container.innerHTML,/&lt;Team A&gt;/)
    }
  }
})
