# Slotweave

Find a meeting time across time zones. Line up a team's working hours, see who would have to stay late, then export the chosen time to a calendar. Works offline with no account and no external services.

**[Download the single-file planner](https://github.com/charlielogic66/slotweave/releases/latest/download/slotweave.html)** · [Command-line guide](docs/cli.md) · [How times are ranked](docs/ranking.md)

![Slotweave comparing working hours in New York, London and Helsinki](docs/preview.png)

## Plan a meeting

1. Open the downloaded HTML in a modern browser. Select a city to edit its time zone, work hours and shift days. Select **Add location** for up to twelve schedules. Two people in the same city can have different shifts.
2. Pick the **UTC date** and duration. The initial example uses the next weekday in UTC. The best available time is preselected. Each teal strip shows one schedule's working hours.
3. Compare the suggested starts, drag a strip or focus it and press the arrow keys. The local times update together. Use **Find next day with overlap** to check the following fourteen days for a full fit.
4. Use **Copy times** to paste the details into a message, or **Export .ics** to create a one-off calendar event. Importing the same meeting twice can create duplicates.

Use **Save JSON** to keep your changes. Open a saved file in another tab or pass it to the CLI. The planner keeps no automatic browser history of your edits.

## Try a difficult case

Download an example JSON file, then choose **Open JSON**.

| Plan | What to look for |
| --- | --- |
| [Design review](examples/design.json) | A single hour fits offices in New York, London and Helsinki. |
| [Clock change](examples/dst.json) | New York shows 01:30 twice with different offsets, one elapsed hour apart. |
| [Overnight handoff](examples/night-shift.json) | A shift beginning on Friday can cover early Saturday. |
| [Across the date line](examples/date-line.json) | Two team members can read the same clock time on different calendar dates. |

## Run from source

Serve the source directory locally to load native browser modules. The downloadable file already contains everything it needs.

```sh
python3 -m http.server --bind 127.0.0.1 8000
```

Open [the planner on localhost](http://127.0.0.1:8000/). To run from the terminal, test the engine or build the portable release, use Node.js 20 or newer. No package installation is needed.

```sh
node scripts/plan.mjs examples/design.json
node scripts/plan.mjs examples/dst.json --json
node --test tests/*.test.mjs
node scripts/bundle.mjs
```

The build produces `dist/slotweave.html`. Both interfaces use the same [planner](core/plan.mjs) and [calendar exporter](core/export.mjs). See the [CLI guide](docs/cli.md) for the JSON format and shell examples.

## Limits and privacy

- Slotweave knows only the weekly shifts you enter. It cannot see existing appointments, holidays, travel plans or time off. A full fit means everyone is within working hours.
- The grid has 15-minute steps. Start dates range from 2000 through 2099. Time zone rules come from your device, so older devices can give different answers after a rule change.
- On disk and localhost, **Copy plan** copies JSON. On a shared web host, **Share plan** copies a link with the plan in its URL fragment. Anyone with that link can read the title, labels and schedules. The page makes no API requests. Consider using team names for shared plans.
- A calendar export includes the meeting title, local times and labels. No invitations are sent.

## License

[MIT](LICENSE). Keep the copyright and license notice when distributing copies or substantial portions.
