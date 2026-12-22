# Independent schedule audit

The batch checker in `dist/validate.mjs` takes a tournament and an array of assignments. It has no imports. It rebuilds its own lookup tables from those inputs each time. A bad optimizer cache, stale search index or erroneous pruning decision cannot directly affect the audit.

```js
import { validate } from './dist/validate.mjs'

const issues = validate(event, proposedSchedule)
if (issues.length) {
  for (const issue of issues) console.warn(issue.code, issue.message)
}
```

Only an empty result passes. An issue contains a stable code and human-readable message. The optional `matchId` and `otherId` identify affected games. Tournament-level errors can omit both. Invalid tournament resources stop the audit before time comparisons. Multiple issues for one assignment can indicate different constraints.

## What gets checked

| Layer | Checks | Example codes |
| --- | --- | --- |
| Event | Resource identities, numeric rules, venue references and capacities, availability and closure intervals, team arrival references | identity, rule, venue, capacity, window, closure, arrival |
| Coverage | Exactly one assignment per match, registered field, official and participants, time values | missing, duplicate, unknown, field, referee, team, participants, time |
| Commitments | A frozen kickoff, field and official must equal the stored assignment | lock |
| Timing | Whole game fits one opening and one shift. No overlap with closures. Kickoff at or after release and arrival. Final whistle by deadline. | field-window, ref-window, closed, earliest, late, deadline |
| Progression | Every prerequisite game is present and finishes before or at kickoff | dependency |
| Simultaneous games | Exclusive fields and a strict limit on concurrent games across all fields of a venue | overlap, capacity |
| People | Team and referee recovery, cross-venue travel for teams, coaches and referees, no concurrent assignments for shared coaches | team-rest, ref-rest, coach |

Times are nonnegative integer minutes since the tournament's first local midnight. Off-grid starts are allowed. A game ending at 09:00 releases its field for a 09:00 kickoff. Travel applies only when venues differ. The gap between two games is measured from the first final whistle. Team rest and official rest are each added to travel. Coaches need only the travel gap. The checker reserves every team in the possible entrant list and includes any known home and away teams.

The event defines the draw, possible entrants, earliest starts, locks and durations. The format engine owns score validity and bracket resolution. Recording a result freezes its assignment in the event. A full audit checks the resulting commitments. Neither the original board nor the reason for a lock can be inferred from a proposed schedule alone.

## Why the audit is independent

The audit sorts by kickoff and compares each game directly with all earlier games. It reconstructs team and coach sets from fixture records. It counts occupancy at each kickoff using prior games whose final whistle is strictly later. Occupancy only increases at starts, so this catches over-capacity intervals even when the starts are staggered. Tied kickoffs are checked in ID order and the last simultaneous start sees the full occupancy.

With bounded team lists and windows, pairwise resource checks take quadratic time in the number of games. The 108-game flagship needs 5,778 pair comparisons per complete board. This favors simple, inspectable verification. The incremental kernel performs candidate search separately. A valid schedule demonstrates feasibility for the supplied constraints. Optimality and accurate participant data remain separate questions.

## Reproduction

Run the following commands at the project root with Node 22.

```sh
node --test tests/validate.test.mjs
node --test tests/differential.test.mjs
node --test tests/evidence.test.mjs
node scripts/benchmark.mjs
```

The first suite mutates isolated fixtures and tests boundaries one minute either side of legal cutoffs. The second compares the kernel and batch checker on 432 proposed edits to the full board. The third reads the [recorded schedules](benchmark.json), reconstructs each incident and its time cutoff independently, replays every advertised repair and rejected baseline, and verifies disruption counts, timing changes, finish, rest and aggregate results. It calls neither scheduler nor recovery code. The last command reruns the full search experiment and replaces the timing measurements and [report](benchmark.md).
