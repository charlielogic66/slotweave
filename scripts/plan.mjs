#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { isoDay, time } from '../core/clock.mjs'
import { calendar, labels, summary } from '../core/export.mjs'
import { build } from '../core/plan.mjs'
import { MAX_WEEKS, nightMinutes, repetition, series } from '../core/series.mjs'

const strategies = ['rotating', 'daytime', 'fixed', 'naive', 'pinned']
const help = `Slotweave • Schedule a meeting or compare weekly schedules.

Usage: node scripts/plan.mjs PLAN.json [--weeks N] [--strategy NAME] [--json] [--ics PATH]

  PLAN.json        Read one plan from a file, or use - for standard input.
  --weeks N        Compare 2–${MAX_WEEKS} weekly meetings on the same UTC weekday.
  --strategy NAME  Select rotating, daytime, fixed, naive or pinned.
  --json           Print the selection and alternatives as JSON.
  --ics PATH       Save the selected meeting or series to a new iCalendar file.
  -h, --help       Show this help.

Use --weeks or the plan's "repeat" settings to start a series. Flags override
saved weekly settings. With no saved strategy, a series uses pinned when
"at" is present, otherwise rotating.

  node scripts/plan.mjs examples/design.json
  node scripts/plan.mjs examples/dst.json --json --ics handoff.ics
  node scripts/plan.mjs examples/rotation.json --weeks 6 --strategy rotating`

function readPlan(path) {
  const raw = readFileSync(path === '-' ? 0 : path, 'utf8')
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    throw Error(`Invalid JSON in ${path === '-' ? 'standard input' : path}. Expected one plan object.`)
  }
}

function localTime(clock) {
  return { date: isoDay(clock.midnight), time: time(clock.wall), offsetMinutes: clock.offset }
}

function describe(slot) {
  return {
    at: slot.at, start: new Date(slot.start).toISOString(), end: new Date(slot.end).toISOString(),
    conflicts: slot.conflicts, outsideMinutes: slot.lost,
    people: slot.rows.map(({ person, from, to, outside }) => ({
      label: person.label, zone: person.zone, start: localTime(from), end: localTime(to),
      outsideMinutes: outside
    }))
  }
}

function report({ plan, chosen, picks }, json) {
  if (json) {
    const { title, date, duration } = plan
    return JSON.stringify({ title, date, duration, chosen: describe(chosen), picks: picks.map(describe) }, null, 2)
  }
  const fit = slot => slot.conflicts
    ? `${slot.conflicts} of ${plan.people.length} outside working hours · ${slot.lost} min total`
    : 'Within all working hours'
  const suggestions = picks.map(slot => `  ${slot.at}  ${fit(slot)}${slot === chosen ? '  ← selected' : ''}`)
  return [summary(plan, chosen), '', fit(chosen), '', 'Suggested starts (UTC)', ...suggestions].join('\n')
}

function seriesReport(result, strategy, json) {
  const { plan, weeks, truncated } = result
  const { title, date, duration } = plan
  const available = strategies.filter(name => result[name])
  const { slots } = result[strategy]
  const comparison = {}
  for (const name of available) {
    const { conflicts, changes, lost, worst, totals, slots } = result[name]
    comparison[name] = {
      conflicts, changes, outsideMinutes: lost, worstOutsideMinutes: worst,
      nightMinutes: slots.reduce((sum, slot) => sum + nightMinutes(slot), 0),
      people: plan.people.map(({ label, zone }, i) => ({ label, zone, outsideMinutes: totals[i] })),
      starts: slots.map(slot => slot.at)
    }
  }
  if (json) {
    return JSON.stringify({ title, date, duration, weeks, strategy, truncated, comparison, chosen: slots.map(describe) }, null, 2)
  }

  const lines = [
    `${title} · ${weeks} weekly meetings · ${duration} min each`, '',
    'Minutes outside working hours · Night counts 00:00–06:00 local',
    'Strategy   Most per person   Total   Night   Conflicts   UTC changes'
  ]
  for (const name of available) {
    const { worstOutsideMinutes, outsideMinutes, nightMinutes, conflicts, changes } = comparison[name]
    const counts = [worstOutsideMinutes, outsideMinutes, nightMinutes, conflicts, changes]
      .map((n, i) => String(n).padStart([15, 8, 8, 12, 14][i]))
    lines.push(name.padEnd(11) + counts.join('') + (name === strategy ? '  ← selected' : ''))
  }
  if (truncated) lines.push('Rotation search limit reached. A better rotation may exist.')
  if (slots.some(s => s.rows.some(r => isoDay(r.from.midnight) !== isoDay(s.start) || r.from.midnight !== r.to.midnight))) {
    lines.push('Check local dates before sharing. Some dates differ from the UTC start date.')
  }
  lines.push('', `Cumulative minutes outside · ${strategy}`)
  plan.people.forEach((person, i) => lines.push(`  ${person.label} · ${result[strategy].totals[i]} min`))
  for (const slot of slots) {
    lines.push('', `${isoDay(slot.start)} ${slot.at} UTC`, ...labels(slot).map(line => '  ' + line))
  }
  return lines.join('\n')
}

function schedule(input, { weeks, strategy, json }) {
  const defaults = repetition(input)
  if (!weeks && !defaults) {
    if (strategy) throw Error('Use --strategy with --weeks or a repeating plan.')
    const meeting = build(input)
    return { plan: meeting.plan, selection: meeting.chosen, text: report(meeting, json) }
  }

  const count = weeks ? Number(weeks[0]) : defaults.weeks
  if (weeks && (weeks.length !== 1 || !/^\d+$/.test(weeks[0]) || count < 2 || count > MAX_WEEKS)) {
    throw Error(`Use --weeks once with an integer from 2 to ${MAX_WEEKS}.`)
  }
  if (strategy && (strategy.length !== 1 || !strategies.includes(strategy[0]))) {
    throw Error('Use --strategy once with rotating, daytime, fixed, naive or pinned.')
  }

  const result = series(input, count)
  const name = strategy?.[0] ?? defaults?.strategy ?? (result.pinned ? 'pinned' : 'rotating')
  if (!result[name]) throw Error('Pinned meetings require an "at" time in the plan.')
  return { plan: result.plan, selection: result[name].slots, text: seriesReport(result, name, json) }
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      json: { type: 'boolean' },
      weeks: { type: 'string', multiple: true },
      strategy: { type: 'string', multiple: true },
      ics: { type: 'string', multiple: true }
    }
  })
  if (values.help) return console.log(help)
  if (positionals.length !== 1) throw Error('Provide one plan file or - for standard input. See --help.')
  const [output] = values.ics ?? []
  if (values.ics && (values.ics.length !== 1 || !output.trim() || output === '-')) {
    throw Error('Use --ics once with a new file path.')
  }

  const { plan, selection, text } = schedule(readPlan(positionals[0]), values)
  if (output) {
    const content = calendar(plan, selection, randomUUID())
    writeFileSync(output, content, { flag: 'wx' })
  }
  console.log(text)
}

try {
  main()
} catch (error) {
  const message = error.code === 'EEXIST'
    ? `File already exists: ${error.path}. Choose a new calendar path.`
    : error.message
  console.error('slotweave: %s', message)
  process.exitCode = 1
}
