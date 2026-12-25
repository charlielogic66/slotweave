# Decide who takes the late call

A one-off choice can be reasonable in isolation and hard on the same team every Wednesday. Slotweave compares recurring options on the same dates, schedules and meeting duration. Every schedule counts once. If three people share a shift and should count separately, enter three labels.

## Work through a real scheduling decision

Open the planner and choose **Try a rotation**, or open [the saved case](../examples/rotation.json). A team in Los Angeles, Madrid and Tokyo needs a 60-minute meeting every Wednesday for six weeks starting March 4, 2026. No time fits all three shifts.

| Strategy | Los Angeles | Madrid | Tokyo | Changes of UTC start |
| --- | ---: | ---: | ---: | ---: |
| Weekly picks | 6 h | 0 | 0 | 1 |
| Fixed UTC | 6 h | 0 | 0 | 0 |
| Rotation | 2 h | 2 h | 2 h | 4 |
| Avoid nights | 6 h | 1 h | 5 h | 1 |

The numbers are cumulative time outside each city's working hours. Rotation shares the cost, but read the local times. The first meeting is Tuesday at 17:00 in Los Angeles, Wednesday at 02:00 in Madrid and Wednesday at 10:00 in Tokyo. Choose **Avoid nights** to eliminate six hours of off-shift time between midnight and 06:00. The trade-off is a total of twelve hours outside shifts instead of six, with two offices affected each week. Use **Pinned** to inspect a specific compromise. You might choose to shorten the meeting or move part of it to asynchronous work.

- **Max outside** is the longest cumulative time outside shifts for any one schedule. **Total** sums time outside shifts across all schedules. **Changes** counts consecutive weeks with different UTC start times.
- Select a strategy to see a breakdown by location. On a narrow screen, scroll the table sideways. Select a location name in the chart to change its schedule.
- Amber cells have time outside a shift. Night minutes count only the portion outside shifts between midnight and 06:00 local. A meeting from 23:45 to 00:45 contributes up to 45 night minutes. A scheduled night shift counts as working time. The window may differ from a team member’s actual sleep hours.
- **Copy series** includes local times and dates. Calendar export creates separate events. A JSON plan preserves the weekly settings for editing and re-evaluates time zone rules on opening.

## How the weekly strategies work

By default the first date is a UTC date. Each subsequent board starts seven UTC dates later. We recompute the [96 quarter-hour candidates](ranking.md) on every date. **Fixed local time** counts weeks on the chosen location's calendar. A participant may see a different local weekday, date or UTC offset. Every meeting lasts the requested number of elapsed minutes unless you explicitly allow a shorter repair.

| Strategy | Selection |
| --- | --- |
| Avoid nights | Minimize off-shift night minutes on each date, then affected locations, total outside minutes and the time-of-day tie-breaks below. An unavoidable night may remain. |
| Weekly picks | Choose the highest ranked one-off candidate each week, independently. |
| Fixed UTC | Test every constant UTC start. Minimize total affected schedule occurrences, total minutes outside, largest cumulative burden, then sum of squared burdens. |
| Pinned | Use your specified UTC start on every date. Keep it even when a better fit exists. |
| [Fixed local time](home.md) | Keep one location's weekday and start time. Show offset changes for each location and resolve repeated hours before export. |
| Rotation | Keep each week's minimum affected count, then its minimum outside minutes at that count. Search the remaining assignments for a balanced series. |
| [Repair series](repair.md) | Start from confirmed times. Keep each meeting that still fits and move only the conflicts to the nearest time inside every shift. |

### Rotation in detail

For a candidate series, let `total[i]` be schedule `i`'s minutes outside shifts summed across all meetings. Compare assignments in this order, moving to the next criterion only on a tie.

1. Minimize the largest `total[i]`.
2. Minimize the sum of `total[i]²` across schedules. This favors sharing work among the remaining schedules even when the worst total is tied.
3. Compute the same sum of squares after each week, and minimize their sum over time. This discourages concentrating the burden early.
4. Minimize the sum of distances from affected 15-minute slice midpoints to the nearest work boundary on the repeating local week. Use wall time for this tie-break, including on clock-change days. Next prefer in-shift slices nearer the center of the shift. Finally prefer earlier UTC starts in chronological order. Fixed UTC and Avoid nights use these same final tie-breaks. Avoid nights evaluates each 15-minute slice in local time, including repeated clock hours and any portion after midnight.

The number of UTC changes is reported separately. A preference for a predictable time can outweigh a small improvement in cumulative burden.

### Search and guarantees

[The implementation](../core/series.mjs) groups weekly options with identical vectors of outside minutes and retains the best tie-breaks. After each week it also keeps just one history for each cumulative vector. Histories with the same vector have exactly the same possible future burdens, so dropping the worse tie-break is safe.

The search retains at most 512 cumulative vectors per week. If the cap is exceeded, Slotweave keeps the best partial rankings and displays a warning. The CLI reports `truncated: true` in JSON. In that case a better rotation may exist. The independent weekly plan always gets a final comparison, so the selected rotation cannot have a larger maximum burden than weekly picks.

When the search stays within the bound, it optimizes the listed criteria within the weekly constraints. A fixed start can still spread work more evenly by accepting more conflicts in one week. See [the weekend counterexample](../experiments/README.md#try-the-exception).
