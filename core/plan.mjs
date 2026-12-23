import { utcDay, local, time, parseTime, DAY, MINUTE, STEP } from './clock.mjs'

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180]
export const MAX_PEOPLE = 12
export const FIRST = '2000-01-01'
export const LAST = '2099-12-31'
export function check(input) {
  if (!input || typeof input !== 'object') throw Error('Expected a plan.')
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
    return {label:p.label.trim(), zone:p.zone, start:p.start, end:p.end, days:[...new Set(p.days)].sort()}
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

export function build(input) {
  const plan = check(input)
  const base = utcDay(plan.date)
  const size = plan.duration/STEP
  // Include the next UTC day for meetings beginning late in this one.
  const clocks = plan.people.map(p => Array.from({length: DAY/STEP + size}, (_,i) => {
    const here = local(base + i*STEP*MINUTE, p.zone)
    return { ...here, cost:distance(here,p) }
  }))
  const slots = Array.from({length: DAY/STEP}, (_,i) => {
    let discomfort = 0
    const start = base + i*STEP*MINUTE
    const rows = plan.people.map((p,k) => {
      let outside = 0
      for (const tick of clocks[k].slice(i,i+size)) {
        if (tick.cost === null) outside += STEP
        else discomfort += tick.cost
      }
      return {person:p, outside, from:clocks[k][i], to:clocks[k][i+size]}
    })
    const conflicts = rows.filter(x=>x.outside>0).length
    const lost = rows.reduce((total,r)=>total+r.outside,0)
    return {i,start,end:start+plan.duration*MINUTE,at:time(i*STEP),rows,conflicts,lost,discomfort}
  })
  const ranked = slots.slice().sort((a,b) => a.conflicts-b.conflicts || a.lost-b.lost ||
    a.discomfort-b.discomfort || a.i-b.i)
  const picks = []
  for (const slot of ranked) {
    if (picks.length && slot.conflicts > picks[0].conflicts) break
    if (picks.every(x=>Math.abs(x.i-slot.i) >= Math.max(2,size))) picks.push(slot)
    if (picks.length===3) break
  }
  const chosen = plan.at === undefined ? picks[0] : slots[parseTime(plan.at)/STEP]
  return {plan,base,clocks,slots,picks,chosen}
}
