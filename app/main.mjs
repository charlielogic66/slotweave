import { offset, time, WEEK, pad, isoDay, readable, DAY, STEP, MINUTE } from '../core/clock.mjs'
import { build, buildDates, DURATIONS, MAX_PEOPLE, MAX_PLAN_BYTES, FIRST, LAST } from '../core/plan.mjs'
import { encode, decode } from '../core/share.mjs'
import { series, repetition, MAX_WEEKS } from '../core/series.mjs'
import { busyPanel } from './busy.mjs'
import { weeklyPanel } from './weekly.mjs'
import { repairPanel } from './repair.mjs'
import { homePanel } from './home.mjs'
import { summary, calendar, changeSummary } from '../core/export.mjs'

const $ = id => document.getElementById(id)
const create = (tag, cls, value) => {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (value !== undefined) el.textContent = value
  return el
}
function icon(ref) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const use = document.createElementNS(ns, 'use')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href','#' + ref)
  svg.append(use)
  return svg
}
const weekdaysOnly = [1,2,3,4,5]
const daily = DAY * MINUTE
const sizeOfDay = DAY / STEP
const tomorrow = new Date(Date.now() + daily)
while (!weekdaysOnly.includes(tomorrow.getUTCDay())) tomorrow.setUTCDate(tomorrow.getUTCDate()+1)
const sample = {
  title:'Design review', date:isoDay(tomorrow), duration:60, people:[
    {label:'New York',zone:'America/New_York',start:'09:00',end:'18:00',days:weekdaysOnly},
    {label:'London',zone:'Europe/London',start:'09:00',end:'18:00',days:weekdaysOnly},
    {label:'Helsinki',zone:'Europe/Helsinki',start:'10:00',end:'19:00',days:weekdaysOnly}
  ]
}
let board, slot, editing, ampm = false, notification
const localTime = n => time(n, ampm)
let schedule = null, repeatPlan = null
let strategy = 'rotating'
const snapshot = () => ({
  ...board.plan, ...(schedule?.homeInfo ? {} : {at:slot.at}),
  ...(schedule ? {repeat:{...repeatPlan,strategy}} : {})
})
const tracks = []
const pct = n => n * 100 / sizeOfDay + '%'

