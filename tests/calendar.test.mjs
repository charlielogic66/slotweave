import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MAX_CALENDAR_BYTES, calendarInstant, parseCalendar} from '../core/calendar.mjs'
import {calendar} from '../core/export.mjs'
import {build, busyRange} from '../core/plan.mjs'

const range = (start, end, timeZone = 'America/New_York') =>
  ({startMs:Date.parse(start), endMs:Date.parse(end), timeZone})
const march = range('2026-03-01', '2026-04-01')
const file = body => 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n' + body + '\r\nEND:VCALENDAR\r\n'
const event = body => 'BEGIN:VEVENT\n' + body + '\nEND:VEVENT'
const periods = body => 'BEGIN:VFREEBUSY\n' + body + '\nEND:VFREEBUSY'
const parse = (body, options = march) => parseCalendar(file(body), options)
const block = (start,end) => ({start:new Date(start).toISOString(),end:new Date(end).toISOString()})
const sample = name => readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8')

test('one-off example and FREEBUSY example clip to the requested weeks', () => {
  const june = range('2026-06-03', '2026-06-11')
  assert.deepEqual(parseCalendar(sample('calendar.ics'), june), {
    busy:[block('2026-06-03T13:00Z','2026-06-03T14:00Z'), block('2026-06-10T13:00Z','2026-06-10T14:00Z')],
    warnings:[]
  })
  assert.deepEqual(parseCalendar(sample('calendar-freebusy.ics'), june).busy, [
    block('2026-06-03T13:30Z','2026-06-03T14:00Z'), block('2026-06-10T13:15Z','2026-06-10T13:45Z')
  ])
  assert.equal(parseCalendar(sample('calendar.ics'), march).busy.length, 0)
})

test('weekly example holds local start across daylight saving and consumes the excluded date in COUNT', () => {
  const {busy,warnings} = parseCalendar(sample('calendar-weekly.ics'), range('2026-03-01','2026-05-01'))
  assert.deepEqual(busy.map(b => b.start.slice(0,16)), ['2026-03-04T17:00','2026-03-11T16:00',
    '2026-03-25T16:00','2026-04-01T16:00','2026-04-08T16:00'])
  assert.ok(busy.every(b => Date.parse(b.end) - Date.parse(b.start) === 3600000))
  assert.match(warnings.join(' '), /device time zone/)
})

test('Slotweave calendar exports round-trip without meeting titles or identifiers', () => {
  const {plan,chosen} = build(JSON.parse(sample('design.json')))
  const text = calendar({...plan,title:'Private meeting '.repeat(5)},chosen,'secret-id',march.startMs)
  const result = parseCalendar(text,{...busyRange(plan), timeZone:'Asia/Kathmandu'})
  assert.deepEqual(result, {busy:[block(chosen.start,chosen.end)],warnings:[]})
})

test('unfolds lines and ignores alarm durations, metadata, descriptions and attachments', () => {
  const body = event(['UID:secret', 'SUMMARY:secret', 'DESCRIPTION:private\r\n DTSTART:bad',
    'ATTACH:https://example.invalid/private', 'dtstart;tzid="Asia/Ka\r\n\tthmandu":20260309T120059',
    'duration:PT15M1S', 'BEGIN:VALARM', 'DURATION:PT1H', 'END:VALARM'].join('\r\n'))
  const parsed = parseCalendar('\uFEFF' + file(body),march)
  assert.deepEqual(parsed, {busy:[block('2026-03-09T06:15:59Z','2026-03-09T06:31:00Z')],warnings:[]})
  assert.throws(() => parse(event('DTSTART;TZID=Secret/Meeting:20260301T150000\nDURATION:PT1H')),
    e => /time zone/.test(e.message) && !/Secret|Meeting/.test(e.message))
})

test('UTC endpoints are exact, adjacent and overlapping periods merge, and touching the window does not count', () => {
  const body = ['20260305T110000Z/20260305T113000Z','20260305T104515Z/20260305T110000Z',
    '20260305T110015Z/20260305T114501Z','20260305T093000Z/20260305T100000Z',
    '20260305T120000Z/20260305T130000Z','20260305T115500Z/20260306T120000Z',
    '20260304T230000Z/20260305T101500Z']
    .map(period => event('DTSTART:' + period.replace('/','\nDTEND:'))).join('\n')
  assert.deepEqual(parse(body,range('2026-03-05T10:00Z','2026-03-05T12:00Z')).busy, [
    block('2026-03-05T10:00Z','2026-03-05T10:15Z'), block('2026-03-05T10:45:15Z','2026-03-05T11:45:01Z'),
    block('2026-03-05T11:55Z','2026-03-05T12:00Z')
  ])
})

