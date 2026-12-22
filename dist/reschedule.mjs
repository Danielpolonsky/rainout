import { $,esc,icon,button,day,clock,stamp,cal,lookup,row,teams,opts,opt,changed,byTime,actions,modal,dismiss,notice,hhmm,time,fieldLabel,cancel,fail } from './ui.mjs'
import {recover} from './recovery.mjs'
import {validate} from './validate.mjs'
import {simulate} from './simulation.mjs'
const types={weather:['Weather delay','rain'],field:['Field closure','pitch'],late:['Late team','users'],overrun:['Overrun','clock']}
const fieldOptions=e=>e.fields.map(x=>opt(x.id,fieldLabel(e,x.id))).join('')
export function reschedule(ctx,dayIndex=0,initial='weather'){
 const {event:e,schedule:s}=ctx
 const d=modal('Reschedule matches',`<div class="types">${Object.entries(types).map(([k,[n,i]])=>button('kind',n,i,'',`data-type="${k}"`)).join('')}</div>
 <form id="incident"></form><div id="problem"></div>`,cancel()+button('run','Compare plans','bolt','primary'),'medium')
 let current
 function setType(type){
 current=type
 d.querySelectorAll('[data-type]').forEach(x=>x.classList.toggle('selected',x.dataset.type===type))
 const closure=['weather','field'].includes(type)
 $('#problem').innerHTML=''
 const daySelect=`<label>Day<select name="day">${[0,1].map(x=>opt(x, (x?'Sunday, ':'Saturday, ')+cal(e,x),dayIndex)).join('')}</select></label>`
 $('#incident').innerHTML=closure?`<label>Affected area<select name="area">${type==='weather'?opts(e.venues)+opt('all','All fields'):''}${fieldOptions(e)}</select></label>
 ${daySelect}<div class="two"><label>From<input name="start" type="time" required value="11:00"></label>
 <label>Reopens<input name="end" type="time" required value="${type==='weather'?'12:00':dayIndex?'18:00':'20:00'}"></label></div>
 <small>Games in progress on affected fields will restart in full. Earlier starts and existing locks stay fixed.</small>`:type==='late'?`<label>Team<select name="team">${e.teams.map(t=>opt(t.id,t.division+' · '+t.name)).join('')}</select></label>
 <div class="two">${daySelect}<label>Earliest kickoff<input name="start" type="time" value="10:00" required></label></div>
 <small>Set arrival for the team's first match. Earlier completed games cannot move.</small>`:`<label>Match in progress<select name="game">${[...s].filter(x=>!e.scores[x.matchId]).sort((a,b)=>Number(day(b.start)===dayIndex)-Number(day(a.start)===dayIndex)||byTime(a,b)).map(x=>`<option value="${x.matchId}">${x.matchId} · ${stamp(x.start)} · ${teams(e,lookup(e.matches,x.matchId))}</option>`).join('')}</select></label>
 <label>Extra minutes<input name="extra" type="number" min="1" max="180" value="30" required></label>
 <small>The game keeps its original field, start and referee. Later games can move.</small>`
 }
 setType(initial)
 function run(){
 const form=$('#incident')
 if(!form.reportValidity())return
 const data=new FormData(form),t=(k)=>Number(data.get('day'))*1440+time(data.get(k))
 const area=data.get('area')
 const incident=current==='overrun'?{type:current,matchId:data.get('game'),extra:+data.get('extra')}:
 current==='late'?{type:current,teamId:data.get('team'),start:t('start')}:
 {type:current,start:t('start'),end:t('end'),fieldIds:e.fields.filter(f=>area==='all'||area===f.id||area===f.venue).map(f=>f.id)}
 const result=recover(e,s,incident)
 const plans=result.plans.filter(p=>!validate(result.event,p.schedule).length)
 if(!plans.length){
 $('#problem').innerHTML=notice(`<strong>No valid plan found</strong><ul>${(result.reasons.length?result.reasons:['The independent check rejected all proposals.']).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>Try a shorter closure or review future commitments. The current schedule is unchanged.`,'bad')
 $('#problem').scrollIntoView({block:'nearest'});return
 }
 const back=()=>reschedule(ctx,dayIndex,current)
 compare(ctx,result.event,plans,incident,back)
 }
 $('#incident').onsubmit=ev=>{ev.preventDefault();try{run()}catch(err){fail(err)}}
 actions(d,{cancel:dismiss,kind:b=>setType(b.dataset.type),run})
}

