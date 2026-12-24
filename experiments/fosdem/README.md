# Can two room schedules leave half an hour free?

At [FOSDEM 2025](https://archive.fosdem.org/2025/schedule/), **561 of 595 room pairs** had a common 30-minute gap on Sunday between 09:00 and 18:00. Require the meeting to fit between 10:00 and 17:00 and only **three pairs** remain. At 17:30 alone, 34 room schedules had a gap. Those 34 rooms account for all 561 pairs.

We used the published sessions to model two people each following every event in one room. A meeting requires both to be free. The hours are assumptions, and a gap says nothing about access to the room or anyone's actual attendance.

![Room pairs with a common break across seven durations. On Saturday 447 pairs fit 30 minutes within 10:00–17:00. On Sunday only three do.](pairs.svg)

## What happens to the first suggestion?

With identical 09:00–18:00 weekend shifts, [Slotweave](../../README.md) suggests **13:15 Brussels time** for a 30-minute meeting. We checked that suggestion against the sessions. Then we imported each room's calendar as [busy time](../../docs/busy.md) and reran the planner.

| Half-hour meetings | Saturday, 1 Feb | Sunday, 2 Feb |
| --- | ---: | ---: |
| Pairs tested | 595 | 595 |
| Pairs whose first suggestion overlapped a session | 589 | 595 |
| Of those, pairs given a different start inside hours | 589 | 561 |
| Pairs with no common half hour inside hours | 0 | 34 |
| Starts inside hours across all pairs, shifts alone | 20,825 | 20,825 |
| Starts inside hours across all pairs, with busy times | 2,708 | 1,634 |

The first suggestion clashed in **1,184 of 1,190** pair and day combinations. Slotweave found an alternative inside hours for **1,150** of those. The remaining 34 required going outside hours or changing the request. Busy times are absolute exclusions, while shift limits affect ranking. An outside-hours suggestion counts as a failure to fit here.

Each pair has 35 possible half-hour starts in the nine-hour window, one every 15 minutes. A gap from 13:00 to 13:45 gives two possible starts, even though the two meetings would overlap. Start counts measure how much choice the planner has.

## What the comparison checks

The [FOSDEM archive](https://archive.fosdem.org/2025/schedule/) lists 1,105 events, 35 rooms and times in CET (UTC+1). We used both of its schedule formats. The exports describe the same programme, so matching them cannot reveal errors shared by the two feeds.

1. **Import times.** The [iCalendar feed](https://archive.fosdem.org/2025/schedule/ical) has no UTC suffix or inline time zone parameter on its event times. Under [RFC 5545 §3.3.5](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.3.5) these times float. We supplied `Europe/Brussels` to the [production importer](../../core/calendar.mjs) and checked for the floating-time warning. The import window covers 1 February at 00:00 UTC to 3 February at 03:00 UTC, including the ends of late Sunday meetings.
2. **Match each event.** [Python](oracle.py) reads the [Pentabarf XML](https://archive.fosdem.org/2025/schedule/xml), uses the explicit offset on each date and adds the stated duration. [The comparison](inputs.mjs) joins the numeric part of each iCalendar UID to the XML event ID, checks the room and imports the event in isolation. All 1,105 starts and ends matched, including **795 events** with at least one endpoint off the quarter-hour grid. Importing all events together and each room separately also matched the respective XML interval unions.
3. **Check every start.** [The experiment](study.mjs) runs the [planner](../../core/plan.mjs) for 35 single rooms and all 595 unordered pairs on each date. Meeting lengths are 15, 30, 45, 60, 90, 120 and 180 minutes. The 8,820 schedules each have 96 UTC starts from 00:00 to 23:45 in 15-minute steps. Python checks each room by direct interval comparison against the original XML times. A clash requires both `eventStart < meetingEnd` and `meetingStart < eventEnd`. Touching boundaries are allowed. A single room's clash rules out the pair.
4. **Check the choice.** The planner agreed with the reference on **846,720 of 846,720** starts, including **329,882** blocked starts. We checked each room, the whole meeting and every suggestion. The first pick fit within the assumed shift whenever a feasible start existed. For each date, duration and group size, one shift-only control serves all groups because the only difference is their labels.

| All durations, both days | Schedules | In-hours starts before import | In-hours starts after import | Schedules with at least one fit |
| --- | ---: | ---: | ---: | ---: |
| One room | 490 | 15,610 | 1,452 | 309 |
| Two rooms | 8,330 | 265,370 | 15,675 | 4,931 |

The narrower 10:00–17:00 comparison filters feasible starts by both endpoints. It measures whether a common gap survives. We did not rerank suggestions for those shorter shifts. Room pairs reuse the same rooms, and durations reuse the same days. The counts describe this weekend only. The feed exercises floating times in a single winter time zone. For recurrence and clock-change cases see the separate [calendar tests](../../tests/calendar.test.mjs).

## Reproduce

From the repository root, use Node.js 20 or newer with Brussels time zone data, Python 3.9 or newer available as `python3`, and curl. No packages or credentials are needed. The tests run offline using tiny invented fixtures and the saved aggregate counts.

```sh
node --test experiments/fosdem/study.test.mjs
node experiments/fosdem/analyze.mjs
```

To repeat the full comparison, download both files outside the checkout. [The manifest](sources.json) pins their SHA-256 digests. A changed file stops the run before parsing. If the archive changes, the saved counts apply only to the pinned files.

```sh
data=$(mktemp -d)
curl --fail --location https://archive.fosdem.org/2025/schedule/ical --output "$data/fosdem.ics"
curl --fail --location https://archive.fosdem.org/2025/schedule/xml --output "$data/fosdem.xml"
node experiments/fosdem/run.mjs "$data" > "$data/replay.json"
cmp experiments/fosdem/results.json "$data/replay.json"
```

For a quick run, append `--smoke` after the directory argument. It checks both complete feeds and runs the scheduler for three rooms and their three pairs, both days, at 30 minutes only.

[Saved counts](results.json) contain one row per date, duration and group size. `blockedStarts` covers the entire UTC day. `controlFits` and `calendarFits` count starts within the shift. `withFit` and `withInteriorFit` count schedules with a gap in the respective windows. `controlCollisions` counts first picks that would overlap a session, and `recovered` counts those with an alternative within hours. `fitsByStart` counts feasible schedules at each quarter hour from 09:00 local through the last start that ends by 18:00. [The analysis](analyze.mjs) prints totals and redraws the chart from these counts.

Schedule credit goes to [FOSDEM 2025](https://archive.fosdem.org/2025/schedule/), [CC BY 2.0 Belgium](https://creativecommons.org/licenses/by/2.0/be/). This study derives aggregate counts from its two exports. The scripts use the repository's [MIT license](../../LICENSE).
