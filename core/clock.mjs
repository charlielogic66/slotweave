// Each board is a fixed UTC day. Look up the local wall clock for each instant,
// including the parts of the day on opposite sides of a daylight-saving change.
export const STEP = 15
export const MINUTE = 60_000
export const DAY = 1_440
export const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const formatters = new Map()
const weekdays = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short'
})

export function utcDay(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('Choose a valid date.')
  const t = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0,10) !== date) throw Error('Choose a valid date.')
  return t
}
export function isoDay(t) { return new Date(t).toISOString().slice(0, 10) }
export function readable(t) { return weekdays.format(t) }
export function parseTime(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error('Use HH:MM in 24-hour time.')
  const minutes = Number(value.slice(0,2))*60 + Number(value.slice(3))
  if (minutes % STEP) throw Error('Use 15-minute increments.')
  return minutes
}
export const pad = n => String(n).padStart(2,'0')
export function time(n, ampm = false) {
  const h = Math.floor(n / 60) % 24
  return (ampm ? (h % 12 || 12) : pad(h)) + ':' + pad(n%60) + (ampm ? (h < 12 ? ' AM' : ' PM') : '')
}
export function offset(n) {
  if (!n) return 'UTC'
  return 'UTC' + (n < 0 ? '−' : '+') + Math.floor(Math.abs(n)/60) +
    (n % 60 ? ':' + pad(Math.abs(n)%60) : '')
}
export function local(t, zone) {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    formatters.set(zone, f)
  }
  const values = {}
  for (const part of f.formatToParts(t)) if (part.type !== 'literal') values[part.type] = Number(part.value)
  const { year, month, day, hour, minute } = values
  const midnight = Date.UTC(year, month-1, day)
  const wall = hour*60 + minute
  return { wall, midnight, weekday: new Date(midnight).getUTCDay(), offset: midnight/MINUTE + wall - Math.floor(t/MINUTE) }
}
