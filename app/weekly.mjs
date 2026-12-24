import { nightMinutes, nightAtLocation } from '../core/series.mjs'
import { offset, time, readable } from '../core/clock.mjs'

// Keep rendering independent from search. Switching among already calculated
// options should require no new time-zone lookups or optimization passes.
const modes = [
  ['rotating','Rotation','Spread extra time across locations while keeping the same weekly conflict counts and total minutes outside shifts.'],
  ['daytime','Avoid nights','Minimize time outside shifts between midnight and 06:00 local, even if more people have to join outside their shifts.'],
  ['fixed','Fixed UTC','Use a single UTC start across the full series, minimizing conflicts first, then total time outside shifts.'],
  ['naive','Weekly picks','Choose the top suggestion for each week independently, with no memory of earlier weeks.'],
  ['pinned','Pinned','Try your own UTC start for every week, including the weeks when local clocks change.']
]

function spanTime(mins) {
  if (mins < 60) return mins + ' min'
  return Math.floor(mins/60) + 'h' + (mins%60 ? ' '+mins%60+'m' : '')
}

export function weeklyPanel(doc, controls) {
  const {el, icon, onMode, onEdit} = controls
  const get = name => doc.getElementById(name)
  const cards = modes.map(([key,label])=>{
    const button = el('button')
    button.dataset.mode = key
    button.onclick = ()=>onMode(key)
    get('strategies').append(button)
    return {button,key,label}
  })

  function cityButton(person, i) {
    const city = el('button','location')
    city.setAttribute('aria-label','Edit '+person.label)
    city.onclick = () => onEdit(i)
    city.append(el('span','',person.label),icon('edit'))
    city.title = person.zone + ' · ' + person.start + '–' + person.end
    return city
  }

  function unavailable(data, key) {
    let message
    if (data.blockedDates.length) {
      message = 'No series fits. Every start is blocked on ' + data.blockedDates.join(', ') +
        ' UTC. Change the dates, shorten the meeting or edit busy time.'
    } else if (key === 'pinned') {
      message = data.plan.at + ' UTC overlaps busy time on ' + data.pinnedBlockedDates.join(', ') +
        '. Choose a different pin or strategy.'
    } else {
      message = 'No single UTC start is open every week. Try Rotation or Weekly picks, or edit busy time.'
    }
    get('unavailable').textContent = message
    get('workload-title').textContent = 'Team schedules'
    get('outcome').textContent = 'Choose a location to edit its work hours.'
    get('bars').replaceChildren(...data.plan.people.map((person,i) => {
      const row = el('div','burden')
      const n = person.busy?.length ?? 0
      row.append(cityButton(person,i),el('span','comparison',n+(n===1?' busy block':' busy blocks')))
      return row
    }))
    get('occurrences').replaceChildren()
    get('night-alert').hidden = true
  }

  function compare(data, key) {
    get('workload-title').textContent = 'Time outside working hours'
    const chosen = data[key]
    const reference = data.naive
    const difference = reference.worst - chosen.worst
    get('outcome').textContent = key === 'naive' ? 'Independent picks give one location up to '+spanTime(chosen.worst)+' outside.' :
      difference === 0 ? 'The largest total matches the weekly picks.' :
      'Largest total '+(difference>0 ? 'falls' : 'rises')+' from '+spanTime(reference.worst)+' to '+spanTime(chosen.worst)+'.'
    const ceiling = Math.max(chosen.worst,reference.worst,1)
    const rail = minutes => {
      const track = el('div','rail')
      const fill = el('span')
      fill.style.width = minutes/ceiling*100+'%'
      track.append(fill)
      return track
    }
    get('bars').replaceChildren(...data.plan.people.map((person,i)=>{
      const row = el('div','burden')
      const rails = el('div','rails')
      rails.setAttribute('aria-hidden','true')
      rails.append(rail(chosen.totals[i]))
      const values = el('div','comparison',spanTime(chosen.totals[i]))
      if (key !== 'naive') {
        rails.append(rail(reference.totals[i]))
        values.append(el('span','','vs '+spanTime(reference.totals[i])))
      }
      row.append(cityButton(person,i),rails,values)
      return row
    }))
    get('baseline').hidden = key === 'naive'
  }

  function localTable(data,key,ampm,nights) {
    const {slots,changes} = data[key]
    const dates = readable(slots[0].start)+' – '+readable(slots.at(-1).start)
    get('dates').textContent = dates
    get('summary').textContent = data.weeks+' meetings · '+data.plan.duration+' min each · '+
      (changes ? changes+' UTC start change'+(changes===1?'':'s') : 'Every week at '+slots[0].at+' UTC')
    const head = el('thead')
    const names = el('tr')
    for (const name of ['Start · UTC',...data.plan.people.map(p=>p.label)]) {
      const th = el('th','',name)
      th.scope = 'col'
      names.append(th)
    }
    head.append(names)
    const body = el('tbody')
    for (const s of slots) {
      const row = el('tr')
      const utc = el('th','',s.at)
      utc.scope = 'row'
      utc.append(el('small','',readable(s.start)))
      row.append(utc)
      for (const [k,{from,to,outside}] of s.rows.entries()) {
        const clock = time(from.wall,ampm)+' – '+time(to.wall,ampm)
        const cell = el('td',outside?'out':'',clock)
        const crossed = from.midnight!==to.midnight ? ' → '+readable(to.midnight) : ''
        const change = from.offset!==to.offset ? ' → '+offset(to.offset) : ''
        cell.append(el('small','',readable(from.midnight)+crossed+' · '+offset(from.offset)+change))
        if (outside) {
          const night = nightAtLocation(s,k)
          const detail = night ? ' · '+night+' at night' : ''
          cell.append(el('small','',outside+' min outside'+detail))
        }
        row.append(cell)
      }
      body.append(row)
    }
    const warning = get('night-alert')
    warning.hidden = !nights[key]
    if (nights[key]) {
      const message = spanTime(nights[key])+' outside shifts between midnight and 06:00 across all locations.'
      const change = data.daytime.lost - data[key].lost
      const alternative = change === 0 ? 'the same total time outside shifts' :
        spanTime(Math.abs(change))+(change>0 ? ' more' : ' less')+' total time outside shifts'
      warning.textContent = message+(nights.daytime < nights[key] ?
        ' Avoid nights gives '+spanTime(nights.daytime)+' at night with '+alternative+'.' : '')
    }
    get('occurrences').replaceChildren(head,body)
    get('series-format').textContent = ampm ? '12h':'24h'
  }

  return function render(data,key,ampm) {
    const nights = {}
    for (const card of cards) {
      const active = card.key === key
      const choice = data[card.key]
      const name = el('span','name',card.label)
      if (active) name.append(icon('done'))
      card.button.setAttribute('aria-pressed',active)
      card.button.classList.toggle('blocked',!choice)
      if (!choice) {
        const reason = data.blockedDates.length ? 'Full date blocked' :
          card.key === 'pinned' ? data.plan.at+' UTC overlaps busy time' : 'No common start'
        card.button.replaceChildren(name,el('span','value','Unavailable'),el('small','',reason))
        continue
      }
      const value = el('span','value')
      value.append(el('strong','',spanTime(choice.worst)),'max outside')
      nights[card.key] = choice.slots.reduce((v,s)=>v+nightMinutes(s),0)
      const detail = spanTime(choice.lost)+' total · '+spanTime(nights[card.key])+' at night'
      const shifts = choice.changes+' UTC change'+(choice.changes===1?'':'s')
      card.button.replaceChildren(name,value,el('small','',detail),el('small','',shifts))
      if (active) get('key-mode').textContent = card.label
    }
    get('pin-setting').hidden = key !== 'pinned'
    get('pin').value = data.plan.at
    const limit = key === 'rotating' && data.truncated ? ' Search limit reached. A better rotation may exist.' : ''
    get('explain').textContent = modes.find(item=>item[0]===key)[2]+limit
    const ready = !!data[key]
    get('unavailable').hidden = ready
    get('chart-key').hidden = get('series-actions').hidden = get('weekly-table').hidden = !ready
    get('series-copy').disabled = get('series-ics').disabled = !ready
    get('more').disabled = data.plan.people.length === controls.max
    if (!ready) return unavailable(data,key)
    compare(data,key)
    localTable(data,key,ampm,nights)
  }
}
