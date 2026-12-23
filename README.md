# Slotweave

Compare weekly meeting times across time zones. See who takes the early call, check what changes when clocks move, then export a single meeting or up to 16 weeks of events. Works offline with no account or package install.

**[Download the single-file planner](https://github.com/charlielogic66/slotweave/releases/latest/download/slotweave.html)** · [Command-line guide](docs/cli.md) · [Scheduling method](docs/series.md)

![A six-week rotation with two hours outside each location’s shift](docs/series.png)

## Try a six-week rotation

Open the downloaded HTML and choose **Try a rotation**. The example brings together Los Angeles, Madrid and Tokyo. Scheduling each Wednesday independently puts all six hours outside shifts on Los Angeles. Rotation splits those six hours equally, but the UTC start changes four times and some meetings start at 02:00 local time.

Select **Avoid nights** to move all six hours out of the midnight–06:00 window. That doubles total time outside shifts to 12 hours. Compare **Fixed UTC**, **Weekly picks**, **Rotation** or your own **Pinned** start on the same dates. Check the amber cells in the schedule before exporting. To use your own team, edit the location names and shifts, select the first UTC date and choose the number of weeks. [See exactly how the choices are ranked](docs/series.md).

## Does rotating help?

In an [eight-week benchmark](experiments/README.md) with 720 simulated teams, rotation reduced the average maximum time outside shifts from **252.5 to 182.9 minutes** compared with independent weekly picks. This study covers Rotation, Fixed UTC and Weekly picks. Total time outside shifts stayed the same. The average number of UTC start changes rose from 0.97 to 3.34 out of seven possible changes. These results describe the simulated teams. They do not measure people's preferences.

![Comparison of weekly burden and changes by team type](experiments/comparison.svg)

## Find a single time

![Comparing working hours in New York, London and Helsinki](docs/preview.png)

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
node scripts/plan.mjs examples/rotation.json --strategy rotating --ics weekly.ics
node scripts/plan.mjs examples/dst.json --json
node --test tests/*.test.mjs
node scripts/bundle.mjs
```

The build produces `dist/slotweave.html`. Both interfaces use the same [planner](core/plan.mjs) and [calendar exporter](core/export.mjs). See the [CLI guide](docs/cli.md) for the JSON format and shell examples.

## Limits and privacy

- Slotweave knows only the weekly shifts you enter. It cannot see existing appointments, holidays, travel plans or time off. A full fit means everyone is within working hours.
- The grid has 15-minute steps. Start dates range from 2000 through 2099. Time zone rules come from your device, so older devices can give different answers after a rule change.
- On disk and localhost, **Copy plan** copies JSON. On a shared web host, **Share plan** copies a link with the plan in its URL fragment. Anyone with that link can read the title, labels and schedules. The page makes no API requests. Consider using team names for shared plans.
- A calendar export includes the meeting title, local times and labels. The weekly export creates one separate event per meeting, each with its own time and offset details. No invitations are sent.

## License

[MIT](LICENSE). Keep the copyright and license notice when distributing copies or substantial portions.
