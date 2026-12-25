# Plan a meeting from the terminal

Run these commands from the repository root with Node.js 20 or newer. The CLI uses local files and the time zones available in Node. It runs offline without a package install.

## Schedule the design review

1. Preview the three offices and suggested times.

   ```sh
   node scripts/plan.mjs examples/design.json
   ```

   The first pick on June 3, 2026 is 13:00 UTC. That gives New York a 09:00 start, London 14:00 and Helsinki 16:00.

2. To choose a different time, save a copy of the example as `review.json` and add `"at": "14:00",` just above `"duration"`. Check the local times before exporting. An explicit start applies even if it falls outside working hours.

   ```sh
   node scripts/plan.mjs review.json
   node scripts/plan.mjs review.json --ics review.ics
   ```

3. Open the new file in your calendar app. The event includes the title and local schedules. Slotweave sends no invitations. Each export gets a fresh event ID, so importing multiple copies can create duplicates.

## Compare weekly schedules

Try the [six-week design review](../examples/rotation.json) across the US and European clock changes.

```sh
node scripts/plan.mjs examples/rotation.json
node scripts/plan.mjs examples/rotation.json --strategy fixed
node scripts/plan.mjs examples/rotation.json --strategy daytime --ics weekly.ics
```

This example saves its weekly settings in `"repeat": {"weeks": 6, "strategy": "rotating"}`. To try a weekly series with any single-meeting plan, pass `--weeks 6`. The first date counts as week one. Each following start falls on the same weekday in UTC or, with a home setting, in the chosen location. Choose 2–16 meetings. The last UTC start must be on or before 2099-12-31.

| Strategy | How it picks starts |
| --- | --- |
| `rotating` | Keeps each week's best conflict count and total outside minutes, then tries to reduce the highest cumulative burden across schedules. |
| `daytime` | Minimizes out-of-shift night minutes each week. Ties favor fewer affected schedules, fewer outside minutes, less distance to a shift boundary, less in-shift discomfort and finally earlier UTC starts. |
| `fixed` | Finds one UTC start time for the full series, prioritizing fewer conflicts, then fewer minutes outside hours. Local times can change. |
| `naive` | Takes each week's first single-meeting suggestion independently. |
| `pinned` | Uses the plan's explicit `at` time in UTC every week. Requires `at`. |
| `home` | Keeps one location’s weekday and local start. Requires `repeat.home` or `--home LABEL --local-at HH:MM`. |
| `repair` | Keeps every confirmed time that still fits. Moves each conflict to the nearest opening within all shifts on the same date. Requires `at`, `repeat.starts` or `repeat.home`. |

The flags `--weeks` and `--strategy` override the corresponding saved fields individually. Without a saved or explicit strategy, a series defaults to `pinned` if `at` is present and `rotating` otherwise. The text report marks the selected strategy and lists every occurrence with local dates and UTC offsets. The calendar contains a separate event for each selected occurrence.

In this example, independent weekly choices put all 360 minutes outside working hours on one office. Rotation gives each office 120 minutes, including a 02:00 start in Madrid. Choosing `daytime` eliminates all 360 night minutes, but doubles time outside shifts to 720 person-minutes. The new totals are 360 for Los Angeles, 60 for Madrid and 300 for Tokyo.

**Check local calendar dates before exporting.** The March 4 daytime meeting begins at 05:00 UTC. In Los Angeles that means 21:00 on March 3. Clock changes can shift this difference during the series.

## Keep a local time through clock changes

```sh
node scripts/plan.mjs examples/home.json
node scripts/plan.mjs examples/design.json --weeks 6 --home "New York" --local-at 09:30
node scripts/plan.mjs examples/home-fold.json --fold later --json
```

With `--home LABEL`, the plan's first date and `--local-at` both refer to the selected location. The CLI defaults to the `home` strategy when you supply `--home`. Choose `--strategy repair` to use those local appointments as the starting point for repairs. You can also override the time or repeated-hour choice on a saved home plan. [Work through the March example and a repeated hour](home.md).

## Repair confirmed meetings

```sh
node scripts/plan.mjs examples/repair.json --json
node scripts/plan.mjs examples/repair.json --changes-only
node scripts/plan.mjs examples/repair.json --changes-only --ics changes.ics
```

The [repair walkthrough](repair.md) keeps five Wednesdays at 14:00 UTC and moves June 24 to 14:15 UTC. Use `--changes-only` to share a plain-text notice and limit an optional calendar export to replacement events. These have fresh IDs. Update your original appointments to avoid duplicates. Use `--json` separately for the full organizer's report, which can reveal who was busy.

If a date has no full-length opening, the CLI reports any shorter option. Add `--allow-shorter` to shorten only the dates that need it. Both flags require the repair strategy. A date with no shared opening at any supported duration prevents export.

## Input

Supply one UTF-8 JSON object of up to 16 MiB per invocation. Use `-` to read it from standard input.

