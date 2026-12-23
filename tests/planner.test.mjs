import {test} from 'node:test'
import assert from 'node:assert/strict'
import {utcDay,local,parseTime,offset,time} from '../core/clock.mjs'
import {build,check,distance} from '../core/plan.mjs'
import {calendar,summary} from '../core/export.mjs'
import {decode,encode} from '../core/share.mjs'

const person = {label:'Studio', zone:'America/New_York', start:'09:00', end:'17:00', days:[1,2,3,4,5]}
const base = {title:'Review', people:[person], date:'2026-01-09', duration:60}
const anytime = {...person, start:'01:00',end:'05:00',days:[0]}
test('UTC day and wall clocks have separate validation', () => {
  assert.equal(parseTime('23:45'),1425)
  for (const bad of ['12:07','24:00','random',[], '06:7']) assert.throws(()=>parseTime(bad))
  assert.throws(()=>utcDay('2023-02-29'))
  assert.equal(time(0,true),'12:00 AM')
  assert.equal(time(12*60,true),'12:00 PM')
  assert.equal(offset(345),'UTC+5:45')
  assert.equal(offset(-210),'UTC−3:30')
})
test('supports non-hour offsets',()=>{
  assert.equal(local(utcDay('2026-06-03'),'Asia/Kathmandu').wall,345)
})
test('all ticks must fit, and an end right at closing time fits',()=>{
  const {slots,picks}=build(base)
  assert.equal(slots.length,96)
  assert.equal(slots[21*4].lost,0)
  assert.equal(slots[21*4+1].lost,15)
  assert.equal(picks[0].at,'17:30')
  assert.equal(picks.length,3)
})
test('the day of an overnight shift is its start day',()=>{
  const night={...person,start:'20:00',end:'04:00',days:[5]}
  assert.equal(distance({wall:0,weekday:5},night),null)
  assert.equal(distance({wall:0,weekday:6},night),7.5)
  assert.equal(distance({wall:240,weekday:6},night),null)
  const result=build({...base,people:[{...night,zone:'UTC'}],at:'23:45'})
  assert.equal(result.chosen.rows[0].to.weekday,6)
  assert.equal(result.chosen.lost,0)
  assert.match(summary(result.plan,result.chosen),/2026-01-10 00:45/)
})
test('spring-forward is measured in elapsed minutes',()=>{
  const {chosen}=build({...base,people:[anytime],date:'2026-03-08',at:'06:30'})
  assert.deepEqual([chosen.rows[0].from.wall,chosen.rows[0].to.wall,chosen.lost],[90,210,0])
})
test('fall-back repeats the clock but changes the offset',()=>{
  const {chosen}=build({...base,people:[anytime],date:'2026-11-01',at:'05:30'})
  assert.deepEqual([chosen.rows[0].from.wall,chosen.rows[0].to.wall,chosen.lost],[90,90,0])
  assert.match(summary(base,chosen),/UTC−4 → UTC−5/)
})
test('multiple locations can use the same zone, with distinct labels and nonoverlapping shifts',()=>{
  const other={...person,label:'Support',start:'17:00',end:'23:00'}
  const {picks}=build({...base,people:[other,person]})
  assert.equal(picks[0].conflicts,1)
  assert.equal(picks[0].lost,60)
})
test('plan rejects duplicate labels, invalid days, zones and durations',()=>{
  for (const data of [{people:[person,person]}, {people:[]}, {people:[{...person,zone:'Not/A_Zone'}]},
    {people:[{...person,days:[]}]}, {duration:20},{title:'one\ntwo'},{at:'12:41'}])
    assert.throws(()=>check({...base,...data}))
})
test('links round-trip Unicode and untrusted fragments are rejected',()=>{
  const plan={...base,title:'同步 · Plan & budget #3',at:'15:45'}
  assert.deepEqual(decode(encode(plan)),plan)
  assert.throws(()=>decode('#v1=%'))
  assert.throws(()=>decode('#old=[]'))
})
test('calendar export folds UTF-8 without splitting characters and includes UTC times',()=>{
  const {plan,chosen}=build({...base,title:'会议'.repeat(40)+', notes; \\',at:'23:45'})
  const content=calendar(plan,chosen,'test-run',utcDay(base.date))
  for(const line of content.split('\r\n')) assert.ok(Buffer.byteLength(line)<=75)
  assert.match(content,/DTSTART:20260109T234500Z\r\nDTEND:20260110T004500Z/)
  const unfolded=content.replace(/\r\n /g,'')
  assert.ok(unfolded.includes('会议'.repeat(40)+'\\, notes\\; \\\\'))
  assert.ok(unfolded.endsWith('END:VCALENDAR\r\n'))
})
