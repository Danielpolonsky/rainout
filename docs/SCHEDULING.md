# Scheduling the first draw

The optimizer in `dist/schedule.mjs` produces a deterministic list schedule on a minute grid. Each trial builds a complete candidate from resource availability and prerequisite relationships. Once an event is underway, use the separate recovery engine for incident-specific alternatives.

## Calling the solver

Run from the project root with Node 22 or later.

```sh
node --test tests/schedule.test.mjs
```

The browser and Node use the same modules. Here is a complete JavaScript example for the root directory.

```js
import { createDemo } from './dist/formats.mjs'
import { schedule } from './dist/schedule.mjs'
import { validate } from './dist/validate.mjs'

const event = createDemo()
const result = schedule(event)
const failures = validate(event, result.schedule)
if (result.unscheduled.length || failures.length) {
  console.error(result.unscheduled, result.reasons, failures)
} else {
  console.table(result.schedule)
}
```

The optional second argument accepts `{ mode, base }`. The default mode is `optimized`. A base is a previous array of assignments. A lock on the event is a hard commitment to a complete assignment, including its referee. If two locks contradict one another, the first feasible lock in match order stays in place and the unusable one is reported as unassigned. Inspect both the coverage and independent validation before applying any result.

## Switching strategies

| Mode | Construction | Referee choice |
| --- | --- | --- |
| Sequential | Start with locks. Visit previous kickoffs in chronological order, taking prerequisites first. Place each at the earliest legal kickoff on any field. Without a previous draw, use release then input order. | First eligible in roster order |
| Greedy | Reserve valid previous games in kickoff order after locks. Fill gaps by the sequential rule. | Retain reserved officials and take the first eligible replacement for a gap |
| Optimized | Compare seven deterministic construction trials, retaining valid commitments in the first four when a base exists. Later trials can rearrange unlocked games. | Retain prior officials when feasible during preservation. For new placements minimize workload, with a cost for switching venues. |

The two baseline modes have identical behavior when there are no existing commitments. Their difference is measurable after disruptions, where avoiding a rebuild and protecting later assignments can also leave fewer open slots for repairs.

## How the optimizer decides

1. Order fixtures by release, group, round, slot within that round and division. Trials vary these priorities. They include assigning pools to neighboring fields for parallel games, rotating through divisions and filling one division at a time. A dependency traversal brings prerequisites ahead of their successors.
2. For each game, ask the constraint index for the earliest feasible slot on each field. Search starts at the later of stage release and the final whistle of its latest prerequisite. Field cost begins at kickoff time. Some trials prefer a home field, applying 35 minutes of penalty to a different pitch and 95 to a different park. Each participant changing parks adds the travel allowance. One quarter of the spread in same-day participant rest gaps penalizes unequal recovery. Preservation trials also penalize displacement from the old time and a field change. These are selection costs, separate from mandatory travel and rest.
3. Choose a legal referee. Count prior duty minutes at twice their value on the same day, once on another day. Add the travel allowance for each same-day assignment at a different park.
4. Compare trials by missing games first, changed assignments second and games spilling past the release day third. Break remaining ties with the cost below. Equal costs keep the earlier trial.
5. For an undisrupted new schedule, rotate full waves of equal-length games among fields within each park. Neighboring parks rotate in opposite directions. Each permutation is checked again and rejected if illegal. This step never changes kickoff or referee, and is skipped for previous schedules, scores, locks, late arrivals, closures or incomplete draws.

The final tie-breaking cost, lower being better, is

```text
total absolute kickoff movement
+ 4 × sum of each day's last finish in minutes from local midnight
+ 2 × greatest same-day rest above the required minimum
+ total same-day rest above the minimum / number of teams
+ same-day team transfers × travel minutes
+ 0.5 × difference between longest and shortest referee duty totals
```

The coefficients are product choices for the first draw. They do not estimate revenue or injury risk. Unresolved games reserve every potential entrant, so projected rest or travel totals can be conservative. The separate incident alternatives use their own metrics.

## Bounds and verification

In the default Cascadia Cup there are 72 pool games, six fields and 45 minutes per game. Even with unlimited officials the earliest possible finish for all pool games is nine hours after the 8 AM opening. The automated test checks all twelve full waves finish by 5 PM. It also checks that every official receives six assignments over the weekend and each division uses all three pitches in its park equally.

All six unresolved Sunday matches per division share potential entrants under the conservative reservation rule. Six 45-minute matches and five 45-minute rests require at least 495 minutes. The default draw attains this bound from 8 AM through 4:15 PM. Once scores determine who actually advances, earlier finishes may become possible.

The optimizer uses bounded heuristics. An incomplete search result does not establish mathematical impossibility. A different grid, match ordering, referee allocation or relaxation of a discretionary lock may admit a solution. The schedule tests cover determinism, purity, referee replacement, retained commitments, contradictory closures, reversed dependencies, cycles, unavailable officials and empty draws. For individual feasibility checks see [Scheduling constraints](constraints.md).
