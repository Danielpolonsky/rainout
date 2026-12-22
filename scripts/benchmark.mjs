import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { createDemo } from '../dist/formats.mjs'
import { schedule } from '../dist/schedule.mjs'
import { applyIncident, measurePlan, recover } from '../dist/recovery.mjs'
import { validate } from '../dist/validate.mjs'
import { scenarios, withCommitments, impossibleCases, pack } from './scenarios.mjs'

const round = x => Math.round(x*100)/100
const mean = values => round(values.reduce((a,b) => a+b,0) / values.length)
function percentile(values, p) {
  const sorted = [...values].sort((a,b) => a-b)
  const i = (sorted.length-1)*p, low = Math.floor(i)
  return round(sorted[low] + (sorted[Math.ceil(i)] - sorted[low])*(i-low))
}
const time = fn => {
  const start = performance.now(), result = fn()
  return [result,round(performance.now()-start)]
}
const strategies = ['recovery','greedy','sequential']
const machine = {node:process.version, platform:process.platform, arch:process.arch,
  cpu:cpus()[0]?.model ?? 'unknown', logicalCores:cpus().length}
const e = createDemo()
const [initial, drawMs] = time(() => schedule(e))
const base = initial.schedule
assert.deepEqual(initial.unscheduled, [])
assert.deepEqual(validate(e,base), [])
const cases = scenarios(e,base)
assert.equal(new Set(cases.map(({incident,closures}) => JSON.stringify({incident,closures}))).size, cases.length)

