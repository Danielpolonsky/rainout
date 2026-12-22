import {icon} from './icons.mjs'
import {label} from './formats.mjs'
export {icon}
export const $=(sel,root=document)=>root.querySelector(sel)
export const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const day=t=>Math.floor(t/1440)
export const two=n=>String(n).padStart(2,'0')
export const clock=t=>`${Math.floor(t/60)%12||12}:${two(t%60)} ${t%1440<720?'AM':'PM'}`
export const stamp=t=>(day(t)?'Sun ':'Sat ')+clock(t)
export const hhmm=t=>two(Math.floor(t/60)%24)+':'+two(t%60)
export const time=s=>Number(s.split(':')[0])*60+Number(s.split(':')[1])
export const cal=(e,d,opts={month:'short',day:'numeric'})=>new Date(Date.parse(e.date+'T12:00Z')+d*86400000).toLocaleDateString('en-US',{...opts,timeZone:'UTC'})
export const dateRange=e=>cal(e,0)+'–'+cal(e,1,{day:'numeric',...(cal(e,0,{month:'short'})===cal(e,1,{month:'short'})?{}:{month:'short'})})+', '+cal(e,1,{year:'numeric'})
export const lookup=(list,id)=>list.find(x=>x.id===id)
export const row=(s,id)=>s.find(x=>x.matchId===id)
export const teams=(e,m)=>esc(label(e,m,'home'))+' vs '+esc(label(e,m,'away'))
export const changed=(a,b)=>!a||!b||a.start!==b.start||a.fieldId!==b.fieldId||a.refId!==b.refId
export const opt=(v,label,selected)=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(label)}</option>`
export const opts=(list,sel)=>list.map(x=>opt(x.id,x.name,sel)).join('')
export function button(id,text,symbol='',kind='',other=''){
 return `<button type="button" data-action="${id}" class="btn ${kind}" ${other}>${symbol?icon(symbol):''}${text?`<span>${text}</span>`:''}</button>`
}
export const tool=(id,title,symbol,kind='',other='')=>button(id,'',symbol,'square '+kind,`title="${esc(title)}" aria-label="${esc(title)}" ${other}`)
export const notice=(t,type='info')=>`<div class="note ${type}">${icon(type==='good'?'verified':type==='bad'?'warning':'shield',19)}<div>${t}</div></div>`
export const venue=(e,f)=>lookup(e.venues,f.venue).name
export const fieldLabel=(e,id)=>{let f=lookup(e.fields,id);return f.name+' · '+venue(e,f)}
export const stage=m=>m.pool?'Pool '+m.pool:m.stage.replace('Consolation semifinal','Plate SF').replace('Consolation final','Plate final')
export const palette=id=>'d'+(Number(id.slice(1))-10)
const colors=['#214184','#b93a39','#068093','#146c4e','#753fb7','#ed8b12','#22405a','#4c72da','#a72857','#0c9973','#265994','#cd5924','#396143','#6b52ba','#be383d','#046cac']
const shapes=['M2 2h16v8q0 6-8 9-8-3-8-9Z','M10 1 18 4v5q0 6-8 10-8-4-8-10V4Z','M10 1a9 9 0 1 1 0 18 9 9 0 0 1 0-18','M10 1 18 5v9l-8 5-8-5V5Z']
const glyphs=[
'M10 4 11.6 8 16 8.3 12.5 11l1 4.4-3.5-2.5-3.5 2.5 1-4.4L4 8.3 8.4 8Z',
'M4 13 10 4l6 9h-3l-3-5-3 5Z',
'M5 5h2v8l-2-2ZM9 5h2v11l-2-1ZM13 5h2v6l-2 2Z',
'M4 6l3 3 3-4 3 4 3-3-2 7H6ZM6 14h8v1H6Z',
'M11 3 5 11h4l-1 5 7-8h-5Z',
'M4 7h4V4h4v3h4v4h-4v4H8v-4H4Z',
'M4 12 14 4l2 3L6 15ZM4 7l4-3v3l-4 3Z',
'M10 3 5 9h3l-3 2h4v2h2v-2h4l-3-2h3Z'
]
export function crest(id,size=18){
 if(!id)return icon('trophy',size)
 const n=Number(id.slice(1))-1,i=(n*11+Math.floor(n/16)*3)%16
 const c=colors[i],g=glyphs[(n*3+Math.floor(n/8))%8],s=shapes[(n+Math.floor(n/4))%4]
 return `<svg aria-hidden="true" class="crest" width="${size}" height="${size}" viewBox="0 0 20 20"><path fill="${c}" stroke="${c}" stroke-width="1.3" d="${s}"/><path fill="none" stroke="#fff" stroke-width=".75" opacity=".85" transform="translate(1.25 1.25) scale(.875)" d="${s}"/><path fill="${i%3===0?'#ffdf83':'white'}" d="${g}"/></svg>`
}
export function person(e,m,side,size=18){
 return `<span class="team">${crest(m[side],size)}<span>${esc(label(e,m,side))}</span>${e.scores[m.id]?`<b>${e.scores[m.id][side==='home'?0:1]}</b>`:''}</span>`
}
let timeout
export function toast(t){
 const x=$('#toast')
 x.textContent=t;x.hidden=false;clearTimeout(timeout);timeout=setTimeout(()=>x.hidden=true,3600)
}
export function modal(title,body,footer='',wide=''){
 const d=$('#dialog')
 d.className=wide
 d.innerHTML=`<div class="d-head"><h2 id="dialog-title">${title}</h2>${tool('dismiss','Close','x','plain')}</div><div class="d-body">${body}</div>${footer?`<div class="d-foot">${footer}</div>`:''}`
 if(!d.open)d.showModal()
 $('button[data-action="dismiss"]',d).onclick=()=>d.close()
 return d
}
export const dismiss=()=>$('#dialog').close()
export const cancel=()=>button('cancel','Cancel','','plain')
export const fail=err=>{let target=$('#problem');if(target)target.innerHTML=notice(esc(err.message||err),'bad');else toast(err.message||String(err))}
export function actions(root,handlers){
 root.onclick=ev=>{
 const b=ev.target.closest('[data-action]')
 if(b&&!b.disabled&&handlers[b.dataset.action]){
 try{let r=handlers[b.dataset.action](b,ev);if(r?.catch)r.catch(fail)}catch(e){fail(e)}
 }
 }
}
export const byTime=(a,b)=>a.start-b.start||a.fieldId.localeCompare(b.fieldId)

