# Import a calendar as busy time

Set the first date, meeting duration and number of weeks first. Use a UTC date unless planning around a [fixed local time](home.md). In **Busy time**, choose the location whose calendar you have, select **Import .ics**, check the times and warnings, then choose **Apply changes**. For a fresh snapshot, **Clear for location** before importing. Clearing also removes manually entered blocks for that location. Cancel discards the draft.

Slotweave reads the file locally once. It keeps UTC intervals and the import window in the plan. It discards event names, descriptions, identifiers, links, attachments and attendee lists. It never follows links or runs alarms. **Save JSON includes busy times**, which can reveal someone’s schedule. Only share the file with people who should see those times.

The file can establish a conflict. An empty gap only means the supplied data showed no conflict there. Check the source calendar includes the whole window and refresh it when meetings change. Changing the location’s zone leaves saved UTC intervals fixed. Reimport to reinterpret floating and all-day events.

## Try the examples

Run this command in the project directory, or open [design.json](../examples/design.json), choose two weeks and import the two files for their respective locations.

```sh
node scripts/plan.mjs examples/design.json --weeks 2 \
  --busy "New York=examples/calendar.ics" \
  --busy "Helsinki=examples/calendar-freebusy.ics"
```

The [New York events](../examples/calendar.ics) block 13:00–14:00 UTC on June 3 and 10, 2026. The [Helsinki free/busy periods](../examples/calendar-freebusy.ics) fall inside those blocks. Both meetings move from 13:00 to 14:00 UTC. A meeting can begin exactly when a block ends.

To check a clock change, use the [weekly calendar](../examples/calendar-weekly.ics) with [rotation.json](../examples/rotation.json).

```sh
node scripts/plan.mjs examples/rotation.json --busy "Los Angeles=examples/calendar-weekly.ics"
```

The Wednesday block stays at 09:00 in Los Angeles. Its UTC start shifts from 17:00 on March 4 to 16:00 on March 11. March 18 is excluded. Five blocks remain. The warning about embedded rules means this device supplied the time zone rules.

## Supported iCalendar data

This is a subset of [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html). Use a single UTF-8 Gregorian `VCALENDAR` of at most 2 MiB. CRLF and LF line endings and folded lines are accepted. Slotweave checks the scheduling data and component structure. It does not validate every metadata field.

| Input | How it affects availability |
| --- | --- |
| [Event](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.1) | `DTSTART` is inclusive. `DTEND` is exclusive. A positive `DURATION` can replace `DTEND`. A timed event with neither blocks zero time and produces a warning. |
| [Times](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.3.5) | Use UTC (`20260603T130000Z`) or a device-supported IANA region (`TZID=America/New_York:20260603T090000`). A floating time has neither `Z` nor a `TZID` parameter. It uses the selected location’s zone and produces a warning. Calendar-wide vendor fields do not change this rule. |
| All-day dates | `DTSTART;VALUE=DATE:20260603` blocks June 3 in the selected location. Use a later `DTEND;VALUE=DATE` or whole days or weeks for a longer span. Local midnight boundaries can be 23 or 25 hours apart. |
| [Duration](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.3.6) | Weeks and days advance the local date, then hours, minutes and seconds add elapsed time. A timed series using `DTEND` retains the first event’s elapsed duration. |
| Status | Cancelled or transparent events add no busy time. Tentative events block time. The importer does not infer attendance from RSVP fields. Tasks, journals and alarms add no blocks. |
| [Repeats](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.5.3) | One daily or weekly `RRULE` can use `INTERVAL`, plain weekdays in `BYDAY`, `WKST`, and either `COUNT` or inclusive `UNTIL`. The first date must match the rule. `COUNT` includes the first occurrence and any occurrences later removed by [EXDATE](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.5.1). Multiple exclusions can use commas or separate lines. |
| [Free/busy](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.2.6) | `VFREEBUSY` needs explicit `FREEBUSY` periods in UTC, as start/end or start/duration. Comma lists are accepted. Default busy, `BUSY`, `BUSY-TENTATIVE` and `BUSY-UNAVAILABLE` block time. `FREE` never clears another block. If the component declares coverage, both `DTSTART` and `DTEND` must span the whole search window. |

## When to export a different file

- **Clock changes.** The importer rejects skipped and repeated local times, including generated occurrences. Use UTC to specify the exact instant. Embedded `VTIMEZONE` rules are ignored with a warning. If they differ from the device’s rules, export in UTC.
- **Complex series.** Monthly or yearly event rules, unsupported rule parts, `RDATE`, `EXRULE` and individual overrides (`RECURRENCE-ID`) stop the import. Export separate occurrences or UTC free/busy periods. Use a snapshot instead of invitations or cancellation messages.
- **Coverage.** The import window runs from midnight UTC on the first date to the end of the last possible meeting on the final date. A 60-minute meeting starting at 23:45 ends at 00:45 the next day. For a fixed local time, the window extends one UTC date on each side within the supported date range. Earlier events that overlap the window count. Intervals are clipped to the window, sorted and merged when they touch or overlap.
- **Size.** The parser accepts calendar dates from 1970 through 2200 and windows up to 366 days. It stops at 10,000 overlapping input periods, 30,000 parsed dates or generated occurrences, or 500,000 calendar days examined across series. Narrow the export if a limit is reached. A failed import returns no partial schedule.

See [busy time and the plan format](busy.md) for manual blocks and [the parser tests](../tests/calendar.test.mjs) for edge cases.
