import { check } from './plan.mjs'
import { repetition } from './series.mjs'

export function encode(plan) {
  const p=check(plan)
  if (p.people.some(o=>o.busy?.length || o.calendarRange))
    throw Error('This plan contains private busy times or calendar ranges. Share the meeting times instead.')
  const repeat=repetition(plan)
  const data=[p.title,p.date,p.duration,p.at??null,p.people.map(o=>[o.label,o.zone,o.start,o.end,o.days.join('')])]
  // Older readers must reject schedules they cannot interpret. In particular,
  // a UTC-only repair would change the dates or times of a home series.
  if (repeat) data.push(repeat)
  return (repeat?.home?'#v3=':repeat?'#v2=':'#v1=')+encodeURIComponent(JSON.stringify(data))
}
export function decode(hash) {
  const home=hash.startsWith('#v3=')
  const multiple=home || hash.startsWith('#v2=')
  if ((!multiple && !hash.startsWith('#v1=')) || hash.length>18000) throw Error('Unrecognized link format.')
  const data=JSON.parse(decodeURIComponent(hash.slice(4)))
  if (!Array.isArray(data) || data.length !== (multiple?6:5)) throw Error('Incomplete plan link.')
  const [title,date,duration,at,rows,repeat] = data
  if (home !== (repeat?.home !== undefined)) throw Error('Incorrect link version for a home schedule.')
  const people=rows.map(([label,zone,start,end,mask])=>{
    if(typeof mask!=='string' || !/^[0-6]+$/.test(mask)) throw Error('Invalid weekday code.')
    return {label,zone,start,end,days:mask.split('').map(Number)}
  })
  const plan = check({title,date,duration,at:at??undefined,people})
  return multiple ? {...plan,repeat:repetition({...plan,repeat})} : plan
}
