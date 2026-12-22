import { $,esc,icon,button,stamp,clock,lookup,row,byTime,actions,modal,dismiss,notice,hhmm,time,fieldLabel,cancel,opts,opt,changed,fail } from './ui.mjs'
import {schedule} from './schedule.mjs'
import {createDemo} from './formats.mjs'
import {validate} from './validate.mjs'
import {measurePlan} from './recovery.mjs'
import {playThrough} from './simulation.mjs'
import {reschedule} from './reschedule.mjs'

const formats={cup:'Pool play + championship and consolation',pools:'Pool play only',elimination:'Single elimination','round-robin':'Full round robin'}
const value=(key,label,val,max=40)=>`<label>${label}<input type="text" required name="${key}" maxlength="${max}" value="${esc(val)}"></label>`
const num=(key,label,val,min=0,max=180)=>`<label>${label}<input name="${key}" type="number" min="${min}" max="${max}" required value="${val}"></label>`
const at=(key,label,v,low,high)=>`<label>${label}<input name="${key}" type="time" min="${low}" max="${high}" value="${hhmm(v)}" required></label>`
function resource(x){
 return `<details><summary>${esc(x.name)} <small>· ${x.windows.map(([a,b])=>clock(a)+' – '+clock(b)).join(' / ')}</small></summary>
 ${value(x.id,'Name',x.name,30)}
 ${x.windows.map(([a,b],i)=>`<div class="two">${at(x.id+'a'+i,(i?'Sun':'Sat')+' opens',a,'08:00',i?'17:59':'19:59')}${at(x.id+'b'+i,'Closes',b,'08:01',i?'18:00':'20:00')}</div>`).join('')}</details>`
}
function solve(e,base=[]){
 const plan=schedule(e,{base})
 const errors=validate(e,plan.schedule)
 if(errors.length)throw new Error(`No complete schedule found. ${plan.unscheduled.length} unassigned. ${[...new Set([...(plan.reasons||[]),...errors.map(x=>x.message)])].slice(0,3).join(' ')} Check availability, future locks, rest and the Sunday deadline. Your saved schedule is unchanged.`)
 return plan.schedule
}
export function settings(ctx,newEvent=false){
 const e=ctx.event
 const info=`<div class="twoway">${button('current','Current event','',''+(!newEvent?'selected':''))}${button('new','New tournament','plus',newEvent?'selected':'')}</div>`
 const body=newEvent?`${notice('Build a new weekend with the same two parks and eight teams per division. Edit names, coaches, hours and limits in Current event after scheduling. This replaces the active board. Undo restores it.')}
 ${value('name','Tournament name','Spring Invitational')}
 <label>Format<select name="format">${Object.entries(formats).map(([k,v])=>opt(k,v)).join('')}</select></label>
 <div class="two"><label>First Saturday<input type="date" name="date" value="${esc(e.date)}" required></label>
 <label>Divisions<select name="count">${Array.from({length:6},(_,i)=>opt(i+1,(i+1)+' · '+(i+1)*8+' teams',e.divisions.length)).join('')}</select></label></div>`:
 `${value('name','Tournament name',e.name)}
 <p>${esc(formats[e.format])} · ${e.teams.length} teams</p>
 <div class="two">${num('rest','Team rest (min)',e.rest)}${num('travel','Between parks (min)',e.travel)}${num('refRest','Referee rest (min)',e.refRest)}${at('deadline','Sunday deadline',e.deadline,'08:00','18:00')}</div>
 <details><summary>Venues & fields · ${e.fields.length} fields</summary>
 ${e.venues.map(v=>`<div class="two">${value(v.id,'Venue name',v.name,28)}${num(v.id+'cap','Concurrent matches',v.capacity,1,3)}</div>${e.fields.filter(f=>f.venue===v.id).map(resource).join('')}`).join('')}</details>
 <details><summary>Team names & shared coaches</summary><p>Use the same coach name on teams that share a coach.</p>${e.divisions.map(v=>`<details><summary>${v.name} · 8 teams</summary>${e.teams.filter(t=>t.division===v.id).map(t=>`<div class="two">${value(t.id,(t.pool?'Pool '+t.pool+' · ':'')+'Seed '+t.seed,t.name,30)}${value(t.id+'coach','Coach',t.coach,30)}</div>`).join('')}</details>`).join('')}</details>
 <details><summary>Officials & availability · ${e.refs.length} referees</summary>${e.refs.map(resource).join('')}</details>
 <details><summary>Restore the Cascadia Cup demo</summary><p>Rebuild the original 48-team draw without scores or disruptions. Undo restores the previous event.</p>${button('reset','Restore demo','reset')}</details>
 <small>Rainout preserves feasible assignments and recalculates affected games. A valid full schedule is required to save.</small>`
 const d=modal('Tournament settings',info+`<form id="settings">${body}</form><div id="problem"></div>`,cancel()+button('save',newEvent?'Create schedule':'Save & check','check','primary'),'medium')
 function save(){
 const form=$('#settings')
 const bad=form.querySelector(':invalid')
 if(bad){for(let x=bad.parentElement;x;x=x.parentElement)if(x.tagName==='DETAILS')x.open=true;form.reportValidity();return}
 const data=new FormData(form)
 const val=k=>String(data.get(k)||'').trim()
 const name=val('name')
 if(!name)throw new Error('Enter a tournament name.')
 if(newEvent){
 if(new Date(val('date')+'T12:00Z').getUTCDay()!==6)throw new Error('Choose a Saturday for the first day.')
 const ev=createDemo({name,date:val('date'),format:val('format'),divisions:+val('count')})
 ctx.commit(ev,solve(ev),'New tournament created',false,true);return
 }
 const resources=x=>({...x,name:val(x.id),windows:x.windows.map((w,i)=>{
 const a=time(val(x.id+'a'+i)),b=time(val(x.id+'b'+i))
 if(a>=b)throw new Error(x.name+' needs an opening time before its closing time.')
 return [a+i*1440,b+i*1440]
 })})
 const next={...e,name,deadline:1440+time(val('deadline')),rest:+val('rest'),travel:+val('travel'),refRest:+val('refRest'),
 teams:e.teams.map(t=>({...t,name:val(t.id),coach:val(t.id+'coach')})),venues:e.venues.map(v=>({...v,name:val(v.id),capacity:+val(v.id+'cap')})),fields:e.fields.map(resources),refs:e.refs.map(resources)}
 for(const k of ['teams','venues','fields','refs']){
 if(next[k].some(x=>!x.name)||new Set(next[k].map(x=>x.name.toLowerCase())).size!==next[k].length)throw new Error('Use distinct, nonempty names for '+k+'.')
 }
 if(next.teams.some(t=>!t.coach))throw new Error('Enter the coach name for every team.')
 const rows=solve(next,ctx.schedule)
 ctx.commit(next,rows,'Tournament settings updated',rows.some(a=>changed(a,row(ctx.schedule,a.matchId))))
 }
 $('#settings').onsubmit=ev=>{ev.preventDefault();try{save()}catch(err){fail(err)}}
 actions(d,{new:()=>settings(ctx,true),current:()=>settings(ctx),cancel:dismiss,save,reset:()=>{
 const fresh=createDemo();ctx.commit(fresh,solve(fresh),'Cascadia Cup restored',false,true)
 }})
}
export function inspectBoard(ctx){
 const {event:e,schedule:s}=ctx,errors=validate(e,s),r=measurePlan(e,s,s)
 const d=modal('Schedule check',`${errors.length?notice(errors.map(x=>esc(x.message)).join('<br>'),'bad'):notice('All '+s.length+' matches passed independent validation.','good')}
 <div class="checks">${[
 ['Teams',e.rest+' min rest'],['Travel between parks',e.travel+' min'],['Referees',e.refs.length+' · '+e.refRest+' min rest'],['Shared coaches',e.teams.length-new Set(e.teams.map(t=>t.coach)).size+' extra assignments'],
 ['Venue capacity',e.venues.map(x=>x.capacity).join(' / ')+' matches'],['Locked assignments',Object.keys(e.locks).length],['Completed matches',Object.keys(e.scores).length],['Last whistle',stamp(r.finish)],['Deadline',stamp(e.deadline)],['Rest score',r.fairness+' / 100']
 ].map(([k,v])=>`<div class="line"><span>${k}</span><b>${v}</b></div>`).join('')}</div><small>The check covers field and referee hours, closures, concurrent play, travel, breaks, late arrivals, every potential advancing team, dependent matches and frozen commitments.</small>
 ${e.closures.length?`<h3>Closures</h3>${e.closures.map(c=>`<p>${esc(lookup(e.fields,c.fieldId).name)} · ${stamp(c.start)} – ${clock(c.end)}</p>`).join('')}`:''}`,button('settings','Edit rules','filter')+button('done','Done','','primary'))
 actions(d,{settings:ctx.settings,done:dismiss})
}
export function guide(ctx){
 const d=modal('Organizer guide',`<div class="guide">
 <h3>Run the Cascadia Cup demo</h3>
 <p>Open a match to lock its time, enter a final score or change an assignment. On desktop, drag onto another game to check a swap. In the field grid, drop into a gap for a new kickoff.</p>
 <h3>Try an hour of rain</h3>
 <p>Close Cedar Park on Saturday from 11 AM to noon. Compare how many matches move and how long teams wait. Simulate a plan, then return to compare another. Applying a change prepares a draft in Exports.</p>
 ${button('weather','Try the rain delay','rain')}
 <h3>Watch the draw progress</h3><p>Open Brackets to see how results affect seeding. You can fill unscored pool games with fictional results and lock them, then use Undo on Schedule to restore the draw.</p>
 ${button('pools','Fill demo pool scores','trophy','',ctx.event.matches.some(m=>m.stage==='Pool'&&!ctx.event.scores[m.id])?'':'disabled')}
 <h3>Make your own tournament</h3><p>Select the tournament name for setup, rules, availability and demo reset. Use Teams and Referees to prepare individual sheets. The slash key focuses search. Ctrl or Cmd + Z undoes a change.</p>
 ${notice('Schedules stay in this browser. Calendar files are downloads and notifications are drafts. No messages are sent.')}</div><div id="problem"></div>`,button('done','Done','','primary'),'medium')
 actions(d,{weather:()=>reschedule(ctx,0),done:dismiss,pools:()=>{
 const next=playThrough(ctx.event,ctx.schedule.filter(a=>lookup(ctx.event.matches,a.matchId).stage==='Pool'))
 ctx.commit(next,ctx.schedule,'Fictional pool scores recorded')
 ctx.go('brackets')
 }})
}
