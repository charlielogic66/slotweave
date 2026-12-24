import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build, check, busyRange, normalizeBusy, DURATIONS, MAX_BUSY } from '../core/plan.mjs'
import { series } from '../core/series.mjs'
import { calendar, labels, summary } from '../core/export.mjs'
import { encode } from '../core/share.mjs'

const office = {label:'Studio', zone:'UTC', start:'09:00', end:'17:00', days:[3]}
const base = {title:'Review', people:[office], date:'2026-06-03', duration:60}
const demo = JSON.parse(readFileSync(new URL('../examples/busy.json', import.meta.url)))
const block = (start,end) => ({start,end})
const withBusy = (...busy) => ({...base,people:[{...office,busy}]})
const day = block('2026-06-03T00:00Z','2026-06-04T00:00Z')

test('normalize UTC or offset intervals, merge overlaps and discard private fields without mutating inputs', () => {
  const input = [
    block('2026-06-03T12:30Z','2026-06-03T12:45Z'),
    block('2026-06-03T12:10Z','2026-06-03T12:15Z'),
    {...block('2026-06-03T17:45+05:45','2026-06-03T18:15:00+05:45'), title:'Private'},
    block('2026-06-03T12:45:00.001Z','2026-06-03T12:45:00.01Z')
  ]
  const normalized = normalizeBusy(input)
  assert.deepEqual(normalized, [
    block('2026-06-03T12:00:00.000Z','2026-06-03T12:45:00.000Z'),
    block('2026-06-03T12:45:00.001Z','2026-06-03T12:45:00.010Z')
  ])
  assert.deepEqual(normalizeBusy(normalized), normalized)
  assert.equal(input[0].start, '2026-06-03T12:30Z')
  assert.equal(input[2].title, 'Private')
})

test('invalid intervals fail closed, including blocks outside the current search', () => {
  for (const start of [
    null, 1, [], '2026-06-03', '2026-06-03T12:00', '2025-02-29T12:00Z',
    '2026-04-31T11:30+01:00', '2026-06-02T24:00Z', '2026-06-02T10:00:60Z',
    '2026-06-02T10:00:00.1234Z', '2026-06-02T12:00+24:00', '2026-06-02T12:00+02:60',
    day.end, '2026-06-04T01:00Z'
  ]) assert.throws(()=>build(withBusy(block(start,day.end))), /Busy block/)
  for (const busy of [null, {}, 'event', [false], [day,{}], new Array(MAX_BUSY + 1)])
    assert.throws(()=>check({...base,people:[{...office,busy}]}), /busy/i)
  assert.throws(()=>check({...base,busy:[day]}), /individual locations/)
  assert.throws(()=>check({...base,people:[{...office,calendarRange:null}]}), /Calendar range/)
})

test('busy times are independent of shift conflicts and the whole meeting must fit', () => {
  const {slots,picks,chosen,blockedCount,clocks} = build(demo)
  assert.equal(slots.length,96)
  assert.equal(blockedCount,10)
  assert.deepEqual(picks.map(s=>s.at),['13:45','15:00'])
  assert.equal(chosen,picks[0])
  assert.equal(chosen.conflicts,0)
  const middle = slots.find(s=>s.at==='14:00')
  assert.equal(middle.conflicts,0)
  assert.equal(middle.blocked,true)
  assert.deepEqual(middle.rows.map(r=>r.busy),[false,true,false])
  assert.equal(clocks[1][59].busy,true)
  assert.equal(clocks[1][60].busy,false)
  const closed = build(withBusy(block('2026-06-03T09:00Z','2026-06-03T17:00Z')))
  assert.ok(closed.chosen.conflicts && !closed.chosen.blocked)
})

