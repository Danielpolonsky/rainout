# Cascadia Cup | Disruption benchmark

Run `node scripts/benchmark.mjs` from the project root to regenerate this report and `docs/benchmark.json`. Run `node --test tests/evidence.test.mjs` to independently replay the saved proposals. No network, APIs or random input are needed.

## Test design

The reference board contains 48 fictional teams, 108 games, six fields at two venues, 18 referees, shared coaches and unresolved playoff slots. The independent validator accepted this starting board. Each trial starts from the same draw.

Each of 64 deterministic cases combines a primary incident with a second field closure at the next wave on another field. Saturday cases additionally lock two future appointments and Sunday cases lock one. Games already underway are frozen at the applicable cutoff. Every case retains the same rest, travel, venue, referee, dependency and deadline requirements.

| Primary incident | Cases | Range |
| --- | ---: | --- |
| Weather | 16 | One whole venue loses three fields for 30 to 180 minutes |
| Canceled fields | 16 | One or two fields lost through the end of the day |
| Late team | 16 | First eligible kickoff delayed 45 to 225 minutes |
| Overrun | 16 | A fixed game grows by 15 to 75 minutes |

The same incident transformation runs for all three methods. Recovery explores alternative neighborhoods and returns up to three distinct plans. Its first recommendation is scored. Greedy keeps feasible existing slots then backfills at the earliest legal time. Sequential rebuilds unfrozen games in original order at the first legal time. Both baselines pick the first feasible official.

## Complete schedules

A success requires all matches and zero independent validator findings. A rejected or incomplete schedule counts as a failure. The recommendation count includes all valid alternatives. A failed heuristic search does not establish infeasibility.

| Method | Weather | Fields | Late | Overrun | Valid cases | Valid schedules |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| recovery | 16 | 16 | 16 | 16 | 64 / 64 | 190 |
| greedy | 12 | 5 | 16 | 13 | 46 / 64 | 46 |
| sequential | 15 | 16 | 16 | 16 | 63 / 64 | 63 |

Four additional negative controls forced an outage over a locked match, canceled its field, put an arrival after the deadline or extended a pinned game beyond the deadline. Recovery withheld plans and returned explanations for all four. Controls are excluded from all tables.

## Tradeoffs on the 46 cases completed by all methods

Values are means over identical cases. Changed counts a match once for any kickoff, field or referee change. Shift sums absolute kickoff changes across the event in minutes. Delay counts only later starts. Finish is in minutes after Sunday midnight. Spill counts matches pushed to the next day.

| Method | Changed | Ref changes | Field changes | Shift | Delay | Finish | Rest score | Spill |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| recovery | 5.59 | 3.02 | 2.28 | 1590.65 | 1575.98 | 978.91 | 62.87 | 0 |
| greedy | 5.59 | 5.24 | 4.83 | 1589.67 | 1575 | 978.91 | 62.77 | 0 |
| sequential | 73.67 | 70.39 | 59.89 | 1358.48 | 1343.8 | 977.28 | 62.8 | 0 |

Compared with greedy, recovery changed fewer matches in 0 cases, tied in 46 and changed more in 0.
Compared with sequential, recovery changed fewer matches in 46 cases, tied in 0 and changed more in 0.

The rest score uses all possible entrants for unresolved matches. Deduct travel from the same-day rest gap, award 50 points for minimum rest and cap credit at 100 for twice the minimum. Average within each team, then weight the overall mean at 75% and the lowest team at 25%. This score expresses a planning preference. Player outcomes were outside the trial.

## Elapsed time

Node 22.17.1. One cold board generation took 113.58 ms.

| Method | Median ms | p95 ms | Max ms |
| --- | ---: | ---: | ---: |
| recovery | 46.47 | 72.27 | 78.66 |
| greedy | 1.54 | 3.26 | 3.65 |
| sequential | 4.19 | 6.38 | 13.78 |

Each method had one excluded warm-up. Execution order rotated over trials. Wall time includes incident handling and search, including generation of all recovery choices. It excludes the independent audit, serialization and rendering. Percentiles interpolate adjacent sorted samples at index (n − 1) × p. Timing reflects a single run on shared hardware. Device and background load matter.

## Evidence and limits

The JSON includes the base draw, exact disruptions, future locks, measured times, validator rejections, reasons for blocked repairs and assignment edits. A tuple [match ID, minute, field ID, referee ID] replaces a row. A one-item tuple deletes it. Saved proposals can be checked without invoking either search algorithm.

All results concern one synthetic tournament and a fixed stress matrix. They do not estimate field failure rates or certify a global optimum. Unresolved entrants reserve all possible resources, so the planner may reject draws that would work after scores are known.

## Exceptions by case

- recovery had no failures.
- greedy had weather-10, weather-13, weather-14, weather-15, field-01, field-03, field-04, field-06, field-09, field-11, field-12, field-13, field-14, field-15, field-16, overrun-13, overrun-14, overrun-15.
- sequential had weather-15.
