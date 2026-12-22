# Rainout

[Try the schedule editor](https://the-vault-dp.pages.dev/open/rainout/) · [Recovery algorithm](dist/recovery.mjs) · [Benchmark results](docs/benchmark.md)

In 64 simulated disruptions, the recovery algorithm found a valid schedule in all 64 cases. Sequential scheduling succeeded in 63 and greedy scheduling in 46. The [independent validator](dist/validate.mjs) checks each proposed schedule against the tournament rules.

Rainout helps a single organizer schedule a weekend soccer tournament, record results and compare repairs after a disruption. The app is self-contained. Opening it creates a private fictional Cascadia Cup draw with 48 teams, 108 matches, six divisions, six fields at two parks and 18 referees.

## Run locally

Use a modern browser. The distribution ZIP contains a ready-to-open offline build alongside the source tree. Open **Rainout-offline.html** for a local session. If your browser restricts storage for local files or you want to work on the modules, start a server in the project root.

```sh
python -m http.server 8090 --bind 127.0.0.1 --directory dist
```

Open [Rainout locally](http://127.0.0.1:8090/). The hosted build serves the same files from `dist/`. It has no install, API credentials, external fonts or database. The host controls access to the deployed site. Offline copies belong on a trusted device.

## Reproduce and test

Run from the project root with Node 22.17 or later. No package installation is needed.

```sh
node --test
node --test tests/evidence.test.mjs
node scripts/benchmark.mjs
node scripts/offline.mjs
```

The evidence test checks the saved results without calling the solvers. The benchmark command **regenerates** both benchmark files. Timing depends on the machine and concurrent workload. The offline command regenerates the portable document from the shipping modules. To rebuild the optional PDF guide, use Python with ReportLab and run `python scripts/kit.py`. Its numbers describe the supplied benchmark run.

## First five minutes

1. Open **No conflicts** to review constraints, finish time, match locks and venue capacity. The two parks permit three simultaneous games each. Click the tournament name to edit resources, coaches, referee windows, name, rest limits and the Sunday deadline.
2. In the field grid, drag a match to another field at the same kickoff to inspect a swap. The preview checks exchanges of both slots and officials. Click a match or use the mobile list for direct placement, lock changes or scoring. A match with a recorded result is frozen. A correction that changes already-scored downstream entrants requires clearing their scores first.
3. From the clean Saturday board, choose **Reschedule** and accept a Cedar Park closure from 11 AM to noon. Compare three alternatives. The plan changing six assignments has a six-hour maximum delay. The 48-change plan limits this to 45 minutes. The 24-change option limits it to one hour. They all finish at 4:15 PM Sunday.
4. Select **Simulate**. Scrub the time control, inspect occupancy across the six fields and switch days. During plan comparison the thin gray bars show the old bookings. Fictional scores only affect the playback projection. Return to compare or apply a proposal. Applying it starts a revision and refreshes the notification draft.
5. **Exports** supports the full schedule or an individual recipient. Verify affected assignments, then copy the draft if you want to use it. Teams and Referees also have printable lists. Brackets provides the standings and the printable draw. No action sends notifications or connects to a calendar. Downloaded calendar files represent snapshots.
6. Select the question mark for the guided demo and sample pool scores. Restore the demo in tournament settings. Creating or restoring an event replaces the active board and can be undone. The slash key focuses search and Ctrl/Cmd+Z reverses a change outside form fields.

## Technical map

| Module | Responsibility |
| --- | --- |
| [formats](docs/formats.md) | Circle draw including odd-team byes, seeding, tiebreaks, elimination trees, consolation, potential participant sets and result propagation |
| [constraints](docs/constraints.md) | Incremental occupancy indexes, conflict descriptions, bounded candidate search and nearest direct moves |
| [schedule](docs/SCHEDULING.md) | Multi-start list scheduling, baseline rebuilds, referees and pitch rotation |
| [recovery](docs/recovery.md) | Incident transforms, protected starts, neighborhood repair, fairness and disruption comparisons |
| [validate](docs/validation.md) | Independent, complete-board checks without solver code or caches |
| [benchmark](docs/benchmark.md) | Methodology, machine, limitations and measured comparisons. The adjacent JSON contains assignments and incident evidence. |
| dist/app.mjs and dist/ui.mjs | Browser-local revisions, commit guard, undo, navigation, time formatting and tournament controls |
| dist/board.mjs and dist/editor.mjs | Time-positioned grid, searchable mobile list, drag/drop proposals, scoring and legal swaps |
| dist/setup.mjs and dist/reschedule.mjs | Tournament configuration, availability, guided demo and repair comparison |
| dist/simulation.mjs | Playback of actual assignments with deterministic stand-in outcomes, preserving recorded results |
| dist/reports.mjs | Shared projection for print, participant schedules, CSV, ICS and editable notification summaries |

### Data model

An event contains teams, venues, fields, referees, matches, closure intervals, arrival limits, assignment locks and score pairs. Keys are stable strings. Each placement has matchId, start, fieldId and refId. A match supplies its duration, dependencies and possible entrants. Times are integer minutes since Saturday midnight on a local wall clock. Sunday starts at 1440. Intervals exclude their end. Exports resolve the configured event date in America/Los_Angeles and write UTC instants. Durations and gaps use local minutes during daytime hours only.

### Transactions and safety

Each proposed change is checked against the independent validator before replacing state. A missing game, bad dependency or resource conflict rejects the complete change. The editor checks direct moves on every input and checks swaps as full candidate schedules. Successful schedule moves retain the previous plan for simulation and draft comparison. Only the most recent schedule revision is the diff baseline. Locks and result entry do not erase it. The app keeps up to 20 undo entries in the current session and attempts to persist six plus the current board under the browser storage key `rainout-cup/v2`. If persistence fails the status changes to session only. Avoid simultaneous edits from multiple tabs. A new browser or origin starts separately.

### Model boundaries

- The browser setup supports one to six age divisions with eight teams in each. It uses six fields, two parks, 18 officials and one referee per match. The lower-level draw functions accept other entrant counts. The planning grid is 15 minutes. Manual edits can be minute-specific.
- Team rest and referee breaks are additive with venue travel. Travel is constant between parks. Venue capacity counts concurrent matches. Field turnarounds are included in the booked duration. There are no officiating certifications, spectator headcounts or mileage estimates.
- Before qualification the planner protects all possible teams and coaches. This can leave space unused for mutually exclusive opponents. It does not guarantee a global optimum or a mathematical proof of infeasibility. A failed search must be reviewed before changing hours or commitments.
- An interrupted fixture is replayed in full. A late-team report sets the earliest kickoff for that team's tournament, so a conflicting earlier completed game blocks it. Overruns keep their original slot and official. The organizer supplies closure and reopening times.
- This release is an owner-operated planning tool. There is no shared live team portal, synchronized backend, live weather feed, website registration, email service or calendar write integration. Printed/downloaded participant sheets can be distributed independently. The sample data is fictional. No real customer studies were conducted.

## Commercial materials

The accompanying eight-page field guide includes onboarding, a timed demonstration, a benchmark interpretation, vendor comparisons with source links, per-event price hypotheses, a proposed four-week buyer study and three printable sheets. Public vendor pages were reviewed December 19, 2026. No commercial claims have been validated with paying customers.

The examples directory contains the original and revised schedules, a draft notification, the Cedar Foxes' original calendar snapshot and the fictional results behind the printable sheets. Run `node scripts/examples.mjs` to regenerate them before rebuilding the guide. The print samples show the clean schedule with fictional Saturday outcomes where needed. The CSV revision and draft use the independent weather exercise with unscored games.

## Verification boundary

The supplied run includes algorithm, export, template and portable-controller tests. The latter use a minimal in-memory view harness without layout. Live pointer dragging, physical printing, a real mobile browser and deployed sign-in still require browser acceptance testing. For a manual check use an isolated profile and the steps below.

1. At desktop width drag G001 onto G005. Inspect the suggested swap, confirm it, then undo and verify the original field and official.
2. At a narrow viewport choose Teams, select U10 and Cedar Foxes. Verify the three Saturday times against the printable sample. Confirm that the draft and team export exclude speculative Sunday games.
3. Lock G001, attempt to close Cedar Park at 8 AM and check the blocking reason. Undo the lock. Run the 11 AM demo, play both days, apply the shorter-delay plan and reload to verify the revision.
4. Fill demo pool scores on a fresh draw. Compare the U10 semifinal lineups with the sample bracket. Inspect print previews for both orientations and check the export filenames without opening a calendar.

