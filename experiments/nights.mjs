// Paired follow-up on the same teams. Count minutes, not just start times.
import assert from 'node:assert/strict'
import { series, nightMinutes } from '../core/series.mjs'
import { generator, cohorts } from './workloads.mjs'

const draw = generator(73129)
const totals = Object.fromEntries([...cohorts,'All'].map(name=>[name,{
  teams:0, improved:0, worseTotal:0, rotationNights:0, daytimeNights:0,
  rotationTotal:0, daytimeTotal:0, zeroNightTeams:0
}]))
for(let i=0; i<720; i++) {
  const {plan,cohort,weeks=8} = draw(i)
  const {rotating:a,daytime:b} = series(plan,weeks)
  const minutes = result=>result.slots.reduce((sum,s)=>sum+nightMinutes(s),0)
  const nightA=minutes(a),nightB=minutes(b)
  assert.ok(nightB<=nightA && nightA<=a.lost && nightB<=b.lost)
  for(const row of [totals[cohort],totals.All]){
    row.teams++
    row.improved += +(nightB<nightA)
    row.worseTotal += +(b.lost>a.lost)
    row.zeroNightTeams += +(nightB===0)
    row.rotationNights += nightA
    row.daytimeNights += nightB
    row.rotationTotal += a.lost
    row.daytimeTotal += b.lost
  }
}
console.log(JSON.stringify(totals,null,2))
