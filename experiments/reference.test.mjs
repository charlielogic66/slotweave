import {test} from 'node:test'
import assert from 'node:assert/strict'
import {series} from '../core/series.mjs'
import {checkSeries, grid, optimum} from './reference.mjs'
import {generator} from './workloads.mjs'

test('two-week exhaustive frontier agrees with a literal pair search', () => {
  const plan = {
    title:'Switch',date:'2026-03-01',duration:45,
    people:['00:00','12:00'].map((start,i)=>({
      label:'Desk '+i, start, end:i?'16:00':'04:00',zone:'UTC',days:[0]
    }))
  }
  const boards = grid(plan,2)
  let best = Infinity
  for (const a of boards[0].eligible) for (const b of boards[1].eligible) {
    const burdens = a.vector.map((x,i)=>x+b.vector[i])
    best = Math.min(best,Math.max(...burdens))
  }
  assert.equal(best,45)
  assert.deepEqual(optimum(boards),{rank:[best,4050],states:3})
  const solution = series(plan,2)
  assert.equal(checkSeries(plan,2,solution).rotating.worst,best)
  solution.rotating.slots[0].rows[0].outside += 15
  assert.throws(()=>checkSeries(plan,2,solution),assert.AssertionError)
})

test('the repeated hour is inside a Saturday shift on both passes', () => {
  const plan = {title:'Clock',date:'2026-11-01',duration:60,people:[
    {label:'NY',zone:'America/New_York',days:[6],start:'22:00',end:'02:00'}
  ]}
  const [{choices}] = grid(plan,1)
  assert.deepEqual(choices[22].vector,[0])  // 05:30 UTC, repeated hour ahead
  assert.deepEqual(choices[26].vector,[30]) // 06:30 UTC, 30 minutes left
})

test('draws retain stable cohorts and inputs for a seed',()=>{
  const a=generator(73129), b=generator(73129)
  for (let i=0;i<12;i++) assert.deepEqual(a(i),b(i))
})
