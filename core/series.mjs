// Rebuild each local clock on its actual date so each office can enter
// and leave daylight saving independently.
import { buildDates, busyRange, distance, DURATIONS, FIRST, LAST, shorterStarts } from './plan.mjs'
import { DAY, MINUTE, STEP, parseTime, utcDay, isoDay, local } from './clock.mjs'

export const MAX_WEEKS = 16
export const STRATEGIES = ['rotating','daytime','fixed','naive','pinned','repair','home']
const MAX_STATES = 512
const sumSquares = totals => totals.reduce((s,x) => s+x*x, 0)

function compareRank(a,b) {
  for (let k=0; k<a.length; k++) if (a[k] !== b[k]) return a[k]-b[k]
  return 0
}

// A meeting at 02:00 and one just before opening can both be entirely
// outside hours. Break ties by the distance of each affected slice midpoint
// to the nearest shift boundary on a repeating local wall-clock week.
function boundaryCost(board, slot) {
  let cost = 0
  slot.rows.forEach(({person:p, outside},k) => {
    if (!outside) return
    const start = parseTime(p.start)
    const length = (parseTime(p.end)-start+DAY)%DAY
    const week = DAY*7
    for (let j=slot.i; j<slot.i + board.plan.duration/STEP; j++) {
      const here = board.clocks[k][j]
      if (here.cost !== null) continue
      let best = week
      for (const d of p.days) {
        const elapsed = ((here.weekday-d)*DAY + here.wall + STEP/2 - start + week)%week
        best = Math.min(best,elapsed-length,week-elapsed)
      }
      cost += best
    }
  })
  return cost
}

function summarizeSeries(slots) {
  const totals = slots[0].rows.map(() => 0)
  let conflicts = 0, changes = 0, lost = 0
  slots.forEach((s,i) => {
    s.rows.forEach((r,k) => { totals[k] += r.outside })
    if (i && s.i !== slots[i-1].i) changes++
    conflicts += s.conflicts
    lost += s.lost
  })
  return {slots,totals,worst:Math.max(...totals),lost,conflicts,changes}
}

// Count real elapsed slices, including late meetings that cross midnight
// and both occurrences of repeated wall times. A planned night shift is OK.
function atNight(slot,clocks,location) {
  let minutes = 0
  slot.rows.forEach((r,k)=>{
    if (!r.outside || (location !== undefined && location !== k)) return
    const size = (slot.end-slot.start)/(STEP*MINUTE)
    for (let j=0; j<size; j++) {
      const tick = clocks ? clocks[k][slot.i+j] : local(slot.start+j*STEP*MINUTE,r.person.zone)
      if (tick.wall<360 && (clocks ? tick.cost : distance(tick,r.person))===null) minutes+=STEP
    }
  })
  return minutes
}

export function nightMinutes(slot) { return atNight(slot) }
export function nightAtLocation(slot,index) { return atNight(slot,null,index) }

function avoidNights(board) {
  let winner, rank
  for (const slot of board.slots) {
    if (slot.blocked) continue
    const first = [atNight(slot,board.clocks),slot.conflicts,slot.lost]
    if (rank && compareRank(first,rank)>0) continue
    const score = [...first,boundaryCost(board,slot),slot.discomfort,slot.i]
    if (!rank || compareRank(score,rank)<0) { winner = slot; rank = score }
  }
  return winner
}

function fixedStart(boards) {
  let winner = null, rank
  for (const {i} of boards[0].slots) {
    if (boards.some(b=>b.slots[i].blocked)) continue
    const stats = summarizeSeries(boards.map(b => b.slots[i]))
    const first = [stats.conflicts, stats.lost, stats.worst, sumSquares(stats.totals)]
    if (rank && compareRank(first,rank)>0) continue
    const away = stats.slots.reduce((v,s,j)=>v+boundaryCost(boards[j],s),0)
    const center = stats.slots.reduce((v,s)=>v+s.discomfort,0)
    const score = [...first,away,center,i]
    if (!rank || compareRank(score,rank)<0) { winner = stats; rank = score }
  }
  return winner
}

