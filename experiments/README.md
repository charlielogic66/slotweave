# When does rotating a weekly meeting help?

**Rotation reduced the most affected schedule's time outside working hours by 69.6 minutes on average over eight meetings.** Start times also moved more often. A team that values predictability may reasonably choose a different plan.

This comparison uses 720 synthetic teams with 2,040 schedules. Every team tried all three strategies with identical shifts, durations and dates. For each team, sum the outside minutes for each schedule over eight weeks, then take the largest sum. The first column below averages that maximum across teams. All minute totals cover the entire series.

| Strategy | Most affected schedule | Team total | UTC time changes out of 7 | Local time changed | Teams with every meeting inside hours |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed UTC | 268.0 min | 310.8 min | 0.00 | 8.1% | 236 |
| Weekly picks | 252.5 min | 294.2 min | 0.97 | 13.4% | 258 |
| Rotation | 182.9 min | 294.2 min | 3.34 | 49.4% | 258 |

**Local time changed** counts shifts in the displayed clock time from one meeting to the next across all 14,280 schedule transitions. Changing the UTC offset can move a local meeting even if the UTC hour stays fixed. A fixed UTC option is useful for predictability, but check your local times before committing.

![Mean outside minutes for the most affected schedule and UTC changes by team type](comparison.svg)

## What the averages hide

- **Weekly picks** choose the best time independently on each date. **Rotation** keeps each week's minimum number of affected schedules and then minimum outside minutes. It tries to spread that work over the series. All 720 plans preserved both weekly quantities.
- Rotation reduced the maximum for 312 teams and left it unchanged for 408. It redistributed work. Of the 2,040 schedules, 368 gained outside minutes and 368 saved minutes. The others kept the same total.
- In 338 teams, rotation changed the UTC start more often than the independent picks. In **44 of those**, the largest burden stayed the same. Rotation can still improve other criteria in a tie. Check the schedule before accepting extra changes.
- **Fixed UTC** picks the same time every week. Its search prioritizes the total number of affected schedule occurrences, then overall outside minutes, then how those minutes are shared. Rotation had a lower maximum in 346 teams and a higher one in one team.

| Team type | Teams where rotation improved on weekly picks | With offset changes | What we varied |
| --- | ---: | ---: | --- |
| Atlantic offices | 17 / 120 | 82 | Eastern or central North America and Europe |
| Pacific offices | 80 / 120 | 89 | Western North America, East or Southeast Asia, Australia or New Zealand |
| Three continents | 64 / 120 | 79 | Western North America, Europe and Asia |
| Fractional offsets | 96 / 120 | 74 | Europe, Kathmandu or Kolkata, Adelaide or Darwin |
| Shift handoff | 48 / 120 | 72 | Three staggered shifts in one zone, including an overnight shift |
| Weekend support | 7 / 120 | 120 | Saturday night in the west, Sunday in eastern or central North America and Europe |

An offset change here means at least one schedule's UTC offset varied anywhere across the candidate time grids for those eight dates. It need not occur during a chosen meeting.

## Try the exception

[Team 192](weekend.json) schedules 90-minute support meetings starting September 27, 2026. Vancouver starts its shift on Saturday night. New York and Berlin start theirs early Sunday.

```sh
node scripts/plan.mjs experiments/weekend.json
node scripts/plan.mjs experiments/weekend.json --strategy fixed
```

With rotation, Berlin alone takes 180 outside minutes over the series. A fixed 05:00 UTC start gives all three schedules 120 outside minutes each. Fixed time reduces the worst burden by an hour but doubles the team total from 180 to 360 minutes. The fixed plan also has eight schedule conflicts compared with six under rotation. The rotating search excludes that trade-off when it enforces each week's minimum conflict count and minute budget.

## Reproduce the study

Run these from the repository root. The simulation uses Node.js only. The recorded run used a single CPU process with Node 22.22.1, ICU 78.2 and time zone data 2025c. Other time zone databases may produce different schedules. Use a temporary filename to compare your results with the saved run.

```sh
node --test experiments/reference.test.mjs
node experiments/run.mjs --cases 720 --seed 73129 --stress 12 > rerun.json
cmp experiments/results.json rerun.json
node experiments/analyze.mjs
```

[Raw metrics](results.json) store one array per case in `rows`, with column names in `fields`. The separate `stress` array is excluded from every estimate above. [The analysis](analyze.mjs) reads the saved metrics, prints aggregates and regenerates the SVG. For a quick smoke test, use `--cases 6 --stress 1`.

[The generator](workloads.mjs) cycles through the six cohorts, drawing zone, duration and local hours with replacement from explicit lists. Durations are 30, 45, 60 or 90 minutes. Weekday offices start between 08:00 and 10:00 with 7.5–9 hour shifts. Handoffs use three daily shifts starting eight hours apart. Weekend teams cover early hours around spring and autumn clock changes. The 720 configurations are distinct when ignoring titles.

### Independent checks

[The reference implementation](reference.mjs) imports no scheduling code. It constructs a 672-cell local week per schedule, marking each occupied quarter-hour from the shift's start day. It asks the runtime for local weekdays and clock readings at interval midpoints. This approach shares the platform time zone database with the app, so it cannot detect errors in that database.

1. Score all 96 UTC starts for each date. Check the returned burdens, conflict counts, weekly choices and durations. Compare the fixed plan with all 96 constant starts on the first four ranking criteria.
2. Keep all weekly starts minimizing conflicts and then outside minutes. Enumerate the reachable cumulative burden vectors across weeks. Two identical vectors permit exactly the same future additions, so a single copy suffices.
3. Minimize the maximum final burden, then the sum of squares of final burdens. The app reached both optima in 720 of 720 plans without hitting its search limit. This comparison checks those two objectives within the eligible weekly choices. It does not test every tie-break or prove a global optimum over unrestricted schedules.
4. Exercise the search limit separately with five disjoint four-hour UTC shifts, four meeting lengths and 14, 15 or 16 weeks. The reference reached 3,060 to 4,845 distinct final vectors. All 12 stress cases triggered the app's 512-state cap and still matched both optima. These symmetric workloads leave asymmetric cases untested under pruning.

The results describe this deliberately balanced fixture set. They cannot estimate how often real teams prefer rotation. No calendars, observed employee behavior, holidays, personal preferences or unequal costs of an early versus a late meeting enter the benchmark.

## Follow-up on avoiding nights

An equal share of inconvenience can still mean a meeting at two in the morning. We reran the same 720 teams with **Avoid nights**. For every schedule we counted elapsed 15-minute intervals that were both outside its shift and between midnight and 06:00 local time. A scheduled night shift incurs no penalty during that shift.

| Strategy | Outside minutes in the night window | All outside minutes | Teams with any outside night time |
| --- | ---: | ---: | ---: |
| Rotation | 58,005 | 211,830 | 188 |
| Avoid nights | 0 | 249,150 | 0 |

Across these teams and eight meetings, avoiding nights cost an extra 37,320 person-minutes in aggregate. The total increased for 120 teams. All teams in this simulation had a zero-night option. Real schedules can have different constraints. Check both totals, especially for short shifts, and confirm that the people involved can attend.

Run `node experiments/nights.mjs` to regenerate [the paired breakdown](nights.json). The script reuses the original generator and the production night counter. The independent fairness checks above apply to the three original strategies. The separate night comparison tests the practical cost of changing objectives.