test('transparent, cancelled, zero-length and tentative events have distinct effects', () => {
  const entry = 'DTSTART:20260309T120000Z\nDURATION:PT1H'
  const body = [event('STATUS:CANCELLED'),event(entry + '\nTRANSP:TRANSPARENT'),
    event('DTSTART:20260311T140000Z'),event('DTSTART:20260312T120000Z\nDURATION:PT1H\nSTATUS:TENTATIVE')]
  const {busy,warnings} = parse(body.join('\n'))
  assert.deepEqual(busy,[block('2026-03-12T12:00Z','2026-03-12T13:00Z')])
  assert.match(warnings[0],/zero minutes/)
})

test('all-day boundaries are exclusive local midnights across 23-hour and 25-hour days', () => {
  assert.deepEqual(parse(event('DTSTART;VALUE=DATE:20260308')).busy,
    [block('2026-03-08T05:00Z','2026-03-09T04:00Z')])
  assert.deepEqual(parse(event('DTSTART;VALUE=DATE:20261101\nDTEND;VALUE=DATE:20261102'),
    range('2026-10-31','2026-11-03')).busy,[block('2026-11-01T04:00Z','2026-11-02T05:00Z')])
  assert.deepEqual(parse(event('DTSTART;VALUE=DATE:20260301\nDURATION:P1W\nRRULE:FREQ=WEEKLY;COUNT=2')).busy,
    [block('2026-03-01T05:00Z','2026-03-15T04:00Z')])
})

test('floating start and nominal day use the selected location, elapsed hours retain real duration', () => {
  const start = 'DTSTART:20260307T100000\nDURATION:'
  const {busy,warnings} = parse(event(start+'P1DT30M'))
  assert.deepEqual(busy,[block('2026-03-07T15:00Z','2026-03-08T14:30Z')])
  assert.equal(warnings.length,1)
  assert.match(warnings[0],/selected location/)
  assert.deepEqual(parse(event(start+'PT24H')).busy,[block('2026-03-07T15:00Z','2026-03-08T15:00Z')])
})

test('weekly interval uses WKST with multiple weekdays, UNTIL is inclusive and EXDATE wins', () => {
  const body = event(['DTSTART:20260301T100000Z','DURATION:PT30M',
    'RRULE:FREQ=WEEKLY;BYDAY=SU,MO;WKST=SU;INTERVAL=2;UNTIL=20260330T100000Z',
    'EXDATE:20260301T100000Z,20260315T100000Z','EXDATE:20260316T100000Z'].join('\n'))
  assert.deepEqual(parse(body).busy.map(b=>b.start.slice(8,10)),['02','29','30'])
})

test('an unbounded daily rule starting years ago includes a carry-in and honors weekday filtering', () => {
  const body = event('DTSTART:20000103T233000Z\nDURATION:PT2H\nRRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR')
  assert.deepEqual(parse(body, range('2026-03-07','2026-03-10')).busy,[
    block('2026-03-07T00:00Z','2026-03-07T01:30Z'),block('2026-03-09T23:30Z','2026-03-10T00:00Z')
  ])
})

test('recurring all-day dates and date exceptions retain local midnight', () => {
  const body = event('DTSTART;VALUE=DATE:20260307\nRRULE:FREQ=DAILY;UNTIL=20260309\nEXDATE;VALUE=DATE:20260308')
  assert.deepEqual(parse(body).busy,[block('2026-03-07T05:00Z','2026-03-08T05:00Z'),
    block('2026-03-09T04:00Z','2026-03-10T04:00Z')])
})

test('an unrelated clock change outside the search window does not break an open rule', () => {
  const body = event('DTSTART;TZID=America/New_York:20260304T023000\nDURATION:PT30M\nRRULE:FREQ=DAILY')
  assert.deepEqual(parse(body,range('2026-03-07','2026-03-08')).busy,
    [block('2026-03-07T07:30Z','2026-03-07T08:00Z')])
  assert.deepEqual(parse(body,range('2026-03-09','2026-03-10')).busy,
    [block('2026-03-09T06:30Z','2026-03-09T07:00Z')])
  const fold = event('DTSTART;TZID=America/New_York:20261030T014500\nDURATION:PT30M\nRRULE:FREQ=DAILY')
  assert.throws(()=>parse(fold,range('2026-11-01T05:00Z','2026-11-01T06:10Z')),/Ambiguous/)
})

test('free/busy periods are UTC, accept durations and lists, and FREE never cancels busy time', () => {
  const body = periods(['DTSTART:20260301T000000Z','DTEND:20260401T000000Z',
    'FREEBUSY:20260301T030000Z/PT1H,\r\n 20260302T031500Z/20260302T040000Z',
    'FREEBUSY;FBTYPE=BUSY-UNAVAILABLE:20260302T040000Z/PT45M',
    'FREEBUSY;FBTYPE=FREE:20260301T000000Z/P1W'].join('\n'))
  assert.deepEqual(parse(body).busy,[block('2026-03-01T03:00Z','2026-03-01T04:00Z'),
    block('2026-03-02T03:15Z','2026-03-02T04:45Z')])
})

