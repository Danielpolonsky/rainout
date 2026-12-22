import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, unlinkSync, rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {validate} from '../dist/validate.mjs'

// Unit test the distribution artifact, including state handling and the view
// controller callbacks. This fixture has no layout or browser event engine.
const temp=mkdtempSync(join(tmpdir(),'rainout-'))
const dest=join(temp,'Rainout-offline.html')
execFileSync(process.execPath,['scripts/offline.mjs',dest])
const html=readFileSync(dest,'utf8')
unlinkSync(dest)
rmdirSync(temp)
const source=html.split('<script>')[1].split('</script>')[0]

function mount(mobile=false,storage={}) {
 const nodes=new Map()
 const select=k=>{
  if(!nodes.has(k))nodes.set(k,{
   innerHTML:'',querySelector:select,querySelectorAll:()=>[],addEventListener(){},showModal(){this.open=true},
   close(){this.open=false},classList:{toggle(){}},scrollTo(){},scrollIntoView(){},setAttribute(){},
   reportValidity(){return true},elements:{}
  })
  return nodes.get(k)
 }
 const document={querySelector:select,addEventListener(){}}
 const localStorage={getItem:k=>storage[k]||null,setItem:(k,v)=>{storage[k]=v}}
 const FormData=class {
  constructor(form){this.map=form.fields}
  get(k){return this.map[k]??null}
 }
 const env={document,FormData,matchMedia:()=>({matches:mobile}),window:{scrollTo(){}},localStorage,setTimeout(){},clearTimeout(){},clearInterval(){}}
 runInNewContext(source,env)
 const click=(root,action,extra={})=>{
  const control={dataset:{action,...extra}}
  select(root).onclick({target:{closest:()=>control}})
 }
 const read=()=>JSON.parse(storage['rainout-cup/v2'])[0]
 return {select,click,read}
}
test('Offline release contains the resources it uses and fits grid and list controllers',()=>{
 assert.ok(!/<script.+src=|<link rel="stylesheet"/i.test(html))
 const desktop=mount(),phone=mount(true)
 assert.match(desktop.select('#top').innerHTML,/Cascadia Cup/)
 assert.match(desktop.select('#board-content').innerHTML,/fieldgrid/)
 assert.match(phone.select('#board-content').innerHTML,/listwrap/)
 for(const [view,expected] of [['teams','Team schedules'],['referees','Referee assignments'],['brackets','Standings &amp; brackets'],['exports','Notification draft']]){
   phone.click('#top',view)
   assert.ok(phone.select('#app').innerHTML.replaceAll('&amp;','&').includes(expected.replaceAll('&amp;','&')),view)
 }
})
test('Rain plan, playback comparison, apply, restore and undo through offline controllers',()=>{
 const cache={}
 const {select,click,read}=mount(false,cache)
 const baseline=read()
 click('#app','recover')
 select('#incident').fields={day:'0',area:'V1',start:'11:00',end:'12:00'}
 click('#dialog','run')
 assert.match(select('#dialog').innerHTML,/Least disruption/)
 assert.match(select('#details').innerHTML,/6 affected matches/)
 click('#dialog','pick',{index:'1'})
 assert.match(select('#details').innerHTML,/48 affected matches/)
 click('#dialog','sim')
 assert.match(select('#stats').innerHTML,/finished/)
 assert.match(select('#timegraph').innerHTML,/before/)
 assert.deepEqual(read(),baseline)
 click('#dialog','done')
 click('#dialog','apply')
 const next=read()
 assert.equal(next.event.closures.length,3)
 assert.deepEqual(next.previous,baseline.schedule)
 assert.deepEqual(validate(next.event,next.schedule),[])
 const resumed=mount(false,cache)
 assert.match(resumed.select('#app').innerHTML,/48 changed matches/)
 resumed.click('#app','undo')
 assert.deepEqual(resumed.read(),baseline)
})
test('Locked assignment blocks a closure, scoring locks and automatic pool scores can be undone',()=>{
 const {select,click,read}=mount()
 const id='G001'
 select('#move').elements={day:{value:0},time:{value:'08:00'},field:{value:'F1'},ref:{value:'R1'}}
 click('#app','edit',{id})
 click('#dialog','lock')
 assert.equal(read().event.locks[id].start,480)
 click('#app','recover')
 select('#incident').fields={day:'0',area:'V1',start:'08:00',end:'10:00'}
 click('#dialog','run')
 assert.match(select('#problem').innerHTML,/No valid plan found/)
 assert.equal(read().event.closures.length,0)
 click('#dialog','cancel')
 click('#app','edit',{id})
 select('#score').elements={g0:{value:'3'},g1:{value:'1'}}
 click('#dialog','score')
 assert.deepEqual(read().event.scores[id],[3,1])
 click('#top','guide')
 click('#dialog','pools')
 assert.equal(Object.keys(read().event.scores).length,72)
 click('#top','schedule')
 click('#app','undo')
 assert.deepEqual(read().event.scores,{[id]:[3,1]})
})
test('A new event validates before replacing the board',()=>{
 const {select,click,read}=mount()
 click('#top','settings')
 click('#dialog','new')
 const form=select('#settings')
 form.querySelector=()=>null
 form.fields={name:'North Bay',count:'2',format:'elimination',date:'2027-06-19'}
 click('#dialog','save')
 assert.equal(read().event.name,'North Bay')
 assert.equal(read().schedule.length,14)
 assert.deepEqual(validate(read().event,read().schedule),[])
 click('#app','undo')
 assert.equal(read().event.name,'Cascadia Cup')
})

