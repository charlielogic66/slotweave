import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from '../core/plan.mjs'
import { repetition, series } from '../core/series.mjs'
import { decode, encode } from '../core/share.mjs'
import { calendar, changeSummary } from '../core/export.mjs'

const example = JSON.parse(readFileSync(new URL('../examples/repair.json',import.meta.url)))
const studio = {label:'Studio',zone:'UTC',start:'09:00',end:'17:00',days:[3]}
const base = {title:'Review',date:'2026-06-03',at:'14:00',duration:60,people:[studio]}
const block = (start,end) => ({start,end})
const booked = (...busy) => ({...base,people:[{...studio,busy}]})
const startTimes = schedule => schedule.slots.map(slot=>slot.at)

test('one collision changes just one confirmed start, even when a fixed time would move all six',()=>{
  const {plan,repair,repairInfo,fixed,pinned} = series(example,6)
  assert.equal(pinned,null)
  assert.deepEqual(startTimes(fixed),Array(6).fill('13:00'))
  assert.deepEqual(startTimes(repair),['14:00','14:00','14:00','14:15','14:00','14:00'])
  assert.ok(repair.slots.every(s=>!s.blocked && !s.conflicts))
  const {kept,moved,minutesMoved,issues,original,shorter,shortened} = repairInfo
  assert.deepEqual([kept,moved,minutesMoved,shorter,shortened],[5,1,15,null,0])
  assert.equal(repair.changes,2) // Two consecutive-week transitions, one calendar edit.
  assert.equal(issues.length,1)
  const [{date,before,after,deltaMinutes}] = issues
  assert.deepEqual([date,deltaMinutes],['2026-06-24',15])
  assert.equal(before,original[3])
  assert.equal(after,repair.slots[3])
  assert.deepEqual(before.rows.map(r=>r.busy),[true,false,false])
  assert.deepEqual(after.rows.map(r=>r.from.wall),[615,915,1035])
  const notice = changeSummary(plan,repairInfo)
  assert.match(notice,/1 changed · 5 unchanged/)
  assert.match(notice,/New York .*10:00 .*10:15/)
  assert.match(notice,/London .*15:00 .*15:15/)
  assert.match(notice,/Helsinki .*17:00 .*17:15/)
  assert.doesNotMatch(notice,/busy|2026-06-03|2026-07|calendarRange/i)
  assert.throws(()=>encode(example),/private/)
})

test('confirmed starts override the common start only for repair and survive sharing',()=>{
  const starts = ['10:15','15:45','13:00']
  const repeat = {weeks:3,strategy:'repair',starts,allowShorter:true}
  const plan = {...base,repeat}
  const {repair,repairInfo,pinned} = series(plan,3)
  assert.deepEqual(startTimes(repair),starts)
  assert.deepEqual(startTimes(pinned),Array(3).fill('14:00'))
  assert.equal(repairInfo.kept,3)
  assert.deepEqual(repairInfo.issues,[])
  assert.deepEqual(decode(encode(plan)),plan)
  const irregular = {...booked(block('2026-06-10T16:30Z','2026-06-10T17:00Z')),at:undefined,repeat}
  const result = series(irregular,3)
  assert.deepEqual(startTimes(result.repair),['10:15','15:30','13:00'])
  assert.equal(result.repairInfo.issues[0].deltaMinutes,-15)
  assert.equal(starts[1],'15:45')
})

test('repair checks the full shift on each date across changing local offsets',()=>{
  const people = [{...studio,zone:'America/New_York',end:'10:00'}]
  const {repair,pinned,repairInfo} = series({...base,date:'2026-03-04',people},3)
  assert.deepEqual(startTimes(repair),['14:00','13:00','13:00'])
  assert.deepEqual(repair.slots.map(s=>s.rows[0].from.offset),[-300,-240,-240])
  assert.deepEqual(repair.slots.map(s=>s.rows[0].from.wall),[540,540,540])
  assert.equal(pinned.lost,120)
  assert.equal(repairInfo.minutesMoved,120)
  assert.equal(repairInfo.issues[0].before.rows[0].outside,60)
})

test('equally close repairs prefer fewer local night minutes, then earlier UTC',()=>{
  const plan = {...booked(block('2026-06-03T12:00Z','2026-06-03T12:15Z')),duration:15,at:'12:00'}
  assert.deepEqual(startTimes(series(plan,2).repair),['11:45','12:00'])
  const people = [{...studio,start:'01:00',busy:[block('2026-06-03T05:45Z','2026-06-03T06:00Z')]}]
  assert.deepEqual(startTimes(series({...plan,at:'05:45',people},2).repair),['06:00','05:45'])
})

