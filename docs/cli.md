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

## Input

Supply one UTF-8 JSON object per invocation. Use `-` to read it from standard input.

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
| `date` | UTC date for all candidate starts, YYYY-MM-DD, years 2000–2099 |
| `duration` | Elapsed minutes, one of 15, 30, 45, 60, 90, 120 or 180 |
| `at` | Optional UTC start. Omit to use the highest ranked suggestion. |
| `people` | Array of 1–12 schedules |
| `label` | Unique name per schedule, 1–35 characters. Matching ignores case and surrounding spaces. |
| `zone` | Time zone recognized by the local runtime, such as `Europe/London` |
| `start`, `end` | Local opening and closing times. They must differ. An earlier end means the shift continues overnight. |
| `days` | Nonempty array of local shift start days, numbered 0 for Sunday through 6 for Saturday |

Use 24-hour `HH:MM` times from 00:00 through 23:45 in 15-minute steps. A meeting may end on the following UTC day.

## Read the results in a script

```sh
node scripts/plan.mjs - --json < examples/dst.json
node scripts/plan.mjs examples/night-shift.json --json --ics night.ics
```

With `--json`, standard output contains one object with `title`, `date`, `duration`, `chosen` and `picks`. The selected slot is `chosen`. The `picks` array holds up to three ranked suggestions, independent of any explicit start.

- Each slot has a UTC `at` time, UTC `start` and `end` timestamps, a count of affected schedules in `conflicts`, and a sum of `outsideMinutes` across people.
- Each entry in the slot's `people` array includes `label`, `zone`, `outsideMinutes` and local `start` and `end` objects. Each local time has a `date`, `time` and signed `offsetMinutes` east of UTC. In [the clock change example](../examples/dst.json), both New York clocks read 01:30, but the offset changes from −240 to −300 minutes.
- The [night shift](../examples/night-shift.json) starts on Friday in Dublin and ends on Saturday. The [date line example](../examples/date-line.json) shows two offices with matching clock times a calendar day apart.

A valid plan exits with status 0 even when schedules conflict. Check `chosen.conflicts` before using a result automatically. The optional `--ics PATH` writes the chosen meeting and refuses to overwrite an existing path. Input and file errors go to standard error with status 1. Use `--help` for a quick reminder.
