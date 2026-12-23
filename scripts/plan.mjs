#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { isoDay, time } from '../core/clock.mjs'
import { calendar, summary } from '../core/export.mjs'
import { build } from '../core/plan.mjs'

const help = `Slotweave • Find a meeting time on one UTC date.

Usage: node scripts/plan.mjs PLAN.json [--json] [--ics PATH]

  PLAN.json    Read one plan from a file, or use - for standard input.
  --json       Print the selection and ranked suggestions as JSON.
  --ics PATH   Save the selected meeting to a new iCalendar file.
  -h, --help   Show this help.

Set "at" in the plan to select a UTC start. Otherwise the top pick wins.

  node scripts/plan.mjs examples/design.json
  node scripts/plan.mjs examples/dst.json --json --ics handoff.ics`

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

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      json: { type: 'boolean' },
      ics: { type: 'string', multiple: true }
    }
  })
  if (values.help) return console.log(help)
  if (positionals.length !== 1) throw Error('Provide one plan file or - for standard input. See --help.')
  const [output] = values.ics ?? []
  if (values.ics && (values.ics.length !== 1 || !output.trim() || output === '-')) {
    throw Error('Use --ics once with a new file path.')
  }

  const result = build(readPlan(positionals[0]))
  if (output) {
    const content = calendar(result.plan, result.chosen, randomUUID())
    writeFileSync(output, content, { flag: 'wx' })
  }
  console.log(report(result, values.json))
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
