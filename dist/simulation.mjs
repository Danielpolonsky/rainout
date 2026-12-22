import { $,esc,icon,button,day,clock,stamp,lookup,row,teams,changed,byTime,actions,modal,dismiss,person,palette,venue } from './ui.mjs'
import {recordResult} from './formats.mjs'

// Deterministic mock outcomes. Never modify a real score or a working schedule.
export function playThrough(e,s,until=Infinity){
 let projection=e
 for(const a of [...s].sort(byTime)){
  const id=a.matchId,m=lookup(projection.matches,id)
  if(projection.scores[id]||a.start+m.duration>until)continue
  let seed=23
  for(const c of id+m.home+m.away)seed=(seed*31+c.charCodeAt(0))>>>0
  const x=(seed>>>5)%4,y=seed%4
  projection=recordResult(projection,s,id,[x,m.stage!=='Pool'&&y===x?y+1:y])
 }
 return projection
}
export function frame(e,s,t){
 const played=[],now=[],queued=[]
 for(const a of s){
  const m=lookup(e.matches,a.matchId)
  if(t>=a.start+m.duration)played.push(a)
  else if(t>=a.start)now.push(a)
  else queued.push(a)
 }
 return {played,now,queued:queued.sort(byTime)}
}
export function simulate(ctx,at=480,back){
 const {event:e,schedule:s,previous:prev,previousEvent:pe}=ctx
 let t=at,playing=false,interval
 const projected=playThrough(e,s)
 const d=modal('Tournament simulation',`<div class="playbar">
 ${button('play','Play','play','primary')}<strong id="now"></strong>
 <div class="toggle">${button('sat','Sat') }${button('sun','Sun')}</div><select id="speed" aria-label="Simulated minutes per second"><option value="5">5 min / sec</option><option value="15" selected>15 min / sec</option><option value="45">45 min / sec</option></select></div>
 <div id="stats"></div>
 <div id="timegraph"></div>
 <input type="range" id="scrub" aria-label="Time of day" step="1">
 <div class="key"><span>Scheduled</span>${prev?'<span class="keychange">Changed</span><span class="keyprev">Previous</span>':''}<span class="keynow">In play</span></div>
 <div id="pitches"></div>
 <small>Playback uses fictional results for unscored games. It leaves your saved results and assignments untouched.</small>`,button('done',back?'Return to plans':'Done','','primary'),'wide')
 const scrub=$('#scrub')
 function paint(){
 const state=frame(e,s,t),old=prev&&frame(pe,prev,t)
 const first=day(t)*1440+480,last=day(t)?2520:1200
 const pos=v=>100*(v-first)/(last-first)
 const match=a=>lookup(e.matches,a.matchId)
 $('#now').textContent=stamp(t)
 $('[data-action=sat]',d).classList.toggle('on',!day(t))
 $('[data-action=sun]',d).classList.toggle('on',!!day(t))
 scrub.min=first;scrub.max=last;scrub.value=t
 const stat=(k,v,x)=>`<span><b>${v}</b> ${k} ${prev&&v!==x?`<small>was ${x}</small>`:''}</span>`
 $('#stats').innerHTML=stat('finished',state.played.length,old?.played.length)+stat('in play',state.now.length,old?.now.length)+stat('upcoming',state.queued.length,old?.queued.length)
 const band=(a,prior=false)=>{
 const m=lookup((prior?pe:e).matches,a.matchId)
 const different=!prior&&prev&&(changed(a,row(prev,a.matchId))||m.duration!==lookup(pe.matches,a.matchId).duration)
 const live=!prior&&state.now.includes(a)
 return `<i title="${esc(a.matchId)} · ${clock(a.start)}" class="${prior?'before':different?'moved':''} ${live?'active':''}" style="left:${pos(a.start)}%;width:${100*m.duration/(last-first)}%"></i>`
 }
 $('#timegraph').innerHTML=e.fields.map(f=>{
 const relevant=a=>a.fieldId===f.id&&day(a.start)===day(t)
 return `<div class="lane"><span>${esc(f.name)}</span><div>${e.closures.filter(c=>c.fieldId===f.id&&c.end>first&&c.start<last).map(c=>`<i class="shut" style="left:${pos(Math.max(c.start,first))}%;width:${pos(Math.min(c.end,last))-pos(Math.max(c.start,first))}%"></i>`).join('')}${s.filter(relevant).map(a=>band(a)).join('')}${prev?prev.filter(relevant).map(a=>band(a,true)).join(''):''}<b style="left:${pos(t)}%"></b></div></div>`
 }).join('')
 $('#pitches').innerHTML=e.fields.map(f=>{
 const active=state.now.find(a=>a.fieldId===f.id),up=state.queued.find(a=>a.fieldId===f.id)
 const a=active||up,m=a&&lookup(projected.matches,a.matchId)
 const closed=e.closures.some(c=>c.fieldId===f.id&&c.start<=t&&t<c.end)
 return `<div class="pitch ${active?'playing':''}"><div class="line"><b>${esc(f.name)}</b><small>${active?`${t-a.start}′ / ${m.duration}′`:closed?'Closed':a?'Next · '+stamp(a.start):'Finished'}</small></div>${m?`<div class="teams">${person({...projected,scores:{}},m,'home',16)}${person({...projected,scores:{}},m,'away',16)}</div>`:'<p>No further matches</p>'}<div class="meter"><i style="width:${active?(t-active.start)*100/m.duration:0}%"></i></div></div>`
 }).join('')
 }
 function stop(){
 clearInterval(interval);playing=false
 const b=$('[data-action=play]',d)
 if(b)b.innerHTML=icon('play')+' Play'
 }
 function play(){
 if(playing){stop();return}
 if(t>=2520)t=480
 playing=true
 $('[data-action=play]',d).innerHTML=icon('pause')+' Pause'
 interval=setInterval(()=>{
 if(!d.open||!d.contains(scrub)){stop();return}
 t+=Number($('#speed').value)/5
 if(t>1200&&t<1920)t=1920
 if(t>=2520){t=2520;stop()}
 paint()
 },200)
 }
 scrub.oninput=()=>{stop();t=+scrub.value;paint()}
 $('#timegraph').onclick=ev=>{
 const lane=ev.target.closest('.lane>div');if(!lane)return
 stop()
 const box=lane.getBoundingClientRect()
 t=Math.round(+scrub.min+(+scrub.max-+scrub.min)*(ev.clientX-box.left)/box.width)
 paint()
 }
 actions(d,{play,sat:()=>{t=480;paint()},sun:()=>{t=1920;paint()},done:()=>{stop();back?back():dismiss()}})
 d.addEventListener('close',stop,{once:true})
 paint()
}
