import { $,esc,icon,tool,button,day,cal,clock,stamp,dateRange,lookup,row,person,stage,opts,venue,changed,palette,byTime,actions } from './ui.mjs'
import {makeKernel} from './constraints.mjs'
import {label} from './formats.mjs'
import {validate} from './validate.mjs'
export const newFilters=()=>({day:0,venue:'',division:'',query:'',mode:matchMedia('(max-width:760px)').matches?'list':'grid'})
const unit=2.55
const dayLabel=(e,d)=>['Sat','Sun'][d]+', '+cal(e,d)
const by=(k,v)=>`data-${k}="${esc(v)}"`

export function drawBoard(container,ctx,f) {
 const {event:e,schedule:s,previous,previousEvent,edit,undo,canUndo,recover,simulate,audit,settings}=ctx
 const problems=validate(e,s)
 const changedIds=new Set(previous?s.filter(a=>changed(a,row(previous,a.matchId))||lookup(previousEvent.matches,a.matchId)?.duration!==lookup(e.matches,a.matchId).duration).map(a=>a.matchId):[])
 container.innerHTML=`<section class="banner">
 <div><div class="title-row"><h1>Match schedule</h1><button class="pass ${problems.length?'warn':''}" data-action="audit">${icon(problems.length?'warning':'verified',16)}${problems.length?problems.length+' conflicts':'No conflicts'}</button></div>
 <div class="meta">${icon('calendar',16)} ${dateRange(e)}<i></i>${e.teams.length} teams<i></i>${s.length} matches<i></i>${e.fields.length} fields</div></div>
 <div class="buttons">${tool('undo','Undo last change','undo','',canUndo?'':'disabled')}${button('simulate','Simulate','play') }${button('recover','Reschedule','rain','primary')}</div></section>
 ${previous?`<div class="revision"><span>${icon('verified',17)} ${changedIds.size} changed matches since the last schedule</span>${button('exports','View draft','','text')}</div>`:''}
 <section class="board">
 <div class="toolbar">
 <div class="toggle days">${[0,1].map(d=>button('day',dayLabel(e,d),'',f.day===d?'on':'',by('day',d))).join('')}</div>
 <div class="divider"></div>
 <div class="tools">
 <label class="select">${icon('pin',16)}<select id="venue" aria-label="Venue"><option value="">All venues</option>${opts(e.venues,f.venue)}</select></label>
 <label class="select"><select id="division" aria-label="Division"><option value="">All divisions</option>${opts(e.divisions,f.division)}</select></label>
 </div>
 <label class="find">${icon('search',17)}<input id="query" type="search" placeholder="Find a team" aria-label="Search for a team, match or referee" value="${esc(f.query)}"></label>
 <div class="toggle modes">${tool('grid','Field grid','grid',f.mode==='grid'?'on':'') }${tool('list','List view','list',f.mode==='list'?'on':'')}</div>
 </div>
 <div id="board-content"></div>
 </section>
 <div class="fineprint"><span>${icon('clock',15)} Local time · Pacific</span><span>${icon('shield',15)} Private workspace · ${ctx.saved?'Saved on this device':'Session only'}</span>${button('settings','Tournament settings','filter','text')}</div>`
 const board=$('#board-content')
 const paint=()=>{
 const fields=e.fields.filter(x=>!f.venue||f.venue===x.venue)
 const matches=new Map(e.matches.map(m=>[m.id,m]))
 const q=f.query.trim().toLowerCase()
 const visible=s.filter(a=>{
 const m=matches.get(a.matchId)
 return day(a.start)===f.day&&fields.some(x=>x.id===a.fieldId)&&(!f.division||f.division===m.division)&&(!q||[a.matchId,label(e,m,'home'),label(e,m,'away'),lookup(e.refs,a.refId).name].some(n=>n.toLowerCase().includes(q)))
 }).sort(byTime)
 const tag=(a,m)=>`<span class="card-tag"><b>${m.division}</b><span>${stage(m)}</span>${changedIds.has(m.id)?'<em title="Edited match">Edited</em>':''}${e.locks[m.id]?icon(e.scores[m.id]?'verified':'lock',14):''}</span>`
 if(!visible.length&&(q||f.division||f.venue||f.mode==='list')){
 board.innerHTML=`<div class="empty">${icon('calendar',34)}<h3>No matching games on ${dayLabel(e,f.day)}</h3><p>Try another day or change your filters.</p>${button('clear','Show all games')}</div>`;return
 }
 if(f.mode==='list'){
 let last
 board.innerHTML=`<div class="listwrap">${visible.map(a=>{
 const m=matches.get(a.matchId),field=lookup(e.fields,a.fieldId),head=last!==a.start?`<div class="list-time">${clock(a.start)}</div>`:''
 last=a.start
 return `${head}<button class="listrow ${palette(m.division)}" data-action="edit" data-id="${m.id}"><span class="rail"></span>${tag(a,m)}<span class="versus">${person(e,m,'home')}${person(e,m,'away')}</span>
 <span class="listplace"><strong>${esc(field.name)}</strong><small>${esc(venue(e,field))}</small></span><span class="listref">${icon('whistle',16)} ${esc(lookup(e.refs,a.refId).name)}</span>${icon('more')}</button>`
 }).join('')}</div>`
 return
 }
 const from=f.day*1440+480,to=f.day?2520:1200
 const windows=(field)=>{
 const blocks=e.closures.filter(c=>c.fieldId===field.id).map(c=>[c.start,c.end,'Closed'])
 const [a,b]=field.windows[f.day]||[to,to]
 blocks.push([from,a,'Unavailable'],[b,to,'Unavailable'])
 return blocks.map(([l,r,t])=>r<=from||l>=to||r<=l?'':`<div class="closed" style="top:${(Math.max(from,l)-from)*unit}px;height:${(Math.min(to,r)-Math.max(from,l))*unit}px">${esc(t)} · ${clock(Math.max(from,l))}–${clock(Math.min(to,r))}</div>`).join('')
 }
 const times=[]
 for(let t=from;t<to;t+=45)times.push(t)
 const tick=`<div class="axis">${times.map(t=>`<span style="top:${(t-from)*unit}px">${clock(t)}</span>`).join('')}</div>`
 const card=(a)=>{
 const m=matches.get(a.matchId),locked=e.locks[m.id]
 const title=m.id+' · '+stamp(a.start)+' – '+clock(a.start+m.duration)+' · '+lookup(e.refs,a.refId).name
 return `<button type="button" data-action="edit" title="${esc(title)}" aria-label="${esc(title+' '+label(e,m,'home')+' vs '+label(e,m,'away'))}" draggable="${!locked}" data-id="${m.id}" class="match ${palette(m.division)} ${locked?'fixed':''}" style="top:${(a.start-from)*unit+5}px;height:${m.duration*unit-10}px">
 ${tag(a,m)}${person(e,m,'home') }${person(e,m,'away')}
 ${(a.start-from)%45||m.duration!==45?`<span class="offtime">${clock(a.start)} – ${clock(a.start+m.duration)}</span>`:''}</button>`
 }
 board.innerHTML=`<div class="scroller"><div class="fieldgrid" style="--n:${fields.length};--step:${unit*45}px;--height:${(to-from)*unit}px">
 <div class="gridhead"><div class="timehead">${icon('clock',18)}</div>${fields.map(x=>`<div class="fieldhead"><strong>${esc(x.name)}</strong><span>${icon('pin',13)} ${esc(venue(e,x))}</span></div>`).join('')}</div>
 <div class="tracks">${tick}${fields.map(x=>`<div class="track" data-field="${x.id}">${windows(x)}${visible.filter(a=>a.fieldId===x.id).map(card).join('')}</div>`).join('')}</div>
 </div></div>`
 enableDrag(board,e,s,from,edit)
 }
 paint()
 for(const id of ['venue','division','query'])$('#'+id).oninput=ev=>{f[id]=ev.target.value;paint()}
 const redraw=()=>drawBoard(container,ctx,f)
 actions(container,{undo,simulate,recover,audit,settings,exports:()=>ctx.go('exports'),day:b=>{f.day=+b.dataset.day;redraw()},grid:()=>{f.mode='grid';redraw()},list:()=>{f.mode='list';redraw()},edit:b=>edit(b.dataset.id),clear:()=>{Object.assign(f,newFilters(),{mode:f.mode});redraw()}})
}
function enableDrag(board,e,s,from,edit){
 let active,k,ghost,last
 function clear(){ghost?.remove();ghost=null;last=null;active=null;$('.dragging',board)?.classList.remove('dragging')}
 const grid=$('.tracks',board)
 grid.ondragstart=ev=>{
 const card=ev.target.closest('.match')
 if(!card||card.draggable===false){ev.preventDefault();return}
 active=row(s,card.dataset.id);k=makeKernel(e,s)
 ev.dataTransfer.setData('text/plain',active.matchId);ev.dataTransfer.effectAllowed='move'
 card.classList.add('dragging')
 }
 grid.ondragend=clear
 grid.ondragover=ev=>{
 const track=ev.target.closest('.track')
 if(!active||!track)return
 ev.preventDefault()
 const card=ev.target.closest('.match')
 const other=card&&row(s,card.dataset.id)
 const y=ev.clientY-track.getBoundingClientRect().top
 const start=other?other.start:from+Math.max(0,Math.floor(y/unit/e.step)*e.step)
 if(last?.start===start&&last.fieldId===track.dataset.field)return
 last={...active,fieldId:track.dataset.field,start};ghost?.remove()
 ghost=document.createElement('span')
 const pass=k.canPlace(last)
 ghost.className='preview '+(pass?'valid':'blocked')
 ghost.style.top=(start-from)*unit+'px'
 ghost.style.height=lookup(e.matches,active.matchId).duration*unit+'px'
 ghost.textContent=clock(start)+(pass?' · Available':other?' · Review swap':' · Check conflict')
 track.append(ghost)
 }
 grid.ondrop=ev=>{
 if(!last||!active)return
 ev.preventDefault()
 const id=active.matchId,a=last,move=changed(a,active);clear()
 if(move)edit(id,a)
 }
}
