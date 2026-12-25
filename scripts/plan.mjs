#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { isoDay, time, offset, MINUTE } from '../core/clock.mjs'
import { calendar, changeSummary, labels, summary } from '../core/export.mjs'
import { build, check, busyRange, MAX_BUSY, MAX_PLAN_BYTES } from '../core/plan.mjs'
import { parseCalendar, MAX_CALENDAR_BYTES } from '../core/calendar.mjs'
import { MAX_WEEKS, nightMinutes, repetition, series, STRATEGIES } from '../core/series.mjs'

const help = `Slotweave • Schedule a meeting or compare weekly schedules.

Usage: node scripts/plan.mjs PLAN.json [--busy LABEL=PATH] [--weeks N] [--strategy NAME]
             [--home LABEL --local-at HH:MM] [--fold earlier|later|reject]
             [--allow-shorter] [--changes-only | --json] [--ics PATH]

  PLAN.json          Read one plan from a file, or use - for standard input.
  --busy LABEL=PATH  Add busy intervals from a local .ics file. Repeat for more files.
  --weeks N          Compare 2–${MAX_WEEKS} weekly meetings.
  --strategy NAME    Select rotating, daytime, fixed, naive, pinned, home or repair.
  --home LABEL       Keep one location's local date and time. Defaults to strategy home.
  --local-at HH:MM   Set the start in the home location. The plan date is local.
  --fold CHOICE      Resolve repeated local times with earlier, later or reject (default).
  --allow-shorter    In repair, shorten only dates with no full-length fit.
  --changes-only     In repair, list and export just the changes. Omit --json.
  --json             Print the selection and alternatives as JSON.
  --ics PATH         Save new events to an iCalendar file. Existing meetings stay unchanged.
  -h, --help         Show this help.

Use --weeks or the plan's "repeat" settings to start a series. Flags override
saved weekly settings. With no saved strategy, a series uses pinned when
"at" is present, otherwise rotating.

  node scripts/plan.mjs examples/design.json
  node scripts/plan.mjs examples/design.json --busy "New York=examples/calendar.ics"
  node scripts/plan.mjs examples/dst.json --json --ics handoff.ics
  node scripts/plan.mjs examples/rotation.json --weeks 6 --strategy rotating
  node scripts/plan.mjs examples/home.json --json
  node scripts/plan.mjs examples/repair.json --changes-only --ics changes.ics`

function readPlan(path) {
  const raw = readFileSync(path === '-' ? 0 : path)
  if (raw.length > MAX_PLAN_BYTES) throw Error('Use a JSON plan of at most 16 MiB.')
  try {
    return JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw Error(`Invalid JSON in ${path === '-' ? 'standard input' : path}. Expected one plan object.`)
  }
}

