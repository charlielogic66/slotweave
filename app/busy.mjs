import { isoDay, local, offset, time } from '../core/clock.mjs'
import { busyRange, normalizeBusy } from '../core/plan.mjs'
import { calendarInstant, parseCalendar, MAX_CALENDAR_BYTES } from '../core/calendar.mjs'

// The dialog edits a draft. Cancel, Escape and a failed parse leave the current
// plan untouched. No file name, event description or original calendar is saved.
export function busyPanel(doc, {el, icon, apply, currentSlot}) {
  const get = id => doc.getElementById(id)
  const panel = get('busy-panel')
  const file = get('calendar-file')
  const owner = get('busy-person')
  const zone = get('busy-zone')
  const feedback = get('busy-feedback')
  const error = get('busy-error')
  const result = get('import-result')
  const perPage = 12
  let plan, people, range, page, revision = 0, dismissed, changed
  const applyButton = get('apply-busy')
  function setChanged(value = true) {
    changed = value
    applyButton.disabled = !value
  }
  const person = () => people[owner.selectedIndex]
  const clock = ms => local(ms, zone.value)
  const field = ms => {
    const here = clock(ms)
    return isoDay(here.midnight) + 'T' + time(here.wall)
  }
  const inUTC = ms => new Date(ms).toISOString().slice(0,16).replace('T',' ')
  const countLabel = n => n + (n === 1 ? ' block' : ' blocks')
  const showTime = ms => {
    const tail = new Date(ms).toISOString().slice(16,-1).replace(/\.000$/,'').replace(/^:00$/,'')
    return field(ms).replace('T',' ') + tail
  }
  const describe = ({start, end}) => {
    const a = Date.parse(start), b = Date.parse(end)
    const from = showTime(a), to = showTime(b)
    const first = clock(a).offset, last = clock(b).offset
    if (first !== last) return from + ' ' + offset(first) + ' → ' + to + ' ' + offset(last)
    return from + ' – ' + (from.slice(0,10) === to.slice(0,10) ? to.slice(11) : to) + ' ' + offset(first)
  }

  function renderList() {
    const {busy = [], calendarRange} = person()
    const n = busy.length
    page = Math.min(page, Math.max(0,Math.ceil(n / perPage)-1))
    const first = page * perPage
    get('busy-total').textContent = countLabel(n)
    get('clear-blocks').hidden = !n && !calendarRange
    get('busy-source').hidden = !calendarRange
    if (calendarRange) {
      const same = Date.parse(calendarRange.start) === range.startMs && Date.parse(calendarRange.end) === range.endMs
      const prior = same ? '' : 'Last import covered ' + inUTC(calendarRange.start) + ' – ' + inUTC(calendarRange.end) + ' UTC. '
      get('busy-source').textContent = prior + 'New files add blocks and update this range. Clear first to replace.'
    }
    get('blocks').replaceChildren(...busy.slice(first,first+perPage).map((interval,k) => {
      const item = el('li')
      const text = describe(interval)
      const remove = el('button','quiet')
      remove.setAttribute('aria-label','Remove ' + text)
      remove.append(icon('close'))
      remove.onclick = () => {
        busy.splice(first+k,1)
        setChanged()
        error.textContent = ''
        feedback.textContent = 'Block removed.'
        renderList()
        const buttons = get('blocks').querySelectorAll('button')
        ;(buttons[k] ?? buttons[buttons.length-1] ?? get('apply-busy')).focus()
      }
      item.append(text,remove)
      return item
    }))
    get('pages').hidden = n <= perPage
    get('page-info').textContent = (first+1) + '–' + Math.min(first+perPage,n) + ' of ' + n
    get('previous-blocks').disabled = !page
    get('next-blocks').disabled = first+perPage >= n
  }

  function preset() {
    const slot = currentSlot()
    get('block-start').value = field(slot.start)
    get('block-end').value = field(slot.end)
    error.textContent = ''
    renderList()
  }
  function choose() {
    const {zone:name} = person()
    zone.replaceChildren(new Option(name,name))
    if (name !== 'UTC') zone.append(new Option('UTC','UTC'))
    page = 0
    result.textContent = feedback.textContent = ''
    preset()
  }
  function open(index = 0) {
    people = plan.people.map(p=>({...p,busy:[...(p.busy ?? [])]}))
    setChanged(false)
    owner.replaceChildren(...people.map(p=>new Option(p.label)))
    owner.selectedIndex = index
    get('busy-window').textContent = inUTC(range.startMs) + ' – ' + inUTC(range.endMs) + ' UTC'
    choose()
    panel.showModal()
    panel.scrollTop = 0
    owner.focus()
  }
  get('busy').onclick = () => open()
  owner.onchange = choose
  zone.onchange = () => {
    // Preserve edited instants when switching between local and UTC display.
    const previous = zone.value === 'UTC' ? person().zone : 'UTC'
    try {
      const fields = [get('block-start'),get('block-end')]
      const converted = fields.map(input=>field(Date.parse(calendarInstant(input.value,previous))))
      fields.forEach((input,i)=>{ input.value = converted[i] })
      error.textContent = ''
    } catch {
      error.textContent = 'Check both times in the new zone. An incomplete or ambiguous value kept its clock time.'
    }
    renderList()
  }
  get('previous-blocks').onclick = () => { page--; renderList() }
  get('next-blocks').onclick = () => { page++; renderList() }
  get('clear-blocks').onclick = () => {
    person().busy = []
    delete person().calendarRange
    result.textContent = ''
    setChanged()
    error.textContent = ''
    feedback.textContent = 'Cleared this location. Cancel to undo all edits.'
    renderList()
  }
  get('block').onsubmit = event => {
    event.preventDefault()
    error.textContent = feedback.textContent = ''
    try {
      const start = calendarInstant(get('block-start').value, zone.value)
      const end = calendarInstant(get('block-end').value, zone.value)
      if (Date.parse(end) <= Date.parse(start)) throw Error('Choose an end after the start. For an overnight block, advance the end date.')
      const busy = normalizeBusy([...person().busy,{start,end}])
      person().busy = busy
      setChanged()
      page = Math.floor(busy.findIndex(b=>Date.parse(b.end)>Date.parse(start)) / perPage)
      feedback.textContent = 'Added ' + describe({start,end}) + ' · ' + zone.value
      renderList()
    } catch (e) { error.textContent = e.message }
  }
  get('import').onclick = () => file.click()
  function reading(on) {
    for (const control of panel.querySelectorAll('button:not([data-close]), select, input')) control.disabled = on
  }
  file.onchange = async () => {
    const source = file.files[0]
    if (!source) return
    file.value = ''
    const token = ++revision
    error.textContent = feedback.textContent = ''
    result.className = ''
    result.textContent = 'Reading calendar…'
    reading(true)
    try {
      if (source.size > MAX_CALENDAR_BYTES) throw Error('Use an .ics file no larger than ' + MAX_CALENDAR_BYTES/1048576 + ' MiB.')
      const text = await source.text()
      if (token !== revision) return
      const {busy,warnings} = parseCalendar(text,{...range, timeZone:person().zone})
      person().busy = normalizeBusy([...person().busy,...busy])
      person().calendarRange = {
        start:new Date(range.startMs).toISOString(), end:new Date(range.endMs).toISOString()
      }
      page = 0
      setChanged()
      if (warnings.length) result.className = 'caution'
      result.textContent = [busy.length ? 'Read ' + countLabel(busy.length) + ' in this window.' :
        'No busy time found in this window.', ...warnings].join(' ')
    } catch (e) {
      if (token !== revision) return
      result.className = 'error'
      result.textContent = 'Calendar unchanged. ' + e.message
    } finally {
      if (token === revision) {
        reading(false)
        renderList()
        setChanged(changed)
      }
    }
  }
  panel.onclose = () => {
    if (panel.open) return
    revision++
    reading(false)
    people = null
    owner.replaceChildren()
    get('blocks').replaceChildren()
    get('block').reset()
    result.textContent = feedback.textContent = get('busy-source').textContent = ''
  }
  applyButton.onclick = () => {
    try {
      apply(people.map(({busy,...p})=>busy.length ? {...p,busy} : p))
      panel.close()
    } catch (e) { error.textContent = e.message }
  }

  // Track coverage independently of counts. An empty import still verifies a
  // bounded window, and expanding the plan can expose previously unseen time.
  return function render(board, weekly) {
    plan = board.plan
    const weeks = weekly?.weeks ?? 1
    range = weekly?.homeInfo?.range ?? busyRange(plan,weeks)
    const n = plan.people.reduce((sum,p)=>sum+(p.busy?.length ?? 0),0)
    const active = !!n || plan.people.some(p=>p.calendarRange)
    const blocked = (weekly ?? board).blockedCount
    const total = weeks * board.slots.length
    const fits = board.slots.filter(s=>!s.blocked && !s.conflicts).length
    get('busy-key').hidden = !n
    get('busy-count').textContent = active ? countLabel(n) : 'Import .ics'
    get('busy-report').hidden = !active
    get('busy-report').replaceChildren(el('b','',blocked+' of '+total+' starts blocked'),
      weekly ? ' across '+weeks+' dates · All strategies exclude busy time.' :
      ' · '+fits+(fits===1?' start fits':' starts fit')+' all shifts.')
    const missing = plan.people.filter(({calendarRange:r})=>r &&
      (Date.parse(r.start)>range.startMs || Date.parse(r.end)<range.endMs))
    const key = JSON.stringify([range,missing.map(p=>[p.label,p.calendarRange])])
    if (dismissed !== key) dismissed = null
    get('coverage').hidden = !missing.length || key === dismissed
    if (missing.length) {
      get('coverage-message').textContent = 'Calendar coverage incomplete for ' + missing.map(p=>p.label).join(', ') +
        '. The last import misses part of this window. Reimport before relying on these times.'
      get('reimport').onclick = () => open(plan.people.indexOf(missing[0]))
      get('dismiss').onclick = () => { dismissed = key; get('coverage').hidden = true }
    }
    return active
  }
}
