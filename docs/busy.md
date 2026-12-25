# Keep booked time free

A **busy block** rules out a meeting if any part of it overlaps the block for even one location. Working hours still guide the [ranking](ranking.md). A meeting outside a shift can be a useful compromise, but a booked time never becomes a suggestion.

## Try the June review

Open [busy.json](../examples/busy.json) with **Open JSON** or run these commands from the repository root.

```sh
node scripts/plan.mjs examples/busy.json
node scripts/plan.mjs examples/busy.json --weeks 2
node scripts/plan.mjs examples/busy.json --weeks 2 --strategy fixed
```

The [original plan](../examples/design.json) gives New York, London and Helsinki a shared window from 13:00 to 16:00 UTC. On June 3, New York is booked until 13:45 UTC and London is booked from 14:45 to 15:00 UTC. Exactly two starts fit a full hour inside everyone's shifts.

| June 3 start in UTC | New York | London | Helsinki |
| --- | --- | --- | --- |
| 13:45 | 09:45 | 14:45 | 16:45 |
| 15:00 | 11:00 | 16:00 | 18:00 |

New York has another booking on June 10. Rotation chooses 13:45 UTC on June 3 and 15:00 UTC on June 10. **Fixed UTC** chooses 15:00 both weeks. Both schedules fit every shift.

## Enter blocks

In **Busy time**, choose a location, then enter a start and end in that location's time zone or UTC. Advance the end date for overnight bookings. Add the block, review the list and choose **Apply changes**. To distinguish two occurrences of the same local hour during a clock change, use UTC or the explicit offsets in JSON.

In a [JSON plan](cli.md#input), add an optional `busy` array to the relevant entry in `people`. The same location can have many blocks, and different labels in one time zone can have different calendars. This is one complete location entry.

```json
{
  "label": "New York",
  "zone": "America/New_York",
  "start": "09:00",
  "end": "18:00",
  "days": [1, 2, 3, 4, 5],
  "busy": [
    { "start": "2026-06-03T09:00-04:00", "end": "2026-06-03T09:45-04:00" },
    { "start": "2026-06-10T13:00Z", "end": "2026-06-10T15:00Z" }
  ]
}
```

- Supply a date and a clock time for each endpoint. Use `YYYY-MM-DDTHH:mm` followed by `Z` or a signed offset such as `+05:45`. Seconds are optional and can include one to three fractional digits, as in `2026-06-03T13:03:27.125Z`. Use hours 00–23 and minutes and seconds 00–59. The offset convention follows [RFC 3339 §5.6](https://www.rfc-editor.org/rfc/rfc3339.html#section-5.6).
- Each end must be later than its start in elapsed time. The start is included and the end is excluded, as for [iCalendar events](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.1). A meeting can end exactly when a block begins or begin exactly when a block ends. Even a one-second overlap disqualifies a start.
- Blocks use absolute instants. They can cross UTC midnight, extend across days or fall outside working hours. The location's zone controls the local display. Changing it leaves the instants fixed.
- Slotweave converts endpoints to UTC, merges overlapping or adjacent intervals and drops extra event fields. Removing a merged block removes its full span. Each location accepts up to 10,000 input intervals. The JSON plan can be up to 16 MiB.

## Add local calendars

In the planner, set the meeting date, duration and number of weeks first. Choose a location in **Busy time**, select **Import .ics** and review any warnings before applying. Read [supported calendar features and limits](calendar.md) before relying on a recurring event.

From the terminal, pass `--busy LABEL=PATH` once per file. Quote arguments with spaces. Labels match without regard to case or surrounding whitespace. The first `=` separates the label from the path. Use a label without `=` for this flag. Imports add to the intervals in the plan and leave the original files unchanged.

```sh
node scripts/plan.mjs examples/design.json --weeks 2 \
  --busy "New York=examples/calendar.ics" \
  --busy Helsinki=examples/calendar-freebusy.ics --json
```

These two calendars overlap in both weeks. The selected starts are 14:00 UTC both weeks. The two calendars together exclude 14 distinct starts across the two dates. The count measures unavailable meeting starts, so overlapping blocks affecting one start count only once.

**Check coverage after edits.** Imports cover the displayed window from 00:00 UTC on the first date through the end of a 23:45 UTC meeting on the last date. [Fixed local time](home.md) also covers adjacent UTC dates. A saved location's `calendarRange` records the last import window, including when no events matched. It cannot establish whether the source file was complete or up to date. Changing dates, lengthening a meeting or adding weeks can expose unchecked time. Refresh all relevant calendars before using the results. For a replacement snapshot, clear the old blocks first and restore any manual entries. The CLI re-reads each supplied file on every run.

## When a start is unavailable

- A blocked time stays visible for inspection. Copying meeting times and exporting events require an available start. In the CLI, remove a blocked `at` value to request automatic selection.
- A week with no available starts prevents the entire series at the requested duration. [Repair series](repair.md) can offer a shorter meeting just on that date. Slotweave never silently skips a date.
- **Fixed UTC** requires a common start on every date. **Pinned** requires the specified UTC time to be free every week. If the days have openings at different times, try Rotation, Weekly picks or Avoid nights.
- The CLI writes diagnostics to standard error. An impossible selection or invalid input exits with status 1, writes no report and creates no calendar. A successful `--json` report includes `blockedCount`. Weekly reports give reasons for excluded strategies under `unavailable` and compare only feasible strategies. When the plan omits `at`, the comparison omits `pinned`. Working-hours conflicts remain separate under `conflicts`.

## Privacy

**Save JSON includes busy intervals and calendar ranges.** Keep that file private. Plan links and whole-plan clipboard sharing are disabled when these data are present. Copied meeting times and exported events contain the meeting details, including labels and local times. They omit the original events and busy intervals. The CLI report also shows alternatives and counts, which can reveal availability. For sharing the final decision, use the meeting summary or a new `.ics` file.
