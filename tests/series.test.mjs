import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { series, repetition, nightMinutes, nightAtLocation } from '../core/series.mjs'
import { build } from '../core/plan.mjs'
import { encode, decode } from '../core/share.mjs'
import { calendar } from '../core/export.mjs'

const read = name => JSON.parse(readFileSync(new URL('../examples/'+name+'.json',import.meta.url)))
const demo = read('rotation')

test('the sample rotates a six-hour burden while keeping each weekly budget',()=>{
  const result = series(demo,6)
  const {naive, fixed, rotating} = result
  assert.deepEqual(naive.totals,[360,0,0])
  assert.equal(fixed.worst,360)
  assert.deepEqual(rotating.totals,[120,120,120])
  assert.equal(rotating.changes,4)
  assert.equal(naive.changes,1)
  assert.equal(fixed.changes,0)
  assert.equal(result.truncated,false)
  assert.equal(result.pinned,null)
  assert.equal(rotating.lost,360)
  for (const [k,slot] of rotating.slots.entries()) {
    assert.equal(slot.lost,naive.slots[k].lost)
    assert.equal(slot.conflicts,naive.slots[k].conflicts)
  }
})

test('UTC dates remain weekly as different cities switch offset on different dates',()=>{
  const result = series({...demo,at:'23:45'},6)
  const {slots} = result.pinned
  assert.deepEqual(slots.map(s=>s.rows[0].from.offset),[-480,-420,-420,-420,-420,-420])
  assert.deepEqual(slots.map(s=>s.rows[1].from.offset),[60,60,60,60,120,120])
  assert.ok(slots.every(s=>s.end-s.start===3600000))
  assert.equal(slots[5].start-slots[0].start,35*86400000)
  assert.equal(slots[0].rows[2].from.weekday,4)
  assert.deepEqual(result.rotating,series(demo,6).rotating)
})

test('fixed and rotation hit the brute-force optima for a two-week search',()=>{
  const weeks = ['2026-03-04','2026-03-11'].map(date=>build({...demo,date}).slots)
  const result = series(demo,2)
  function rank(a,b) {
    const totals = a.rows.map((r,k)=>r.outside + b.rows[k].outside)
    return [a.conflicts+b.conflicts,a.lost+b.lost,Math.max(...totals),totals.reduce((v,t)=>v+t*t,0)]
  }
  const better = (a,b) => {
    if (!b) return true
    const diff = a.findIndex((x,i)=>x!==b[i])
    return diff!==-1 && a[diff]<b[diff]
  }
  let rotation, fixed
  for (const a of weeks[0]) for (const b of weeks[1]) {
    const score = rank(a,b)
    if (better(score,rotation)) rotation=score
    if (a.at===b.at && better(score,fixed)) fixed=score
  }
  assert.deepEqual(rank(...result.rotating.slots),rotation)
  assert.deepEqual(rank(...result.fixed.slots),fixed)
})

test('the capped search reports pruning and retains a no-worse fallback',()=>{
  const people = Array.from({length:7},(_,i)=>({
    label:'Shift '+i, zone:'UTC', start:String(i*3).padStart(2,'0')+':00',
    end:String(i*3+2).padStart(2,'0')+':00', days:[3]
  }))
  const {rotating,naive,truncated} = series({...demo,people},6)
  assert.ok(truncated)
  assert.equal(rotating.lost,naive.lost)
  assert.equal(rotating.conflicts,naive.conflicts)
  assert.ok(rotating.worst<=naive.worst)
})

test('weekly preferences survive sharing and invalid combinations fail before planning',()=>{
  assert.equal(repetition(read('design')),null)
  assert.match(encode(demo),/^#v2=/)
  assert.deepEqual(decode(encode(demo)),demo)
  const pinned = {...demo,at:'13:30',repeat:{weeks:8,strategy:'pinned'}}
  assert.deepEqual(decode(encode(pinned)),pinned)
  assert.throws(()=>decode(encode(demo).replace('#v2','#v1')))
  for(const weeks of [1,17,2.5,'6']) assert.throws(()=>series(demo,weeks))
  for(const strategy of ['pinned','unknown',null]) assert.throws(()=>encode({...demo,repeat:{weeks:6,strategy}}))
  assert.throws(()=>series({...demo,date:'2099-12-31'},2),/2099/)
})

test('series calendars preserve changing local times and unique event identities',()=>{
  const {plan,rotating} = series(demo,6)
  const raw = calendar(plan,rotating.slots,'rotation',Date.UTC(2026,0,1))
  assert.equal(raw.match(/BEGIN:VCALENDAR/g).length,1)
  assert.equal(new Set(raw.match(/^UID:.+$/gm)).size,6)
  assert.equal(raw.match(/^DTSTART:/gm).length,6)
  assert.doesNotMatch(raw,/RRULE/)
  const unfolded = raw.replace(/\r\n /g,'')
  assert.match(unfolded,/Madrid · 2026-03-04 02:00/)
  assert.match(unfolded,/Madrid · 2026-04-01 02:00/)
  assert.ok(raw.split('\r\n').every(s=>Buffer.byteLength(s)<=75))
})

test('avoiding nights protects sleep hours at the expense of more conflicts in the example',()=>{
  const plan = {...demo,repeat:{weeks:6,strategy:'daytime'}}
  const {rotating,daytime} = series(plan,6)
  assert.deepEqual(decode(encode(plan)),plan)
  assert.equal(rotating.slots.reduce((v,s)=>v+nightMinutes(s),0),360)
  assert.deepEqual(daytime.slots.map(nightMinutes),[0,0,0,0,0,0])
  assert.deepEqual(daytime.totals,[360,60,300])
  assert.equal(daytime.conflicts,12)
  assert.equal(daytime.lost,720)
  assert.equal(daytime.changes,1)
})

test('night burden counts only overlapping off-shift minutes, including after midnight',()=>{
  const office = {label:'Office',zone:'UTC',start:'09:00',end:'17:00',days:[3,4]}
  const night = {label:'Night',zone:'UTC',start:'22:00',end:'06:00',days:[3]}
  const slot = at=>build({...demo,people:[office,night],at}).chosen
  assert.equal(nightMinutes(slot('23:45')),45)
  assert.equal(nightAtLocation(slot('23:45'),0),45)
  assert.equal(nightAtLocation(slot('23:45'),1),0)
  assert.equal(nightMinutes(slot('05:45')),30)
  assert.equal(nightMinutes(slot('06:00')),0)
})

test('night burden includes both occurrences of the repeated local hour',()=>{
  const day = {label:'Day',zone:'America/New_York',start:'09:00',end:'17:00',days:[0]}
  const {chosen} = build({...demo,people:[day],date:'2026-11-01',duration:120,at:'05:00'})
  assert.equal(nightMinutes(chosen),120)
})
