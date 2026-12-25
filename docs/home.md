# Keep a meeting at the same local time

Choose **Try clock changes** or open [home.json](../examples/home.json). The design review starts at **09:30 in New York** on six Wednesdays in 2026. New York changes its clocks before London and Helsinki. For three meetings the European teams join an hour earlier.

| Wednesdays in New York | New York | UTC | London | Helsinki |
| --- | --- | --- | --- | --- |
| March 4 | 09:30 | 14:30 | 14:30 | 16:30 |
| March 11, 18 and 25 | 09:30 | 13:30 | 13:30 | 15:30 |
| April 1 and 8 | 09:30 | 13:30 | 14:30 | 16:30 |

Expand **Which clocks changed?** to check the offsets in each week. New York goes from UTC−5 to UTC−4 between the first two meetings. London and Helsinki move forward between March 25 and April 1. The first two reviews are 167 elapsed hours apart.

## Set your own schedule

1. Select **Fixed local time**. Choose the location whose calendar sets the weekday. Changing location keeps the first meeting at the same instant when possible and recalculates later dates.
2. Enter the first date and the local start in that location. Set the number of weeks and duration. Starts use a 15-minute grid and durations count elapsed minutes.
3. Check the other locations’ local dates, times and shifts. A late call can be tomorrow for another office. Time outside a shift is flagged and can still be exported. A [busy booking](busy.md) prevents export.
4. Use **Copy series** for the local schedules or **Export .ics** for one event per date. Calendar export records each actual UTC instant. Reopening a JSON plan recalculates the meetings with the time zone rules on your device.

The first date belongs to the chosen location. For example, 00:30 in London on Wednesday, March 25 is Wednesday at 00:30 UTC. One local week later, April 1 at 00:30 in London is **Tuesday, March 31 at 23:30 UTC**. A fixed local meeting can change UTC weekday. For a single UTC time across the whole series, use **Weekly series** and choose **Pinned**.

## Missing or repeated local times

When clocks move forward, some local times disappear. On March 8, 2026, New York has no 02:30. The planner identifies the affected date and withholds the series until you choose a valid time. No meeting is skipped.

Open [home-fold.json](../examples/home-fold.json) to try the overnight handoff. On November 1, 2026, 01:30 in New York occurs twice. Under **Repeated local hour**, choose which occurrence to use. Even when one is busy, Slotweave waits for your choice.

| Choice for November 1 | UTC start | New York start and end | Delhi start |
| --- | --- | --- | --- |
| First occurrence | 05:30 | 01:30 UTC−4 → 01:30 UTC−5 | 11:00 |
| Second occurrence | 06:30 | 01:30 UTC−5 → 02:30 UTC−5 | 12:00 |

Both meetings last 60 elapsed minutes. The planner checks every quarter-hour start on the selected date and its neighboring UTC dates against the local calendar. This also handles half-hour clock changes and locations across the date line. Both the local date and UTC start date must be within 2000–2099.

## Resolve a booking without moving every meeting

In the March example, import [home-busy.ics](../examples/home-busy.ics) under **Busy time** for New York. The file blocks March 18 from 09:30 to 09:45 local. Choose **Repair series**. The review moves to 09:45 in New York on that date alone. The change in UTC start between March 4 and March 11 is already part of the confirmed schedule and costs no calendar edits.

[Repair](repair.md) keeps each start on its original date in the chosen location and checks the entire meeting against all shifts and bookings. A repair can cross UTC midnight. Resolve missing or repeated times first so the planner has an unambiguous original appointment. Use **Edit fixed local time** to change the weekly rule.

When importing a calendar, exclude the meeting being planned. Slotweave treats all imported bookings as unavailable. For fixed local schedules, the [calendar window](calendar.md) includes the previous and following UTC dates so it covers possible replacements.

## Use the command line

```sh
node scripts/plan.mjs examples/home.json
node scripts/plan.mjs examples/home.json --json --ics reviews.ics
node scripts/plan.mjs examples/home.json --home London --local-at 14:30
node scripts/plan.mjs examples/home-fold.json --fold earlier
node scripts/plan.mjs examples/home-fold.json --fold later
node scripts/plan.mjs examples/home.json --busy "New York=examples/home-busy.ics" --strategy repair --changes-only
```

In a [JSON plan](cli.md#input), use these weekly settings for the New York review.

```json
{
  "weeks": 6,
  "strategy": "home",
  "home": { "label": "New York", "at": "09:30", "fold": "reject" }
}
```

Set the top-level `date` to the first local date. The label references a location in `people`. Its `zone` supplies the time zone. The optional top-level `at` remains a UTC pin for other strategies. To apply the home rule to an existing single-meeting plan, use `--weeks 6 --home "New York" --local-at 09:30`.

The default `fold` is `reject`. Choose `earlier` or `later` to resolve repeated starts. Neither setting can create a missing time. With an unresolved start or a busy location the command exits with status 1, identifies the date and creates no calendar. For an approved repair, `home.weeks` in the JSON report describes the original starts and `chosen` gives the resulting appointments.
