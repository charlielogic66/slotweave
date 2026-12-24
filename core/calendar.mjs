import { DAY, MINUTE, local, utcDay } from './clock.mjs'
import { MAX_BUSY, normalizeBusy } from './plan.mjs'

export const MAX_CALENDAR_BYTES = 2 * 1024 * 1024
const calendarDay = DAY * MINUTE
const calendarWeek = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

// Represent a civil date/time as if it were UTC while doing date arithmetic.
// Only resolve it to an instant after selecting the date of each occurrence.
function calendarWall(value) {
  const match = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value)
  if (!match || match[1] < '1970-01-01' || match[1] > '2200-12-31')
    throw Error('Use a valid calendar date and time from 1970 through 2200.')
  const [, date, hour, minute, second = 0] = match
  return utcDay(date) + (+hour * 60 + +minute) * MINUTE + second * 1000
}

function calendarOffset(t, zone) {
  if (zone === 'UTC') return 0
  if (typeof zone !== 'string' || zone.length > 100 || !/^[a-z][a-z0-9_+./-]*$/i.test(zone))
    throw Error('Choose a valid time zone for the calendar.')
  try { return local(t, zone).offset * MINUTE }
  catch { throw Error('Unknown calendar time zone. Use an IANA zone or export times in UTC.') }
}

function resolveCalendarWall(wall, zone) {
  if (zone === 'UTC') return wall
  // Sample both sides of a possible clock change and round-trip each offset.
  // A repeated wall time has two solutions. A skipped one has none.
  const offsets = new Set([calendarOffset(wall - calendarDay, zone), calendarOffset(wall + calendarDay, zone)])
  const matches = [...offsets].map(offset => wall - offset).filter(t => t + calendarOffset(t, zone) === wall)
  if (matches.length > 1) throw Error('Ambiguous local time during a clock change. Use UTC.')
  if (!matches.length) throw Error('Local time does not exist during a clock change. Use UTC.')
  return matches[0]
}

export function calendarInstant(value, timeZone) {
  if (typeof value !== 'string') throw Error('Enter a local date and time.')
  return new Date(resolveCalendarWall(calendarWall(value), timeZone)).toISOString()
}

const calendarFields = new Set(['DTSTART', 'DTEND', 'DURATION', 'RRULE', 'EXDATE', 'FREEBUSY',
  'TRANSP', 'STATUS', 'RDATE', 'RECURRENCE-ID', 'EXRULE'])

function calendarProperty(line) {
  const separator = line.indexOf(':')
  if (separator !== line.lastIndexOf(':') || separator === line.length - 1)
    throw Error('Invalid calendar property value.')
  const head = line.slice(0, separator)
  const value = line.slice(separator + 1)
  const [name, ...raw] = head.split(';')
  const params = Object.create(null)
  for (const item of raw) {
    const pair = /^([A-Z-]+)=(?:"([^"]+)"|([^"\s]+))$/i.exec(item)
    if (!pair || pair[1].toUpperCase() in params) throw Error('Invalid or duplicate calendar parameter.')
    params[pair[1].toUpperCase()] = pair[2] ?? pair[3]
  }
  const key = name.toUpperCase()
  for (const param of Object.keys(params)) {
    if (param === 'TZID' && ['DTSTART', 'DTEND', 'EXDATE'].includes(key)) continue
    if (param === 'FBTYPE' && key === 'FREEBUSY') continue
    if (param === 'VALUE') continue
    throw Error('Unsupported parameter on a calendar time or status.')
  }
  const type = params.VALUE?.toUpperCase()
  const expected = {DURATION:'DURATION', RRULE:'RECUR', TRANSP:'TEXT', STATUS:'TEXT'}
  if (type && expected[key] && type !== expected[key]) throw Error('Invalid calendar value type.')
  return {value: value.toUpperCase(), zone: params.TZID, type,
    fb: params.FBTYPE?.toUpperCase()}
}

