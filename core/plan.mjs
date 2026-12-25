import { utcDay, local, time, parseTime, DAY, MINUTE, STEP } from './clock.mjs'

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180]
export const MAX_PEOPLE = 12
export const MAX_BUSY = 10000
export const MAX_PLAN_BYTES = 16 * 1024 * 1024
export const FIRST = '2000-01-01'
export const LAST = '2099-12-31'

// Require a known instant even when local clocks repeat. Check the date
// separately because Date.parse can carry 31 April into the following month.
function busyInstant(value, field) {
  const syntax = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/
  const match = typeof value === 'string' && syntax.exec(value)
  if (!match) throw Error(field + ' needs a date and time with Z or an offset, e.g. 2026-06-03T13:00Z.')
  try { utcDay(match[1]) } catch { throw Error(field + ' has an invalid date.') }
  const date = new Date(value)
  const year = date.getUTCFullYear()
  if (!Number.isFinite(year) || year < 1 || year > 9999 || value.startsWith('0000'))
    throw Error(field + ' must have a year from 0001 through 9999.')
  return date.toISOString()
}

function busyInterval(block, name) {
  const start = busyInstant(block?.start, name + ' start')
  const end = busyInstant(block?.end, name + ' end')
  if (end <= start) throw Error(name + ' must end after it starts.')
  return {start,end}
}

// Canonical UTC strings sort chronologically. Keep just the union of the
// intervals, discarding any other data supplied alongside the endpoints.
export function normalizeBusy(busy = []) {
  if (!Array.isArray(busy) || busy.length > MAX_BUSY)
    throw Error('Use an array of up to ' + MAX_BUSY + ' busy blocks per location.')
  const sorted = Array.from(busy, (block,i) => busyInterval(block,'Busy block ' + (i+1)))
  sorted.sort((a,b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0)
  const merged = []
  for (const block of sorted) {
    const last = merged.at(-1)
    if (!last || block.start > last.end) merged.push(block)
    else if (block.end > last.end) last.end = block.end
  }
  return merged
}

// For a checked plan, include every possible start and the full duration of
// the last meeting, even when a 23:45 UTC start runs into the next day.
export function busyRange(plan, weeks = 1, repeat = plan.repeat) {
  // A home date and its nearest in-shift alternatives can fall on the
  // previous or following UTC day. Include the complete search window.
  const margin = repeat?.home ? DAY*MINUTE : 0
  const startMs = Math.max(utcDay(FIRST),utcDay(plan.date)-margin)
  const last = Math.min(utcDay(LAST),utcDay(plan.date)+(weeks-1)*7*DAY*MINUTE+margin)
  const endMs = last + (DAY - STEP + plan.duration)*MINUTE
  return {startMs,endMs}
}

export function check(input) {
  if (!input || typeof input !== 'object') throw Error('Expected a plan.')
  if (input.busy !== undefined || input.calendarRange !== undefined)
    throw Error('Add busy blocks and calendar ranges to individual locations in people.')
  const {title, date, duration, people, at} = input
  utcDay(date)
  if (date < FIRST || date > LAST) throw Error('Pick a year from 2000 through 2099.')
  const valid = v => typeof v === 'string' && v.trim() && !/[\u0000-\u001f\u007f]/.test(v)
  if (!valid(title) || title.length > 100) throw Error('Enter a meeting name of 1–100 characters.')
  if (!DURATIONS.includes(duration)) throw Error('Choose a supported duration.')
  if (at !== undefined) parseTime(at)
  if (!Array.isArray(people) || !people.length || people.length > MAX_PEOPLE) throw Error('Add 1–12 locations.')
  const seen = new Set()
  const rows = people.map(p => {
    if (!p || !valid(p.label) || p.label.length > 35) throw Error('Each label must be 1–35 characters.')
    const key = p.label.trim().toLowerCase()
    if (seen.has(key)) throw Error('Labels must be unique.')
    seen.add(key)
    if (!valid(p.zone) || p.zone.length > 100 || !/^[a-z]/i.test(p.zone)) throw Error('Choose a time zone.')
    try { local(utcDay(date), p.zone) } catch { throw Error('Time zone unavailable on this device: ' + p.zone) }
    if (parseTime(p.start) === parseTime(p.end)) throw Error('Work start and end must differ.')
    if (!Array.isArray(p.days) || !p.days.length || !p.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6))
      throw Error('Pick at least one working day.')
    const row = {label:p.label.trim(), zone:p.zone, start:p.start, end:p.end, days:[...new Set(p.days)].sort()}
    if (p.busy !== undefined) row.busy = normalizeBusy(p.busy)
    if (p.calendarRange !== undefined) row.calendarRange = busyInterval(p.calendarRange,'Calendar range')
    return row
  })
  return {title:title.trim(), date, duration, people:rows, ...(at === undefined ? {} : {at})}
}