function run(mode, c) {
  const given = withCommitments(e,base,c)
  const [output, ms] = time(() => {
    if (mode === 'recovery') return recover(given,base,c.incident)
    const event = applyIncident(given,base,c.incident)
    return {event, plans:[schedule(event,{mode,base})]}
  })
  const {event,plans,reasons} = output
  // Evaluate against the same transformation of the provided input in each arm.
  assert.deepEqual(event,applyIncident(given,base,c.incident))
  for (const id of c.locks) assert.deepEqual(event.locks[id], given.locks[id])
  const proposals = plans.map(plan => {
    const issues = validate(event,plan.schedule)
    if (mode === 'recovery') assert.deepEqual(issues,[],c.id + ': invalid recommendation')
    const edits = pack(base,plan.schedule)
    if (issues.length) return {edits,issues:issues.map(i => [i.code,i.matchId])}
    const metrics = measurePlan(event,base,plan.schedule)
    assert.equal(metrics.changed, edits.length)
    if (mode === 'recovery') assert.deepEqual(plan.metrics,metrics)
    return {name:plan.name, edits, metrics}
  })
  if (!plans.length) assert.ok(reasons?.length)
  return {ms,valid:Boolean(proposals[0]?.metrics),proposals,...(reasons?.length ? {reasons} : {})}
}
// One untimed warm-up per method. Method order rotates to reduce order effects.
for (const method of strategies) run(method,cases[0])
for (const [i,c] of cases.entries()) {
  c.results = {}
  for (let k=0; k<strategies.length; k++) {
    const method = strategies[(i+k)%strategies.length]
    c.results[method] = run(method,c)
  }
}
const controls = impossibleCases(e,base)
for (const c of controls) {
  const result = run('recovery',c)
  assert.equal(result.proposals.length,0)
  assert.ok(result.reasons.length)
  c.reasons = result.reasons
}
const paired = cases.filter(c => strategies.every(mode => c.results[mode].valid))
assert.ok(paired.length)
const fields = ['changed','shift','totalDelay','refChanges','fieldChanges','finish','fairness','minRest','spillover']
function summarize(mode) {
  const rows = cases.map(c => c.results[mode])
  const valid = rows.filter(r => r.valid)
  const pairedMetrics = paired.map(c => c.results[mode].proposals[0].metrics)
  const timings = rows.map(r => r.ms)
  const byFamily = Object.fromEntries(['weather','field','late','overrun'].map(f => [
    f,cases.filter(c => c.incident.type === f && c.results[mode].valid).length
  ]))
  const fewer = paired.filter(c => c.results.recovery.proposals[0].metrics.changed < c.results[mode].proposals[0].metrics.changed).length
  const ties = paired.filter(c => c.results.recovery.proposals[0].metrics.changed === c.results[mode].proposals[0].metrics.changed).length
  return {valid:valid.length,byFamily,
    offered:rows.reduce((n,r) => n + r.proposals.filter(p => p.metrics).length,0),
    p50:percentile(timings,0.5), p95:percentile(timings,0.95), max:Math.max(...timings),
    pairedMeans:Object.fromEntries(fields.map(k => [k,mean(pairedMetrics.map(m => m[k]))])),
    recoveryChanges:{fewer,ties,more:paired.length-fewer-ties}}
}
const summary = Object.fromEntries(strategies.map(k => [k,summarize(k)]))
const doc = {machine,drawMs, base, caseCount:cases.length, pairedCount:paired.length, summary, cases, controls}
writeFileSync(new URL('../docs/benchmark.json',import.meta.url),JSON.stringify(doc)+'\n')
const lines = [
  '# Cascadia Cup | Disruption benchmark','',
  'Run `node scripts/benchmark.mjs` from the project root to regenerate this report and `docs/benchmark.json`. Run `node --test tests/evidence.test.mjs` to independently replay the saved proposals. No network, APIs or random input are needed.','',
  '## Test design','',
  'The reference board contains ' + e.teams.length + ' fictional teams, ' + base.length + ' games, six fields at two venues, ' + e.refs.length + ' referees, shared coaches and unresolved playoff slots. The independent validator accepted this starting board. Each trial starts from the same draw.','',
  'Each of ' + cases.length + ' deterministic cases combines a primary incident with a second field closure at the next wave on another field. Saturday cases additionally lock two future appointments and Sunday cases lock one. Games already underway are frozen at the applicable cutoff. Every case retains the same rest, travel, venue, referee, dependency and deadline requirements.','',
  '| Primary incident | Cases | Range |','| --- | ---: | --- |',
  '| Weather | 16 | One whole venue loses three fields for 30 to 180 minutes |',
  '| Canceled fields | 16 | One or two fields lost through the end of the day |',
  '| Late team | 16 | First eligible kickoff delayed 45 to 225 minutes |',
  '| Overrun | 16 | A fixed game grows by 15 to 75 minutes |','',
  'The same incident transformation runs for all three methods. Recovery explores alternative neighborhoods and returns up to three distinct plans. Its first recommendation is scored. Greedy keeps feasible existing slots then backfills at the earliest legal time. Sequential rebuilds unfrozen games in original order at the first legal time. Both baselines pick the first feasible official.','',
  '## Complete schedules','',
  'A success requires all matches and zero independent validator findings. A rejected or incomplete schedule counts as a failure. The recommendation count includes all valid alternatives. A failed heuristic search does not establish infeasibility.','',
  '| Method | Weather | Fields | Late | Overrun | Valid cases | Valid schedules |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...strategies.map(k => {
    const s=summary[k], b=s.byFamily
    return '| '+[k,b.weather,b.field,b.late,b.overrun,s.valid+' / '+cases.length,s.offered].join(' | ')+' |'
  }),'',
  'Four additional negative controls forced an outage over a locked match, canceled its field, put an arrival after the deadline or extended a pinned game beyond the deadline. Recovery withheld plans and returned explanations for all four. Controls are excluded from all tables.','',
  '## Tradeoffs on the ' + paired.length + ' cases completed by all methods','',
  'Values are means over identical cases. Changed counts a match once for any kickoff, field or referee change. Shift sums absolute kickoff changes across the event in minutes. Delay counts only later starts. Finish is in minutes after Sunday midnight. Spill counts matches pushed to the next day.','',
  '| Method | Changed | Ref changes | Field changes | Shift | Delay | Finish | Rest score | Spill |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...strategies.map(k => {
    const m=summary[k].pairedMeans
    return '| '+[k,m.changed,m.refChanges,m.fieldChanges,m.shift,m.totalDelay,round(m.finish-1440),m.fairness,m.spillover].join(' | ')+' |'
  }),'',
  ...strategies.slice(1).map(k => {
    const {fewer,ties,more}=summary[k].recoveryChanges
    return 'Compared with '+k+', recovery changed fewer matches in '+fewer+' cases, tied in '+ties+' and changed more in '+more+'.'
  }),'',
  'The rest score uses all possible entrants for unresolved matches. Deduct travel from the same-day rest gap, award 50 points for minimum rest and cap credit at 100 for twice the minimum. Average within each team, then weight the overall mean at 75% and the lowest team at 25%. This score expresses a planning preference. Player outcomes were outside the trial.','',
  '## Elapsed time','',
  [machine.node,machine.platform,machine.arch,machine.cpu,machine.logicalCores+' logical cores'].join(' · ')+'. One cold board generation took '+drawMs+' ms.','',
  '| Method | Median ms | p95 ms | Max ms |','| --- | ---: | ---: | ---: |',
  ...strategies.map(k => '| '+[k,summary[k].p50,summary[k].p95,summary[k].max].join(' | ')+' |'),'',
  'Each method had one excluded warm-up. Execution order rotated over trials. Wall time includes incident handling and search, including generation of all recovery choices. It excludes the independent audit, serialization and rendering. Percentiles interpolate adjacent sorted samples at index (n − 1) × p. Timing reflects a single run on shared hardware. Device and background load matter.','',
  '## Evidence and limits','',
  'The JSON includes the base draw, exact disruptions, future locks, measured times, validator rejections, reasons for blocked repairs and assignment edits. A tuple [match ID, minute, field ID, referee ID] replaces a row. A one-item tuple deletes it. Saved proposals can be checked without invoking either search algorithm.','',
  'All results concern one synthetic tournament and a fixed stress matrix. They do not estimate field failure rates or certify a global optimum. Unresolved entrants reserve all possible resources, so the planner may reject draws that would work after scores are known.','',
  '## Exceptions by case','',
  ...strategies.map(k => '- '+k+' had '+(cases.filter(c => !c.results[k].valid).map(c => c.id).join(', ') || 'no failures')+'.'),''
]
writeFileSync(new URL('../docs/benchmark.md',import.meta.url),lines.join('\n'))
console.log(JSON.stringify({machine,drawMs,caseCount:cases.length,pairedCount:paired.length,summary},null,2))
