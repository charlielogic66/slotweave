import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCalendar } from '../../core/calendar.mjs'

export const zone = 'Europe/Brussels'
const range = {
  startMs: Date.UTC(2025,1,1), endMs: Date.UTC(2025,1,3,3), timeZone: zone
}

export function verify(bytes, hash) {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash,
    'Source bytes have changed. Compare with sources.json before rerunning.')
  return bytes
}

export function loadSources(directory) {
  const manifest = JSON.parse(readFileSync(new URL('sources.json', import.meta.url)))
  const read = name => verify(readFileSync(join(directory, name)), manifest[name].sha256)
  const text = read('fosdem.ics').toString('utf8')
  const xml = read('fosdem.xml')
  return {text, xml}
}

export function xmlReference(xml) {
  return JSON.parse(execFileSync('python3', ['oracle.py'], {
    cwd:new URL('.', import.meta.url), input:xml, encoding:'utf8'
  }))
}

// This helper only groups intact VEVENTs from this specific archive by the
// literal room and event ID. Leave all date handling to the production importer.
export function indexEvents(text) {
  const header = text.slice(0, text.indexOf('BEGIN:VEVENT'))
  const events = new Map()
  for (const [raw] of text.matchAll(/^BEGIN:VEVENT\r?\n[\s\S]*?^END:VEVENT$/gm)) {
    const id = /^UID:(\d+)@fosdem-2025@fosdem.org$/m.exec(raw)?.[1]
    const room = /^LOCATION:(.+)$/m.exec(raw)?.[1]
    assert.ok(id && room && !events.has(id), 'Bad ID, duplicate ID or missing room')
    events.set(id, {raw,room})
  }
  assert.equal(events.size, [...text.matchAll(/^BEGIN:VEVENT$/gm)].length)
  return {events, wrap: parts => header + parts.join('\r\n') + '\r\nEND:VCALENDAR\r\n'}
}

// Count the depth between consecutive endpoints. This checks the union returned
// by a whole-calendar import separately from parsing the individual events.
export function union(periods) {
  const changes = new Map()
  for (const [start,end] of periods) {
    changes.set(start, (changes.get(start) ?? 0)+1)
    changes.set(end, (changes.get(end) ?? 0)-1)
  }
  const busy = []
  let depth = 0, start
  for (const [t,delta] of [...changes].sort(([a],[b])=>a-b)) {
    if (!depth) start = t
    depth += delta
    if (!depth) busy.push([start,t])
  }
  return busy
}

export function importRooms(text, reference) {
  const {events, wrap} = indexEvents(text)
  assert.equal(events.size, Object.keys(reference).length)
  const rooms = new Map()
  const load = data => {
    const {busy,warnings} = parseCalendar(data, range)
    assert.equal(warnings.length, 1, 'Expected a single floating-time warning')
    assert.match(warnings[0], /time zone/i)
    return busy
  }
  const times = busy => busy.map(b => [Date.parse(b.start), Date.parse(b.end)])
  // Check before combining. A missing event inside another busy block could
  // otherwise disappear from both the union comparison and all slot results.
  for (const [id,{raw,room}] of events) {
    const expected = reference[id]
    assert.equal(expected?.[0], room, 'Room or event ID mismatch')
    assert.deepEqual(times(load(wrap([raw]))), [expected.slice(1)], 'Event time mismatch at ID ' + id)
    if (!rooms.has(room)) rooms.set(room, [])
    rooms.get(room).push(raw)
  }
  const spans = Object.values(reference)
  assert.deepEqual(times(load(text)), union(spans.map(e=>e.slice(1))), 'Full calendar mismatch')
  const calendars = new Map()
  for (const [room,parts] of rooms) {
    const busy = load(wrap(parts))
    const periods = spans.filter(e=>e[0]===room).map(e=>e.slice(1))
    assert.deepEqual(times(busy), union(periods), 'Room import mismatch')
    calendars.set(room,busy)
  }
  return calendars
}
