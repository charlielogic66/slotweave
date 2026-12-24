import { offset, isoDay, time } from './clock.mjs'

function stamp(ms) { return new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'') }
export function labels(slot) {
  if (!slot || slot.blocked) throw Error('Choose an available start outside all busy blocks.')
  return slot.rows.map(({person,from,to,outside}) => {
    const day = isoDay(from.midnight)
    const arrival = from.midnight === to.midnight ? '' : isoDay(to.midnight) + ' '
    const change = from.offset === to.offset ? '' : ' → ' + offset(to.offset)
    return person.label + ' · ' + day + ' ' + time(from.wall) + ' – ' + arrival + time(to.wall) +
      ' (' + offset(from.offset) + change + ')' + (outside ? ' · ' + outside + ' min outside hours' : '')
  })
}
export function summary(plan, slot) {
  const localLabels = labels(slot)
  return [plan.title + ' · ' + plan.duration + ' min',
    plan.date + ' ' + slot.at + ' UTC', '', ...localLabels].join('\n')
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
// A finite series uses explicit UTC events. A single recurrence rule cannot
// represent a rotating start, or preserve each week's local-time description.
export function calendar(plan, selection, uid, now = Date.now()) {
  if (!/^[a-zA-Z0-9-]+$/.test(uid)) throw Error('Invalid calendar ID')
  const slots = Array.isArray(selection) ? selection : [selection]
  if (!slots.length) throw Error('Choose at least one event.')
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Slotweave//Meeting Planner//EN',
    ...slots.flatMap((slot,k)=>{
      const localLabels = labels(slot)
      return [
        'BEGIN:VEVENT','UID:'+uid+(slots.length>1 ? '-'+(k+1) : '')+'@slotweave.invalid',
        'DTSTAMP:'+stamp(now),'DTSTART:'+stamp(slot.start),'DTEND:'+stamp(slot.end),
        'SUMMARY:'+escapeText(plan.title),'DESCRIPTION:'+escapeText(localLabels.join('\n')),
        'END:VEVENT'
      ]
    }),
    'END:VCALENDAR',''].map(fold).join('\r\n')
}
