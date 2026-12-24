# Find a meeting around existing bookings

Choose **Try busy times** on the initial planner. The design review needs a full hour on June 3, 2026. New York is busy until 14:00 UTC. London is busy from 15:00 UTC. Helsinki finishes work at 16:00 UTC. Only **14:00–15:00 UTC** fits all three shifts and avoids every booking.

![The June 3 review at 14:00 UTC with busy blocks in New York, London and Helsinki. The planner excludes 23 starts and finds one that fits all shifts.](busy.png)

Rose stripes mark the 15-minute cells that contain busy time. Select **13:30** under **Start in UTC** to see the New York conflict. The planner names the affected location, marks its local time and disables copying and calendar export. Select **14:00 UTC** under **Suggested starts** to restore both actions.

The three blocks exclude 23 of the day's 96 starts. A booking can rule out several starts because the entire meeting has to fit. Each start counts once, even if several people are busy. Amber text marks time outside a shift. You can still choose an off-shift time if nobody is booked.

## Add or change busy time

1. Set the UTC date and duration. For a series, choose **Weekly series** and the number of weeks before importing.
2. Open **Busy time** and choose a location. Use **Import .ics** to read a local calendar. Review the window, blocks and any warnings. See [supported calendars and sample files](calendar.md).
3. To enter a block yourself, choose the location’s time zone or UTC. Fill in **From** and **Until**, including both dates for an overnight booking. Select **Add block**. If a local time occurs twice when clocks change, use UTC.
4. Review the list. Overlapping and adjacent blocks merge. The × beside a block removes its entire span. **Clear for location** removes all blocks and the import range for the selected location, including manual entries.
5. You can edit several locations before choosing **Apply changes**. **Cancel** or Escape discards those edits.

An import adds to existing blocks. For a fresh snapshot, clear the location, reimport each relevant file and restore any manual entries before applying. Slotweave keeps no connection to the source calendar.

## Check the dates

The import window starts at midnight UTC on the first date. It ends after the last possible meeting, including any time after midnight. Each location records its most recent import window. A file can still be incomplete or out of date.

Changing dates, lengthening the meeting, adding weeks or using **Find next day with overlap** can expose time outside that window. The planner identifies each affected location. Before copying or exporting, reimport for the new window or select **Dismiss and continue** if you have checked availability separately. Changing a location's zone keeps existing blocks fixed in UTC. Reimport to interpret floating times and all-day dates in the new zone.

## When a series is unavailable

Select **Weekly series** in the demo and try **Pinned** at 13:30 UTC. June 3 prevents that pin. Choose 14:00 UTC or select another strategy. **Fixed UTC** also needs one common start for every date. If only different times work, compare **Rotation**, **Weekly picks** and **Avoid nights**.

If every start on a date is blocked, the planner shows the date and withholds the entire series. Shorten the meeting, change the dates or check the blocks. See [the scheduling rules and JSON examples](busy.md).

## Keep the calendar private

While any busy times or import ranges remain, **Private** replaces plan sharing. **Save JSON** includes the intervals and ranges in plain text. Keep the file private. **Copy times**, **Copy series** and **Export .ics** include the selected meeting details and location labels. They omit source events and busy blocks.

## Optional browser check

With a local installation of `playwright-core` and Chromium, run the following from the project directory. Set `CHROMIUM_PATH` to the browser executable if you use a separate Chromium installation.

```sh
node scripts/bundle.mjs
node scripts/check-browser.mjs
```

The check opens the built file offline at widths of 1440, 390 and 320 pixels. It exercises manual edits, calendar imports, privacy, missing coverage, unavailable schedules and exports using synthetic data. The planner, normal build and Node test suite do not depend on Playwright.
