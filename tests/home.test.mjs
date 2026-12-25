import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { series, repetition } from '../core/series.mjs'
import { decode, encode } from '../core/share.mjs'
import { calendar, changeSummary } from '../core/export.mjs'

const read = name => JSON.parse(readFileSync(new URL('../examples/'+name+'.json',import.meta.url)))
const demo = read('home')
const fall = read('home-fold')
const week = 7*24*60*60000
const slotUTC = slot => new Date(slot.start).toISOString()

function plan(zone,date,at) {
  const person = {label:'Home',zone,start:'00:00',end:'23:45',days:[0,1,2,3,4,5,6]}
  return {title:'Test',date,duration:60,people:[person],repeat:{strategy:'home',weeks:2,home:{label:'Home',at}}}
}

test('a weekly local start tracks independent clock changes and exposes the dates of each change',()=>{
  const {home,homeInfo,repairInfo,pinned} = series(demo,6)
  const wall = i=>home.slots.map(slot=>slot.rows[i].from.wall)
  assert.deepEqual(wall(0),Array(6).fill(570))
  assert.deepEqual(wall(1),[870,810,810,810,870,870])
  assert.deepEqual(wall(2),[990,930,930,930,990,990])
  assert.deepEqual(home.slots.map(s=>s.at),['14:30','13:30','13:30','13:30','13:30','13:30'])
  assert.equal(home.slots[1].start-home.slots[0].start,week-3600000)
  assert.equal(home.changes,1)
  assert.equal(homeInfo.index,0)
  assert.deepEqual(homeInfo.weeks[1].offsetChanges,[{index:0,label:'New York',from:-300,to:-240}])
  assert.deepEqual(homeInfo.weeks[4].offsetChanges,[
    {index:1,label:'London',from:0,to:60},{index:2,label:'Helsinki',from:120,to:180}])
  assert.ok(pinned.slots.every(s=>s.at==='14:30'))
  assert.equal(repairInfo.kept,6)
  assert.match(encode(demo),/^#v3=/)
  assert.deepEqual(decode(encode(demo)),demo)
  assert.throws(()=>decode(encode(demo).replace('#v3','#v2')),/version/)
  const ics = calendar(demo,home.slots,'spring')
  assert.match(ics,/DTSTART:20260304T143000Z/)
  assert.match(ics,/DTSTART:20260311T133000Z/)
  assert.equal(ics.match(/BEGIN:VEVENT/g).length,6)
})

test('a missing local time or skipped civil date prevents selection and repair',()=>{
  for (const input of [
    plan('America/New_York','2026-03-08','02:30'),
    plan('Australia/Lord_Howe','2026-10-04','02:15'),
    plan('Pacific/Apia','2011-12-30','09:00')
  ]) {
    input.repeat.home.fold = 'later'
    const {home,homeInfo,repair,repairInfo} = series(input,2)
    assert.deepEqual(homeInfo.weeks.map(w=>w.status),['gap','ok'])
    assert.equal(homeInfo.weeks[0].slot,null)
    assert.deepEqual(homeInfo.weeks[0].candidates,[])
    assert.equal(home,null)
    assert.equal(repair,null)
    assert.equal(repairInfo,null)
  }
})

test('a repeated time requires a deliberate choice, even if a busy block rules one out',()=>{
  const input = read('home-fold')
  const pending = series(input,3)
  assert.equal(pending.home,null)
  assert.equal(pending.homeInfo.weeks[1].status,'ambiguous')
  assert.deepEqual(pending.homeInfo.weeks[1].candidates,['2026-11-01T05:30Z','2026-11-01T06:30Z'].map(Date.parse))
  input.repeat.home.fold = 'earlier'
  const first = series(input,3).home.slots[1]
  assert.equal(first.end-first.start,3600000)
  assert.deepEqual([first.rows[0].from.offset,first.rows[0].to.offset],[-240,-300])
  assert.equal(first.rows[0].from.wall,first.rows[0].to.wall)
  input.people[0].busy = [{start:'2026-11-01T05:30Z',end:'2026-11-01T05:45Z'}]
  const blocked = series(input,3)
  assert.equal(blocked.home,null)
  assert.equal(blocked.homeInfo.weeks[1].status,'busy')
  assert.equal(blocked.homeInfo.weeks[1].slot.start,first.start)
  assert.equal(blocked.repairInfo.kept,2)
  input.repeat.home.fold = 'later'
  assert.equal(series(input,3).home.slots[1].start,first.start+3600000)
  assert.throws(()=>encode(input),/private/)
  assert.deepEqual(decode(encode(fall)),fall)
})

test('non-hour transitions and quarter-hour offsets round-trip on the correct local dates',()=>{
  const island = plan('Australia/Lord_Howe','2026-04-05','01:45')
  const [a,b] = series(island,2).homeInfo.weeks[0].candidates
  assert.equal(b-a,1800000)
  island.repeat.home.fold = 'later'
  assert.equal(slotUTC(series(island,2).home.slots[0]),'2026-04-04T15:15:00.000Z')
  const nepal = plan('Asia/Kathmandu','2026-03-04','09:30')
  assert.equal(series(nepal,2).home.slots[0].at,'03:45')
})

test('home dates and calendar coverage can extend to the previous or following UTC day',()=>{
  for (const [zone,at,expected] of [
    ['Pacific/Kiritimati','10:00','2026-03-03T20:00:00.000Z'],
    ['Pacific/Pago_Pago','20:30','2026-03-05T07:30:00.000Z']
  ]) {
    const {home,homeInfo} = series(plan(zone,'2026-03-04',at),2)
    assert.equal(slotUTC(home.slots[0]),expected)
    assert.equal(homeInfo.weeks[0].date,'2026-03-04')
    assert.ok(homeInfo.range.startMs <= home.slots[0].start)
    assert.ok(homeInfo.range.endMs >= home.slots[1].end)
  }
  const edge = series(plan('Pacific/Kiritimati','2000-01-01','05:30'),2)
  assert.equal(edge.home,null)
  assert.equal(edge.homeInfo.weeks[0].status,'range')
  const last = series(plan('Pacific/Pago_Pago','2099-12-24','23:30'),2)
  assert.equal(last.homeInfo.weeks[1].status,'range')
})

test('an anchor near UTC midnight can switch UTC weekdays during the series',()=>{
  const input = plan('Europe/London','2026-03-25','00:30')
  const {home,homeInfo} = series(input,2)
  assert.deepEqual(home.slots.map(slotUTC),['2026-03-25T00:30:00.000Z','2026-03-31T23:30:00.000Z'])
  assert.deepEqual(homeInfo.weeks.map(w=>w.date),['2026-03-25','2026-04-01'])
  assert.ok(home.slots.every(s=>s.rows[0].from.weekday===3))
})

test('repair keeps the home date and can move through UTC midnight in either direction',()=>{
  const input = plan('Asia/Tokyo','2026-06-03','09:00')
  input.repeat.strategy = 'repair'
  input.people[0].busy = [{start:'2026-06-03T00:45Z',end:'2026-06-03T01:30Z'}]
  const {repair,repairInfo,home} = series(input,2)
  assert.equal(home,null)
  assert.equal(repairInfo.issues[0].deltaMinutes,-15)
  assert.equal(slotUTC(repair.slots[0]),'2026-06-02T23:45:00.000Z')
  assert.equal(repair.slots[0].rows[0].from.weekday,3)
  assert.match(changeSummary(input,repairInfo),/2026-06-03 · 00:00 UTC .*2026-06-02 · 23:45 UTC/)
  input.repeat.home.at = '08:45'
  input.people[0].busy = [{start:'2026-06-02T23:45Z',end:'2026-06-03T00:00Z'}]
  const later = series(input,2)
  assert.equal(later.repairInfo.issues[0].deltaMinutes,15)
  assert.equal(slotUTC(later.repair.slots[0]),'2026-06-03T00:00:00.000Z')
})

test('outside-shift home meetings carry a warning, repair can never spill into an adjacent local date',()=>{
  const input = plan('Asia/Tokyo','2026-06-03','00:00')
  input.people[0].start = '09:00'
  const {home,repair} = series(input,2)
  assert.equal(home.lost,120)
  assert.equal(repair.slots[0].rows[0].from.wall,540)
  input.people[0].busy = [{start:'2026-06-03T00:00+09:00',end:'2026-06-04T00:00+09:00'}]
  assert.equal(series(input,2).repair,null)
})

test('home settings require one recognized location, a quarter hour and an explicit fold policy',()=>{
  for (const home of [undefined,null,{}, {label:'Other',at:'09:30'},{label:'New York',at:'09:07'},
    {label:'New York',at:'10:30',fold:'default'}]) {
    assert.throws(()=>repetition({...demo,repeat:{...demo.repeat,home}}))
  }
  assert.throws(()=>repetition({...demo,repeat:{...demo.repeat,starts:Array(6).fill('09:30')}}),/omit repeat.starts/)
  const saved = read('home-fold')
  saved.repeat.home.fold = 'later'
  assert.deepEqual(decode(encode(saved)),saved)
})