function alternatives(board) {
  const best = board.picks[0]
  const options = new Map()
  for (const s of board.slots) {
    if (s.blocked || s.conflicts !== best.conflicts || s.lost !== best.lost) continue
    // Equal burdens have identical effects on every possible future week.
    const key = s.rows.map(x => x.outside).join(',')
    const rank = [boundaryCost(board,s),s.discomfort,s.i]
    if (!options.has(key) || compareRank(rank,options.get(key).rank)<0)
      options.set(key,{slot:s,rank})
  }
  return [...options.values()]
}

function extend(state, {slot,rank}) {
  const totals = state.totals.map((v,k) => v+slot.rows[k].outside)
  const squares = sumSquares(totals)
  const prefix = state.prefix+squares
  const away = state.away+rank[0]
  const center = state.center+slot.discomfort
  const slots = [...state.slots,slot]
  return {
    totals,prefix,away,center,slots,
    rank:[Math.max(...totals),squares,prefix,away,center,...slots.map(s=>s.i)]
  }
}

// Keep the best history for each vector of cumulative minutes. No future
// option depends on the path to the vector. Bound the frontier to keep the
// browser responsive, and compare against independent picks even if pruned.
function rotation(boards) {
  let baseline = {totals:boards[0].plan.people.map(()=>0),slots:[],prefix:0,away:0,center:0}
  let frontier = [baseline], truncated = false
  for (const b of boards) {
    const options = alternatives(b)
    const next = new Map()
    for (const state of frontier) for (const option of options) {
      const trial = extend(state,option)
      const key = trial.totals.join(',')
      if (!next.has(key) || compareRank(trial.rank,next.get(key).rank)<0) next.set(key,trial)
    }
    frontier = [...next.values()].sort((a,b)=>compareRank(a.rank,b.rank))
    if (frontier.length > MAX_STATES) {
      frontier.length = MAX_STATES
      truncated = true
    }
    const slot = b.picks[0]
    baseline = extend(baseline,{slot, rank:[boundaryCost(b,slot)]})
  }
  const chosen = compareRank(baseline.rank,frontier[0].rank)<0 ? baseline : frontier[0]
  return {rotating:summarizeSeries(chosen.slots),truncated}
}

// Repair only allows in-shift starts. As a tie-break count all local
// midnight–06:00 minutes here, including those on a scheduled night shift.
function nearestStart(boards,before,homeIndex,duration) {
  let winner = null, rank
  for (const board of boards) {
    const slots = duration ? shorterStarts(board,duration) : board.slots
    for (const slot of slots) {
      if (slot.blocked || slot.conflicts) continue
      if (homeIndex !== undefined && slot.rows[homeIndex].from.midnight !== before.rows[homeIndex].from.midnight) continue
      const delta = Math.abs(slot.start-before.start)
      if (rank && delta > rank[0]) continue
      let night = 0
      const size = (slot.end-slot.start)/(MINUTE*STEP)
      for (const clock of board.clocks) {
        for (let j=slot.i; j<slot.i+size; j++) if (clock[j].wall < 360) night += STEP
      }
      const score = [delta,night,slot.start]
      if (!rank || compareRank(score,rank)<0) { winner = slot; rank = score }
    }
  }
  return winner
}

function repairSettings(repeat,weeks) {
  const {starts,allowShorter} = repeat ?? {}
  const settings = {}
  if (starts !== undefined) {
    if (!Array.isArray(starts) || starts.length !== weeks)
      throw Error('Provide one UTC start per week in repeat.starts.')
    for (const start of starts) parseTime(start)
    settings.starts = [...starts]
  }
  if (allowShorter !== undefined) {
    if (typeof allowShorter !== 'boolean') throw Error('Use true or false for repeat.allowShorter.')
    settings.allowShorter = allowShorter
  }
  return settings
}

