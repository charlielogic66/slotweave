import { DAY, MINUTE, time, offset, readable } from '../core/clock.mjs'

// Compare local dates as well as clock faces. An earlier clock on the next
// local weekday is a forward move, even if the UTC meeting stayed put.
function localDelta(previous, current) {
  const days = (current.midnight-previous.midnight)/MINUTE - 7*DAY
  return current.wall-previous.wall+days
}

export function homePanel(doc, {el, icon, max, onEdit}) {
  const get = id=>doc.getElementById(id)
  get('home-add').onclick = ()=>onEdit(-1)
  function problem(week) {
    if (week.status === 'busy') {
      const names = week.slot.rows.filter(row=>row.busy).map(row=>row.person.label)
      return names.join(', ')+' busy'
    }
    if (week.status === 'gap') return 'This local time does not exist. Choose another start.'
    if (week.status === 'ambiguous') return 'This time occurs twice. Choose the first or second occurrence.'
    return 'The UTC start is outside the supported date range.'
  }
  function summaryRow(person, k, info, ampm) {
    const row = el('div','home-row')
    const edit = el('button','location')
    edit.append(el('span','',person.label),icon('edit'))
    edit.setAttribute('aria-label','Edit '+person.label)
    edit.title = person.zone+' · '+person.start+'–'+person.end
    edit.onclick = ()=>onEdit(k)
    const times = el('div','home-times')
    let previous, starts = 0
    for (const {slot,date} of info.weeks) {
      const here = slot?.rows[k].from
      if (!here || !previous || localDelta(previous,here)) {
        const item = el('span','',here ? time(here.wall,ampm) : 'No start')
        item.append(el('small','',readable(here?.midnight ?? Date.parse(date))))
        if (starts) times.append(icon('right'))
        times.append(item)
        starts++
      }
      previous = here
    }
    const changes = starts-1
    const changing = changes>0
    if (!changing) times.firstChild.lastChild.textContent = 'Every week'
    row.classList.toggle('shifting',changing)
    row.append(edit,times)
    if (k===info.index) {
      const fixed = el('span','home-fixed')
      fixed.append(icon('lock'),'Fixed')
      row.append(fixed)
    } else if (info.weeks.every(week=>week.slot))
      row.append(el('span','home-count',changes ? changes+(changes===1 ? ' change' : ' changes') : 'Unchanged'))
    return {row,changing}
  }
  function table(info, people, ampm) {
    const head = el('thead')
    const names = el('tr')
    for (const name of ['UTC start',...people.map(p=>p.label)]) {
      const th = el('th','',name)
      th.scope = 'col'
      names.append(th)
    }
    head.append(names)
    const body = el('tbody')
    let previous
    for (const week of info.weeks) {
      const row = el('tr')
      const {slot} = week
      const utc = el('th','',slot?.at ?? 'Unresolved')
      utc.scope = 'row'
      utc.append(el('small','',slot ? readable(slot.start) : 'Local '+week.date))
      row.append(utc)
      if (!slot) {
        const warning = el('td','home-busy',problem(week))
        warning.colSpan = people.length
        row.append(warning)
      } else {
        for (const [k,{from,to,busy,outside}] of slot.rows.entries()) {
          const delta = previous ? localDelta(previous.rows[k].from,from) : 0
          const cell = el('td',busy ? 'home-busy' : outside ? 'out' : delta ? 'clock-change':'')
          cell.append(time(from.wall,ampm)+' – '+time(to.wall,ampm))
          if (delta) cell.append(el('b','shift-label',(delta>0?'+':'−')+Math.abs(delta)+' min'))
          const day = readable(from.midnight)+(from.midnight===to.midnight ? '' : ' → '+readable(to.midnight))
          const zone = offset(from.offset)+(from.offset===to.offset ? '' : ' → '+offset(to.offset))
          cell.append(el('small','',day+' · '+zone))
          if (busy) cell.append(el('small','','Busy'))
          if (outside) cell.append(el('small','',outside+' min outside'))
          row.append(cell)
        }
      }
      previous = slot
      body.append(row)
    }
    get('home-table').replaceChildren(head,body)
  }
  return function render(data,ampm) {
    const {homeInfo:info,plan,home} = data
    const {weeks,label,at,zone,fold} = info
    get('home-city').replaceChildren(...plan.people.map(p=>new Option(p.label,p.label)))
    get('home-city').value = label
    get('home-time').value = at
    get('home-add').disabled = plan.people.length===max
    get('home-format').textContent = ampm ? '12h':'24h'
    get('home-note').textContent = 'The first date follows '+zone+'. Each row shows when a new local start takes effect.'
    const repeated = weeks.filter(week=>week.candidates.length>1)
    get('home-fold-setting').hidden = !repeated.length
    get('home-candidates').replaceChildren(...repeated.map(({date,candidates})=>{
      const instants = candidates.map(ms=>new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC')
      return el('p','',date+' in '+label+' · First '+instants[0]+' · Second '+instants.at(-1))
    }))
    get('home-fold').value = fold
    const warnings = weeks.filter(week=>week.status!=='ok')
    get('home-alert').hidden = !warnings.length
    get('home-alert').replaceChildren(...warnings.map(week=>el('p','',week.date+' · '+problem(week))))
    get('home-repair').hidden = !data.repairInfo?.issues.length
    const rows = plan.people.map((p,k)=>summaryRow(p,k,info,ampm))
    get('home-changes').replaceChildren(...rows.map(item=>item.row))
    const transitions = weeks.filter(week=>week.offsetChanges.length)
    get('clock-details').hidden = !transitions.length
    get('clock-list').replaceChildren(...transitions.map(week=>{
      const changes = week.offsetChanges.map(change=>change.label+' '+offset(change.from)+' → '+offset(change.to))
      return el('p','','By '+readable(Date.parse(week.date))+' · '+changes.join(' · '))
    }))
    const changed = rows.filter(item=>item.changing).length
    get('home-title').textContent = weeks.some(week=>!week.slot) ? 'Check unresolved local times' :
      !changed ? 'Every location keeps the same start' : 'Local start changes in '+changed+' location'+(changed===1 ? '' : 's')
    get('home-status').textContent = home ? weeks.length+' meetings · '+plan.duration+' min each · '+
      (home.lost ? home.lost+' min outside shifts' : 'All meetings within working hours') :
      'Resolve every date before exporting this series.'
    get('home-copy').disabled = get('home-ics').disabled = !home
    table(info,plan.people,ampm)
  }
}
