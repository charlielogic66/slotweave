import { offset, isoDay, time, MINUTE } from './clock.mjs'

function stamp(ms) { return new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'') }
function localRange({from,to}) {
  const arrival = from.midnight === to.midnight ? '' : isoDay(to.midnight) + ' '
  const change = from.offset === to.offset ? '' : ' → ' + offset(to.offset)
  return isoDay(from.midnight) + ' ' + time(from.wall) + ' – ' + arrival + time(to.wall) +
    ' (' + offset(from.offset) + change + ')'
}

export function labels(slot) {
  if (!slot || slot.blocked) throw Error('Choose an available start outside all busy blocks.')
  return slot.rows.map(r => r.person.label + ' · ' + localRange(r) +
    (r.outside ? ' · ' + r.outside + ' min outside hours' : ''))
}
export function summary(plan, slot) {
  const localLabels = labels(slot)
  return [plan.title + ' · ' + plan.duration + ' min',
    plan.date + ' ' + slot.at + ' UTC', '', ...localLabels].join('\n')
}

// Only the public time changes belong in an announcement. Private reasons
// and unrelated meetings stay in the organizer's planner.
export function changeSummary(plan,repairInfo) {
  if (!repairInfo || repairInfo.failedDates.length) throw Error('Choose a complete repair before sharing changes.')
  const {kept,moved,issues} = repairInfo
  const lines = [plan.title + ' · ' + moved + ' changed · ' + kept + ' unchanged']
  const utc = slot => slot.at + ' UTC (' + (slot.end-slot.start)/MINUTE + ' min)'
  for (const {date,before,after} of issues) {
    if (!after || after.blocked || after.conflicts) throw Error('Choose an available time within every shift.')
    const nextDate = isoDay(after.start) === date ? '' : isoDay(after.start) + ' · '
    lines.push('',date + ' · ' + utc(before) + ' → ' + nextDate + utc(after))
    after.rows.forEach((r,k)=>{
      lines.push(r.person.label + ' · ' + localRange(before.rows[k]) + ' → ' + localRange(r))
    })
  }
  return lines.join('\n')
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