// Keep only scheduling properties. In particular, a VALARM duration belongs to
// the alarm, and arbitrary content in descriptions never becomes an event.
function* calendarComponents(text, warnings) {
  const nesting = {VCALENDAR:['VEVENT', 'VFREEBUSY', 'VTIMEZONE', 'VJOURNAL', 'VTODO'],
    VEVENT:['VALARM'], VTODO:['VALARM'], VTIMEZONE:['STANDARD', 'DAYLIGHT']}
  const stack = []
  let fields, closed = false, found = false, reply = false, hasEvents = false
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line) continue
    const name = /^([\w-]+)(?=[:;])/.exec(line)?.[1].toUpperCase()
    if (!name || closed || !line.includes(':')) throw Error('Malformed iCalendar file.')
    const current = stack.at(-1)
    if (name === 'BEGIN' || name === 'END') {
      const component = line.slice(name.length + 1).toUpperCase()
      if (line[name.length] !== ':') throw Error('Invalid calendar component.')
      if (name === 'BEGIN') {
        if (current ? !nesting[current]?.includes(component) : component !== 'VCALENDAR')
          throw Error('Unsupported or misplaced calendar component.')
        if (component === 'VEVENT' || component === 'VFREEBUSY') fields = Object.create(null)
        if (component === 'VEVENT') hasEvents = true
        if (component === 'VTIMEZONE') warnings.add('Using device time zone rules for TZID. Embedded rules were ignored.')
        if (component === 'VTODO' || component === 'VJOURNAL') warnings.add('Tasks and journals were ignored.')
        stack.push(component)
      } else {
        if (stack.pop() !== component) throw Error('Mismatched calendar components.')
        if (component === 'VEVENT' || component === 'VFREEBUSY') {
          found = true
          yield {component, fields}
        }
        if (component === 'VCALENDAR') closed = true
      }
      continue
    }
    if (!current) throw Error('Expected a VCALENDAR file.')
    if (current === 'VCALENDAR') {
      if (name === 'VERSION' && !/^VERSION:2\.0$/i.test(line)) throw Error('Use an iCalendar 2.0 file.')
      if (name === 'CALSCALE' && !/^CALSCALE:GREGORIAN$/i.test(line)) throw Error('Use a Gregorian calendar.')
      if (name === 'METHOD' && !/^METHOD:(PUBLISH|REPLY)$/i.test(line))
        throw Error('Export calendar data instead of a scheduling request.')
      if (/^METHOD:REPLY$/i.test(line)) reply = true
      if (calendarFields.has(name)) throw Error('Misplaced calendar property.')
    }
    if (!['VEVENT', 'VFREEBUSY'].includes(current) || !calendarFields.has(name)) continue
    if (['RECURRENCE-ID', 'EXRULE', 'RDATE'].includes(name))
      throw Error('Unsupported recurrence exception. Export separate events or free/busy periods.')
    if (current === 'VFREEBUSY' ? !['FREEBUSY', 'DTSTART', 'DTEND'].includes(name) : name === 'FREEBUSY')
      throw Error('Misplaced event or free/busy property.')
    const property = calendarProperty(line)
    if (name === 'EXDATE' || name === 'FREEBUSY') (fields[name] ??= []).push(property)
    else if (fields[name]) throw Error('Duplicate calendar property.')
    else fields[name] = property
  }
  if (reply && hasEvents) throw Error('Export calendar data instead of an invitation reply.')
  if (!closed || !found) throw Error('Expected a complete VCALENDAR with events or free/busy periods.')
}

function calendarDate({value, zone, type = 'DATE-TIME'}, context) {
  if (++context.dates > 30000) throw Error('Too many calendar dates. Export a smaller calendar.')
  const dateOnly = type === 'DATE'
  const match = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(value)
  if (!match || (type !== 'DATE-TIME' && !dateOnly) || dateOnly === !!match[4] || (zone && (dateOnly || match[7])))
    throw Error('Invalid calendar date, time or TZID.')
  const [, y, m, d, hh = '00', mm = '00', ss = '00', z] = match
  const wall = calendarWall(`${y}-${m}-${d}T${hh}:${mm}:${ss}`)
  const floating = !z && !zone && !dateOnly
  if (zone && !zone.includes('/') && !/^(UTC|GMT)$/i.test(zone))
    throw Error('Use an IANA region or UTC instead of a time zone abbreviation.')
  if (floating) context.warnings.add('Times without a time zone use the selected location’s time zone.')
  const tz = z ? 'UTC' : zone ?? context.timeZone
  return {wall, dateOnly, floating, zone:tz, ms:resolveCalendarWall(wall, tz)}
}

