import { DAY, STEP, MINUTE, isoDay, offset, readable, time } from '../core/clock.mjs'

// Keep the original appointments visible, even when one date has no solution.
// An incomplete proposal can be inspected but never copied or downloaded.
export function repairPanel(doc, {el, icon, max, onEdit, onStarts, onShorter}) {
  const get = id => doc.getElementById(id)
  const dates = get('review-dates')
  const dialog = get('confirmed')
  const inputs = get('originals')
  let data, weeks, index, ampm
  const duration = slot => (slot.end-slot.start)/MINUTE
  const localRange = ({from,to}, proposed) => {
    const range = el('td',proposed ? 'proposed' : '')
    range.append(el('b','',time(from.wall,ampm)+' – '+time(to.wall,ampm)))
    const changed = from.offset !== to.offset ? ' → '+offset(to.offset) : ''
    const crossed = from.midnight !== to.midnight ? ' → '+readable(to.midnight) : ''
    range.append(el('small','',readable(from.midnight)+crossed+' · '+offset(from.offset)+changed))
    return range
  }

  function personRow(row, k, after) {
    const tr = el('tr')
    const person = el('th')
    person.scope = 'row'
    const button = el('button','location')
    button.setAttribute('aria-label','Edit '+row.person.label)
    button.title = row.person.zone+' · '+row.person.start+'–'+row.person.end
    button.onclick = ()=>onEdit(k)
    button.append(el('span','',row.person.label),icon('edit'))
    person.append(button)
    const reason = []
    if (row.busy) reason.push('Busy')
    if (row.outside) reason.push(row.outside+' min outside shift')
    const before = localRange(row,false)
    if (reason.length) {
      before.classList.add('clash')
      person.append(el('small','clash',reason.join(' · ')))
    }
    tr.append(person,before,after ? localRange(after.rows[k],true) : el('td','no-fit','No opening'))
    return tr
  }

  function inspect(i) {
    index = i
    const {before,after,issue} = weeks[i]
    for (const [k,button] of [...dates.children].entries()) button.setAttribute('aria-pressed',k === i)
    get('review-day').textContent = 'Week '+(i+1)+' of '+data.weeks+' · '+readable(before.start)+', '+isoDay(before.start).slice(0,4)
    const title = get('review-time')
    title.replaceChildren(el('span','',before.at))
    let reason = 'This meeting still fits everyone’s working hours and avoids all busy blocks.'
    if (issue) {
      const busy = before.rows.filter(row=>row.busy).map(row=>row.person.label)
      const outside = before.rows.filter(row=>row.outside).map(row=>row.person.label)
      const reasons = []
      const block = busy.length === 1 && data.plan.people.find(p=>p.label===busy[0]).busy.find(b=>
        Date.parse(b.start)<before.end && Date.parse(b.end)>before.start)
      if (block && isoDay(block.start) === issue.date && isoDay(block.end) === issue.date) {
        const clock = value=>value.slice(11,-1).replace(/\.000$/, '').replace(/:00$/, '')
        reasons.push(busy[0]+' is busy from '+clock(block.start)+' to '+clock(block.end)+' UTC.')
      } else if (busy.length) reasons.push('Busy at the confirmed time in '+busy.join(', ')+'.')
      if (outside.length) reasons.push('Outside working hours in '+outside.join(', ')+'.')
      if (!after) reasons.push('No '+data.plan.duration+' min opening fits everyone on this date in '+(data.homeInfo?.label ?? 'UTC')+'.')
      else {
        const crossed = isoDay(after.start) !== issue.date
        if (crossed || after.at !== before.at) title.append(' → ',el('strong','',(crossed ? readable(after.start)+' ' : '')+after.at))
        reasons.push('This is the closest '+duration(after)+' min opening for everyone.')
      }
      reason = reasons.join(' ')
    }
    title.append(' UTC')
    if (issue && after) {
      const delta = issue.deltaMinutes
      const shift = delta ? Math.abs(delta)+' min '+(delta>0 ? 'later' : 'earlier') : 'Same start'
      const shorter = issue.shorter ? ' · '+duration(before)+' → '+duration(after)+' min' : ''
      title.append(el('span','delta',shift+shorter))
    } else title.append(el('span',after ? 'kept':'no-fit',after ? 'Unchanged':'Unresolved'))
    get('review-reason').textContent = reason
    get('impact-rows').replaceChildren(...before.rows.map((row,k)=>personRow(row,k,after)))
  }

  function dateButton({before,after,issue},i) {
    const style = !after ? 'unresolved' : issue ? 'moved' : 'unchanged'
    const button = el('button',style)
    const label = el('span','',readable(after?.start ?? before.start))
    const start = el('strong','',after?.at ?? before.at)
    const status = el('small')
    const state = !after ? 'No fit' : !issue ? 'Kept' : issue.shorter ? duration(after)+' min' :
      (issue.deltaMinutes>0 ? '+' : '−')+Math.abs(issue.deltaMinutes)+' min'
    status.append(icon(!after ? 'busy-icon' : issue ? 'dial' : 'done'),state)
    button.append(label,start,status)
    button.setAttribute('aria-controls','local-impact')
    button.onclick = ()=>inspect(i)
    return button
  }

  function alternatives() {
    const info = data.repairInfo
    const n = info.failedDates.length
    const approved = info.shortened > 0
    const options = info.issues.filter(item=>item.shorter)
    const canShorten = !!info.shorter && !approved
    get('shorter').hidden = !n && !approved
    get('try-shorter').hidden = !approved && !canShorten
    get('try-shorter').textContent = approved ? 'Undo shortening' :
      options.length === 1 ? 'Try '+options[0].shorter+' min' : 'Try shorter meetings'
    get('try-shorter').onclick = ()=>onShorter(!approved)
    if (n && !canShorten) {
      const impossible = info.issues.filter(item=>!item.after && !item.shorter)
      const dates = impossible.map(({date,before})=>data.homeInfo ?
        isoDay(before.rows[data.homeInfo.index].from.midnight) : date)
      get('shorter-note').textContent = 'No shared opening on '+dates.join(', ')+
        ' in '+(data.homeInfo?.label ?? 'UTC')+'. Check busy times or edit working hours before sharing.'
    } else {
      const labels = options.map(item=>readable(item.suggestion.start)+' at '+item.suggestion.at+' UTC ('+item.shorter+' min)')
      get('shorter-note').textContent = (approved ? 'Shortened only ' : 'Shorten only ')+labels.join(', ')+(approved ? '.' : '?')
    }
  }

  function compare() {
    const {kept,moved,failedDates,shortened,original} = data.repairInfo
    const failed = failedDates.length
    const title = [kept+' unchanged']
    if (moved) title.push(moved+(shortened ? ' changed':' moved'))
    if (failed) title.push(failed+' unresolved')
    get('repair-title').textContent = title.join(' · ')
    let note = 'Select a date to check local times.'
    if (data.homeInfo) {
      note = 'Confirmed at '+data.homeInfo.at+' in '+data.homeInfo.label+'. Changes stay on the original date there.'
    } else if (data.fixed && !data.fixed.conflicts) {
      const at = data.fixed.slots[0].at
      const count = original.filter(slot=>slot.at!==at).length
      if (count > moved) note = 'Fixed UTC would move '+(count===data.weeks ? 'all ' : '')+
        count+' meeting'+(count===1 ? '' : 's')+' to '+at+'.'
    }
    get('repair-compare').textContent = 'Weekly starts in UTC. '+note
    get('change-title').textContent = failed ? 'Resolve every date to share changes' :
      !moved ? 'No changes to share' : 'Share '+moved+' changed meeting'+(moved===1 ? '' : 's')
    get('save-changes').disabled = get('copy-changes').disabled = !!failed || !moved
  }

  get('edit-starts').onclick = ()=>{
    get('usual').value = weeks[0].before.at
    inputs.replaceChildren(...weeks.map(({before})=>{
      const label = el('label','bar',readable(before.start)+', '+isoDay(before.start).slice(0,4))
      const field = el('select')
      for (let i=0;i<DAY;i+=STEP) field.append(new Option(time(i)))
      field.value = before.at
      label.append(field)
      return label
    }))
    dialog.showModal()
  }
  get('set-all').onclick = ()=>{
    for (const field of inputs.querySelectorAll('select')) field.value = get('usual').value
  }
  get('confirmed-form').onsubmit = event=>{
    event.preventDefault()
    onStarts([...inputs.querySelectorAll('select')].map(field=>field.value))
    dialog.close()
  }
  get('repair-add').onclick = ()=>onEdit(-1)

  function render(next, format) {
    const keepSelection = next === data
    data = next
    ampm = format
    get('repair-format').textContent = ampm ? '12h':'24h'
    get('repair-add').disabled = data.plan.people.length === max
    get('edit-starts').hidden = !!data.homeInfo
    get('edit-home').hidden = !data.homeInfo
    const {original,issues} = data.repairInfo
    weeks = original.map(before=>{
      const issue = issues.find(entry=>entry.date===isoDay(before.start))
      return {before,issue,after:issue ? issue.after : before}
    })
    compare()
    dates.replaceChildren(...weeks.map(dateButton))
    alternatives()
    const failed = weeks.findIndex(week=>!week.after)
    const moved = weeks.findIndex(week=>week.issue)
    inspect(keepSelection ? index : failed>=0 ? failed : Math.max(0,moved))
  }
  return {render,current:()=>weeks[index].before}
}