test('shortening requires consent and uses the longest supported fit independently on each failed date',()=>{
  const input = booked(
    block('2026-06-03T09:45Z','2026-06-03T17:00Z'),
    block('2026-06-10T09:00Z','2026-06-10T14:00Z'),
    block('2026-06-10T14:30Z','2026-06-10T17:00Z'),
    block('2026-06-17T14:00Z','2026-06-17T14:01Z'))
  const first = series(input,4)
  assert.equal(first.repair,null)
  assert.deepEqual(first.repairInfo.failedDates,['2026-06-03','2026-06-10'])
  assert.deepEqual(first.repairInfo.issues.map(i=>i.shorter),[45,30,null])
  assert.deepEqual(first.repairInfo.issues.map(i=>i.suggestion?.at),['09:00','14:00',undefined])
  assert.equal(first.repairInfo.shorter,30)
  assert.throws(()=>changeSummary(first.plan,first.repairInfo),/complete/)
  const {repair,repairInfo,plan} = series({...input,repeat:{weeks:4,strategy:'repair',allowShorter:true}},4)
  assert.deepEqual(startTimes(repair),['09:00','14:00','14:15','14:00'])
  assert.deepEqual(repair.slots.map(s=>(s.end-s.start)/60000),[45,30,60,60])
  assert.equal(repairInfo.shortened,2)
  assert.equal(repairInfo.moved,3)
  assert.equal(repairInfo.issues[1].deltaMinutes,0)
  assert.match(changeSummary(plan,repairInfo),/14:00 UTC \(60 min\) → 14:00 UTC \(30 min\)/)
  assert.match(calendar(plan,repair.slots,'review'),/DTSTART:20260610T140000Z\r\nDTEND:20260610T143000Z/)
})

test('a fully booked day or disjoint shifts cannot be fixed by shortening',()=>{
  const closed = booked(block('2026-06-10T00:00Z','2026-06-11T00:00Z'))
  const disjoint = {...base,people:[studio,{...studio,label:'Later',start:'17:00',end:'19:00'}]}
  for (const input of [closed,disjoint]) {
    const {repair,repairInfo} = series({...input,repeat:{weeks:2,strategy:'repair',allowShorter:true}},2)
    assert.equal(repair,null)
    assert.ok(repairInfo.failedDates.includes('2026-06-10'))
    assert.equal(repairInfo.shorter,null)
    assert.throws(()=>changeSummary(input,repairInfo),/complete/)
  }
})

test('late confirmed starts check the following UTC day without wrapping to its midnight',()=>{
  const people = [{...studio,start:'22:00',end:'02:00',
    busy:[block('2026-06-04T00:30:59Z','2026-06-04T00:31Z')]}]
  const {repair,repairInfo} = series({...base,at:'23:45',people},2)
  assert.deepEqual(startTimes(repair),['23:30','23:45'])
  assert.equal(repairInfo.issues[0].deltaMinutes,-15)
  assert.match(changeSummary(base,repairInfo),/2026-06-04 00:45 .*2026-06-04 00:30/)
})

test('the repair matches an exhaustive two-date comparison of changes and displacement',()=>{
  const input = booked(block('2026-06-03T14:29Z','2026-06-03T14:45Z'),
    block('2026-06-10T13:15Z','2026-06-10T14:15Z'))
  const choices = ['2026-06-03','2026-06-10'].map(date=>
    build({...input,date}).slots.filter(s=>!s.blocked && !s.conflicts))
  const ranks = []
  for (const a of choices[0]) for (const b of choices[1]) {
    const shifts = [a,b].map(s=>Math.abs(s.i*15-14*60))
    ranks.push([shifts.filter(Boolean).length,shifts[0]+shifts[1]])
  }
  const {moved,minutesMoved} = series(input,2).repairInfo
  assert.deepEqual([moved,minutesMoved],ranks.sort((a,b)=>a[0]-b[0] || a[1]-b[1])[0])
})

test('missing or malformed confirmed starts and invalid consent fail validation',()=>{
  const plan = {...base,at:undefined,repeat:{weeks:2,strategy:'repair'}}
  for (const starts of [undefined,null,[],['09:00'],['09:00','10:05'],['09:00',null],new Array(2)]) {
    assert.throws(()=>repetition({...plan,repeat:{...plan.repeat,starts}}))
  }
  assert.throws(()=>repetition({...base,repeat:{...plan.repeat,allowShorter:'false'}}),/allowShorter/)
  assert.equal(series({...base,at:undefined},2).repairInfo,null)
})