function addCalendars(input, files = [], weeks = 1, repeat) {
  const hasRange = Array.isArray(input?.people) && input.people.some(p => p?.calendarRange)
  if (!files.length && !hasRange) return input
  const plan = check(input)
  const range = busyRange(plan, weeks, repeat)
  for (const { label, calendarRange } of plan.people) {
    if (calendarRange && (range.startMs < Date.parse(calendarRange.start) || range.endMs > Date.parse(calendarRange.end))) {
      console.error('slotweave: Saved calendar data for %s misses part of the search. Refresh it before relying on these times.', label)
    }
  }
  for (const arg of files) {
    const split = arg.indexOf('=')
    const label = arg.slice(0,split).trim().toLowerCase()
    const path = arg.slice(split+1)
    if (split < 1 || !label || !path.trim() || path === '-') throw Error('Use --busy "Location label=calendar.ics".')
    const person = plan.people.find(p => p.label.toLowerCase() === label)
    if (!person) throw Error('Unknown location for --busy. Use a label from the plan.')
    const raw = readFileSync(path)
    if (raw.length > MAX_CALENDAR_BYTES) throw Error('Use a calendar of at most 2 MiB.')
    const { busy, warnings } = parseCalendar(raw.toString('utf8'), { ...range, timeZone: person.zone })
    for (const warning of warnings) console.error('slotweave: %s: %s', person.label, warning)
    if (!busy.length) console.error('slotweave: %s has no busy intervals in this file within the search range.', person.label)
    person.busy ??= []
    if (person.busy.length + busy.length > MAX_BUSY) throw Error('Too many busy blocks for one location.')
    person.busy.push(...busy)
  }
  return plan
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

function exclusions(n) {
  return n + (n === 1 ? ' start' : ' starts') + ' excluded by busy blocks'
}

function report({ plan, chosen, picks, blockedCount }, json) {
  if (json) {
    const { title, date, duration } = plan
    return JSON.stringify({ title, date, duration, blockedCount, chosen: describe(chosen), picks: picks.map(describe) }, null, 2)
  }
  const fit = slot => slot.conflicts
    ? `${slot.conflicts} of ${plan.people.length} outside working hours · ${slot.lost} min total`
    : 'Within all working hours'
  const suggestions = picks.map(slot => `  ${slot.at}  ${fit(slot)}${slot === chosen ? '  ← selected' : ''}`)
  const excluded = blockedCount ? [exclusions(blockedCount) + '.'] : []
  return [summary(plan, chosen), '', fit(chosen), ...excluded, '', 'Suggested starts (UTC)', ...suggestions].join('\n')
}

function repairFailure(info,home) {
  if (!info) return 'Repair requires an "at" time, repeat.starts or repeat.home for the confirmed meetings.'
  const failures = info.issues.filter(issue => !issue.after)
  const detail = failures.map(({date,before,shorter,suggestion})=>{
    const day = home ? isoDay(before.rows[home.index].from.midnight) + ' in ' + home.label : date
    if (!shorter) return day + ' (even 15 min cannot fit)'
    const utcDate = home ? isoDay(suggestion.start) + ' ' : ''
    return `${day} (${shorter} min fits at ${utcDate}${suggestion.at} UTC)`
  })
  const advice = info.shorter ? ' Use --strategy repair --allow-shorter to accept shorter meetings on those dates only.' : ''
  return 'No repair fits all shifts and busy blocks on ' + detail.join(', ') + '.' + advice
}

function repairDetails({kept, moved, minutesMoved, shortened, issues}) {
  return {kept, moved, minutesMoved, shortened, issues: issues.map(({date, before, after, deltaMinutes}) => ({
    date, deltaMinutes, before: describe(before), after: describe(after),
    duration: (after.end-after.start)/MINUTE,
    affected: before.rows.filter(r => r.busy || r.outside).map(r => ({
      label: r.person.label, blocked: r.busy, outsideMinutes: r.outside
    }))
  }))}
}

function homeFailure({label,at,weeks}) {
  const issues = weeks.filter(w=>w.status !== 'ok').map(({date,status,slot,candidates})=>{
    const when = `${label} ${date} ${at}`
    if (status === 'range') return when + ' falls outside supported UTC dates.'
    if (status === 'gap') return when + ' does not exist after a clock change. Choose a different local time.'
    if (status === 'ambiguous') {
      const times = candidates.map(t=>new Date(t).toISOString()).join(' or ')
      return `${when} is ambiguous (${times}). Choose --fold earlier or --fold later.`
    }
    const blocked = slot.rows.filter(r=>r.busy).map(r=>r.person.label)
    return `${when} overlaps busy time for ${blocked.join(', ')}.`
  })
  return issues.join(' ')
}

function homeDetails({label,zone,at,fold,index,weeks}) {
  return {label,zone,at,fold,weeks:weeks.map(({date,status,slot,candidates,offsetChanges})=>({
    date,status,utcStart:new Date(slot.start).toISOString(),offsetMinutes:slot.rows[index].from.offset,
    candidates:candidates.map(t=>new Date(t).toISOString()),offsetChanges
  }))}
}

function unavailableStrategies(result) {
  const reasons = {}
  if (!result.fixed) reasons.fixed = 'No single UTC start avoids busy blocks in every week.'
  if (result.pinnedBlockedDates.length) {
    reasons.pinned = 'The pinned UTC start overlaps busy blocks on ' + result.pinnedBlockedDates.join(', ') + '.'
  }
  if (!result.repair && result.repairInfo) reasons.repair = repairFailure(result.repairInfo,result.homeInfo)
  if (!result.home && result.homeInfo) reasons.home = homeFailure(result.homeInfo)
  return reasons
}

function seriesReport(result, strategy, json) {
  const { plan, weeks, truncated, blockedCount } = result
  const unavailable = unavailableStrategies(result)
  const { title, date, duration } = plan
  const available = STRATEGIES.filter(name => result[name])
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
  const repair = strategy === 'repair' ? repairDetails(result.repairInfo) : undefined
  const home = result.homeInfo ? homeDetails(result.homeInfo) : undefined
  if (json) {
    return JSON.stringify({ title, date, duration, weeks, strategy, truncated, blockedCount, unavailable, comparison, home, repair, chosen: slots.map(describe) }, null, 2)
  }

  const lines = [
    `${title} · ${weeks} weekly meetings · ${duration} min ${repair?.shortened ? 'requested' : 'each'}`, '',
    'Minutes outside working hours · Night counts 00:00–06:00 local',
    'Strategy   Most per person   Total   Night   Conflicts   UTC transitions'
  ]
  for (const name of available) {
    const { worstOutsideMinutes, outsideMinutes, nightMinutes, conflicts, changes } = comparison[name]
    const counts = [worstOutsideMinutes, outsideMinutes, nightMinutes, conflicts, changes]
      .map((n, i) => String(n).padStart([15, 8, 8, 12, 14][i]))
    lines.push(name.padEnd(11) + counts.join('') + (name === strategy ? '  ← selected' : ''))
  }
  if (blockedCount) lines.push(exclusions(blockedCount) + ' across the series.')
  for (const [name, reason] of Object.entries(unavailable)) lines.push(name + ' unavailable. ' + reason)
  if (truncated) lines.push('Rotation search limit reached. A better rotation may exist.')
  if (home) {
    lines.push('', `${repair ? 'Original home schedule' : 'Home schedule'} · ${home.at} in ${home.label} (${home.zone})`)
    for (const w of home.weeks) {
      const changes = w.offsetChanges.map(c=>`${c.label} ${offset(c.from)} → ${offset(c.to)}`)
      if (w.candidates.length > 1) changes.push(home.fold + ' occurrence')
      const extra = changes.length ? ' · ' + changes.join(', ') : ''
      lines.push(`  ${w.date} (${offset(w.offsetMinutes)}) → ${w.utcStart.slice(0,16).replace('T',' ')} UTC${extra}`)
    }
  }
  if (slots.some(s => s.rows.some(r => isoDay(r.from.midnight) !== isoDay(s.start) || r.from.midnight !== r.to.midnight))) {
    lines.push('Check local dates before sharing. Some dates differ from the UTC start date.')
  }
  if (repair) {
    lines.push('', changeSummary(plan, result.repairInfo),
      '', `${repair.minutesMoved} min total start displacement · ${repair.shortened} shortened`)
    for (const {date, affected} of repair.issues) {
      for (const {label, blocked, outsideMinutes} of affected) {
        const reasons = [blocked && 'busy', outsideMinutes && `${outsideMinutes} min outside hours`].filter(Boolean)
        lines.push(`  ${date} · ${label} · ${reasons.join(' · ')} at the original time`)
      }
    }
    const kept = slots.filter((slot,k) => slot === result.repairInfo.original[k])
    if (kept.length) lines.push('', 'Unchanged starts (UTC)', ...kept.map(s => '  ' + isoDay(s.start) + ' ' + s.at))
    return lines.join('\n')
  }
  lines.push('', `Cumulative minutes outside · ${strategy}`)
  plan.people.forEach((person, i) => lines.push(`  ${person.label} · ${result[strategy].totals[i]} min`))
  for (const slot of slots) {
    lines.push('', `${isoDay(slot.start)} ${slot.at} UTC`, ...labels(slot).map(line => '  ' + line))
  }
  return lines.join('\n')
}

function schedule(input, { weeks, strategy, json, busy, ics, home, 'local-at':localAt, fold,
  'allow-shorter':allowShorter, 'changes-only':changesOnly }) {
  const defaults = repetition(input)
  const homeFlags = home || localAt || fold
  const name = strategy?.[0] ?? (home ? 'home' : defaults?.strategy) ?? (input?.at !== undefined ? 'pinned' : 'rotating')
  if (homeFlags && !['home','repair'].includes(name)) throw Error('Use home settings with --strategy home or repair.')
  if ([home,localAt,fold].some(flag=>flag && flag.length !== 1))
    throw Error('Use each of --home, --local-at and --fold at most once.')
  if ((allowShorter || changesOnly) && name !== 'repair')
    throw Error('Use --allow-shorter or --changes-only with --strategy repair.')
  if (changesOnly && json) throw Error('Use --changes-only for an announcement or --json for the full report.')
  if (!weeks && !defaults) {
    if (strategy || homeFlags) throw Error('Use --strategy or --home with --weeks or a repeating plan.')
    const meeting = build(addCalendars(input, busy))
    if (!meeting.picks.length) throw Error('Busy blocks leave no available start on ' + meeting.plan.date + ' UTC.')
    if (!meeting.chosen) throw Error('The selected UTC start overlaps a busy block. Remove "at" to choose automatically.')
    return { plan: meeting.plan, selection: meeting.chosen, text: report(meeting, json) }
  }

  const count = weeks ? Number(weeks[0]) : defaults.weeks
  if (weeks && (weeks.length !== 1 || !/^\d+$/.test(weeks[0]) || count < 2 || count > MAX_WEEKS)) {
    throw Error(`Use --weeks once with an integer from 2 to ${MAX_WEEKS}.`)
  }
  if (strategy && (strategy.length !== 1 || !STRATEGIES.includes(strategy[0]))) {
    throw Error('Use --strategy once with rotating, daytime, fixed, naive, pinned, home or repair.')
  }

  const repeat = {...defaults, weeks:count, strategy:name}
  if (!['home','repair'].includes(name)) delete repeat.home
  if (homeFlags) {
    repeat.home = {
      label:home?.[0] ?? defaults?.home?.label,
      at:localAt?.[0] ?? defaults?.home?.at,
      fold:fold?.[0] ?? defaults?.home?.fold ?? 'reject'
    }
  }
  if (name === 'home' && (!repeat.home?.label || !repeat.home.at))
    throw Error('Choose a home location with --home LABEL and a local start with --local-at HH:MM.')
  if (allowShorter) repeat.allowShorter = true
  if (name !== 'repair' && count !== defaults?.weeks) delete repeat.starts
  const result = series({...addCalendars(input, busy, count, repeat), repeat}, count)
  if (result.homeInfo && (!result.repairInfo || (name === 'home' && !result.home))) {
    const advice = result.repair ? ' Try --strategy repair.' : ''
    throw Error(homeFailure(result.homeInfo) + advice)
  }
  if (name === 'repair' && !result.repair) throw Error(repairFailure(result.repairInfo,result.homeInfo))
  if (!result.homeInfo && name !== 'repair' && result.blockedDates.length)
    throw Error('Busy blocks leave no available UTC start on ' + result.blockedDates.join(', ') + '.')
  if (!result[name]) throw Error(unavailableStrategies(result)[name] ?? 'Pinned meetings require an "at" time in the plan.')
  if (changesOnly) {
    const selection = result.repairInfo.issues.map(issue => issue.after)
    if (!selection.length && ics) throw Error('No meetings changed. There are no new events to export.')
    return {plan:result.plan, selection, text:changeSummary(result.plan,result.repairInfo)}
  }
  return { plan: result.plan, selection: result[name].slots, text: seriesReport(result, name, json) }
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      json: { type: 'boolean' },
      'allow-shorter': { type: 'boolean' },
      'changes-only': { type: 'boolean' },
      busy: { type: 'string', multiple: true },
      weeks: { type: 'string', multiple: true },
      strategy: { type: 'string', multiple: true },
      home: { type: 'string', multiple: true },
      'local-at': { type: 'string', multiple: true },
      fold: { type: 'string', multiple: true },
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