function notify(text) {
  clearTimeout(notification)
  $('toast').textContent = text
  $('toast').hidden = false
  notification = setTimeout(() => { $('toast').hidden = true }, 4200)
}
function display(input) {
  const repeat = repetition(input)
  const next = build(input?.at === undefined && repeat?.starts ? {...input,at:repeat.starts[0]} : input)
  // Keep a blocked pin visible for inspection. Never silently replace it with
  // a different meeting. If the entire day is blocked, inspect midnight.
  const inspect = next.chosen ?? next.slots.find(s=>s.at===next.plan.at) ?? next.slots[0]
  const weekly = repeat ? series({...next.plan,at:inspect.at,repeat},repeat.weeks) : null
  // A nonexistent or repeated wall time has no confirmed instant to repair.
  const needsStart = repeat?.strategy === 'repair' && !weekly.repairInfo
  if (needsStart) repeat.strategy = 'home'
  schedule = weekly
  repeatPlan = repeat
  strategy = repeat?.strategy ?? 'rotating'
  const repair = strategy === 'repair'
  const home = strategy === 'home'
  $('once').setAttribute('aria-pressed',!weekly)
  $('weekly').setAttribute('aria-pressed',!!weekly && !repair && !home)
  $('repair-mode').setAttribute('aria-pressed',repair)
  $('home-mode').setAttribute('aria-pressed',home)
  $('home-panel').hidden = !home
  $('recurring').hidden = !weekly || repair || home
  $('repairs').hidden = $('repair-import').hidden = !repair
  $('length').hidden = !weekly
  $('single').hidden = !!weekly
  $('demos').hidden = input !== sample
  privacy(renderBusy(next, weekly))
  if (repair || home) $('busy-report').hidden = true
  if (weekly) $('weeks').value = weekly.weeks
  board = next
  $('warning').hidden = !needsStart
  if (needsStart) $('warning').textContent = 'Resolve the highlighted local times in Fixed local time, then choose Repair series again.'
  const {plan, base, picks} = board
  $('title').textContent = plan.title
  $('day').textContent = readable(base) + ', ' + plan.date.slice(0,4)
  $('prev').disabled = plan.date === FIRST
  $('date').max = weekly ? isoDay(Date.parse(LAST) - (weekly.weeks-1)*7*daily) : LAST
  $('next').disabled = $('best').disabled = plan.date === $('date').max
  $('date').value = plan.date
  $('date').setAttribute('aria-label',repeat?.home ? 'First date in '+repeat.home.label : 'Meeting date in UTC')
  $('duration').value = plan.duration
  $('add').disabled = plan.people.length === MAX_PEOPLE
  $('rows').replaceChildren()
  tracks.length = 0
  plan.people.forEach(row)
  $('suggest').textContent = !picks.length ? 'No open starts on this date' : picks[0].conflicts ? 'Closest fits' : 'Suggested starts'
  $('picks').replaceChildren(...picks.map(s => {
    const el = create('button', '', s.at + ' UTC')
    el.onclick = () => select(s)
    return el
  }))
  select(inspect)
  if (home) renderHome(schedule,ampm)
  else if (repair) {
    $('series-copy').disabled = $('series-ics').disabled = true
    repairs.render(schedule,ampm)
  } else if (weekly) renderSeries(weekly,strategy,ampm)
}
// Changes to constraints rerank suggestions. Changing the title or time
// format alone should never move a manually selected meeting.
function revise(changes) {
  const input = schedule ? snapshot() : {...board.plan,at:undefined}
  // New constraints can change which dates need shorter meetings. Ask again.
  if (input.repeat) delete input.repeat.allowShorter
  const home = input.repeat?.home
  if (home && changes.people) {
    const i = schedule.homeInfo.index
    const previous = board.plan.people[i]
    const person = changes.people.length === board.plan.people.length ? changes.people[i] :
      changes.people.find(p=>p.label===home.label) ?? changes.people[0]
    input.repeat.home = {...home,label:person.label,fold:person.zone===previous.zone ? home.fold : 'reject'}
  }
  display({...input,...changes})
}
function refocusCity(k) {
  const id = strategy === 'home' ? 'home-changes' : strategy === 'repair' ? 'impact-rows' : schedule ? 'bars':'rows'
  $(id).querySelectorAll('.location')[k].focus()
}
function row(p, k) {
  const cells = board.clocks[k]
  const container = create('div','grid row')
  const edit = create('button','location')
  edit.setAttribute('aria-label','Edit ' + p.label)
  edit.title = p.zone + ' · ' + p.start + '–' + p.end
  edit.onclick = () => editor(k)
  const label = create('span','',p.label)
  const info = create('small')
  label.append(info)
  edit.append(label, icon('edit'))
  const strip = create('div','track')
  strip.tabIndex = 0
  strip.setAttribute('role','slider')
  strip.setAttribute('aria-label','UTC start for ' + p.label)
  strip.setAttribute('aria-valuemin','0')
  strip.setAttribute('aria-valuemax',sizeOfDay-1)
  // Consecutive slices are coalesced, including across a skipped local hour.
  for (let i=0; i<sizeOfDay;) {
    const busy = cells[i].busy
    if (!busy && cells[i].cost === null) { i++; continue }
    const begin = i
    while (i<sizeOfDay && cells[i].busy===busy && (busy || cells[i].cost !== null)) i++
    const span = create('span',busy ? 'shift busy' : 'shift')
    span.style.left = pct(begin)
    span.style.width = pct(i-begin)
    strip.append(span)
  }
  const selection = create('span','selection')
  strip.append(selection)
  function target(event) {
    const bounds = strip.getBoundingClientRect()
    const n = Math.floor((event.clientX-bounds.left)*sizeOfDay/bounds.width)
    return board.slots[Math.max(0,Math.min(sizeOfDay-1,n))]
  }
  // A vertical swipe should scroll the page without choosing a time.
  let touchStart = null
  strip.onpointerdown = ev => {
    if (!ev.isPrimary) return
    if (ev.button !== 0) return
    strip.setPointerCapture(ev.pointerId)
    if (ev.pointerType === 'touch') touchStart = {x:ev.clientX,y:ev.clientY}
    else select(target(ev))
  }
  strip.onpointermove = ev => {
    if (!ev.isPrimary) return
    if (touchStart) {
      const dx = Math.abs(ev.clientX - touchStart.x)
      if (dx < 7 || dx < Math.abs(ev.clientY - touchStart.y)) return
      touchStart = null
    }
    const hover = target(ev)
    strip.title = hover.at + ' UTC · ' + p.label + ' ' + localTime(cells[hover.i].wall) +
      (hover.rows[k].busy ? ' · overlaps busy time' : '')
    if (strip.hasPointerCapture(ev.pointerId) && slot.i !== hover.i) select(hover)
  }
  strip.onpointercancel = () => { touchStart = null }
  strip.onpointerup = ev => {
    if (ev.isPrimary && touchStart && Math.abs(ev.clientY-touchStart.y)<7) select(target(ev))
    touchStart = null
  }
  strip.onkeydown = ev => {
    const moves = {ArrowRight:1,ArrowUp:1,ArrowDown:-1,ArrowLeft:-1,PageUp:4,PageDown:-4,Home:-slot.i,End:sizeOfDay-1-slot.i}
    if (!Object.hasOwn(moves,ev.key)) return
    ev.preventDefault()
    select(board.slots[Math.min(sizeOfDay-1,Math.max(0,slot.i+moves[ev.key]))])
  }
  const times = create('div','meeting')
  tracks.push({info, strip, selection, times})
  container.append(edit, strip, times)
  $('rows').append(container)
}
function select(s) {
  slot = s
  const count = board.plan.duration / STEP
  const cut = Math.min(count,sizeOfDay-s.i)
  for (const [k, r] of s.rows.entries()) {
    const {info,strip,selection,times} = tracks[k]
    const {from,to,outside,busy} = r
    info.textContent = offset(from.offset) + (from.offset === to.offset ? '' : ' → ' + offset(to.offset))
    selection.style.left = pct(s.i)
    selection.style.width = pct(cut)
    selection.classList.toggle('end',cut < count)
    strip.setAttribute('aria-valuenow',s.i)
    times.classList.toggle('late',outside > 0)
    times.classList.toggle('blocked',busy)
    selection.classList.toggle('blocked',busy)
    const dateSpan = readable(from.midnight) + (to.midnight !== from.midnight ? ' → ' + readable(to.midnight) : '')
    times.replaceChildren(localTime(from.wall) + ' – ' + localTime(to.wall),
      create('small','', dateSpan + (busy ? ' · Busy' : '') + (outside ? ' · ' + outside + ' min outside' : '')))
    strip.setAttribute('aria-valuetext',[s.at + ' UTC',info.textContent,localTime(from.wall) + ' to ' + localTime(to.wall),times.lastChild.textContent].join(', '))
  }
  $('at').value = s.at
  const center = s.i + cut/2
  const w = $('ticks').clientWidth
  const x = Math.min(w-35, Math.max(35,center*w/sizeOfDay))
  $('marker').style.left = x + 'px'
  $('marker').textContent = s.at + ' UTC'
  $('ticks').replaceChildren()
  for (let h=0; h<=24; h+= w<460 ? 4 : 3) {
    if (Math.abs(h*w/24-x)<55) continue
    const tick = create('span','',pad(h))
    tick.style.left = h*100/24+'%'
    $('ticks').append(tick)
  }
  ;[...$('picks').children].forEach((el,k)=>{
    const on = s.i === board.picks[k].i
    el.classList.toggle('selected',on)
    el.setAttribute('aria-pressed',on)
  })
  const n = s.rows.length
  const busy = s.rows.filter(r=>r.busy).map(r=>r.person.label)
  const status = s.blocked ? 'Blocked by busy time · ' + busy.join(', ') :
    s.conflicts ? s.conflicts + ' of ' + n + ' outside working hours' :
    n === 1 ? 'Within working hours' : 'All ' + n + ' locations available'
  $('status').replaceChildren(icon(s.blocked ? 'busy-icon' : s.conflicts ? 'dial' : 'done'),status)
  $('status').closest('.result').classList.toggle('conflict',!!s.conflicts)
  $('status').closest('.result').classList.toggle('blocked',s.blocked)
  $('times').disabled = $('ics').disabled = s.blocked
  $('range').textContent = s.at + ' – ' + time(s.i*STEP+board.plan.duration) + ' UTC'
  const finish = isoDay(s.end) !== board.plan.date ? ' → ' + readable(s.end) : ''
  const extra = s.blocked ? (board.picks.length ? ' · Choose an open start to export.' :
    ' · Try another date, shorten the meeting or edit busy time.') :
    s.conflicts ? ' · ' + s.lost + ' min outside across schedules' : ''
  $('detail').textContent = readable(s.start) + finish + ' · ' + board.plan.duration + ' min' + extra
}
function editor(k) {
  const p = board.plan.people[k] ?? {zone:'',label:'',start:'09:00',end:'17:00',days:weekdaysOnly}
  editing = k
  $('person-busy').hidden = !(p.busy?.length || p.calendarRange)
  $('person-title').textContent = k < 0 ? 'Add location' : 'Edit location'
  $('remove').hidden = k < 0 || board.plan.people.length === 1
  $('zone').value = p.zone
  $('name').value = p.label
  suggestedName = ''
  $('start').value = p.start
  $('end').value = p.end
  $('issue').textContent = ''
  for (const box of $('week').querySelectorAll('input')) box.checked = p.days.includes(Number(box.value))
  $('person').showModal()
  $('zone').select()
}
const known = Intl.supportedValuesOf?.('timeZone') ?? []
const zones = new Set(['UTC', ...known, ...sample.people.map(p=>p.zone), 'Asia/Tokyo','Asia/Kolkata','Europe/Kyiv','America/Los_Angeles','Australia/Sydney'])
for (const name of zones) $('zones').append(new Option(name,name))
for (const k of [1,2,3,4,5,6,0]) {
  const el = create('label')
  const box = create('input')
  box.type = 'checkbox'
  box.value = k
  el.append(box,create('span','',WEEK[k]))
  $('week').append(el)
}
let suggestedName = ''
$('zone').oninput = () => {
  if (!zones.has($('zone').value) || ($('name').value && $('name').value !== suggestedName)) return
  suggestedName = $('zone').value.split('/').pop().replaceAll('_',' ')
  $('name').value = suggestedName
}
$('schedule').onsubmit = event => {
  event.preventDefault()
  const people = [...board.plan.people]
  people[editing < 0 ? people.length : editing] = {
    ...people[editing], label:$('name').value, zone:$('zone').value.trim(), start:$('start').value, end:$('end').value,
    days:[...$('week').querySelectorAll('input:checked')].map(el=>Number(el.value))
  }
  try {
    revise({people})
    $('person').close()
    refocusCity(editing < 0 ? people.length-1 : editing)
  } catch(e) { $('issue').textContent = e.message }
}
$('remove').onclick = () => {
  revise({people:board.plan.people.filter((_,k)=>k!==editing)})
  $('person').close()
  refocusCity(Math.min(board.plan.people.length-1, editing))
}
$('add').onclick = () => editor(-1)
$('help').onclick = () => $('guide').showModal()
for (const el of document.querySelectorAll('[data-close]')) el.onclick = () => el.closest('dialog').close()
$('rename').onclick = () => {
  $('meeting').setCustomValidity('')
  $('meeting').value = board.plan.title
  $('name-dialog').showModal()
  $('meeting').select()
}
$('naming').onsubmit = event => {
  event.preventDefault()
  try {
    display({...snapshot(), title:$('meeting').value})
    $('name-dialog').close()
  } catch(e) { $('meeting').setCustomValidity(e.message); $('meeting').reportValidity() }
}
$('meeting').oninput = () => $('meeting').setCustomValidity('')
$('format').textContent = '24h'
$('home-format').onclick = $('repair-format').onclick = $('series-format').onclick = $('format').onclick = () => {
  ampm = !ampm
  $('format').textContent = ampm ? '12h' : '24h'
  select(slot)
  if (strategy === 'home') renderHome(schedule,ampm)
  else if (strategy === 'repair') repairs.render(schedule,ampm)
  else if (schedule) renderSeries(schedule,strategy,ampm)
}
for (const duration of DURATIONS) $('duration').append(new Option(duration + ' min',duration))
$('duration').onchange = () => revise({duration:Number($('duration').value)})
for (let i=0;i<sizeOfDay;i++) $('at').append(new Option(time(i*STEP)))
$('at').onchange = () => select(board.slots[$('at').selectedIndex])
$('date').min = FIRST
$('date').max = LAST
$('date').onchange = () => {
  if ($('date').validity.valid) revise({date:$('date').value})
}
$('date').onblur = () => { if (!$('date').validity.valid) $('date').value = board.plan.date }
$('prev').onclick = () => revise({date:isoDay(board.base - daily)})
$('next').onclick = () => revise({date:isoDay(board.base + daily)})
$('best').onclick = () => {
  const dates = Array.from({length:14},(_,i)=>isoDay(board.base+(i+1)*daily)).filter(d=>d<=LAST)
  const options = buildDates({...board.plan,at:undefined}, dates)
  const next = options.find(b=>b.chosen?.conflicts === 0)
  if (next) { display(next.plan); return }
  notify('No full overlap found in the next 14 days within the supported date range.')
}

