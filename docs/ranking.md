# How Slotweave chooses a time

The board compares **96 possible starts** on the selected UTC date. Each start has an absolute time and a duration in elapsed minutes. A start at 23:45 can end on the next day. Its bar stops at the right edge of the board, and the summary shows both dates.

## Evaluate one start

For each schedule, [the clock module](../core/clock.mjs) converts the beginning of every 15-minute interval to the local date, weekday and time. The opening boundary is inclusive. Closing is exclusive. A meeting ending exactly at close fits.

A shift from 20:00 to 04:00 belongs to the evening it starts. To test 02:00 on Saturday, look for a Friday shift. If the clock jumps ahead, skipped times consume no elapsed intervals. When clocks turn back the repeated hour appears twice. Both occurrences use the schedule's local wall clock and the export records absolute UTC instants.

For each interval within working hours, measure the distance in minutes between its local midpoint and the midpoint of the shift. For example, the 09:00–09:15 interval of a 09:00–17:00 shift contributes 232.5 minutes. Intervals outside hours contribute to the conflict counts instead.

## Compare starts

Read these criteria from top to bottom. A later criterion breaks a tie in all preceding ones.

| Priority | Prefer |
| --- | --- |
| 1 | Fewer locations with any time outside working hours |
| 2 | Fewer minutes outside working hours, summed across all locations |
| 3 | Smaller sum of distances to local shift midpoints |
| 4 | Earlier start in UTC |

This order makes a trade-off. Having one location work 45 minutes late ranks ahead of having two locations work 15 minutes late each. Examine the per-location costs before accepting a suggestion. The planner has no memory of whose turn it is to take an inconvenient slot.

The first suggestion is the highest-ranked time. The next two, if available, must have the same number of affected locations and start at least one meeting duration or 30 minutes away from each earlier pick, whichever is longer. All starts remain selectable on the board.

## Check the example

In [the June example](../examples/design.json), the three working intervals are 13:00–22:00, 08:00–17:00 and 07:00–16:00 UTC. Their intersection is 13:00–16:00. For a 60-minute meeting there are nine starts with no conflicts, spaced 15 minutes apart from 13:00 through 15:00. The three suggestions are 13:00, 14:00 and 15:00.

To inspect the choices locally, run `node scripts/plan.mjs examples/design.json --json`. Try changing the duration to 180 minutes. Only the 13:00 start now gives everyone a full fit.

## Interface checks

- Focus a strip. Use arrows for a quarter hour, Page Up or Page Down for one hour, and Home or End for the first or last start. Change the 12/24-hour display and confirm the UTC start stays fixed.
- Select 13:15 on the June example. The saved JSON should contain `"at": "13:15"`. The calendar should have `DTSTART:20260603T131500Z` and `DTEND:20260603T141500Z`.
- Try a vertical touch scroll beginning on a strip. Scrolling should preserve the selection. Tapping a different part of the strip should change it.
- Load [the clock change](../examples/dst.json). Confirm both ends in New York read 01:30 with the offset changing from UTC−4 to UTC−5.