// Return the distance from the local shift midpoint, or null outside hours.
// For a night shift, the weekday belongs to the evening the shift began.
export function distance({wall, weekday}, p) {
  const start = parseTime(p.start)
  const end = parseTime(p.end)
  const night = end < start
  const shiftDay = night && wall < end ? (weekday + 6) % 7 : weekday
  const span = (end - start + DAY) % DAY
  const elapsed = (wall - start + DAY) % DAY
  if (!p.days.includes(shiftDay) || elapsed >= span) return null
  return Math.abs(elapsed + STEP/2 - span/2)
}

// Mark each quarter-hour cell with any overlap. Rounding outward is exact
// here because meetings always start and end on quarter hours.
function busyCells(blocks, base, length) {
  const cells = Array(length).fill(false)
  if (!blocks?.length) return cells
  const step = STEP*MINUTE
  const first = new Date(base).toISOString()
  const last = new Date(base + length*step).toISOString()
  for (const {start,end} of blocks) {
    if (end <= first) continue
    if (start >= last) break
    const from = Math.max(0, Math.floor((Date.parse(start)-base)/step))
    cells.fill(true, from, Math.ceil((Date.parse(end)-base)/step))
  }
  return cells
}

export function build(input) { return scoreDay(check(input)) }

// Validate and merge potentially large calendars only once for the series.
export function buildDates(input, dates) {
  const plan = check(input)
  return dates.map(date => {
    if (date < FIRST || date > LAST) throw Error('Pick a year from 2000 through 2099.')
    return scoreDay({...plan,date})
  })
}

function scoreDay(plan) {
  const base = utcDay(plan.date)
  const size = plan.duration/STEP
  // Include the next UTC day for meetings beginning late in this one.
  const clocks = plan.people.map(p => {
    const length = DAY/STEP + size
    const busy = busyCells(p.busy,base,length)
    return Array.from({length}, (_,i) => {
      const here = local(base + i*STEP*MINUTE, p.zone)
      return { ...here, cost:distance(here,p), busy:busy[i] }
    })
  })
  const slots = scoreStarts(plan,base,clocks)
  const ranked = slots.filter(s=>!s.blocked).sort((a,b) => a.conflicts-b.conflicts || a.lost-b.lost ||
    a.discomfort-b.discomfort || a.i-b.i)
  const picks = []
  for (const slot of ranked) {
    if (picks.length && slot.conflicts > picks[0].conflicts) break
    if (picks.every(x=>Math.abs(x.i-slot.i) >= Math.max(2,size))) picks.push(slot)
    if (picks.length===3) break
  }
  const selected = plan.at === undefined ? picks[0] : slots[parseTime(plan.at)/STEP]
  const chosen = selected && !selected.blocked ? selected : null
  return {plan,base,clocks,slots,picks,chosen,blockedCount:slots.length-ranked.length}
}

// A shorter meeting uses a subset of the already checked clock and busy
// cells. Avoid parsing calendars or doing time zone lookups again.
export function shorterStarts(board,duration) {
  if (!DURATIONS.includes(duration) || duration >= board.plan.duration)
    throw Error('Choose a supported shorter duration.')
  return scoreStarts({...board.plan,duration},board.base,board.clocks)
}

function scoreStarts(plan,base,clocks) {
  const size = plan.duration/STEP
  // Keep private intervals out of individual meeting results.
  const people = plan.people.map(({busy, calendarRange, ...person}) => person)
  return Array.from({length: DAY/STEP}, (_,i) => {
    let discomfort = 0
    const start = base + i*STEP*MINUTE
    const rows = people.map((p,k) => {
      let outside = 0, busy = false
      for (const tick of clocks[k].slice(i,i+size)) {
        if (tick.busy) busy = true
        if (tick.cost === null) outside += STEP
        else discomfort += tick.cost
      }
      return {person:p, outside, busy, from:clocks[k][i], to:clocks[k][i+size]}
    })
    const conflicts = rows.filter(x=>x.outside>0).length
    const lost = rows.reduce((total,r)=>total+r.outside,0)
    const blocked = rows.some(r=>r.busy)
    return {i,start,end:start+plan.duration*MINUTE,at:time(i*STEP),rows,blocked,conflicts,lost,discomfort}
  })
}