function download(name, type, value) {
  const a = create('a')
  a.href = URL.createObjectURL(new Blob([value],{type}))
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text)
    notify(message)
  } catch {
    $('buffer').value = text
    $('manual').showModal()
    $('buffer').select()
  }
}
$('save').onclick = () => download('slotweave.json','application/json',JSON.stringify(snapshot(),null,2))
$('open').onclick = () => $('file').click()
$('file').onchange = async () => {
  const file = $('file').files[0]
  if (!file) return
  $('file').value = ''
  try {
    if (file.size > MAX_PLAN_BYTES) throw Error('Use a JSON plan no larger than ' + MAX_PLAN_BYTES/1048576 + ' MiB.')
    display(JSON.parse(await file.text()))
    notify('Plan opened')
  } catch(e) { notify('Could not open this plan. ' + (e instanceof SyntaxError ? 'Invalid JSON.' : e.message)) }
}
// On narrow screens the calendar warning can be above the visible area.
// Bring it back into view before copying or exporting an unchecked meeting.
function coverageReviewed() {
  if ($('coverage').hidden) return true
  $('reimport').focus()
  $('coverage').scrollIntoView({block:'center'})
  return false
}
$('times').onclick = () => {
  if (coverageReviewed()) copyText(summary(board.plan,slot),'Copied the meeting and local times')
}
$('ics').onclick = $('home-ics').onclick = $('series-ics').onclick = () => {
  if (strategy === 'repair' || (schedule && !schedule[strategy]) || !coverageReviewed()) return
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('')
  const selection = schedule ? schedule[strategy].slots : slot
  const name = (schedule ? 'series-' : 'meeting-')+board.plan.date+'.ics'
  download(name,'text/calendar;charset=utf-8',calendar(board.plan,selection,id))
}
// Never put local paths or loopback addresses on the clipboard.
if (location.protocol === 'file:' || ['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
  $('share').replaceChildren(icon('copy'),'Copy plan')
  $('share').title = 'Copy JSON for another Slotweave user'
  $('share').onclick = () => copyText(JSON.stringify(snapshot(),null,2),'Copied JSON with names and schedules')
} else {
  $('share').title = 'Copy a link containing the names and schedules'
  $('share').onclick = () => copyText(location.origin + location.pathname + encode(snapshot()),'Copied link with names and schedules')
}
const shareTitle = $('share').title
const shareLabel = [...$('share').childNodes]
const privacyNote = $('privacy').textContent
function privacy(active) {
  $('share').disabled = active
  $('share').title = active ? 'This plan contains private calendar data. Copy the meeting times instead.' : shareTitle
  if (active) $('share').replaceChildren(icon('lock'),'Private')
  else $('share').replaceChildren(...shareLabel)
  $('privacy').textContent = active ? 'Plan sharing is off. Save JSON includes busy times and calendar ranges.' : privacyNote
}
const renderBusy = busyPanel(document,{
  el:create, icon, currentSlot:()=>strategy === 'repair' ? repairs.current() :
    schedule?.homeInfo?.weeks.find(w=>w.slot)?.slot ?? schedule?.[strategy]?.slots[0] ?? slot,
  apply:people=>revise({people})
})
const renderHome = homePanel(document,{el:create,icon,max:MAX_PEOPLE,onEdit:editor})
const repairs = repairPanel(document,{
  el:create, icon, max:MAX_PEOPLE, onEdit:editor,
  onStarts(starts) {
    const repeat = {weeks:schedule.weeks,strategy}
    if (starts.some(at=>at!==starts[0])) repeat.starts = starts
    display({...snapshot(),at:starts[0],repeat})
  },
  onShorter(allow) {
    const input = snapshot()
    if (allow) input.repeat.allowShorter = true
    else delete input.repeat.allowShorter
    display(input)
  }
})
const renderSeries = weeklyPanel(document,{
  el:create,icon,max:MAX_PEOPLE,onEdit:editor,
  onMode(key) {
    strategy = key
    renderSeries(schedule,key,ampm)
  }
})
for (let n=2; n<=MAX_WEEKS; n++) $('weeks').append(new Option(n+' weeks',n))
for (let i=0; i<sizeOfDay; i++) {
  $('pin').append(new Option(time(i*STEP)))
  $('usual').append(new Option(time(i*STEP)))
  $('home-time').append(new Option(time(i*STEP)))
}
$('weeks').value = 6
function showSeries(mode) {
  const weeks = Number($('weeks').value)
  const repeat = {...repeatPlan,weeks,strategy:mode}
  const input = snapshot()
  if (mode === 'home') {
    if (!repeat.home) {
      const first = schedule?.[strategy]?.slots[0] ?? slot
      const {person,from} = first.rows[0]
      repeat.home = {label:person.label,at:time(from.wall),fold:'reject'}
      input.date = isoDay(from.midnight)
      input.at = first.at
    }
    delete repeat.starts
    delete repeat.allowShorter
  } else if (repeat.home && mode !== 'repair') {
    const first = schedule?.homeInfo?.weeks[0].slot
    if (first) {
      input.date = isoDay(first.start)
      input.at = first.at
    }
    delete repeat.home
  }
  // Keep the original appointments while comparing alternatives, including
  // when a user tests a different pin before returning to the repair.
  if (schedule && !repeat.home && !repeat.starts && mode !== strategy && (mode==='repair' || strategy==='repair')) {
    const starts = strategy === 'repair' ? schedule.repairInfo.original : schedule[strategy]?.slots
    if (starts) repeat.starts = starts.map(s=>s.at)
  }
  if (repeatPlan && repeatPlan.weeks !== weeks) {
    delete repeat.allowShorter
    if (repeat.starts) repeat.starts = Array.from({length:weeks},(_,i)=>repeat.starts[i] ?? slot.at)
  }
  try { display({...input,repeat}) }
  catch (e) {
    if (schedule) $('weeks').value = schedule.weeks
    notify(e.message)
  }
}
$('weekly').onclick = () => showSeries(strategy === 'repair' || strategy === 'home' ? 'rotating' : strategy)
$('home-repair').onclick = $('repair-mode').onclick = () => showSeries('repair')
$('home-mode').onclick = () => showSeries('home')
$('edit-home').onclick = () => showSeries('home')
$('home-city').onchange = $('home-time').onchange = $('home-fold').onchange = event=>{
  const input = snapshot()
  const changeCity = event.target === $('home-city')
  const home = {label:$('home-city').value,at:$('home-time').value,fold:event.target===$('home-fold') ? $('home-fold').value : 'reject'}
  // Switching the anchor holds the first instant steady, wherever possible.
  const first = schedule.homeInfo.weeks[0].slot
  if (changeCity && first) {
    const from = first.rows[$('home-city').selectedIndex].from
    input.date = isoDay(from.midnight)
    home.at = time(from.wall)
  }
  input.repeat.home = home
  try { display(input) }
  catch (error) { renderHome(schedule,ampm); notify(error.message) }
}
$('weeks').onchange = () => showSeries(strategy)
$('once').onclick = () => {
  const previous = repeatPlan
  const first = schedule?.homeInfo?.weeks[0].slot
  display({...snapshot(),repeat:undefined,...(first ? {date:isoDay(first.start),at:first.at} : {})})
  if (!previous?.home) repeatPlan = previous
}
$('more').onclick = () => editor(-1)
$('pin').onchange = () => revise({at:$('pin').value})
$('home-copy').onclick = $('series-copy').onclick = () => {
  if (!schedule?.[strategy] || !coverageReviewed()) return
  const text = schedule[strategy].slots.map(s => summary({...board.plan,date:isoDay(s.start)},s)).join('\n\n')
  copyText(text,'Copied '+schedule.weeks+' meetings with local times')
}
$('save-changes').onclick = $('copy-changes').onclick = event => {
  if (!schedule?.repair || !schedule.repairInfo.moved || !coverageReviewed()) return
  const text = changeSummary(schedule.plan,schedule.repairInfo)
  if (event.currentTarget === $('save-changes'))
    download('changes-'+board.plan.date+'.txt','text/plain;charset=utf-8',text)
  else copyText(text,'Copied only the changed meetings with local times')
}
const repairDemo = {
  ...sample, date:'2026-06-03', at:'14:00', repeat:{weeks:6,strategy:'repair'},
  people:sample.people.map((person,i)=>i ? person : {
    ...person,busy:[{start:'2026-06-24T14:00Z',end:'2026-06-24T14:15Z'}]
  })
}
const homeDemo = {
  ...sample,title:'Weekly design review',date:'2026-03-04',at:'14:30',
  repeat:{weeks:6,strategy:'home',home:{label:'New York',at:'09:30',fold:'reject'}}
}
$('try-dst').onclick = () => { location.hash = 'dst' }
$('try-repair').onclick = () => { location.hash = 'repair' }
$('try-busy').onclick = () => {
  const windows = [['13:00','14:00'],['15:00','16:15'],['11:00','12:30']]
  const date = '2026-06-03'
  const people = sample.people.map((person,i)=>{
    const [start,end] = windows[i].map(t=>date+'T'+t+'Z')
    return {...person,busy:[{start,end}]}
  })
  display({...sample,date,people})
}
$('try').onclick = () => display({
  title:'Weekly design review', date:'2026-03-04', duration:60,
  repeat:{weeks:6,strategy:'rotating'},
  people:[
    {label:'Los Angeles',zone:'America/Los_Angeles',start:'08:00',end:'18:00',days:weekdaysOnly},
    {label:'Madrid',zone:'Europe/Madrid',start:'09:00',end:'18:00',days:weekdaysOnly},
    {label:'Tokyo',zone:'Asia/Tokyo',start:'09:00',end:'19:00',days:weekdaysOnly}
  ]
})
function loadPlan() {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  try {
    const demo = location.hash === '#dst' ? homeDemo : location.hash === '#repair' ? repairDemo : null
    display(demo ?? (location.hash ? decode(location.hash) : sample))
  }
  catch {
    if (!board) display(sample)
    $('warning').textContent = 'Could not load this link. The plan below is unchanged. Try opening a JSON plan instead.'
    $('warning').hidden = false
  }
}
window.addEventListener('hashchange', loadPlan)
window.addEventListener('resize', () => select(slot))
loadPlan()
