# Scheduling constraints and move recommendations

Rainout's scheduler, recovery search and manual editor can all use the same incremental index in `dist/constraints.mjs`. The separate batch validator in `dist/validate.mjs` checks whole schedules independently. Run that check before accepting a schedule because a partial search state can have unassigned games.

## Time and resources

All times are integer minutes on the tournament's local timeline, with zero at Saturday midnight. Intervals include their start and exclude their end. A game ending at 09:00 frees the field at 09:00. Availability windows must each cover the entire game. A window ending exactly at the final whistle is sufficient. The deadline also applies to the final whistle.

| Resource | Condition |
| --- | --- |
| Field | One match at a time, within one open window and outside every closure. |
| Venue | Never more than its capacity of simultaneous games, across all its fields. |
| Team | Kickoff after any reported late arrival. Two games require the configured rest between final whistle and next kickoff, plus travel between venues. |
| Coach | Cannot attend two games at once. A change of venue requires travel time even if coaching different teams. |
| Referee | Must be available throughout the game, with referee rest and applicable travel before and after it. |
| Stage | Kickoff at or after its release time and all scheduled prerequisite finishes. Moving an earlier game also checks its scheduled successors. |
| Frozen commitment | Field, referee and kickoff must all match the stored assignment. The event controls whether a scored game is pinned. |

For instance, a team finishing at 09:00 with 45 minutes' rest and 20 minutes' travel can next play at 09:45 on site or 10:05 across town. With a 15-minute grid the search proposes 10:15 for that second venue. A manual 10:05 placement is legal if the remaining checks pass.

Each unresolved matchup carries its full list of possible participants. The graph links match pairs by shared participants and shared coaches. If both apply, the team gap already includes travel and subsumes the coach rule. This reservation policy protects every possible advancing team but can reject schedules that would work only for some outcomes, or where two candidates are mathematically mutually exclusive. Recompute the event and rebuild the index as results narrow the possible entrants.

## Incremental API

Create `const index = makeKernel(event, assignments)`. The event must have valid collections, IDs, positive durations and a positive search step. Treat its rules and fixtures as immutable for the lifetime of the index. Rebuild the index after changing them, including after an overrun.

- `index.add(a)` inserts or replaces one assignment by match ID. It assumes the caller has decided whether to admit it. This lets the editor inspect schedules containing conflicts.
- `index.remove(matchId)` removes a placement. Removing an absent ID has no effect.
- `index.issues(a)` gathers rule failures for the proposed placement. Each has a code, a readable message, the applicable match ID and, when available, a conflicting match ID.
- `index.canPlace(a)` checks the same candidate, exiting at the first rejection.
- `index.candidateRefs(a)` returns eligible referee IDs at the requested field and kickoff, or an empty array when the slot itself is blocked.
- `index.earliest(matchId, fieldId, from, latestStart)` returns a complete legal assignment on the event grid, or `null` if none fits the inclusive bounds. Locks retain their exact kickoff even off the grid. Referees are tried in event order.

Each query ignores the candidate's existing row. No temporary deletion is necessary. The index stores separate field, venue and referee sets and looks up related matches through a sparse dependency and participant graph. Only the two mutation methods change these sets. Input rows remain untouched.

## Search bounds and diagnostics

For a blocked field, resource conflict or closure, shifting a game later cannot allow it to finish *before* the blocker. The search can therefore skip to the end of the blocker plus any required gap. For a conflicted referee the algorithm computes this bound separately for each official, taking the earliest retry across the entire pool. For venue capacity, it checks simultaneous occupancy at the starts of intersecting segments. If the cap is already met at a minute inside the proposal, no later kickoff up to that minute can work. The first release among those occupied resources is a safe retry bound. Missing a scheduled downstream dependency leaves no later legal start in that fixed neighborhood.

The standalone function `alternatives(event, assignments, proposal, limit)` ranks direct, one-match changes. It considers the requested minute and every grid kickoff from stage release through the deadline on each field. When possible the existing requested official stays in place. The score adds absolute time displacement in minutes, 4 for another field on site or 12 for another venue, 2 for another official and 1 for moving earlier. Lower is better. A referee-only fix can therefore preserve an otherwise legal slot. This score belongs solely to manual recommendations.

An empty result means there is no returned direct change on the searched grid with other matches fixed. Multi-match repairs, expanded field hours, relaxed commitments or different grid spacing may still produce a schedule. Unknown events, malformed fixtures and duplicate coverage should be handled at import or by full validation.

## Reproducing the kernel tests

From the project root, run `node --test tests/constraints.test.mjs`. The tests include exact time boundaries, staggered venue loads, participant uncertainty, lock preservation, dependency direction, nearest repairs and comparisons of accelerated search with exhaustive grid enumeration.
