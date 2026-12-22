import {createDemo,standings,label} from '../dist/formats.mjs'
import {schedule} from '../dist/schedule.mjs'
import {validate} from '../dist/validate.mjs'
import {recover} from '../dist/recovery.mjs'
import {playThrough} from '../dist/simulation.mjs'
import {scheduleCSV,scheduleICS,draftSummary} from '../dist/reports.mjs'
import {lookup,stamp,clock,row,byTime} from '../dist/ui.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync('examples',{recursive:true})
const write=(file,data)=>writeFileSync('examples/'+file,data)
const event=createDemo(),base=schedule(event).schedule
const result=recover(event,base,{type:'weather',start:660,end:720,fieldIds:['F1','F2','F3']})
const next=result.plans[0].schedule
const sunday=playThrough(event,base,1020)
for(const [e,rows] of [[event,base],[result.event,next],[sunday,base]]){
 if(validate(e,rows).length)throw new Error('Invalid fixture example.')
}
write('Cascadia-Cup.csv',scheduleCSV(event,base))
write('Cedar-Park-revised.csv',scheduleCSV(result.event,next))
write('Cedar-Park-draft.txt',draftSummary(result.event,next,base,{},event).text)
write('Cedar-Foxes.ics',scheduleICS(event,base,{teamId:'T01'},Date.parse('2026-12-19T12:00Z')))
const fixtures=[...base].sort(byTime).map(a=>{
 const m=lookup(sunday.matches,a.matchId),field=lookup(event.fields,a.fieldId)
 return {id:m.id,stage:m.stage,division:m.division,home:label(sunday,m,'home'),away:label(sunday,m,'away'),score:sunday.scores[m.id],
 at:stamp(a.start),end:clock(a.start+m.duration),ref:lookup(event.refs,a.refId).name,
 venue:lookup(event.venues,field.venue).name,field:field.name,updated:stamp(row(next,m.id).start)}
})
const table=pool=>standings(sunday,'U10',pool).map(r=>({...r,name:lookup(event.teams,r.teamId).name}))
write('field-sheets.json',JSON.stringify({fixtures,pools:[table('A'),table('B')]},null,2))

