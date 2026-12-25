# Repair a weekly series

The design review is booked for six Wednesdays at 14:00 UTC. New York has a new booking from 14:00 to 14:15 UTC on June 24. **Repair series** moves just June 24 to **14:15 UTC**. The other five meetings stay at 14:00 UTC. Choosing **Fixed UTC** instead would move all six meetings to 13:00 UTC.

Choose **Try a repair** on the opening screen or open [repair.json](../examples/repair.json). Select any date to compare local times. Only New York has a conflict, but everyone’s calendar changes on June 24.

| June 24, 2026 | Confirmed | Proposed |
| --- | --- | --- |
| UTC | 14:00–15:00 | 14:15–15:15 |
| New York | 10:00–11:00 | 10:15–11:15 |
| London | 15:00–16:00 | 15:15–16:15 |
| Helsinki | 17:00–18:00 | 17:15–18:15 |

## Check your own dates

1. Choose **Repair series**. Set the first UTC date, duration and number of weeks. Choose **Edit confirmed starts** and enter each original UTC start. Use **Set all weeks** for a common time, then adjust exceptions.
2. Check each location's working hours. Add new conflicts under **Busy time**. When [importing calendars](calendar.md), exclude the series being repaired. Slotweave sees every imported booking as busy and cannot identify which events belong to this meeting.
3. Review the changed dates. The original times show which locations had a booking or would have worked outside their shifts. Check local dates and offsets, especially when clocks change.
4. Choose **Copy changes** or **Save .txt**. The announcement gives the old and new times for every location on the changed dates. It omits booking details and conflict reasons. Update those occurrences in your existing calendar. Slotweave sends no invitations.

**Save JSON** preserves your original starts and planning settings for another review. It also saves private busy intervals and calendar import windows. Keep that file private.

## When a full meeting cannot fit

In the example, extend New York's June 24 booking to cover **13:45–16:00 UTC**. The shared opening shrinks to 13:00–13:45. The planner withholds the series until you resolve that date. Choose **Try 45 min** to see a shorter June 24 review. The other five meetings keep their full hour. Choose **Undo shortening** to return to the original duration.

For each date without a full-length opening, Slotweave offers the longest supported shorter duration that fits. The available lengths are 15, 30, 45, 60, 90, 120 and 180 minutes. If the team has no shared 15-minute opening, check the bookings and shifts or arrange a different date. An unresolved date prevents sharing the repair.

## How the planner decides

Each start must fall on its original date, on a 15-minute boundary. The date is in UTC unless you start from [a fixed local time](home.md). In that case repairs stay on the original day in the chosen location, even across UTC midnight. Every elapsed quarter-hour of the meeting must fit every shift and avoid all [busy blocks](busy.md), including any part after midnight. A booking ending exactly at the meeting start is fine. Local weekdays and offsets are computed for each date.

The planner keeps each confirmed time that passes these checks. Each failed date must change, and each date can be handled independently. Searching all 96 starts for the smallest absolute shift from the original time therefore minimizes total start displacement while changing the fewest meetings. Ties favor fewer person-minutes between 00:00 and 06:00 local, including scheduled night shifts, then earlier UTC starts. When you approve shortening, the same rule applies at the longest duration that fits the affected date.

In the example, the UTC start goes from 14:00 to 14:15 and back to 14:00. The [weekly comparison](series.md) counts two transitions. Repair counts one calendar edit. Shortening a meeting at its original start also counts as one edit.

## Run the same check from the terminal

From the repository root, use the first command for the organizer's report and the second for the announcement.

```sh
node scripts/plan.mjs examples/repair.json
node scripts/plan.mjs examples/repair.json --changes-only
```

For a plan with a common UTC `at` time, use `--weeks 6 --strategy repair`. To supply different original UTC times, save the following settings under the [plan's](cli.md#input) `repeat` field. Each entry corresponds to a date, starting with week one.

```json
{
  "weeks": 6,
  "strategy": "repair",
  "starts": ["14:00", "14:30", "13:45", "14:00", "14:00", "14:00"]
}
```

The optional `starts` array takes precedence over `at` for repair. Keep its length equal to the week count. To check another set of bookings, add a [local calendar](calendar.md) with `--busy`.

```sh
node scripts/plan.mjs examples/repair.json --busy "New York=examples/calendar.ics" --json
node scripts/plan.mjs examples/repair.json --changes-only --ics changes.ics
```

When a meeting cannot fit, the command exits with status 1 and lists the failed dates and any shorter openings on standard error. Add `--allow-shorter` to accept shorter meetings only on dates with no full-length fit. Saving `"allowShorter": true` in `repeat` applies that choice on later runs too.

**Calendar files create new events.** With `--changes-only`, the file includes just the proposed replacements. Without it, the file contains the entire series. Neither file updates or cancels existing appointments. Importing both the original and replacement events can create duplicates. If nothing changes, `--changes-only --ics` creates no file and exits with status 1.
