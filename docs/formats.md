# Tournament formats and result handling

All clubs, crew and tournament records in this example are fictional. The weekend starts on Saturday, June 12, 2027. Times are minutes after local Saturday midnight, with Sunday at minute 1440. The draw generator builds obligations and dependency edges. The scheduler fills in kickoffs, fields and officials separately.

## Draw choices

Each division has eight teams. The default event includes six divisions, U10 through U15, playing at Cedar Park and Harbor Point.

| `format` | Structure per division | Games per division | Games at six divisions |
|---|---|---:|---:|
| `cup` | Two pools of four, then separate championship and consolation brackets | 18 | 108 |
| `pools` | Two independent pools of four | 12 | 72 |
| `round-robin` | One group of eight, each pair meets once | 28 | 168 |
| `elimination` | Four quarterfinals, two semifinals and a final | 7 | 42 |

The cup guarantees three pool fixtures and at least one playoff fixture for each team. The top two sides in each pool advance to the championship bracket. First in A faces second in B, and first in B faces second in A. Third and fourth place cross over in the same way in the consolation bracket. Each semifinal winner advances to the corresponding final. The lower bracket is decided by pool position. Losing a championship semifinal ends that team's tournament.

Pool rounds describe the draw order. Teams can play independent pool games in another order when rescheduling. In the eight-team round robin, rounds five to seven cannot start before Sunday morning. A late earlier-round game may also move to Sunday. The 168-game draw leaves little spare capacity for weather recovery.

## Pool results and tiebreaks

A win earns three points, a draw one point and a loss zero. Unscored games do not affect the table. To order teams tied on points, Rainout applies these criteria in sequence.

1. Points in games among all teams tied on total points. This mini-table is computed once for the entire tied group.
2. Goal difference across the whole pool.
3. Goals scored across the whole pool.
4. Lower original seed number.
5. Team ID for deterministic ordering if custom data repeats a seed.

A provisional table can change after any result. A pool seed enters the next round only when every game in that pool has a result. In a playoff, enter a decisive score that includes any shootout. The two numbers represent the recorded result. Shootout attempts and regulation goals are not stored separately.

## JavaScript API

From the repository root, run this example as a Node ES module.

```js
import { createDemo, recordResult, standings, label } from './dist/formats.mjs'
import { schedule } from './dist/schedule.mjs'
import { validate } from './dist/validate.mjs'

let event = createDemo({
  format: 'cup',
  divisions: 2,
  name: 'Summer Challenge',
  date: '2027-06-12',
  teamNames: ['Harbor Juniors', 'River SC']
})
const plan = schedule(event)
if (plan.unscheduled.length || validate(event, plan.schedule).length) {
  throw new Error('Review incomplete tournament')
}
for (const row of plan.schedule) {
  const game = event.matches.find(m => m.id === row.matchId)
  if (game.stage !== 'Pool') continue
  event = recordResult(event, plan.schedule, game.id, [1, 0])
}
console.table(standings(event, 'U10', 'A'))
const semi = event.matches.find(m => m.stage === 'Semifinal')
console.log(label(event, semi, 'home'), label(event, semi, 'away'))
```

- `createDemo(options)` accepts one through six divisions. Supplied team names replace names in division and seed order. Passing fewer names retains the remaining fictional names.
- `roundRobin(ids, legs = 1)` returns arrays of rounds of home and away pairs using a rotating circle. An odd draw gives each team one bye per leg. Each additional leg reverses home and away from the previous leg.
- `elimination(ids, {division, prefix, duration, earliest, later})` accepts team IDs in seed order. It mirrors the seed list and passes top seeds through first-round byes without creating games for empty slots. Give each division its own ID prefix. Put the returned fixtures on an event and call `resolve(event)` before scheduling. The implementation accepts arbitrary draw sizes. The built-in editor and report layouts target the eight-team presets.
- `resolve(event)` reconstructs participants from the score map. A reserved side can be a team ID, a pool source such as `{pool:'B', rank:2}`, or an earlier-game source such as `{matchId:'G073'}`. The optional `loser:true` selects that game's loser for a custom placement fixture. Keep `deps` aligned with these sources when constructing custom fixtures. Scored playoff games require two known entrants. Circular or missing feeder references throw an error.
- `recordResult(event, schedule, id, [home, away])` returns an updated event and locks the recorded assignment. Passing `null` clears a score and releases only the lock created by scoring. Manual locks survive. To correct an earlier result that changes the participants in a scored playoff game, clear the downstream results first, working backwards from the final.
- Recheck the returned event with `validate(nextEvent, schedule)` before committing corrections. A reopened pool can expand future participant sets, introducing fresh constraints on a schedule edited after the original score.

## Why unresolved games reserve time

Rainout reserves every team still eligible for an unresolved game, including its coach. Before a division has played, its six Sunday games can each reserve all eight teams. This deliberately covers possible rest and travel needs without betting on winners. It can rule out simultaneous semifinals that would be safe once the results are known. Completing pools shrinks those sets. An organizer can then run the scheduling engine again if they want to use the newly available time.

The demonstration treats a shared coach as a time and travel resource. A club with two sides facing each other in one fixture must arrange bench coverage separately.

## Reproduce the checks

Run `node --test tests/formats.test.mjs` from the repository root. The suite checks home and away balance and seeded byes for draws of 2 through 48 teams, two-way and three-way tiebreakers, score corrections, conservative reservation of possible entrants, and deterministic scoring across 16 simulated full weekends. The integration test schedules every combination of four draw types and one through six divisions. It validates each draw before play and after recording every result in kickoff order.