// Each date has its own independent set of feasible starts. Keeping
// every valid booking minimizes the number of changes. Taking the nearest
// feasible start on each remaining date minimizes total displacement.
function repairSeries(boards,{starts,allowShorter},homeInfo,groups) {
  const {at,duration} = boards[0].plan
  if (!homeInfo && !starts && at === undefined) return {repair:null,repairInfo:null}
  const original = homeInfo ? homeInfo.weeks.map(w=>w.slot) :
    boards.map((board,k)=>board.slots[parseTime(starts?.[k] ?? at)/STEP])
  if (original.some(slot=>!slot)) return {repair:null,repairInfo:null}
  const issues = [], failedDates = []
  let moved = 0, minutesMoved = 0, shortened = 0, shorter = duration
  const slots = original.map((before,k)=>{
    if (!before.blocked && !before.conflicts) return before
    const date = isoDay(before.start)
    const nearest = length => nearestStart(groups[k],before,homeInfo?.index,length)
    let after = nearest()
    let suggestion = null, length = null
    if (!after) {
      for (let i=DURATIONS.indexOf(duration)-1; i>=0; i--) {
        suggestion = nearest(DURATIONS[i])
        if (suggestion) { length = DURATIONS[i]; break }
      }
      shorter = Math.min(shorter,length ?? 0)
      if (allowShorter && suggestion) {
        after = suggestion
        shortened++
      }
    }
    const deltaMinutes = after ? (after.start-before.start)/MINUTE : null
    issues.push({date,before,after,deltaMinutes,shorter:length,suggestion})
    if (!after) failedDates.push(date)
    else {
      moved++
      minutesMoved += Math.abs(deltaMinutes)
    }
    return after
  })
  const repairInfo = {
    original,issues,failedDates,kept:boards.length-issues.length,moved,minutesMoved,shortened,
    shorter:shorter && shorter < duration ? shorter : null
  }
  return {repair:failedDates.length ? null : summarizeSeries(slots),repairInfo}
}

function homeSettings(input) {
  const {home,strategy,starts} = input.repeat ?? {}
  if (home === undefined && strategy !== 'home') return undefined
  if (!['home','repair'].includes(strategy) || starts !== undefined)
    throw Error('Use repeat.home with the home or repair strategy and omit repeat.starts.')
  const {label,at,fold = 'reject'} = home ?? {}
  const match = typeof label === 'string' && Array.isArray(input.people) &&
    input.people.find(p=>typeof p?.label === 'string' && p.label.trim().toLowerCase() === label.trim().toLowerCase())
  if (!match) throw Error('Choose a location from the plan for repeat.home.label.')
  parseTime(at)
  if (!['reject','earlier','later'].includes(fold)) throw Error('Choose reject, earlier or later for repeat.home.fold.')
  return {label:match.label.trim(),at,...(home.fold === undefined ? {} : {fold})}
}

// A local date may span two UTC dates, or disappear entirely. Examine every
// quarter-hour instant on the neighboring boards and round-trip to the exact
// local date and clock. Never infer a one-hour shift or pick a fold silently.
function homeSchedule(plan,dates,groups,home) {
  if (!home) return {home:null,homeInfo:null}
  const {label,at,fold = 'reject'} = home
  const index = plan.people.findIndex(p=>p.label===label)
  const zone = plan.people[index].zone
  const wall = parseTime(at)
  let previous
  const weeks = dates.map((date,k)=>{
    const day = utcDay(date)
    const matches = groups[k].flatMap(board=>board.slots.filter(slot=>{
      const from = slot.rows[index].from
      return from.midnight === day && from.wall === wall
    }))
    const candidates = matches.map(slot=>slot.start)
    let status = 'ok', slot = null
    if (!matches.length) {
      status = 'gap'
      // At the year limits a real local time may be on an unsupported UTC date.
      if (date === FIRST || date === LAST) {
        const outside = day + (date === FIRST ? -1 : 1)*DAY*MINUTE
        for (let i=0; i<DAY; i+=STEP) {
          const instant = outside+i*MINUTE
          const here = local(instant,zone)
          if (here.midnight === day && here.wall === wall) candidates.push(instant)
        }
        if (candidates.length) status = 'range'
      }
    } else if (matches.length > 1 && fold === 'reject') status = 'ambiguous'
    else {
      slot = fold === 'later' ? matches.at(-1) : matches[0]
      if (slot.blocked) status = 'busy'
    }
    const offsetChanges = []
    if (previous && slot) slot.rows.forEach((row,i)=>{
      const from = previous.rows[i].from.offset, to = row.from.offset
      if (from !== to) offsetChanges.push({index:i,label:row.person.label,from,to})
    })
    previous = slot
    return {date,status,slot,candidates,offsetChanges}
  })
  const range = busyRange(plan,weeks.length,{home})
  return {
    home:weeks.every(w=>w.status === 'ok') ? summarizeSeries(weeks.map(w=>w.slot)) : null,
    homeInfo:{label,at,zone,fold,index,weeks,range}
  }
}

