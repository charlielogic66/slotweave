import { offset, isoDay, time } from './clock.mjs'

function stamp(ms) { return new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'') }
export function labels(slot) {
  return slot.rows.map(({person,from,to,outside}) => {
    const day = isoDay(from.midnight)
    const arrival = from.midnight === to.midnight ? '' : isoDay(to.midnight) + ' '
    const change = from.offset === to.offset ? '' : ' → ' + offset(to.offset)
    return person.label + ' · ' + day + ' ' + time(from.wall) + ' – ' + arrival + time(to.wall) +
      ' (' + offset(from.offset) + change + ')' + (outside ? ' · ' + outside + ' min outside hours' : '')
  })
}
export function summary(plan, slot) {
  return [plan.title + ' · ' + plan.duration + ' min',
    plan.date + ' ' + slot.at + ' UTC', '', ...labels(slot)].join('\n')
}
function escapeText(s) {
  return s.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,c=>'\\'+c)
}
// iCalendar continuation whitespace counts toward the 75-octet physical line limit.
function fold(line) {
  const enc = new TextEncoder()
  let result = '', n = 0
  for (const c of line) {
    const bytes = enc.encode(c).length
    if (n + bytes > 75) { result += '\r\n '; n=1 }
    result += c
    n += bytes
  }
  return result
}
export function calendar(plan, slot, uid, now = Date.now()) {
  if (!/^[a-zA-Z0-9-]+$/.test(uid)) throw Error('Invalid calendar ID')
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Slotweave//Meeting Planner//EN',
    'BEGIN:VEVENT','UID:'+uid+'@slotweave.invalid','DTSTAMP:'+stamp(now),
    'DTSTART:'+stamp(slot.start),'DTEND:'+stamp(slot.end),
    'SUMMARY:'+escapeText(plan.title),'DESCRIPTION:'+escapeText(labels(slot).join('\n')),
    'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n')
}