// Nominal days advance the local date. Hours, minutes and seconds are elapsed.
function calendarDuration(value, dateOnly = false) {
  const match = /^\+?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/.exec(value)
  if (!match || value.endsWith('T') || (dateOnly && value.includes('T')) || (match[3] && match[5] && !match[4]))
    throw Error('Invalid calendar duration.')
  const [, weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = match
  const duration = {days: weeks * 7 + +days, ms: (hours * 3600 + minutes * 60 + +seconds) * 1000}
  const total = duration.days * calendarDay + duration.ms
  if (!(total > 0 && total <= 36600 * calendarDay)) throw Error('Invalid or excessive calendar duration.')
  return duration
}

function calendarRule(property, first, context) {
  const rule = Object.create(null)
  for (const field of property.value.split(';')) {
    const part = /^(FREQ|INTERVAL|COUNT|UNTIL|BYDAY|WKST)=([A-Z0-9,]+)$/.exec(field)
    if (!part || part[1] in rule) throw Error('Unsupported or duplicate recurrence rule part.')
    rule[part[1]] = part[2]
  }
  if (!['DAILY', 'WEEKLY'].includes(rule.FREQ)) throw Error('Only daily or weekly recurrence rules are supported.')
  if (rule.COUNT && rule.UNTIL) throw Error('Use either COUNT or UNTIL on each recurrence.')
  for (const number of [rule.COUNT, rule.INTERVAL]) {
    if (number && (!/^\d+$/.test(number) || +number < 1 || +number > 2147483647))
      throw Error('Invalid recurrence count or interval.')
  }
  const until = rule.UNTIL && calendarDate({value:rule.UNTIL, type:first.dateOnly ? 'DATE' : 'DATE-TIME'}, context)
  if (until && (until.floating !== first.floating || until.ms < first.ms)) throw Error('Invalid recurrence UNTIL.')
  const weekday = new Date(first.wall).getUTCDay()
  if (rule.BYDAY?.length > 20) throw Error('BYDAY must contain at most seven weekday codes.')
  const days = rule.BYDAY ? rule.BYDAY.split(',').map(day => calendarWeek.indexOf(day)) : undefined
  const weekStart = calendarWeek.indexOf(rule.WKST ?? 'MO')
  if (weekStart < 0 || (days && (days.includes(-1) || !days.includes(weekday) || new Set(days).size < days.length)))
    throw Error('Invalid recurrence weekdays or DTSTART does not match BYDAY.')
  const weekly = rule.FREQ === 'WEEKLY'
  const interval = Number(rule.INTERVAL ?? 1)
  const weekOffset = (weekday - weekStart + 7) % 7
  return {
    count: Number(rule.COUNT ?? Infinity), until: until?.ms ?? Infinity,
    matches(day) {
      const period = weekly ? Math.floor((day + weekOffset) / 7) : day
      if (period % interval) return false
      return days ? days.includes((weekday + day) % 7) : !weekly || day % 7 === 0
    }
  }
}

function addCalendarEvent(fields, context) {
  const {DTSTART, DTEND, DURATION, STATUS, TRANSP, EXDATE, RRULE} = fields
  if (STATUS && !['TENTATIVE', 'CONFIRMED', 'CANCELLED'].includes(STATUS.value)) throw Error('Invalid event status.')
  if (TRANSP && !['TRANSPARENT', 'OPAQUE'].includes(TRANSP.value)) throw Error('Invalid event transparency.')
  if (STATUS?.value === 'CANCELLED' || TRANSP?.value === 'TRANSPARENT') return
  if (!DTSTART || (DTEND && DURATION)) throw Error('Events need DTSTART and at most one of DTEND or DURATION.')
  const first = calendarDate(DTSTART, context)
  const rule = RRULE && calendarRule(RRULE, first, context)
  let duration
  if (DTEND) {
    const end = calendarDate(DTEND, context)
    if (end.dateOnly !== first.dateOnly || end.floating !== first.floating || end.ms <= first.ms)
      throw Error('DTEND must match the start type and be later than DTSTART.')
    duration = first.dateOnly ? {days:(end.wall - first.wall) / calendarDay, ms:0} : {days:0, ms:end.ms - first.ms}
  } else if (DURATION) duration = calendarDuration(DURATION.value, first.dateOnly)
  else if (first.dateOnly) duration = {days:1, ms:0}
  else {
    context.warnings.add('Timed events with no end or duration block zero minutes and were skipped.')
    return
  }

  const excluded = new Set()
  for (const property of EXDATE ?? []) {
    for (const value of property.value.split(',')) {
      const date = calendarDate({...property, value}, context)
      if (date.dateOnly !== first.dateOnly || date.floating !== first.floating)
        throw Error('EXDATE must match the DTSTART type.')
      excluded.add(date.ms)
    }
  }

  if (first.ms >= context.endMs) return
  // Avoid resolving local times beyond the window (a skipped hour tomorrow
  // should not prevent today's import). At a fold use the wider wall bounds.
  let begin = 0, limit = first.wall
  if (rule) {
    const last = Math.min(context.endMs - 1, rule.until)
    limit = last + Math.max(calendarOffset(last, first.zone), calendarOffset(last - calendarDay, first.zone))
    if (rule.count === Infinity) {
      // Work backward from the first possible overlap, undoing elapsed time
      // before nominal days. COUNT rules need the history from DTSTART.
      const edge = context.startMs - duration.ms
      const cutoff = edge + Math.min(calendarOffset(edge, first.zone), calendarOffset(edge + calendarDay, first.zone))
      begin = Math.max(0, Math.floor((cutoff - first.wall) / calendarDay) - duration.days + 1)
    }
  }
  let count = 0
  for (let day = begin; first.wall + day * calendarDay <= limit; day++) {
    if (++context.steps > 500000) throw Error('Too many recurrence dates. Export a smaller calendar.')
    if (rule && !rule.matches(day)) continue
    const wall = first.wall + day * calendarDay
    if (++context.occurrences > 30000) throw Error('Too many occurrences. Export a smaller calendar.')
    const start = day ? resolveCalendarWall(wall, first.zone) : first.ms
    if (start >= context.endMs || (rule && start > rule.until)) break
    if (!excluded.has(start)) {
      const base = duration.days ? resolveCalendarWall(wall + duration.days * calendarDay, first.zone) : start
      context.add(start, base + duration.ms)
    }
    // COUNT includes DTSTART and dates later removed by EXDATE.
    if (!rule || ++count === rule.count) break
  }
}

function addFreeBusy(fields, context) {
  const {DTSTART, DTEND, FREEBUSY} = fields
  function instant(property) {
    if (!property.value.endsWith('Z')) throw Error('VFREEBUSY requires UTC timestamps.')
    return calendarDate(property, context).ms
  }
  if (!FREEBUSY) throw Error('Export a VFREEBUSY with explicit FREEBUSY periods.')
  if (DTSTART || DTEND) {
    if (!DTSTART || !DTEND || instant(DTSTART) > context.startMs || instant(DTEND) < context.endMs)
      throw Error('Free/busy coverage must span the entire search window, including meetings ending after midnight.')
  }
  for (const {fb = 'BUSY', type = 'PERIOD', value} of FREEBUSY) {
    if (type !== 'PERIOD' || !['BUSY', 'FREE', 'BUSY-TENTATIVE', 'BUSY-UNAVAILABLE'].includes(fb))
      throw Error('Unsupported free/busy period type.')
    for (const period of value.split(',')) {
      const parts = period.split('/')
      if (parts.length !== 2) throw Error('Invalid FREEBUSY period.')
      const start = instant({value:parts[0]})
      const duration = /^\+?P/.test(parts[1]) && calendarDuration(parts[1])
      const end = duration ? start + duration.days * calendarDay + duration.ms : instant({value:parts[1]})
      if (end <= start) throw Error('FREEBUSY must end after it starts.')
      if (fb !== 'FREE') context.add(start, end)
    }
  }
}

// Parse a complete snapshot before returning anything. Neither the result nor
// the error messages contain the calendar's names, descriptions or identifiers.
export function parseCalendar(text, {startMs, endMs, timeZone} = {}) {
  if (typeof text !== 'string' || text.length > MAX_CALENDAR_BYTES || /[\0\uFFFD]/.test(text) ||
      new TextEncoder().encode(text).length > MAX_CALENDAR_BYTES)
    throw Error('Choose a UTF-8 calendar file up to 2 MiB.')
  if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs ||
      startMs < 0 || endMs > Date.UTC(2201, 0, 1) || endMs - startMs > 366 * calendarDay)
    throw Error('Choose a valid calendar import window up to 366 days.')
  calendarOffset(startMs, timeZone)
  const blocks = []
  const warnings = new Set()
  const context = {
    startMs, endMs, timeZone, warnings, dates:0, occurrences:0, steps:0,
    add(start, end) {
      if (end <= start) throw Error('Calendar periods must have positive duration.')
      if (start >= endMs || end <= startMs) return
      if (blocks.length >= MAX_BUSY) throw Error('Too many busy periods. Export a smaller calendar.')
      blocks.push({start:new Date(Math.max(start, startMs)).toISOString(),
        end:new Date(Math.min(end, endMs)).toISOString()})
    }
  }
  for (const {component, fields} of calendarComponents(text, warnings)) {
    if (component === 'VEVENT') addCalendarEvent(fields, context)
    else addFreeBusy(fields, context)
  }
  return {busy:normalizeBusy(blocks), warnings:[...warnings]}
}