```json
{
  "title": "Morning review",
  "date": "2026-06-03",
  "duration": 30,
  "at": "13:00",
  "people": [
    {
      "label": "New York",
      "zone": "America/New_York",
      "start": "09:00",
      "end": "18:00",
      "days": [1, 2, 3, 4, 5]
    }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `title` | Meeting name, 1–100 characters |
| `date` | First date, YYYY-MM-DD, years 2000–2099. Use the home location's date for `repeat.home` and the UTC date otherwise. |
| `duration` | Elapsed minutes, one of 15, 30, 45, 60, 90, 120 or 180 |
| `at` | Optional UTC start. Omit for automatic selection. |
| `repeat` | Optional weekly settings from the planner. Include both an integer `weeks` and a `strategy` from the table above. |
| `repeat.home` | For `home` or `repair`, an object with a location `label`, its local start `at` and optional `fold` (`reject`, `earlier` or `later`). Takes precedence over top-level UTC `at`. Omit `repeat.starts`. |
| `repeat.starts` | Optional array of confirmed UTC times, one per week. Overrides `at` for repair only. When overriding `--weeks` for repair, supply a matching number of starts. |
| `repeat.allowShorter` | Optional boolean. Set to `true` to let repair shorten meetings that cannot fit at the requested duration. |
| `people` | Array of 1–12 schedules |
| `label` | Unique name per schedule, 1–35 characters. Matching ignores case and surrounding spaces. |
| `zone` | Time zone recognized by the local runtime, such as `Europe/London` |
| `start`, `end` | Local opening and closing times. They must differ. An earlier end means the shift continues overnight. |
| `days` | Nonempty array of local shift start days, numbered 0 for Sunday through 6 for Saturday |
| `busy` | Optional list of [unavailable intervals](busy.md) per location, with `start` and `end` timestamps in UTC or with explicit offsets |
| `calendarRange` | Optional `start` and `end` timestamps of the last calendar import for a location. The CLI warns when the search extends past the saved window. |

Use 24-hour `HH:MM` times from 00:00 through 23:45 in 15-minute steps for shifts and the meeting start. A meeting may end on the following UTC day. Busy intervals may use finer precision.

To add [calendar bookings](calendar.md) for this run, repeat `--busy LABEL=PATH` for each file. For example, `node scripts/plan.mjs examples/design.json --busy "New York=examples/calendar.ics"` moves the first pick to 14:00 UTC. All strategies exclude bookings before ranking starts.

## Read the results in a script

```sh
node scripts/plan.mjs - --json < examples/dst.json
node scripts/plan.mjs examples/night-shift.json --json --ics night.ics
node scripts/plan.mjs examples/rotation.json --weeks 6 --json
```

For one meeting, `--json` writes one object with `title`, `date`, `duration`, `blockedCount`, `chosen` and `picks`. The selected slot is `chosen`. The `picks` array holds up to three ranked suggestions, independent of any explicit start. The number of distinct candidate starts excluded by busy blocks is `blockedCount`.

- Each slot has a UTC `at` time, UTC `start` and `end` timestamps, a count of affected schedules in `conflicts`, and a sum of `outsideMinutes` across people.
- Each entry in the slot's `people` array includes `label`, `zone`, `outsideMinutes` and local `start` and `end` objects. Each local time has a `date`, `time` and signed `offsetMinutes` east of UTC. In [the clock change example](../examples/dst.json), both New York clocks read 01:30, but the offset changes from −240 to −300 minutes.
- The [night shift](../examples/night-shift.json) starts on Friday in Dublin and ends on Saturday. The [date line example](../examples/date-line.json) shows two offices with matching clock times a calendar day apart.

For a weekly series, `chosen` becomes an array of slots in chronological order. The report also includes `weeks`, `strategy`, `truncated`, `comparison` and `unavailable`. Only feasible strategies appear in `comparison`. The `unavailable` object explains which strategies bookings or shift constraints ruled out. A true `truncated` means the rotation search discarded some candidate schedules to stay within its limit. A better rotation may exist.

For a home plan, `home` contains the location's `label`, `zone`, local `at`, repeated-hour policy `fold` and an array of `weeks`. Each week has a local `date`, `utcStart`, home `offsetMinutes`, possible UTC `candidates`, `status` and `offsetChanges` across locations. Each change lists the location index and label with its previous and current offsets (`from` and `to` in minutes east of UTC). With repair, `home.weeks` describes the original appointments and `chosen` gives the repaired meetings. The UTC strategies and `blockedCount` still refer to the numbered dates in UTC, which can differ from the dates of home meetings.

For `--strategy repair`, the `repair` object reports `kept`, `moved` (all changed meetings, including any shortened in place), `shortened` and `minutesMoved` (sum of absolute start shifts). Each entry in `repair.issues` gives the UTC `date`, signed `deltaMinutes`, new `duration` in minutes and the `before` and `after` slots with local times. The `affected` array identifies each original conflict by `label`, `blocked` and `outsideMinutes`. The top-level `duration` is the requested length. Use each chosen slot's `start` and `end` for its actual length.

Look up `comparison[strategy]` to get the selected totals. Each strategy's entry has the following fields.

| Field | Meaning |
| --- | --- |
| `starts` | UTC start times in week order |
| `changes` | Transitions between consecutive weeks where the UTC start changes |
| `conflicts` | Count of schedule and week combinations with some time outside working hours |
| `people` | One entry per input schedule with label, zone and cumulative `outsideMinutes` |
| `outsideMinutes` | Sum of all people's cumulative minutes outside working hours |
| `nightMinutes` | Subset of outside minutes between 00:00 inclusive and 06:00 exclusive in each person's time zone. Scheduled night work is excluded. |
| `worstOutsideMinutes` | Largest individual cumulative total |

An available selection exits with status 0 even when it falls outside shifts. Check `chosen.conflicts` for one meeting or `comparison[strategy].conflicts` for a series before using a result automatically. The optional `--ics PATH` refuses to overwrite an existing path. Input errors, file errors and [unavailable selections](busy.md#when-a-start-is-unavailable) produce a diagnostic on standard error and exit with status 1. Use `--help` for a quick reminder.
