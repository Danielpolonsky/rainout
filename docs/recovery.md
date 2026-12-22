# Replanning after play begins

The code in `dist/recovery.mjs` works on a tournament and a complete assignment list. A call to `recover(event, schedule, incident)` returns a proposed event, up to three complete plans, and a list of reasons when no plan is available. It leaves both inputs untouched. Commit the proposed event and the chosen plan together. Retain the previous pair for undo.

## Incident handling

Use integer minutes after midnight on Saturday. Sunday starts at minute 1,440. A game ending exactly as a closure starts remains unaffected.

| Incident | Example object | Effect |
| --- | --- | --- |
| Weather | `{type:'weather',fieldIds:['F1','F2','F3'],start:660,end:720}` | Closes three pitches for one hour. |
| Canceled pitch | `{type:'field',fieldIds:['F1'],start:480,end:1200}` | Closes a single pitch through Saturday evening. |
| Late arrival | `{type:'late',teamId:'T01',start:795}` | Requires a first kickoff at or after 1:15 PM Saturday. |
| Overrun | `{type:'overrun',matchId:'G001',extra:40}` | Adds forty minutes while preserving kickoff, pitch and referee. |

`applyIncident` creates the same updated event used in recovery and in both scheduling baselines. Closures accumulate. The latest arrival restriction wins for a team, and it applies to every possible appearance. This models late first arrivals. It cannot model a departure and return within a tournament.

The incident cutoff is the start of a closure, the original end of an extended game, or the earlier of a late team's first scheduled game and its new arrival. Games that started before the cutoff become locked. A closure interrupting an unplayed or unscored game on a closed field allows a full restart at or after the cutoff. Explicit locks and completed games remain fixed. A scored match cannot be extended.

The engine raises the earliest kickoff of other movable games to the cutoff. A match can move earlier than originally planned if it remains after that cutoff. Lock a later commitment before requesting options if an earlier start would be impractical. The model includes no separate minimum notice interval.

## Search

1. Reserve locked fixtures. A conflict entirely among fixed commitments or between a lock and the incident stops the search immediately.
2. Compute optimistic latest kickoffs by following dependencies backward from the deadline or a pinned successor. Include minimum rest whenever parent and child share a possible team. Omitting travel here allows same-venue solutions. The assignment checks enforce actual travel.
3. Reinsert existing commitments in time order whenever legal. The displaced set is the smallest neighborhood searched. A wider search also releases later matches in each impacted division and their dependents. A full rebuild can move every unlocked game.
4. Within each neighborhood, try multiple orders and timing preferences. Jobs wait for their predecessors. For each field the kernel finds legal slots on the event time grid. Candidate searches start at the release time, the original kickoff, or the original kickoff plus an extra break. The planner favors existing referees and otherwise considers current assignment counts.
5. In a separate trial, a delayed match can take a nearby occupied slot if the occupant can move to another legal same-day slot. The planner checks the two assignments together before committing the exchange.
6. Retain complete trials. Reject duplicate assignment lists. Return up to three choices with distinct metric records. A harmless incident produces one unchanged plan.

The search is deterministic for a fixed draw and runtime. It uses bounded neighborhoods and candidate starts. A feasible arrangement can be missed. Plan names describe the best choices found by this search. The independent audit in `dist/validate.mjs` can check every returned assignment without importing any search code.

## Comparing proposals

| Metric | Interpretation |
| --- | --- |
| changed | Games with a changed start, field or official, counted once per game. Changing only duration leaves the assignment intact. |
| finish | Latest end in minutes from Saturday midnight, including overruns. |
| shift, totalDelay, maxDelay | Sum of absolute kickoff changes, sum of later starts only, and longest single delay, in minutes. |
| fieldChanges, venueChanges, refChanges | Counts for each resource change. They can overlap. |
| spillover | Games moved to a later day. |
| minRest | Shortest same-day break after travel, or null if no team has a same-day pair. |
| fairness | Rest score calculated across teams, including possible entrants in unresolved rounds. |

For each same-day break deduct travel, award 50 points at the minimum rest and cap credit at 100 for twice the minimum. Zero required rest gives full credit. Average these credits within each team with at least one same-day break. The overall score is 75% of the mean of those team averages plus 25% of the lowest team average, rounded to one decimal place. If no team has a same-day break, return 100. The score measures this planning preference only. Unresolved games can make it conservative.

The first recommendation minimizes spillover, then changed matches, then weighted disruption. For equal disruption prefer more rest and an earlier finish. The time alternative favors finish, maximum delay, total shift and finally disruption. The rest alternative favors higher rest score and then lower disruption. Each alternative uses a different metric record from earlier choices.

Weighted disruption equals `90 × changed + shift + 50 × venueChanges + 5 × refChanges + 500 × spillover`. These coefficients express planning preferences in equivalent minutes and can be tuned after organizer interviews.

## Explaining failures

On a failed search the engine removes movable assignments and checks every game against the remaining locks at one-minute precision. A game with no legal slot even after that relaxation cannot be accommodated under the active rules. For each possible entrant it also orders games by latest release first, and accumulates play plus minimum rest. If that work exceeds the time remaining from a release to the deadline, the engine reports the minimum deficit. This is a necessary condition under the conservative unresolved-participant model.

Other messages summarize conflicts from the most complete trial, including unavailable field windows, dependency cutoffs or rest conflicts. These are leads for a human operator. A search failure alone cannot establish impossibility.

## Reproducible checks

Run `node --test tests/recovery.test.mjs` from the source root. The cases include each incident type, interruption of an in-progress game, cumulative restrictions, impossible commitments, the rest calculation and a 45-minute proven Sunday deficit. See [the benchmark](benchmark.md) for the larger comparisons.
