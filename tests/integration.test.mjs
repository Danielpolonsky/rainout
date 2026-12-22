import test from 'node:test'
import assert from 'node:assert/strict'
import {createDemo,recordResult} from '../dist/formats.mjs'
import {playThrough,frame} from '../dist/simulation.mjs'
import {swapPlan} from '../dist/editor.mjs'
import {schedule} from '../dist/schedule.mjs'
import {validate} from '../dist/validate.mjs'
import {recover} from '../dist/recovery.mjs'
import {draftSummary,scheduleICS} from '../dist/reports.mjs'
import {row,lookup,clock,dateRange,stamp,hhmm,time,person,esc} from '../dist/ui.mjs'
import {incidentText} from '../dist/reschedule.mjs'
import {drawBoard} from '../dist/board.mjs'
const event=createDemo(),s=schedule(event).schedule
test('Commercial demo is reproducible, with an honest wait versus disruption tradeoff',()=>{
 const incident={type:'weather',start:660,end:720,fieldIds:['F1','F2','F3']}
 const result=recover(event,s,incident)
 assert.match(incidentText(event,incident),/Cedar Park/)
 assert.equal(result.plans.length,3)
 assert.deepEqual(result.plans.map(p=>[p.metrics.changed,p.metrics.maxDelay]),[[6,360],[48,45],[24,60]])
 for (const p of result.plans) {
 assert.deepEqual(validate(result.event,p.schedule),[])
 assert.deepEqual(validate(playThrough(result.event,p.schedule),p.schedule),[])
 assert.equal(frame(result.event,p.schedule,660).now.length,3)
 assert.equal(frame(result.event,p.schedule,2520).played.length,108)
 const draft=draftSummary(result.event,p.schedule,s,{},event)
 assert.equal(draft.count,p.metrics.changed)
 assert.match(draft.text,/Previously:/)
 }
 assert.equal(event.closures.length,0)
})
test('Simulated progression leaves organizer scores and locks untouched and can be resumed',()=>{
 const partial=playThrough(event,s,1020)
 assert.equal(Object.keys(partial.scores).length,72)
 assert.ok(partial.matches.filter(m=>m.stage==='Semifinal').every(m=>m.home&&m.away))
 const after=playThrough(partial,s)
 assert.deepEqual(after.scores,playThrough(event,s).scores)
 assert.equal(Object.keys(after.locks).length,108)
 assert.deepEqual(event.scores,{})
 assert.deepEqual(event.locks,{})
 const first=recordResult(event,s,s[0].matchId,[9,1])
 assert.deepEqual(playThrough(first,s).scores[s[0].matchId],[9,1])
})
test('Drag exchanges use the new slot official and refuse to displace a committed match',()=>{
 const [a,b]=s
 const target={...a,fieldId:b.fieldId,start:b.start}
 const moved=swapPlan(event,s,target)
 assert.equal(moved.other,b.matchId)
 assert.equal(row(moved.schedule,a.matchId).refId,b.refId)
 assert.deepEqual(validate(event,moved.schedule),[])
 assert.equal(swapPlan({...event,locks:{[b.matchId]:b}},s,target),null)
 assert.equal(swapPlan(event,s,a),null)
})
test('Time labels, escaped team names and calendar instants agree',()=>{
 assert.equal(dateRange(event),'Jun 12–13, 2027')
 assert.equal(stamp(2160),'Sun 12:00 PM')
 assert.equal(time(hhmm(2385)),945)
 const alt=createDemo({teamNames:['<h1>']})
 assert.match(person(alt,alt.matches[0],'home'),/&lt;h1&gt;/)
 assert.ok(scheduleICS(event,s).includes('DTSTART:20270612T150000Z'))
})
test('Board template renders 72 pool cards, 36 playoff cards and mobile list for all fields',()=>{
 const shell={},el={},body={},tracks={}
 globalThis.document={querySelector:q=>q==='#board-content'?body:el}
 body.querySelector=q=>tracks
 const ctx={event,schedule:s}
 const filters={day:0,division:'',venue:'',query:'',mode:'grid'}
 drawBoard(shell,ctx,filters)
 assert.match(shell.innerHTML,/No conflicts/)
 assert.equal(body.innerHTML.match(/draggable=/g).length,72)
 drawBoard(shell,ctx,{...filters,day:1})
 assert.equal(body.innerHTML.match(/draggable=/g).length,36)
 drawBoard(shell,ctx,{...filters,mode:'list'})
 assert.equal(body.innerHTML.match(/class="listrow/g).length,72)
 drawBoard(shell,ctx,{...filters,mode:'list',query:'Cedar Foxes'})
 assert.equal(body.innerHTML.match(/class="listrow/g).length,3)
 delete globalThis.document
})

