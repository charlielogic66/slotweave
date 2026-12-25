# Slotweave

Find a meeting time across time zones, working hours and existing bookings. Plan a single meeting or up to 16 weekly dates, see who takes the early call and export the result to your calendar. The planner runs offline in a single HTML file with no account or package install.

**[Try the clock change demo](https://charlielogic66.github.io/slotweave/#dst)** · [Open the planner](https://charlielogic66.github.io/slotweave/) · [Download Slotweave v1.4.0](https://github.com/charlielogic66/slotweave/releases/download/v1.4.0/slotweave.html)

## Keep a weekly meeting at 09:30 in New York

The US and Europe change their clocks on different weekends. For six Wednesday reviews in spring 2026, **Fixed local time** keeps New York at 09:30. London and Helsinki join an hour earlier for three weeks.

| Meeting dates | New York | London | Helsinki | UTC |
| --- | --- | --- | --- | --- |
| March 4 | 09:30 | 14:30 | 16:30 | 14:30 |
| March 11, 18 and 25 | 09:30 | 13:30 | 15:30 | 13:30 |
| April 1 and 8 | 09:30 | 14:30 | 16:30 | 13:30 |

[![Three city schedules show the dates when each local meeting time changes](docs/home.png)](https://charlielogic66.github.io/slotweave/#dst)

Choose **Try clock changes** or open [home.json](examples/home.json). Switch the fixed location to **London**. The first meeting stays at the same instant, and London now keeps 14:30 every week. New York alone changes its start. Expand **Which clocks changed?** to see the UTC offsets.

The first date belongs to the selected location. A missing local hour or a busy participant blocks export. If a time occurs twice, choose the first or second occurrence. Try the [overnight handoff](examples/home-fold.json) or read the [fixed local time guide](docs/home.md). **Repair series** can move a conflicting meeting while keeping its original date in the selected city.

```sh
node scripts/plan.mjs examples/home.json --ics reviews.ics
```

## One conflict, one change

**[Try a six-week repair](https://charlielogic66.github.io/slotweave/#repair)** · [Repair guide](docs/repair.md) · [Example JSON](examples/repair.json)

New York is busy for the first 15 minutes of the June 24 meeting. Moving all six dates to 13:00 UTC would work. **Repair series** keeps five confirmed starts at 14:00 and moves only June 24 to **14:15 UTC**. Select the date to compare the local times in New York, London and Helsinki.

[![The six-week plan highlights one moved meeting and shows the local changes for three cities](docs/repair.png)](https://charlielogic66.github.io/slotweave/#repair)

Choose **Edit confirmed starts** to adjust the start of each meeting. Add bookings under **Busy time**. Shorter meetings require your approval. **Copy changes** and **Save .txt** share only the revisions. Update existing events in your calendar manually. The CLI can generate new calendar entries, which can duplicate existing appointments.

```sh
node scripts/plan.mjs examples/repair.json --changes-only
```

[Busy time walkthrough](docs/busy-ui.md) · [Supported calendars](docs/calendar.md) · [Command-line guide](docs/cli.md)

## Try busy times

Open the downloaded `slotweave.html` in a modern browser and choose **Try busy times**. New York is booked until 14:00 UTC. London has a booking at 15:00 UTC. Only **14:00–15:00 UTC** fits an hour inside all three offices’ shifts without a clash.

![The design review fits at 10:00 in New York, 15:00 in London and 17:00 in Helsinki. Rose stripes show bookings that rule out 23 of 96 starts.](docs/busy.png)

Select **13:30** under **Start in UTC** to see which booking blocks the meeting. Select **14:00 UTC** under **Suggested starts** to restore copying and export. A meeting may start exactly when a booking ends. Any overlap rules out the start, even if only one person is busy. Time outside a shift affects the [ranking](docs/ranking.md) and appears in amber.

## Plan your own meeting

1. Select a location to edit its time zone, working hours and shift days. Use **Add location** for up to twelve schedules. People in the same city can have different shifts and bookings.
2. Choose the date and duration. For a series, select **Weekly series** to compare UTC starts or **Fixed local time** to keep a local start. Set the number of weeks before importing calendars.
3. Open **Busy time**, choose a location and select **Import .ics** or add a block manually in local time or UTC. Review the blocks and warnings, then choose **Apply changes**. [See the walkthrough](docs/busy-ui.md) or [try the sample calendars](docs/calendar.md#try-the-examples).
4. For **One meeting**, compare suggested starts, drag a time strip or use the arrow keys. **Find next day with overlap** searches the next 14 days for a time within everyone’s shifts that avoids known bookings.
5. Use **Copy times** or **Copy series** to share the chosen times. **Export .ics** creates one event per meeting with local dates, times and labels. Slotweave sends no invitations. Importing multiple copies can create duplicates.

**Calendars are snapshots.** An import adds blocks for the displayed search window, including the end of a meeting that runs past midnight. Reimport when the window expands or the source calendar changes. To replace a location’s bookings, clear that location first, reimport all its files and restore any manual entries. A gap is only as reliable as the data supplied.

## Try a six-week rotation

On the initial screen, choose **Try a rotation** or open [rotation.json](examples/rotation.json). A team in Los Angeles, Madrid and Tokyo needs a call on six Wednesdays in UTC. With **Weekly picks**, Los Angeles takes all six hours outside shifts. **Rotation** splits those hours equally. The UTC start changes four times and some meetings start at 02:00 local time.

![The six-week rotation gives Los Angeles, Madrid and Tokyo two hours each outside their shifts.](docs/series.png)

**Avoid nights** moves all six hours out of the midnight–06:00 window in this example. Total time outside shifts doubles to 12 hours. Compare **Fixed UTC** or choose your own **Pinned** start to see what a steady schedule costs. [Walk through the five strategies](docs/series.md).

Every strategy excludes busy times. Fixed UTC and Pinned need a common start on every date. If a date has no open starts, the planner shows the unavailable date and withholds the whole series. [See how bookings affect the choices](docs/busy.md).

## Try another example

Download a JSON file and choose **Open JSON**. Use **Save JSON** to keep edits for the browser or CLI.

| Plan | What to look for |
| --- | --- |
| [Design review](examples/design.json) | Without bookings, the first suggestion for New York, London and Helsinki is 13:00 UTC. |
| [Two weeks of bookings](examples/busy.json) | Select **Weekly series** and choose two weeks. Rotation chooses 13:45 and 15:00 UTC. Fixed UTC chooses 15:00 both weeks. |
| [Clock change](examples/dst.json) | New York shows 01:30 twice with different offsets, one elapsed hour apart. |
| [Overnight handoff](examples/night-shift.json) | A shift beginning on Friday can cover early Saturday. |
| [Across the date line](examples/date-line.json) | Two team members can read the same clock time on different calendar dates. |

## How the planner was checked

**Calendar conflicts.** The [FOSDEM 2025 study](experiments/fosdem/README.md) compared 1,105 imported events with the conference’s XML schedule. Slotweave and a separate interval check agreed on all 846,720 candidate starts across 35 room schedules and their pairs. The experiment models people following every session in a room. It covers two winter days in Brussels and cannot establish actual attendance or room access.

**Rotating meetings.** In an [eight-week comparison of 720 simulated teams](experiments/README.md), Rotation reduced the average time outside shifts for the most affected schedule from **252.5 to 182.9 minutes** compared with Weekly picks. The team total stayed the same. UTC starts changed 3.34 times on average, up from 0.97. The simulation used shifts alone and did not measure team preferences.

![Comparison of time outside shifts and start changes by team type](experiments/comparison.svg)

## Run from source

For the browser version, serve the repository locally and open [the planner on localhost](http://127.0.0.1:8000/). The downloaded release also opens directly from disk.

```sh
python3 -m http.server --bind 127.0.0.1 8000
```

With Node.js 20 or newer, run the CLI, tests or build without installing packages. The second command imports a New York calendar and moves the first suggestion from 13:00 to 14:00 UTC.

```sh
node scripts/plan.mjs examples/design.json
node scripts/plan.mjs examples/design.json --busy "New York=examples/calendar.ics"
node scripts/plan.mjs examples/rotation.json --strategy rotating --ics weekly.ics
node scripts/plan.mjs examples/dst.json --json
node --test tests/*.test.mjs
node scripts/bundle.mjs
```

The build produces `dist/slotweave.html`. Both interfaces use the same [planner](core/plan.mjs), [calendar importer](core/calendar.mjs) and [exporter](core/export.mjs). See the [CLI guide](docs/cli.md) for JSON input, repeatable `--busy` flags and error handling.

## Limits and privacy

- Meeting starts use a 15-minute grid on UTC dates from 2000 through 2099. A fixed local start can fall on the previous or next UTC date. Busy intervals can have finer precision. Time zone rules come from your device.
- The [calendar importer](docs/calendar.md) accepts UTF-8 `.ics` files up to 2 MiB, including events, all-day dates, daily or weekly repeats and free/busy periods. It rejects ambiguous local times and unsupported recurrence rules. Export separate UTC events or free/busy periods for complex series.
- Calendar files are read locally. The planner keeps busy intervals and the import window, discarding source event names and attendees. **Save JSON includes busy intervals and import windows in plain text.** Keep that file private. Copied meeting times and exported events omit busy blocks.
- With busy blocks or an import window present, **Private** disables plan sharing. Otherwise, **Copy plan** copies JSON on disk or localhost. On a shared web host, **Share plan** copies a link containing the plan after the `#`. Anyone with that link can read the title, labels and schedules.

## License

[MIT](LICENSE). Keep the copyright and license notice when distributing copies or substantial portions.
