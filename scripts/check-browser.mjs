#!/usr/bin/env node
// Optional end-to-end check against the built HTML, using local playwright-core.
// See docs/busy-ui.md. All test calendars are synthetic.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const file = new URL('../dist/slotweave.html',import.meta.url)
const sample = name => readFileSync(new URL('../examples/'+name,import.meta.url))
const upload = (name,buffer) => ({name,buffer,mimeType:name.endsWith('.ics')?'text/calendar':'application/json'})

async function checkPlanner(browser, width) {
  const page = await browser.newPage({
    viewport:{width,height:width>900?1080:844}, hasTouch:width<700,
    timezoneId:'Asia/Tokyo', offline:true
  })
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',request=>{ if (/^https?:/.test(request.url())) errors.push('Unexpected network request') })
  page.setDefaultTimeout(5000)
  const byId = id=>page.locator('#'+id)
  const click = id=>width<700 ? byId(id).tap() : byId(id).click()
  const text = id=>byId(id).innerText()
  const load = async plan=>{
    await byId('file').setInputFiles(upload('plan.json',Buffer.from(JSON.stringify(plan))))
    await page.getByText('Plan opened',{exact:true}).waitFor()
  }
  const download = async id=>{
    const [d] = await Promise.all([page.waitForEvent('download'),click(id)])
    return readFileSync(await d.path(),'utf8')
  }
  const fits = async ()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  await page.goto(file.href)
  await fits()
  await click('try-busy')
  assert.match(await text('busy-report'),/23 of 96 starts blocked/)
  assert.equal(await byId('at').inputValue(),'14:00')
  assert.equal(await page.locator('.track .busy').count(),3)
  assert.ok(await byId('share').isDisabled())
  await byId('at').selectOption('13:00')
  assert.ok(await byId('ics').isDisabled() && await byId('times').isDisabled())
  assert.match(await text('status'),/New York/)
  await click('weekly')
  await page.locator('[data-mode="pinned"]').click()
  assert.match(await text('unavailable'),/2026-06-03/)
  assert.ok(await byId('series-ics').isDisabled())
  await byId('pin').selectOption('14:00')
  assert.equal(await page.locator('#occurrences tbody tr').count(),6)
  assert.equal((await download('series-ics')).match(/BEGIN:VEVENT/g).length,6)
  await fits()

  // Edit in participant time even when the browser is in another time zone.
  await load(JSON.parse(sample('design.json')))
  await byId('single').waitFor()
  await click('busy')
  await byId('block-start').fill('2026-06-03T09:00')
  await byId('block-end').fill('2026-06-03T10:00')
  await page.locator('#block button').click()
  assert.match(await text('blocks'),/09:00 – 10:00/)
  await byId('busy-zone').selectOption('UTC')
  assert.match(await text('blocks'),/13:00 – 14:00/)
  await page.locator('#blocks button').click()
  assert.equal(await text('busy-total'),'0 blocks')
  await byId('calendar-file').setInputFiles(upload('bad.ics',Buffer.from('bad calendar')))
  await page.locator('#import-result.error').waitFor()
  assert.match(await text('import-result'),/Calendar unchanged/)
  await byId('calendar-file').setInputFiles(upload('studio.ics',sample('calendar.ics')))
  await page.locator('#blocks li').waitFor()
  assert.match(await text('blocks'),/13:00 – 14:00/)
  assert.ok(await byId('busy-panel').evaluate(node=>node.clientWidth===node.scrollWidth))
  await click('apply-busy')
  assert.match(await text('busy-report'),/7 of 96 starts blocked/)
  assert.equal(await byId('at').inputValue(),'14:00')
  const json = await download('save')
  const saved = JSON.parse(json)
  assert.equal(saved.people[0].busy.length,1)
  assert.equal(saved.people[0].calendarRange.end,'2026-06-04T00:45:00.000Z')
  assert.doesNotMatch(json,/Design studio booked|studio\.ics|@slotweave/)
  assert.doesNotMatch(await download('ics'),/Design studio booked|20260603T130000Z|calendarRange/)
  await click('weekly')
  assert.ok(await byId('coverage').isVisible())
  await click('series-copy')
  assert.equal(await page.evaluate(()=>document.activeElement.id),'reimport')
  await click('reimport')
  await byId('calendar-file').setInputFiles(upload('studio.ics',sample('calendar.ics')))
  await page.locator('#blocks li').nth(1).waitFor()
  await click('apply-busy')
  assert.ok(await byId('coverage').isHidden())
  await click('busy')
  await click('clear-blocks')
  await page.keyboard.press('Escape')
  assert.match(await text('busy-count'),/2 blocks/)

  // An entire UTC day can be unavailable, even outside all shifts.
  const blocked = {start:'2026-06-03T00:00Z',end:'2026-06-04T00:00Z'}
  saved.people[0].busy = [blocked]
  await load(saved)
  await byId('single').waitFor()
  assert.match(await text('busy-report'),/96 of 96/)
  assert.ok(await byId('ics').isDisabled())
  await click('weekly')
  assert.match(await text('unavailable'),/No series fits/)
  assert.ok(await byId('series-ics').isDisabled())
  await click('once')
  await click('best')
  assert.equal(await byId('date').inputValue(),'2026-06-04')
  assert.ok(await byId('coverage').isVisible())
  await click('dismiss')
  await click('busy')
  await click('clear-blocks')
  await click('apply-busy')
  assert.ok(await byId('share').isEnabled())
  await fits()
  const fixed = JSON.parse(sample('design.json'))
  fixed.repeat = {weeks:2,strategy:'fixed'}
  fixed.people[0].busy = [
    {start:'2026-06-03T00:00Z', end:'2026-06-03T23:45Z'},
    {start:'2026-06-10T01:00Z', end:'2026-06-11T00:00Z'}
  ]
  await load(fixed)
  await byId('unavailable').waitFor()
  assert.match(await text('unavailable'),/No single UTC start/)
  await page.locator('[data-mode="rotating"]').click()
  assert.equal(await page.locator('#occurrences tbody tr').count(),2)
  assert.equal(await byId('series-ics').isDisabled(),false)
  assert.deepEqual(errors,[])
  await page.close()
  console.log('Passed offline browser checks at '+width+' px')
}

const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
try {
  for (const width of [1440,390,320]) await checkPlanner(browser,width)
} finally { await browser.close() }