export function repetition(input) {
  if (input?.repeat === undefined) return null
  const {weeks,strategy} = input.repeat ?? {}
  if (!Number.isInteger(weeks) || weeks<2 || weeks>MAX_WEEKS)
    throw Error('Choose 2–' + MAX_WEEKS + ' weeks.')
  if (!STRATEGIES.includes(strategy))
    throw Error('Choose a valid weekly strategy.')
  if (strategy === 'pinned' && input.at === undefined)
    throw Error('Pinned meetings require an "at" time in the plan.')
  const settings = repairSettings(input.repeat,weeks)
  const home = homeSettings(input)
  if (strategy === 'repair' && input.at === undefined && !settings.starts && !home)
    throw Error('Repair requires an "at" time, repeat.starts or repeat.home for the confirmed meetings.')
  return {weeks,strategy,...settings,...(home ? {home} : {})}
}

export function series(input,weeks) {
  if (!Number.isInteger(weeks) || weeks<2 || weeks>MAX_WEEKS)
    throw Error('Choose 2–' + MAX_WEEKS + ' weeks.')
  const first = utcDay(input?.date)
  const dates = Array.from({length:weeks}, (_,k) => isoDay(first + k*7*DAY*MINUTE))
  if (dates[weeks-1]>LAST) throw Error('The last weekly meeting must start by ' + LAST + '.')
  const settings = repairSettings(input.repeat,weeks)
  const home = homeSettings(input)
  const windows = dates.map(date=>home ? [-1,0,1].map(n=>isoDay(utcDay(date)+n*DAY*MINUTE))
    .filter(d=>d>=FIRST && d<=LAST) : [date])
  const daily = new Map(buildDates(input,windows.flat()).map(board=>[board.plan.date,board]))
  const boards = dates.map(date=>daily.get(date))
  const groups = windows.map(window=>window.map(date=>daily.get(date)))
  const plan = boards[0].plan
  const anchored = homeSchedule(plan,dates,groups,home)
  const blockedDates = dates.filter((_,i)=>!boards[i].picks.length)
  const pinnedBlockedDates = dates.filter((_,i)=>plan.at !== undefined && !boards[i].chosen)
  const blockedCount = boards.reduce((n,b)=>n+b.blockedCount,0)
  const info = {plan,weeks,blockedDates,pinnedBlockedDates,blockedCount,...anchored,
    ...repairSeries(boards,settings,anchored.homeInfo,groups)}
  if (blockedDates.length) {
    return {...info,naive:null,pinned:null,fixed:null,daytime:null,rotating:null,truncated:false}
  }
  return {
    ...info,
    naive:summarizeSeries(boards.map(b=>b.picks[0])),
    pinned:plan.at === undefined || pinnedBlockedDates.length ? null : summarizeSeries(boards.map(b=>b.chosen)),
    fixed:fixedStart(boards),
    daytime:summarizeSeries(boards.map(avoidNights)),
    ...rotation(boards)
  }
}
