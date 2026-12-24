import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { build } from '../../core/plan.mjs'
import { importRooms, indexEvents, union, verify, xmlReference, zone } from './inputs.mjs'
import { examine, groups } from './study.mjs'

// Tiny, invented fixtures in opposite orders. The second room's event starts
// five minutes before noon and lasts only five minutes.
const ics = ['BEGIN:VCALENDAR','VERSION:2.0',
  'BEGIN:VEVENT','UID:2@fosdem-2025@fosdem.org','LOCATION:B',
  'DTSTART:20250201T115500','DTEND:20250201T120000','END:VEVENT',
  'BEGIN:VEVENT','UID:1@fosdem-2025@fosdem.org','LOCATION:A',
  'DTSTART:20250201T113000','DTEND:20250201T114500','END:VEVENT',
  'END:VCALENDAR',''].join('\r\n')
const xml = `<schedule><day date="2025-02-01">
  <room name="A"><event id="1"><room>A</room>
    <date>2025-02-01T11:30:00+01:00</date><duration>00:15</duration>
  </event></room>
  <room name="B"><event id="2"><room>B</room>
    <date>2025-02-01T11:55:00+01:00</date><duration>00:05</duration>
  </event></room>
</day></schedule>`

test('reject changed bytes, duplicate IDs, wrong rooms and shifted events', ()=>{
  assert.throws(()=>verify(Buffer.from('changed'),'0'.repeat(64)), /bytes have changed/)
  assert.throws(()=>indexEvents(ics.replace('UID:2','UID:1')), /duplicate ID/)
  const {events} = xmlReference(xml)
  assert.throws(()=>importRooms(ics.replace('LOCATION:B','LOCATION:C'),events), /Room or event/)
  assert.throws(()=>importRooms(ics.replace('T115500','T115400'),events), /time mismatch/)
})

test('coverage includes touching, duplicate and contained intervals', ()=>{
  assert.deepEqual(union([[4,8],[4,8],[5,7],[8,9],[2,3]]), [[2,3],[4,9]])
})

test('check every pair once without self-pairs', ()=>{
  assert.deepEqual(groups(['A','B','C'],2), [['A','B'],['A','C'],['B','C']])
})

test('XML and floating times agree for short events and touching boundaries', ()=>{
  const {events,days} = xmlReference(xml)
  const date = '2025-02-01'
  const calendars = importRooms(ics, events)
  assert.equal(calendars.get('B')[0].start,'2025-02-01T10:55:00.000Z')
  const group = ['A','B']
  const people = group.map(label=>({
    label, zone, start:'09:00', end:'18:00', days:[0,6], busy:calendars.get(label)
  }))
  const board = build({date,title:'Test',duration:15,people})
  const reference = days[date][15]
  const {conflicts,feasible,collision} = examine(board,group,reference,43)
  assert.equal(conflicts,2)
  assert.equal(collision,true)
  assert.deepEqual(feasible.filter(i=>41<=i && i<=44), [41,44])
  board.slots[43].blocked = false
  assert.throws(()=>examine(board,group,reference,43), /Board conflict mismatch/)
})

test('saved counts account for every day, duration, group and start', ()=>{
  const data = JSON.parse(readFileSync(new URL('results.json',import.meta.url)))
  assert.equal(data.mode,'full')
  assert.equal(data.boards,8820)
  assert.equal(data.starts,846720)
  assert.equal(data.rows.length,28)
  for (const date of ['2025-02-01','2025-02-02']) {
    for (const duration of [15,30,45,60,90,120,180]) {
      const rows = data.rows.filter(r=>r.date===date && r.duration===duration)
      assert.deepEqual(rows.map(r=>[r.rooms,r.boards]), [[1,35],[2,595]])
      for (const r of rows) {
        assert.equal(r.fitsByStart.length, 1+(540-duration)/15)
        assert.equal(r.controlFits, r.boards*r.fitsByStart.length)
        assert.equal(r.calendarFits, r.fitsByStart.reduce((a,b)=>a+b,0))
        assert.equal(r.withFit, r.boards-r.controlCollisions+r.recovered)
        assert.ok(r.withInteriorFit<=r.withFit && r.withFit<=r.boards)
      }
      // If n rooms have a gap at this instant then exactly n choose 2 pairs fit.
      assert.deepEqual(rows[1].fitsByStart,rows[0].fitsByStart.map(n=>n*(n-1)/2 || 0))
    }
  }
})
