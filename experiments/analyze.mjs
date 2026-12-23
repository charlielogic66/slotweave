// Regenerate the comparison graphic and print all report aggregates.
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {cohorts, generator} from './workloads.mjs'

const file = new URL('./results.json',import.meta.url)
const data = JSON.parse(readFileSync(file,'utf8'))
const {config,fields} = data
assert.equal(data.schema,1)
assert.equal(config.cases,data.rows.length)
assert.equal(config.stress,data.stress.length)
assert.deepEqual(data.cohorts,cohorts)
function record(row) {
  assert.equal(row.length,fields.length)
  return Object.fromEntries(fields.map((name,i)=>[name,row[i]]))
}
const all = data.rows.map(record)
const stress = data.stress.map(record)
const draw = generator(config.seed)
const unique = new Set()
all.forEach((r,i)=>{
  const {cohort,plan} = draw(i)
  assert.equal(cohort,r.cohort)
  assert.equal(plan.duration,r.duration)
  assert.equal(plan.people.length,r.people)
  unique.add(JSON.stringify([plan.date,plan.duration,plan.people]))
})
const sum = (rows,key) => rows.reduce((n,r)=>n+r[key],0)
const mean = (rows,key) => sum(rows,key)/rows.length
const methods = ['fixed','naive','rotating']
function describe(rows) {
  const count = f => rows.filter(f).length
  const summary = Object.fromEntries(methods.map(s=>{
    const metrics = ['worst','lost','changes','localChanges','conflicts']
    const obj = Object.fromEntries(metrics.map(k=>[k,mean(rows,s+'.'+k)]))
    obj.localRate = sum(rows,s+'.localChanges')/(sum(rows,'people')*7)
    obj.noConflicts = count(r=>r[s+'.conflicts']===0)
    return [s,obj]
  }))
  return {
    cases:rows.length,
    teamsWithOffsetsChanging:count(r=>r.offsetChanged),
    primaryOptimum:count(r=>r['rotating.worst']===r.optimum),
    bothOptima:count(r=>r.bothOptimal), truncated:count(r=>r.truncated),
    improved:count(r=>r['naive.worst']>r['rotating.worst']),
    unchanged:count(r=>r['naive.worst']===r['rotating.worst']),
    sameWeeklyBudget:count(r=>r['naive.lost']===r['rotating.lost'] &&
      r['naive.conflicts']===r['rotating.conflicts']),
    increasedUtcChurn:count(r=>r['naive.changes']<r['rotating.changes']),
    extraChangesWithEqualMaximum:count(r=>r['naive.changes']<r['rotating.changes'] &&
      r['naive.worst']===r['rotating.worst']),
    worseThanFixed:count(r=>r['fixed.worst']<r['rotating.worst']),
    betterThanFixed:count(r=>r['fixed.worst']>r['rotating.worst']),
    schedules:sum(rows,'people'),
    moreBurdened:sum(rows,'moreBurdened'),lessBurdened:sum(rows,'lessBurdened'),
    ...summary
  }
}
const groups = cohorts.map(name=>[name,describe(all.filter(r=>r.cohort===name))])
const stats = describe(all)
console.log(JSON.stringify({
  uniquePlans:unique.size, all:stats, groups:Object.fromEntries(groups),
  stress:{cases:stress.length,truncated:sum(stress,'truncated'),bothOptimal:sum(stress,'bothOptimal'),
    states:[...new Set(stress.map(r=>r.states))]}
},null,2))

const svg = []
const rect = (x,y,width,height,fill,rx=0) => svg.push(
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" rx="${rx}"/>`)
const label = (x,y,content,size=15,weight=400,color='#283246',anchor='start') => svg.push(
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${content}</text>`)
const colors = ['#8795ad','#5543bf','#00785d']
const names = ['Fixed UTC','Weekly picks','Rotation']
const maxMinutes = 60*Math.ceil(Math.max(...groups.flatMap(([,r])=>methods.map(k=>r[k].worst)))/60)
const panels = [
  {x:220,max:maxMinutes,key:'worst',title:'Most affected schedule',unit:'minutes outside per series'},
  {x:640,max:7,key:'changes',title:'Start time changes',unit:'UTC switches out of 7'}
]
svg.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 828" role="img" aria-labelledby="title desc">',
  '<title id="title">Work outside shifts and changes in UTC start</title>',
  '<desc id="desc">Each row compares mean time outside hours for the most affected schedule and mean changes in UTC start time across three strategies. See the accompanying report for a table.</desc>',
  '<g font-family="system-ui, sans-serif" style="font-variant-numeric:tabular-nums">')
rect(0,0,1040,828,'#f7f8fb',16)
label(26,42,'Weekly meetings across time zones',25,700)
label(26,70,`${all.length} synthetic plans  ·  8 weekly meetings per plan  ·  means by team type`,16,400,'#525e75')
names.forEach((name,k)=>{
  rect(26+k*187,96,16,12,colors[k],3)
  label(50+k*187,108,name,16,600)
})
for (const {x,title,unit} of panels) {
  label(x,158,title,18,650)
  label(x,182,unit,15,400,'#525e75')
}
groups.forEach(([name,r],i)=>{
  const top=200+i*96
  if (i%2===0) rect(12,top,1016,96,'#fff',8)
  label(26,top+43,name,16,640)
  label(26,top+65,r.cases+' plans',14,400,'#59657c')
  for (const {x,max,key} of panels) {
    methods.forEach((method,k)=>{
      const y=top+16+k*25
      const value=r[method][key]
      rect(x,y,298,14,'#e6e9f1',3)
      if (value>0) rect(x,y,(298*value/max).toFixed(2),14,colors[k],3)
      label(x+360,y+13,value.toFixed(key==='worst'?1:2),15,590,colors[k]==='#8795ad'?'#4d607d':colors[k],'end')
    })
  }
})
label(26,806,`Bar scales run from 0 to ${maxMinutes} minutes on the left and from 0 to 7 switches on the right.`,14,450,'#525e75')
svg.push('</g>','</svg>')
writeFileSync(new URL('./comparison.svg',import.meta.url),svg.join('\n')+'\n')
