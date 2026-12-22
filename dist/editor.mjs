import { $,esc,icon,tool,button,day,stamp,cal,lookup,row,person,stage,opts,opt,changed,palette,byTime,actions,modal,dismiss,notice,hhmm,time,fieldLabel,cancel } from './ui.mjs'
import {recordResult} from './formats.mjs'
import {makeKernel,alternatives} from './constraints.mjs'
import {validate} from './validate.mjs'

export function swapPlan(e,s,a){
 const old=row(s,a.matchId),b=s.find(x=>x.matchId!==a.matchId&&x.fieldId===a.fieldId&&x.start===a.start)
 if(!b||e.locks[b.matchId]||e.locks[a.matchId])return null
 const A={...b,matchId:a.matchId},B={...old,matchId:b.matchId}
 const next=s.map(x=>x===b?B:x===old?A:x).sort(byTime)
 return validate(e,next).length?null:{schedule:next,other:b.matchId}
}
export function editor(ctx,id,proposal){
 const {event:e,schedule:s,commit}=ctx,m=lookup(e.matches,id),base=row(s,id),a=proposal||base,locked=!!e.locks[id],score=e.scores[id],known=m.home&&m.away
 const k=makeKernel(e,s),disabled=locked?' disabled':''
 const d=modal('Match '+esc(id),`
 <div class="summary ${palette(m.division)}"><span class="card-tag"><b>${m.division}</b>${esc(m.stage==='Pool'?stage(m):m.stage)} · ${m.duration} min</span>
 ${person(e,m,'home',24)}${person(e,m,'away',24)}</div>
 <div class="line"><h3>Assignment</h3>${score?'<strong class="success">Completed · Locked</strong>':button('lock',locked?'Unlock match':'Lock match',locked?'unlock':'lock','text')}</div>
 <form id="move">
 <div class="two"><label>Day<select name="day"${disabled}>${[0,1].map(x=>opt(x,(x?'Sunday, ':'Saturday, ')+cal(e,x),day(a.start))).join('')}</select></label>
 <label>Kickoff<input name="time" type="time" value="${hhmm(a.start)}" required${disabled}></label></div>
 <label>Field<select name="field"${disabled}>${e.fields.map(f=>opt(f.id,fieldLabel(e,f.id),a.fieldId)).join('')}</select></label>
 <label>Referee<select name="ref"${disabled}>${opts(e.refs,a.refId)}</select></label></form>
 <div id="diagnosis" aria-live="polite"></div>
 ${!known?notice(`Waiting for results from ${m.deps.map(x=>esc(x)).join(', ')}. Time is reserved for all ${m.possible.length} possible teams.`):`<details class="entry" ${score?'open':''}><summary>${score?'Correct result':'Record result'}</summary>
 <form id="score"><div class="two">${[m.home,m.away].map((t,i)=>`<label>${esc(lookup(e.teams,t).name)}<input type="number" min="0" max="199" name="g${i}" required value="${score?.[i]??''}"></label>`).join('')}</div>
 <small>Uses the saved assignment. Recording a final score locks this match.${m.stage==='Pool'?'':' Include a shootout winner for a tie.'}</small>
 <div class="line">${score?button('clear','Clear result','','text'):'<span></span>'}${button('score',score?'Update result':'Save result','check')}</div></form></details>`}
 <div id="problem"></div>`,cancel()+(locked?'':button('save','Save changes','check','primary')))
 const form=$('#move'),diag=$('#diagnosis')
 const read=()=>({matchId:id,fieldId:form.elements.field.value,refId:form.elements.ref.value,start:1440*(+form.elements.day.value)+time(form.elements.time.value)})
 const apply=(next)=>commit(e,next.sort(byTime),'Schedule updated',true)
 let alts=[],swap=null
 function inspect(){
 if(locked)return
 $('#problem').innerHTML=''
 const b=read(),save=$('[data-action=save]',d)
 save.disabled=true
 if(!Number.isInteger(b.start)){diag.innerHTML=notice('Enter a complete kickoff time.','bad');return}
 const problems=k.issues(b)
 save.disabled=!!problems.length||!changed(base,b)
 swap=swapPlan(e,s,b)
 alts=problems.length?alternatives(e,s,b,3):[]
 diag.innerHTML=(problems.length?notice(problems.map(x=>esc(x.message)).join('<br>'),'bad'):changed(base,b)?notice('Available. Every scheduling check passed.','good'):'')+
 (swap?`<div class="line"><strong>Exchange slots and officials with ${esc(swap.other)}</strong>${button('swap','Swap matches')}</div>`:'')+
 (problems.length?(alts.length?`<h4>Available alternatives</h4>${alts.map((x,i)=>`<button class="suggest" data-action="alt" data-i="${i}"><strong>${stamp(x.start)} · ${esc(lookup(e.fields,x.fieldId).name)}</strong><span>${esc(lookup(e.refs,x.refId).name)}</span></button>`).join('')}`:notice('No direct move fits the remaining field hours and rest windows. Try exchanging two games or use Reschedule to move multiple matches.')):'')
 }
 inspect()
 form.oninput=inspect;form.onsubmit=ev=>ev.preventDefault()
 const putScore=pair=>commit(recordResult(e,s,id,pair),s,pair?'Result saved and match locked':'Result cleared')
 actions(d,{cancel:dismiss,
 lock:()=>{const locks={...e.locks};if(locked)delete locks[id];else locks[id]={...base};commit({...e,locks},s,locked?'Match unlocked':'Saved assignment locked')},
 save:()=>apply(s.map(x=>x===base?read():x)),
 swap:()=>apply(swap.schedule),alt:b=>editor(ctx,id,alts[+b.dataset.i]),
 clear:()=>putScore(null),
 score:()=>{const el=$('#score');if(el.reportValidity())putScore([+el.elements.g0.value,+el.elements.g1.value])}
 })
 if($('#score'))$('#score').onsubmit=ev=>{ev.preventDefault();$('[data-action=score]',d).click()}
}