test('free/busy data must cover the window if declared and have valid periods', () => {
  for (const body of ['DTSTART:20260302T000000Z\nDTEND:20260401T000000Z\nFREEBUSY:20260303T030000Z/PT1H',
    'FREEBUSY:20260301T030000/PT1H','FREEBUSY:20260301T030000Z/20260301T020000Z',
    'FREEBUSY;FBTYPE=UNKNOWN:20260301T030000Z/PT1H','FREEBUSY:20260301T020000Z/',
    'RRULE:FREQ=DAILY\nFREEBUSY:20260301T030000Z/PT1H','DTSTART:20260301T000000Z'])
    assert.throws(()=>parse(periods(body)),undefined,body)
})

test('manual entries and imported events reject repeated or skipped clock times without guessing', () => {
  assert.equal(calendarInstant('2026-03-08T03:00','America/New_York'),'2026-03-08T07:00:00.000Z')
  assert.equal(calendarInstant('2026-03-08T02:01:23','UTC'),'2026-03-08T02:01:23.000Z')
  assert.throws(()=>calendarInstant('2026-03-08T02:30','America/New_York'),/does not exist/)
  assert.throws(()=>calendarInstant('2026-11-01T01:30','America/New_York'),/Ambiguous/)
  assert.throws(()=>calendarInstant('2026-04-05T01:45','Australia/Lord_Howe'),/Ambiguous/)
  assert.throws(()=>calendarInstant('2026-02-29T03:00','UTC'))
  assert.throws(()=>calendarInstant('2026-03-08T02:01Z','UTC'))
  assert.throws(()=>parse(event('DTSTART;TZID=America/New_York:20260307T023000\nDURATION:PT1H\nRRULE:FREQ=DAILY')),/does not exist/)
})

test('one bad event aborts a file, even after a valid event', () => {
  const valid = 'DTSTART:20260309T120000Z\nDURATION:PT1H'
  const invalid = ['DURATION:PT1H','DTSTART:20260229T050000Z','DTSTART:20260101T240000Z',
    'DTSTART;VALUE=DATE:20260309T120000Z','DTSTART;TZID=America/New_York:20260309T120000Z',
    'DTSTART;TZID=CST:20260309T120000','DTSTART:20260309T120000Z\nDURATION;VALUE=TEXT:PT1H',
    'DTSTART:20260309T120000Z\nRRULE:FREQ=YEARLY',
    'DTSTART:20260309T120000Z\nDTEND:20260309T115959Z','DTSTART:20260309T120000Z\nDTEND;VALUE=DATE:20260310',
    'DTSTART;VALUE=DATE:20260309\nDURATION:PT1H','DTSTART:20260309T120000Z\nDURATION:P0D',
    ...['DTSTART:20260309T120000Z','DTEND:20260309T130000Z','RRULE:FREQ=MONTHLY',
      'RRULE:FREQ=WEEKLY;COUNT=0','RRULE:FREQ=DAILY;COUNT=2;UNTIL=20260310T100000Z',
      'RRULE:FREQ=WEEKLY;BYDAY=TU','RRULE:FREQ=DAILY;INTERVAL=-1','RRULE:FREQ=WEEKLY;BYSETPOS=1',
      'RRULE:FREQ=DAILY;UNTIL=20260310T120000','RRULE:FREQ=DAILY;FREQ=WEEKLY','RRULE:FREQ=DAILY\nRRULE:FREQ=WEEKLY',
      'RDATE:20260409T120000Z','RECURRENCE-ID:20260309T120000Z','EXDATE;VALUE=DATE:20260309','TRANSP:TYPO']
      .map(extra=>valid+'\n'+extra)]
  for (const body of invalid) assert.throws(()=>parse(event(valid)+'\n'+event(body)),undefined,body)
})

test('malformed boundaries, unknown components, invalid limits and excessive expansion fail closed', () => {
  const text = file(event('DTSTART;VALUE=DATE:20260304'))
  for (const bad of [text + text,text.slice(0,-15),text.replace('END:VEVENT','END:VFREEBUSY'),
    text.replace('VERSION:2.0','VERSION:1.0'),text.replace('VERSION:2.0','METHOD:REQUEST'),
    text.replace('VERSION:2.0','METHOD:REPLY'),
    file('BEGIN:VUNKNOWN\nEND:VUNKNOWN'),file(''),null]) assert.throws(()=>parseCalendar(bad,march))
  for (const options of [{},{...march,endMs:march.startMs},{...march,timeZone:'Missing/Zone'},
    {...march,startMs:0},{...march,endMs:Infinity},{...march,startMs:0.1}])
    assert.throws(()=>parseCalendar(text,options))
  assert.throws(()=>parseCalendar(text+'é'.repeat(MAX_CALENDAR_BYTES/2),march),/2 MiB/)
  const repeat = event('DTSTART:20260301T120000Z\nDURATION:PT1H\nRRULE:FREQ=DAILY')
  assert.throws(()=>parse((repeat+'\n').repeat(330)),/Too many busy periods/)
})