test('every start and duration matches direct half-open overlap tests at millisecond boundaries', () => {
  const anchor = Date.parse(day.start)
  const iso = delta => new Date(anchor+delta).toISOString()
  const busy = [
    block(iso(-1),iso(1)), block(iso(899999),iso(900000)), block(iso(9000000),iso(9000001)),
    block(iso(54000001),iso(54123123)), block(iso(86400000),iso(86400001)),
    block(iso(90000123),iso(97200000))
  ]
  for (const duration of DURATIONS) {
    const board = build({...withBusy(...busy),duration})
    const expected = s => busy.some(b=>Date.parse(b.start) < s.end && Date.parse(b.end) > s.start)
    assert.deepEqual(board.slots.map(s=>s.blocked),board.slots.map(expected))
    assert.ok(board.picks.every(s=>!expected(s)))
    const range = busyRange(board.plan)
    assert.equal(range.startMs,anchor)
    assert.equal(range.endMs,board.slots.at(-1).end)
  }
  assert.equal(busyRange(base,2).endMs,Date.parse('2026-06-11T00:45Z'))
})

test('a busy block can exclude just the second occurrence of a fall-back clock time', () => {
  const busy = [block('2026-11-01T01:30-05:00','2026-11-01T01:45-05:00')]
  const plan = {...base,date:'2026-11-01',duration:15,people:[{...office,zone:'America/New_York',busy}]}
  const first = build({...plan,at:'05:30'}).chosen
  const second = build({...plan,at:'06:30'})
  assert.equal(first.rows[0].from.wall,second.slots[26].rows[0].from.wall)
  assert.equal(second.chosen,null)
  assert.equal(second.blockedCount,1)
})

test('blocked pins have no selection, blocked dates have no recommendations or partial series', () => {
  const plan = {...demo,at:'13:45'}
  const result = series(plan,2)
  assert.deepEqual(result.pinnedBlockedDates,['2026-06-10'])
  assert.equal(result.pinned,null)
  assert.deepEqual(result.fixed.slots.map(s=>s.at),['15:00','15:00'])
  for (const name of ['fixed','naive','rotating','daytime']) {
    assert.ok(result[name].slots.every(s=>!s.blocked))
  }
  const all = withBusy(day)
  const board = build(all)
  assert.equal(board.chosen,null)
  assert.deepEqual(board.picks,[])
  assert.equal(board.blockedCount,96)
  const none = series({...all,at:'12:00'},3)
  assert.deepEqual(none.blockedDates,[base.date])
  for (const name of ['fixed','naive','rotating','daytime','pinned']) assert.equal(none[name],null)
})

test('disjoint availability makes a constant start impossible even when each week has a solution', () => {
  const plan = withBusy(
    block('2026-06-03T00:00Z','2026-06-03T23:45Z'),
    block('2026-06-10T01:00Z','2026-06-11T00:00Z'))
  const result = series(plan,2)
  assert.equal(result.blockedCount,190)
  assert.deepEqual(result.blockedDates,[])
  assert.equal(result.fixed,null)
  for (const name of ['naive','rotating','daytime'])
    assert.deepEqual(result[name].slots.map(s=>s.at),['23:45','00:00'])
})

test('private schedules survive JSON but cannot enter links, meeting summaries or calendar exports', () => {
  const privatePlan = check({...base,people:[{...office,calendarRange:day}]})
  assert.deepEqual(check(JSON.parse(JSON.stringify(privatePlan))),privatePlan)
  assert.throws(()=>encode(privatePlan),/private/)
  assert.throws(()=>encode(demo),/private/)
  const {plan,slots,chosen} = build({...demo,at:'13:00'})
  assert.equal(chosen,null)
  assert.throws(()=>labels(slots[52]),/busy/)
  assert.throws(()=>summary(plan,chosen),/busy/)
  assert.throws(()=>calendar(plan,[slots[55],slots[52]],'a'),/busy/)
  assert.throws(()=>calendar(plan,null,'b'),/busy/)
  assert.doesNotMatch(JSON.stringify(slots[55].rows[0].person),/busy|calendarRange/)
  assert.doesNotMatch(calendar(plan,slots[55],'c'),/20260603T130000Z|20260610|busy/i)
})
