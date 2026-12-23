// One JSON object goes to stdout. Failed consistency checks abort the run.
import {series} from '../core/series.mjs'
import {cohorts, generator, stress} from './workloads.mjs'
import {checkSeries} from './reference.mjs'

const args = process.argv.slice(2)
const opts = {cases:720, seed:73129, stress:12}
for (let i=0;i<args.length;i+=2) {
  const key = args[i].slice(2)
  if (!args[i].startsWith('--') || !Object.hasOwn(opts,key) || !/^\d+$/.test(args[i+1])) {
    throw Error('Usage: node experiments/run.mjs [--cases N] [--seed N] [--stress 0..12]')
  }
  opts[key] = Number(args[i+1])
}
if (opts.cases<1 || opts.cases>10000 || opts.seed>4294967295 || opts.stress>12)
  throw Error('Use 1–10000 cases, a 32-bit unsigned seed and 0–12 stress cases.')

const draw = generator(opts.seed)
const strategies = ['naive','fixed','rotating']
const fields = ['cohort','weeks','people','duration','offsetChanged','truncated','states','optimum','bothOptimal',
  ...strategies.flatMap(s=>['worst','lost','conflicts','changes','localChanges'].map(k=>s+'.'+k)),
  'moreBurdened','lessBurdened']
function measure({cohort='Stress', plan, weeks=8},i) {
  try {
    const r = checkSeries(plan,weeks,series(plan,weeks))
    const diffs = r.rotating.totals.map((v,j)=>v-r.naive.totals[j])
    return [cohort,weeks,plan.people.length,plan.duration,r.offsetChanged,r.truncated,r.states,r.optimum,r.bothOptimal,
      ...strategies.flatMap(s=>[r[s].worst,r[s].lost,r[s].conflicts,r[s].changes,r[s].localChanges]),
      diffs.filter(d=>d>0).length,diffs.filter(d=>d<0).length]
  } catch(e) {
    console.error('Case',i,cohort,JSON.stringify(plan))
    throw e
  }
}
const rows = Array.from({length:opts.cases},(_,i)=>measure(draw(i),i))
const stressRows = Array.from({length:opts.stress},(_,i)=>measure(stress(i),i))
const {node,icu,tz} = process.versions
const header = {schema:1,config:opts,runtime:{node,icu,tz},cohorts,fields}
const lines = list => list.map(row=>'    '+JSON.stringify(row)).join(',\n')
console.log(JSON.stringify(header,null,2).slice(0,-2) + ',\n  "rows": [\n' +
  lines(rows) + '\n  ],\n  "stress": [\n' + lines(stressRows) + '\n  ]\n}')
