import { $,esc,icon,tool,button,lookup,actions,modal,dismiss,toast,notice,fail,byTime } from './ui.mjs'
import {createDemo} from './formats.mjs'
import {schedule} from './schedule.mjs'
import {validate} from './validate.mjs'
import {newFilters,drawBoard} from './board.mjs'
import {editor} from './editor.mjs'
import {simulate} from './simulation.mjs'
import {reschedule} from './reschedule.mjs'
import {settings,guide,inspectBoard} from './setup.mjs'
import {renderReport} from './reports.mjs'

const key='rainout-cup/v2'
const views={schedule:['Schedule','calendar'],brackets:['Brackets','brackets'],teams:['Teams','users'],referees:['Referees','whistle'],exports:['Exports','download']}
let filters=newFilters(),state,history=[],saved=false,view='schedule'
function store(){
 try{localStorage.setItem(key,JSON.stringify([state,...history.slice(0,6)]));saved=true}
 catch{saved=false}
}
function startup(){
 try{
 const records=JSON.parse(localStorage.getItem(key))
 if(records?.[0]&&validate(records[0].event,records[0].schedule).length===0){
 ;[state,...history]=records;saved=true;return
 }
 }catch{}
 const e=createDemo()
 state={event:e,schedule:schedule(e).schedule}
 const issues=validate(e,state.schedule)
 if(issues.length)throw new Error(issues[0].message)
 store()
}
function commit(event,rows,message,revision=false,replace=false){
 const issues=validate(event,rows)
 if(issues.length)throw new Error(issues.slice(0,3).map(x=>x.message).join(' '))
 history.unshift(state);history=history.slice(0,20)
 state={event,schedule:[...rows].sort(byTime),previous:replace?null:revision?state.schedule:state.previous,previousEvent:replace?null:revision?state.event:state.previousEvent}
 if(replace){view='schedule';filters=newFilters()}
 const y=$('.scroller')?.scrollTop,x=$('.scroller')?.scrollLeft
 dismiss();store();render()
 if(!replace&&$('.scroller'))$('.scroller').scrollTo(x||0,y||0)
 toast(message+(saved?'':' · Session only'))
}
function undo(){
 if(!history.length)return
 state=history.shift();dismiss();store();render();toast('Last change undone')
}
function go(next){dismiss();view=next;render();window.scrollTo(0,0)}
function render(){
 const e=state.event
 const ctx={...state,view,saved,go,commit,undo,canUndo:!!history.length,edit:(id,a)=>editor(ctx,id,a),recover:()=>reschedule(ctx,filters.day),simulate:()=>simulate(ctx,filters.day*1440+480),audit:()=>inspectBoard(ctx),settings:()=>settings(ctx)}
 const top=$('#top')
 top.innerHTML=`<div class="navwrap"><button class="logo" data-action="schedule" aria-label="Rainout schedule"><img width="39" height="39" alt="" src="mark.svg">Rainout</button>
 <div class="vbar"></div><button class="event" data-action="settings" title="Tournament settings"><span>${esc(e.name)}</span>${icon('chevron-down',16)}</button>
 <nav>${Object.entries(views).map(([key,[name,symbol]])=>`<button class="link" data-action="${key}" ${key===view?'aria-current="page"':''}>${icon(symbol,18)}${name}</button>`).join('')}</nav>
 <div class="user-tools">${tool('guide','Organizer guide','help','plain')}<button data-action="settings" title="Organizer settings" aria-label="Organizer settings" class="avatar">DP</button></div></div>`
 actions(top,{...Object.fromEntries(Object.keys(views).map(k=>[k,()=>go(k)])),settings:ctx.settings,guide:()=>guide(ctx)})
 const root=$('#app')
 root.onclick=null
 if(view==='schedule')drawBoard(root,ctx,filters)
 else renderReport(root,view,{...state,openMatch:ctx.edit})
}
$('#dialog').addEventListener('click',ev=>{
 if(ev.target!==ev.currentTarget)return
 const r=ev.target.getBoundingClientRect()
 if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)dismiss()
})
document.addEventListener('keydown',ev=>{
 if($('#dialog').open||ev.target.closest('input,textarea,select'))return
 if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==='z'){ev.preventDefault();undo()}
 else if(ev.key==='/'&&$('#query')){ev.preventDefault();$('#query').focus()}
})
try{startup();render()}catch(err){$('#app').innerHTML=notice(esc(err.message),'bad');throw err}