export function incidentText(e,i){
 if(i.type==='late')return esc(lookup(e.teams,i.teamId).name)+' available from '+stamp(i.start)
 if(i.type==='overrun')return esc(i.matchId)+' extended by '+i.extra+' minutes'
 const venue=e.venues.find(v=>e.fields.filter(f=>f.venue===v.id).every(f=>i.fieldIds.includes(f.id)))
 return (i.fieldIds.length===e.fields.length?'All fields':venue?esc(venue.name):esc(i.fieldIds.map(id=>lookup(e.fields,id).name).join(', ')))+' · '+stamp(i.start)+' – '+clock(i.end)
}
function compare(ctx,e,plans,incident,back,selected=0){
 const {schedule:s,event:old}=ctx
 const head=incidentText(e,incident)
 const d=modal('Compare recovery plans',`<div class="subhead">${icon(types[incident.type][1],20)} ${head}</div>
 <div class="planwrap">${plans.map(({metrics:m,name},i)=>`<button class="plan" data-action="pick" data-index="${i}">
 <strong>${esc(name)}</strong>
 <span>Matches changed <b>${m.changed}</b></span>
 <span>Latest finish <b>${stamp(m.finish)}</b></span>
 <span>Longest delay <b>${m.maxDelay} min</b></span>
 <span>Rest score <b>${m.fairness}/100</b></span>
 </button>`).join('')}</div>
 <div id="details"></div>
 <details><summary>How comparisons work</summary><p>Changes count distinct matches with a new start, field or referee. An extended game is listed separately. Rest scores give half credit at minimum rest and full credit at twice that after travel. The overall average counts for 75% and the lowest team score counts for 25%. Unresolved games include every possible entrant.</p><p>These are independently checked alternatives from a bounded search. Earlier starts are locked unless interrupted. A lower change count can mean a longer wait for individual teams.</p></details><div id="problem"></div>`,
 button('back','Edit incident','','plain')+button('sim','Simulate','play')+button('apply','Apply plan','check','primary'),'wide')
 const render=()=>{
 for(const x of d.querySelectorAll('.plan'))x.setAttribute('aria-pressed',+x.dataset.index===selected)
 const {schedule:next,metrics:m}=plans[selected]
 const changes=next.filter(x=>changed(x,row(s,x.matchId))||lookup(e.matches,x.matchId).duration!==lookup(old.matches,x.matchId).duration).sort(byTime)
 const slot=(event,a)=>`${stamp(a.start)} · ${esc(lookup(e.fields,a.fieldId).name)}<small>${esc(lookup(e.refs,a.refId).name)} · ${lookup(event.matches,a.matchId).duration} min</small>`
 $('#details').innerHTML=`<div class="line"><h3>${changes.length} affected matches</h3><span class="success">${icon('verified',16)} All constraints passed</span></div>
 <p>${m.refChanges} referee changes · ${m.venueChanges} venue changes · ${m.spillover} moved overnight · ${Object.keys(e.locks).length} fixed matches</p>
 <div class="tableclip"><table><thead><tr><th>Match</th><th>Current</th><th>Proposed</th></tr></thead><tbody>${changes.map(x=>`<tr><td>${esc(x.matchId)}<small>${teams(e,lookup(e.matches,x.matchId))}</small></td><td>${slot(old,row(s,x.matchId))}</td><td>${slot(e,x)}</td></tr>`).join('')||'<tr><td colspan="3">The existing assignments already fit this incident.</td></tr>'}</tbody></table></div>`
 }
 render()
 actions(d,{pick:b=>{selected=+b.dataset.index;render()},back,
 apply:()=>ctx.commit(e,plans[selected].schedule,'Recovery plan applied. Draft ready in Exports.',true),
 sim:()=>simulate({event:e,schedule:plans[selected].schedule,previous:s,previousEvent:old},incident.start??row(s,incident.matchId).start,()=>compare(ctx,e,plans,incident,back,selected))})
}
