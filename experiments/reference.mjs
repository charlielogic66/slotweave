// A second implementation. No imports from the scheduler. Project the centers
// of 15-minute intervals onto a 672-cell local week using the runtime's ICU.
import assert from 'node:assert/strict'

const ms = 15 * 60_000
const clocks = new Map()
const dayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
function clock(zone, midnight) {
  const key = zone + '@' + midnight
  if (!clocks.has(key)) {
    const format = new Intl.DateTimeFormat('en-US',{
      timeZone:zone,weekday:'short',hourCycle:'h23',hour:'2-digit',minute:'2-digit',timeZoneName:'longOffset'
    })
    const ticks = Array.from({length:102},(_,i) => {
      const fields = Object.fromEntries(format.formatToParts(midnight+(i+0.5)*ms).map(p=>[p.type,p.value]))
      const d = dayNames.indexOf(fields.weekday)
      assert(d>=0)
      return {q:d*96 + Number(fields.hour)*4 + Math.floor(Number(fields.minute)/15),offset:fields.timeZoneName}
    })
    clocks.set(key,ticks)
  }
  return clocks.get(key)
}
const toQuarter = hhmm => Number(hhmm.slice(0,2))*4 + Number(hhmm.slice(3))/15
function occupancy(p) {
  const occupied = new Map()
  const start = toQuarter(p.start), stop = toQuarter(p.end)
  const duration = stop > start ? stop-start : stop+96-start
  for (const day of p.days) {
    for (let i=0;i<duration;i++) {
      occupied.set((day*96+start+i)%672,15*Math.abs(i+0.5-duration/2))
    }
  }
  return occupied
}
function cmp(a,b) {
  for (let i=0; i<a.length; ++i) if (a[i]!==b[i]) return a[i]-b[i]
  return 0
}
const add = (a,b) => a.map((x,i)=>x+b[i])
const spread = xs => [Math.max(...xs),xs.reduce((s,x)=>s+x*x,0)]
const sum = xs => xs.reduce((s,x)=>s+x,0)

export function grid(plan, weeks) {
  assert(plan.duration<=90)
  const masks = plan.people.map(occupancy)
  return Array.from({length:weeks},(_,w)=>{
    const base = Date.parse(plan.date+'T00:00Z') + w*672*ms
    const times = plan.people.map(p=>clock(p.zone,base))
    const choices = Array.from({length:96},(_,i)=>{
      let discomfort = 0
      const vector = masks.map((mask,k)=>{
        let outside = 0
        for (let tick=i; tick<i+plan.duration/15; tick++) {
          const cost = mask.get(times[k][tick].q)
          if (cost===undefined) outside+=15
          else discomfort+=cost
        }
        return outside
      })
      return {i,vector,rank:[vector.filter(Boolean).length,sum(vector),discomfort,i]}
    })
    const best = choices.reduce((a,b)=>cmp(a.rank,b.rank)<0 ? a : b)
    const eligible = choices.filter(c=>c.rank[0]===best.rank[0] && c.rank[1]===best.rank[1])
    return {base,times,choices,best,eligible}
  })
}

// Exact enumeration with no beam limit. Equal cumulative vectors have
// identical attainable futures for both final fairness objectives.
export function optimum(boards) {
  const zero = boards[0].times.map(()=>0)
  let states = [zero]
  for (const {eligible} of boards) {
    const options = new Map(eligible.map(c=>[c.vector.join(','),c.vector]))
    const next = new Map()
    for (const prev of states) for (const delta of options.values()) {
      const total = add(prev,delta)
      next.set(total.join(','),total)
    }
    states = [...next.values()]
  }
  const result = states.map(spread).reduce((a,b)=>cmp(a,b)<0 ? a : b)
  return {rank:result,states:states.length}
}

function aggregate(boards, starts) {
  let totals = boards[0].times.map(()=>0)
  let conflicts = 0, changes = 0, localChanges = 0
  for (const [w,i] of starts.entries()) {
    const {vector,rank} = boards[w].choices[i]
    totals = add(totals,vector)
    conflicts+=rank[0]
    if (w) {
      if (i!==starts[w-1]) changes++
      boards[w].times.forEach((timeline,k)=>{
        const before = boards[w-1].times[k][starts[w-1]]
        if (timeline[i].q%96 !== before.q%96) localChanges++
      })
    }
  }
  return {totals,worst:Math.max(...totals),lost:sum(totals),conflicts,changes,localChanges}
}
function fixedRank(r) { return [r.conflicts,r.lost,...spread(r.totals)] }

export function checkSeries(plan,weeks,r) {
  const boards = grid(plan,weeks)
  function verify(name) {
    const result = r[name]
    assert.equal(result.slots.length,weeks)
    const starts = result.slots.map((slot,w)=>{
      const board = boards[w]
      const i = (slot.start-board.base)/ms
      assert(Number.isInteger(i) && i>=0 && i<96)
      assert.equal(slot.end-slot.start,plan.duration*60_000)
      assert.deepEqual(slot.rows.map(row=>row.outside),board.choices[i].vector)
      if (name==='naive') assert.equal(i,board.best.i)
      if (name!=='fixed') assert(board.eligible.includes(board.choices[i]))
      return i
    })
    const stats = aggregate(boards,starts)
    for (const key of ['totals','worst','lost','conflicts','changes']) assert.deepEqual(result[key],stats[key])
    return {...stats,starts}
  }
  const naive = verify('naive'), fixed = verify('fixed'), rotating = verify('rotating')
  assert.equal(fixed.changes,0)
  for (let i=0;i<96;i++) {
    const rank = fixedRank(aggregate(boards,boards.map(()=>i)))
    assert(cmp(fixedRank(fixed),rank)<=0)
  }
  const oracle = optimum(boards)
  assert(cmp(spread(rotating.totals),spread(naive.totals))<=0)
  const difference = cmp(spread(rotating.totals),oracle.rank)
  assert(difference>=0)
  if (!r.truncated) assert.equal(difference,0)
  const offsetChanged = plan.people.some((_,k) =>
    boards.some(b=>b.times[k].some(t=>t.offset!==boards[0].times[k][0].offset)))
  return {naive,fixed,rotating,truncated:r.truncated,offsetChanged,
    optimum:oracle.rank[0],bothOptimal:difference===0,states:oracle.states}
}
