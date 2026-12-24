import assert from 'node:assert/strict'
import { build, DURATIONS } from '../../core/plan.mjs'
import { zone } from './inputs.mjs'

export function groups(rooms, size) {
  if (size === 1) return rooms.map(name=>[name])
  assert.equal(size, 2)
  return rooms.flatMap((name,i)=>rooms.slice(i+1).map(other=>[name,other]))
}

function schedule(date, duration, group, calendars) {
  const people = group.map(label=>({
    label, zone, start:'09:00', end:'18:00', days:[0,6], busy:calendars?.get(label)
  }))
  return build({title:'FOSDEM break', date, duration, people})
}

export function examine(board, group, expected, controlIndex) {
  const {inside,blocked} = expected
  assert.equal(board.slots.length, 96)
  let conflicts = 0
  const feasible = []
  const base = Date.parse(board.plan.date+'T00:00Z')
  for (const [i,slot] of board.slots.entries()) {
    assert.equal(slot.start, base+i*900000)
    assert.equal(slot.end, slot.start+board.plan.duration*60000)
    assert.equal(slot.rows.length, group.length)
    const clash = group.some(room=>blocked[room][i])
    for (const [k,room] of group.entries()) {
      assert.equal(slot.rows[k].busy, blocked[room][i], 'Room conflict mismatch')
      assert.equal(slot.rows[k].outside===0, inside[i], 'Shift mismatch')
    }
    assert.equal(slot.blocked, clash, 'Board conflict mismatch')
    if (clash) conflicts++
    else if (inside[i]) feasible.push(i)
  }
  assert.equal(board.blockedCount, conflicts)
  for (const slot of board.picks) {
    assert.equal(group.some(room=>blocked[room][slot.i]), false)
  }
  assert.equal(board.chosen?.i, board.picks[0]?.i)
  assert.equal(Boolean(board.chosen), conflicts < 96)
  assert.equal(Boolean(board.chosen && inside[board.chosen.i]), feasible.length>0)
  return {conflicts, feasible, collision:group.some(room=>blocked[room][controlIndex])}
}

function compare(date, duration, expected, selections, calendars) {
  // All controls of a given size have identical shifts and no busy times.
  // Room labels cannot affect ranking, so build a single control for each.
  const control = schedule(date,duration,selections[0])
  assert.deepEqual(control.slots.map(s=>!s.blocked && !s.lost), expected.inside)
  assert.equal(control.blockedCount, 0)
  assert.ok(expected.inside[control.chosen.i])
  const start = expected.inside.indexOf(true)
  const fits = expected.inside.filter(Boolean).length
  const metrics = {
    date, duration, rooms:selections[0].length, boards:selections.length,
    blockedStarts:0, controlFits:fits*selections.length, calendarFits:0,
    controlCollisions:0, recovered:0, withFit:0, withInteriorFit:0,
    fitsByStart:Array(fits).fill(0)
  }
  for (const group of selections) {
    const board = schedule(date,duration,group,calendars)
    const {conflicts,feasible,collision} = examine(board,group,expected,control.chosen.i)
    metrics.blockedStarts += conflicts
    metrics.calendarFits += feasible.length
    metrics.controlCollisions += Number(collision)
    metrics.recovered += Number(collision && feasible.length>0)
    metrics.withFit += Number(feasible.length>0)
    // Remove the first and last hour of the shift as a sensitivity check.
    metrics.withInteriorFit += Number(feasible.some(i=>i>=start+4 && i<start+fits-4))
    for (const i of feasible) metrics.fitsByStart[i-start]++
  }
  assert.equal(metrics.boards-metrics.withFit, metrics.controlCollisions-metrics.recovered)
  return metrics
}

export function study(calendars, reference, smoke) {
  assert.deepEqual(Object.keys(reference.days), ['2025-02-01','2025-02-02'])
  assert.equal(calendars.size,35)
  assert.equal(Object.keys(reference.events).length,1105)
  const rooms = [...calendars.keys()].sort()
  const rows = []
  for (const [date,day] of Object.entries(reference.days)) {
    assert.deepEqual(DURATIONS, Object.keys(day).map(Number))
    for (const duration of smoke ? [30] : DURATIONS) {
      for (const size of [1,2]) {
        const selections = groups(smoke ? rooms.slice(0,3) : rooms, size)
        rows.push(compare(date, duration, day[duration], selections, calendars))
      }
    }
  }
  const boards = rows.reduce((sum,row)=>sum+row.boards,0)
  const events = Object.values(reference.events)
  return {
    mode:smoke?'smoke':'full', zone, shift:['09:00','18:00'], interior:['10:00','17:00'],
    events:events.length,
    offGrid:events.filter(([,start,end])=>start%900000 || end%900000).length,
    rooms:calendars.size, boards, starts:boards*96, rows
  }
}
