import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../', import.meta.url)

function run(args, input = '') {
  const result = spawnSync(process.execPath, ['scripts/plan.mjs', ...args], {
    cwd: root, encoding: 'utf8', input
  })
  if (result.error) throw result.error
  return result
}

function calendarPath(t) {
  const dir = mkdtempSync(join(tmpdir(), 'slotweave-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return join(dir, 'team review.ics')
}

test('help and the design review work without installation', () => {
  const help = run(['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /--ics PATH/)
  const review = run(['examples/design.json'])
  assert.equal(review.status, 0, review.stderr)
  assert.match(review.stdout, /2026-06-03 13:00 UTC/)
  assert.match(review.stdout, /Helsinki .*16:00 – 17:00/)
  assert.match(review.stdout, /15:00 .*Within all working hours/)
})

test('stdin supports pinned starts with conflicts, separate from the ranked picks', () => {
  const plan = JSON.parse(readFileSync(new URL('examples/design.json', root), 'utf8'))
  const result = run(['-', '--json'], JSON.stringify({ ...plan, at: '12:45' }))
  assert.equal(result.status, 0, result.stderr)
  const { chosen, picks } = JSON.parse(result.stdout)
  assert.equal(chosen.conflicts, 1)
  assert.equal(chosen.outsideMinutes, 15)
  assert.equal(chosen.people[0].outsideMinutes, 15)
  assert.deepEqual(picks.map(p => p.at), ['13:00', '14:00', '15:00'])
})

test('both exports honor a pinned time across a repeated hour and protect existing files', t => {
  const path = calendarPath(t)
  const result = run(['examples/dst.json', '--json', '--ics', path])
  assert.equal(result.status, 0, result.stderr)
  const { chosen } = JSON.parse(result.stdout)
  const [ny] = chosen.people
  assert.equal(ny.start.time, ny.end.time)
  assert.deepEqual([ny.start.offsetMinutes, ny.end.offsetMinutes], [-240, -300])
  const content = readFileSync(path, 'utf8')
  assert.match(content, /DTSTART:20261101T053000Z\r\nDTEND:20261101T063000Z/)
  const retry = run(['--ics', path, 'examples/design.json'])
  assert.equal(retry.status, 1)
  assert.equal(retry.stdout, '')
  assert.match(retry.stderr, /already exists/)
  assert.equal(readFileSync(path, 'utf8'), content)
})

test('an overnight shift and a date line crossing retain the correct local dates', () => {
  const overnight = run(['examples/night-shift.json', '--json'])
  assert.equal(overnight.status, 0, overnight.stderr)
  const { chosen } = JSON.parse(overnight.stdout)
  assert.equal(chosen.end, '2026-01-10T00:30:00.000Z')
  assert.equal(chosen.conflicts, 0)
  const pacific = run(['examples/date-line.json', '--json'])
  assert.equal(pacific.status, 0, pacific.stderr)
  const { people } = JSON.parse(pacific.stdout).chosen
  assert.equal(people[0].start.time, people[1].start.time)
  assert.deepEqual(people.map(p => p.start.date), ['2026-06-01', '2026-06-02'])
})

test('bad arguments and invalid plans fail before creating an event', t => {
  const path = calendarPath(t)
  for (const [args, input, message] of [
    [[], '', /one plan/],
    [['--bad'], '', /--bad/],
    [['examples/design.json', '--ics'], '', /--ics/],
    [['-', '--ics', path], '{', /Invalid JSON/],
    [['-', '--ics', path], '{"date":"2026-02-29"}', /valid date/]
  ]) {
    const result = run(args, input)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, message)
    assert.equal(existsSync(path), false)
  }
})

test('weekly review reports costs for every strategy and exports only the selected occurrences', t => {
  const path = calendarPath(t)
  const result = run(['examples/rotation.json', '--json', '--ics', path])
  assert.equal(result.status, 0, result.stderr)
  const { strategy, weeks, comparison, truncated, chosen } = JSON.parse(result.stdout)
  assert.equal(weeks, 6)
  assert.equal(chosen.length, weeks)
  assert.equal(typeof truncated, 'boolean')
  assert.equal(strategy, 'rotating')
  assert.equal(comparison.pinned, undefined)
  assert.equal(new Set(comparison.fixed.starts).size, 1)
  const selected = comparison[strategy]
  assert.deepEqual(selected.starts, chosen.map(s => s.at))
  const totals = selected.people.map((_, i) => chosen.reduce((total, s) => total + s.people[i].outsideMinutes, 0))
  assert.deepEqual(selected.people.map(p => p.outsideMinutes), totals)
  assert.equal(selected.worstOutsideMinutes, Math.max(...totals))
  assert.equal(selected.outsideMinutes, totals.reduce((a, b) => a + b))
  assert.equal(selected.conflicts, chosen.reduce((sum, s) => sum + s.conflicts, 0))
  assert.equal(selected.changes, chosen.filter((s, i) => i && chosen[i - 1].at !== s.at).length)
  assert.ok(selected.worstOutsideMinutes <= comparison.naive.worstOutsideMinutes)

  const ics = readFileSync(path, 'utf8')
  const stamp = iso => iso.replace(/[-:]/g, '').replace('.000', '')
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, weeks)
  assert.equal(new Set(ics.match(/^UID:.+/gm)).size, weeks)
  for (const slot of chosen) {
    assert.ok(ics.includes('DTSTART:' + stamp(slot.start) + '\r\nDTEND:' + stamp(slot.end)))
  }
})

test('saved repetition overrides a time pin, individual flags override saved fields', () => {
  const plan = JSON.parse(readFileSync(new URL('examples/dst.json', root), 'utf8'))
  const input = JSON.stringify({ ...plan, repeat: { weeks: 3, strategy: 'naive' } })
  const shorter = run(['-', '--weeks', '2', '--json'], input)
  assert.equal(shorter.status, 0, shorter.stderr)
  const report = JSON.parse(shorter.stdout)
  assert.equal(report.weeks, 2)
  assert.equal(report.strategy, 'naive')
  const fixed = run(['-', '--strategy', 'fixed', '--json'], input)
  assert.equal(fixed.status, 0, fixed.stderr)
  const other = JSON.parse(fixed.stdout)
  assert.equal(other.weeks, 3)
  assert.equal(other.strategy, 'fixed')

  const invalid = run(['-', '--json'], JSON.stringify({ ...plan, repeat: { weeks: 2 } }))
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.match(invalid.stderr, /strategy/)
})

test('series pin preserves UTC through a clock change and honors explicit strategy overrides', () => {
  const pinned = run(['examples/dst.json', '--weeks', '2', '--json'])
  assert.equal(pinned.status, 0, pinned.stderr)
  const { chosen, strategy, comparison } = JSON.parse(pinned.stdout)
  assert.equal(strategy, 'pinned')
  assert.deepEqual(chosen.map(s => s.start), ['2026-11-01T05:30:00.000Z', '2026-11-08T05:30:00.000Z'])
  assert.deepEqual(chosen.map(s => s.people[0].start.time), ['01:30', '00:30'])
  const override = run(['examples/dst.json', '--weeks', '2', '--strategy', 'fixed', '--json'])
  assert.equal(override.status, 0, override.stderr)
  const fixed = JSON.parse(override.stdout)
  assert.equal(fixed.strategy, 'fixed')
  assert.deepEqual(fixed.comparison, comparison)
  assert.deepEqual(fixed.chosen.map(s => s.at), comparison.fixed.starts)
})

test('daytime exports its own UTC schedule and discloses the cost of avoiding nights', t => {
  const path = calendarPath(t)
  const args = ['examples/rotation.json', '--strategy', 'daytime']
  const result = run([...args, '--json', '--ics', path])
  assert.equal(result.status, 0, result.stderr)
  const { strategy, comparison, chosen } = JSON.parse(result.stdout)
  assert.equal(strategy, 'daytime')
  assert.equal(comparison.rotating.nightMinutes, 360)
  assert.equal(comparison.daytime.nightMinutes, 0)
  assert.equal(comparison.daytime.outsideMinutes, 720)
  assert.deepEqual(chosen.map(s => s.at), comparison.daytime.starts)
  assert.equal(chosen[0].people[0].start.date, '2026-03-03')
  const content = readFileSync(path, 'utf8')
  const starts = [...content.matchAll(/^DTSTART:(\d{8}T\d{6}Z)/gm)].map(match => match[1])
  assert.deepEqual(starts, chosen.map(s => s.start.replace(/[-:]/g, '').replace('.000', '')))

  const table = run(args)
  assert.equal(table.status, 0, table.stderr)
  assert.match(table.stdout, /daytime\s+360\s+720\s+0\s+12\s+1\s+← selected/)
  assert.match(table.stdout, /Check local dates/)
})

test('readable weekly report lists each UTC date plus the local schedule', () => {
  const result = run(['examples/design.json', '--weeks', '2', '--strategy', 'naive'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /naive .*← selected/)
  assert.match(result.stdout, /2026-06-03 13:00 UTC/)
  assert.match(result.stdout, /2026-06-10 13:00 UTC/)
  assert.match(result.stdout, /Helsinki .*2026-06-10 16:00 – 17:00/)
})

test('invalid weekly options cannot create a calendar', t => {
  const path = calendarPath(t)
  for (const args of [
    ['--weeks', '1'], ['--weeks', '17'], ['--weeks', '3.5'], ['--weeks', '2', '--weeks', '3'],
    ['--strategy', 'naive'], ['--weeks', '2', '--strategy', 'all'],
    ['--weeks', '2', '--strategy', 'pinned'], ['--weeks', '2', '--strategy', 'fixed', '--strategy', 'naive']
  ]) {
    const result = run(['examples/design.json', '--ics', path, ...args])
    assert.equal(result.status, 1, args.join(' '))
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /--weeks|--strategy|require an "at" time/)
    assert.equal(existsSync(path), false)
  }
})

test('repeatable calendar imports add to the plan and stay out of output', t => {
  const path = calendarPath(t)
  const args = ['--busy', 'new york=examples/calendar.ics', '--busy', 'Helsinki=examples/calendar-freebusy.ics']
  const report = run(['examples/design.json', '--weeks', '2', '--json', '--ics', path, ...args])
  assert.equal(report.status, 0, report.stderr)
  const data = JSON.parse(report.stdout)
  assert.equal(data.blockedCount, 14)
  assert.deepEqual(data.chosen.map(slot => slot.at), ['14:00', '14:00'])
  const output = readFileSync(path, 'utf8')
  assert.match(output, /DTSTART:20260603T140000Z/)
  assert.doesNotMatch(output + report.stdout, /studio booked|design-1@|FREEBUSY|calendar\.ics|20260603T130000Z|"busy"/i)

  const saved = run(['examples/busy.json', '--json', ...args])
  assert.equal(saved.status, 0, saved.stderr)
  assert.deepEqual(JSON.parse(saved.stdout).picks.map(slot => slot.at), ['15:00'])
})

test('separate files for one label both apply, including the final second after UTC midnight', t => {
  const path = calendarPath(t)
  writeFileSync(path, [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'DTSTART:20260603T145959Z', 'DTEND:20260603T150000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20260611T004459Z', 'DTEND:20260611T010000Z', 'END:VEVENT',
    'END:VCALENDAR', ''
  ].join('\r\n'))
  const files = ['--busy', 'New York=examples/calendar.ics', '--busy', 'New York=' + path]
  const one = run(['examples/design.json', ...files, '--json'])
  assert.equal(one.status, 0, one.stderr)
  assert.equal(JSON.parse(one.stdout).chosen.at, '15:00')
  const plan = JSON.parse(readFileSync(new URL('examples/design.json', root)))
  const weekly = run(['-', ...files, '--weeks', '2'], JSON.stringify({ ...plan, at:'23:45' }))
  assert.equal(weekly.status, 1)
  assert.match(weekly.stderr, /pinned .*2026-06-10/)
})

test('manual busy intervals keep automatic picks open and reject blocked single or weekly pins', t => {
  const path = calendarPath(t)
  const plan = JSON.parse(readFileSync(new URL('examples/busy.json', root)))
  const one = run(['examples/busy.json', '--json'])
  assert.equal(one.status, 0, one.stderr)
  assert.equal(JSON.parse(one.stdout).chosen.at, '13:45')
  const pinned = at => JSON.stringify({ ...plan, at })
  for (const [input, args, pattern] of [
    [pinned('13:00'), [], /overlaps a busy block/],
    [pinned('13:45'), ['--weeks', '2'], /pinned .*2026-06-10/],
    [pinned('13:45'), ['--weeks', '2', '--strategy', 'pinned'], /pinned .*2026-06-10/]
  ]) {
    const result = run(['-', '--ics', path, '--json', ...args], input)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, pattern)
    assert.equal(existsSync(path), false)
  }
  const override = run(['-', '--weeks', '2', '--strategy', 'fixed', '--json'], pinned('13:45'))
  assert.equal(override.status, 0, override.stderr)
  const { comparison, unavailable } = JSON.parse(override.stdout)
  assert.equal(comparison.pinned, undefined)
  assert.match(unavailable.pinned, /2026-06-10/)
  assert.deepEqual(comparison.fixed.starts, ['15:00', '15:00'])
})

test('a blocked date or an impossible fixed start never creates a partial calendar', t => {
  const path = calendarPath(t)
  const plan = JSON.parse(readFileSync(new URL('examples/design.json', root)))
  plan.people[0].busy = [
    {start:'2026-06-03T00:00Z', end:'2026-06-03T12:00Z'},
    {start:'2026-06-10T12:00Z', end:'2026-06-11T00:00Z'}
  ]
  const preview = run(['-', '--weeks', '2', '--json'], JSON.stringify(plan))
  assert.equal(preview.status, 0, preview.stderr)
  const data = JSON.parse(preview.stdout)
  assert.equal(data.comparison.fixed, undefined)
  assert.match(data.unavailable.fixed, /No single UTC start/)
  const fixed = run(['-', '--weeks', '2', '--strategy', 'fixed', '--ics', path], JSON.stringify(plan))
  assert.equal(fixed.status, 1)
  assert.match(fixed.stderr, /No single UTC start/)
  assert.equal(existsSync(path), false)

  plan.people[0].busy[0].end = '2026-06-04T00:00Z'
  for (const args of [[], ['--weeks', '2']]) {
    const unavailable = run(['-', '--ics', path, '--json', ...args], JSON.stringify(plan))
    assert.equal(unavailable.status, 1)
    assert.equal(unavailable.stdout, '')
    assert.match(unavailable.stderr, /no available .*2026-06-03/)
    assert.equal(existsSync(path), false)
  }
})

test('invalid calendar input fails before export and uncovered calendar ranges warn on stderr', t => {
  const path = calendarPath(t)
  for (const arg of ['London', 'London=', 'Ghost=examples/calendar.ics', 'London=examples/design.json']) {
    const result = run(['examples/design.json', '--busy', arg, '--ics', path])
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr)
    assert.equal(existsSync(path), false)
  }
  const plan = JSON.parse(readFileSync(new URL('examples/design.json', root)))
  plan.people[0].calendarRange = {start:'2026-06-03T00:00Z', end:'2026-06-04T00:45Z'}
  const covered = run(['-', '--json'], JSON.stringify(plan))
  assert.equal(covered.status, 0, covered.stderr)
  assert.equal(covered.stderr, '')
  const expanded = run(['-', '--json', '--weeks', '2'], JSON.stringify(plan))
  assert.equal(expanded.status, 0, expanded.stderr)
  assert.match(expanded.stderr, /New York misses part/)
  assert.equal(JSON.parse(expanded.stdout).chosen.length, 2)
})

test('repair reports the original clash and exports only changed events on request', t => {
  const path = calendarPath(t)
  const report = run(['examples/repair.json','--json'])
  assert.equal(report.status,0,report.stderr)
  const {strategy,comparison,repair,chosen} = JSON.parse(report.stdout)
  assert.equal(strategy,'repair')
  assert.deepEqual([repair.kept,repair.moved,repair.minutesMoved],[5,1,15])
  assert.deepEqual(comparison.repair.starts,chosen.map(s=>s.at))
  assert.equal(chosen[3].at,'14:15')
  const [issue] = repair.issues
  assert.deepEqual(issue.affected,[{label:'New York',blocked:true,outsideMinutes:0}])
  assert.equal(issue.before.people[0].start.time,'10:00')
  assert.equal(issue.after.people[0].start.time,'10:15')
  const result = run(['examples/repair.json','--changes-only','--ics',path])
  assert.equal(result.status,0,result.stderr)
  const file = readFileSync(path,'utf8')
  assert.match(result.stdout,/2026-06-24 .*14:00 UTC .*14:15 UTC/)
  assert.equal(file.match(/BEGIN:VEVENT/g).length,1)
  assert.match(file,/DTSTART:20260624T141500Z\r\nDTEND:20260624T151500Z/)
  assert.doesNotMatch(file + result.stdout,/busy|blocked|20260603|2026-06-03|calendarRange/i)
})

test('calendar imports preserve irregular confirmed starts in a saved repair', () => {
  const plan = JSON.parse(readFileSync(new URL('examples/design.json',root)))
  plan.repeat = {weeks:3,strategy:'repair',starts:['14:45','13:00','13:15']}
  const result = run(['-','--json','--busy','New York=examples/calendar.ics'],JSON.stringify(plan))
  assert.equal(result.status,0,result.stderr)
  const {repair,chosen} = JSON.parse(result.stdout)
  assert.deepEqual(chosen.map(s=>s.at),['14:45','14:00','13:15'])
  assert.equal(repair.moved,1)
  assert.equal(repair.issues[0].deltaMinutes,60)
  assert.doesNotMatch(result.stdout,/design-1@|studio booked|calendar\.ics|"busy"/i)
})

test('only explicit consent shortens a blocked date, and fully blocked dates still prevent export', t => {
  const path = calendarPath(t)
  const plan = JSON.parse(readFileSync(new URL('examples/repair.json',root)))
  const args = ['-','--weeks','6','--strategy','repair','--ics',path]
  delete plan.repeat
  const input = (start,end) => {
    plan.people[0].busy = [{start:'2026-06-24T'+start+'Z',end:'2026-06-24T'+end+'Z'}]
    return JSON.stringify(plan)
  }
  const blocked = run([...args,'--allow-shorter'],input('13:00','16:00'))
  assert.equal(blocked.status,1)
  assert.match(blocked.stderr,/2026-06-24 .*even 15 min/)
  assert.equal(existsSync(path),false)
  const shorter = input('13:45','16:00')
  const preview = run(args,shorter)
  assert.equal(preview.status,1)
  assert.equal(preview.stdout,'')
  assert.match(preview.stderr,/2026-06-24 .*45 min .*13:00 UTC.*--allow-shorter/)
  assert.equal(existsSync(path),false)
  const approved = run([...args,'--allow-shorter','--json'],shorter)
  assert.equal(approved.status,0,approved.stderr)
  const {chosen,repair} = JSON.parse(approved.stdout)
  assert.equal(repair.shortened,1)
  assert.equal(repair.issues[0].duration,45)
  assert.equal(chosen[3].end,'2026-06-24T13:45:00.000Z')
  const file = readFileSync(path,'utf8')
  assert.equal(file.match(/BEGIN:VEVENT/g).length,6)
  assert.match(file,/DTSTART:20260624T130000Z\r\nDTEND:20260624T134500Z/)
})

test('repair flags require confirmed meetings and protect against unintended exports', t => {
  const path = calendarPath(t)
  for (const args of [
    ['examples/design.json','--weeks','3','--strategy','repair'],
    ['examples/repair.json','--strategy','fixed','--changes-only'],
    ['examples/repair.json','--strategy','fixed','--allow-shorter'],
    ['examples/repair.json','--changes-only','--json'],
    ['examples/repair.json','--changes-only','--weeks','2']
  ]) {
    const result = run([...args,'--ics',path])
    assert.equal(result.status,1,args.join(' '))
    assert.equal(result.stdout,'')
    assert.match(result.stderr,/requires an "at"|--changes-only|--allow-shorter|No meetings changed/)
    assert.equal(existsSync(path),false)
  }
})

test('a single short gap can rescue a date with zero full-length starts', () => {
  const plan = JSON.parse(readFileSync(new URL('examples/repair.json',root)))
  plan.people[0].busy = [
    {start:'2026-06-24T00:00Z',end:'2026-06-24T14:00Z'},
    {start:'2026-06-24T14:15Z',end:'2026-06-25T00:00Z'}
  ]
  const approved = run(['-','--allow-shorter','--json'],JSON.stringify(plan))
  assert.equal(approved.status,0,approved.stderr)
  const {repair,comparison,chosen} = JSON.parse(approved.stdout)
  assert.deepEqual(Object.keys(comparison),['repair'])
  assert.equal(repair.issues[0].deltaMinutes,0)
  assert.equal(chosen[3].end,'2026-06-24T14:15:00.000Z')
})

test('home series export the actual UTC starts and explain changes for each location', t => {
  const path = calendarPath(t)
  const result = run(['examples/home.json','--json','--ics',path])
  assert.equal(result.status,0,result.stderr)
  const {chosen,home,strategy} = JSON.parse(result.stdout)
  assert.equal(strategy,'home')
  assert.ok(chosen.every(s=>s.people[0].start.time==='09:30'))
  assert.deepEqual(home.weeks.map(w=>w.utcStart),chosen.map(s=>s.start))
  assert.deepEqual(home.weeks.map(w=>w.offsetMinutes),[-300,-240,-240,-240,-240,-240])
  assert.deepEqual(home.weeks[4].offsetChanges.map(c=>c.label),['London','Helsinki'])
  const content = readFileSync(path,'utf8')
  assert.match(content,/DTSTART:20260304T143000Z/)
  assert.match(content,/DTSTART:20260311T133000Z/)
  const plain = run(['examples/design.json','--weeks','2','--home','new york','--local-at','09:30'])
  assert.equal(plain.status,0,plain.stderr)
  assert.match(plain.stdout,/Home schedule · 09:30 in New York/)
  assert.match(plain.stdout,/2026-06-03 .*13:30 UTC/)
})

test('unresolved home clocks never produce a partial calendar or a silent repair', t => {
  const path = calendarPath(t)
  for (const args of [[],['--strategy','repair']]) {
    const result = run(['examples/home-fold.json','--ics',path,'--json',...args])
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.match(result.stderr,/2026-11-01 01:30 .*ambiguous .*--fold earlier .*--fold later/)
    assert.equal(existsSync(path),false)
  }
  const plan = JSON.parse(readFileSync(new URL('examples/home-fold.json',root)))
  plan.date = '2026-03-01'
  const gap = run(['-','--local-at','02:30','--fold','later','--ics',path],JSON.stringify(plan))
  assert.equal(gap.status,1)
  assert.match(gap.stderr,/2026-03-08 02:30 does not exist/)
  assert.equal(existsSync(path),false)
  for (const [fold,at] of [['earlier','05:30'],['later','06:30']]) {
    const result = run(['examples/home-fold.json','--fold',fold,'--json'])
    assert.equal(result.status,0,result.stderr)
    assert.equal(JSON.parse(result.stdout).chosen[1].at,at)
  }
})

test('home calendar imports cover a booking on the preceding UTC date and repair only that date', t => {
  const path = calendarPath(t)
  writeFileSync(path,[
    'BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT',
    'DTSTART:20260303T233000Z','DTEND:20260303T234500Z','SUMMARY:Private booking',
    'END:VEVENT','END:VCALENDAR',''
  ].join('\r\n'))
  const plan = JSON.parse(readFileSync(new URL('examples/home.json',root)))
  plan.people = [{label:'Tokyo',zone:'Asia/Tokyo',days:[3],start:'08:00',end:'18:00'}]
  plan.repeat.home = {label:'Tokyo',at:'08:30'}
  const args = ['-','--busy','Tokyo='+path]
  const blocked = run(args,JSON.stringify(plan))
  assert.equal(blocked.status,1)
  assert.match(blocked.stderr,/Tokyo 2026-03-04 08:30 overlaps busy time/)
  const result = run([...args,'--strategy','repair','--json'],JSON.stringify(plan))
  assert.equal(result.status,0,result.stderr)
  const {chosen,repair} = JSON.parse(result.stdout)
  assert.equal(chosen[0].start,'2026-03-03T23:45:00.000Z')
  assert.deepEqual([repair.kept,repair.moved,repair.minutesMoved],[5,1,15])
  assert.doesNotMatch(result.stdout,/Private booking|calendarRange/)
  const notice = run([...args,'--strategy','repair','--changes-only'],JSON.stringify(plan))
  assert.equal(notice.status,0,notice.stderr)
  assert.match(notice.stdout,/Tokyo .*08:30 .*08:45/)
  assert.doesNotMatch(notice.stdout,/busy|Private booking|calendarRange/i)
})

test('home-specific options reject incomplete or inconsistent settings',()=>{
  for (const args of [
    ['examples/design.json','--home','London'],
    ['examples/design.json','--weeks','3','--home','London'],
    ['examples/design.json','--weeks','3','--local-at','10:00'],
    ['examples/home.json','--fold','later','--fold','earlier'],
    ['examples/home.json','--fold','automatic'],
    ['examples/home.json','--home','Unknown'],
    ['examples/home.json','--strategy','fixed','--local-at','10:00']
  ]) {
    const result = run(args)
    assert.equal(result.status,1,args.join(' '))
    assert.equal(result.stdout,'')
    assert.match(result.stderr,/home|--weeks/)
  }
})

test('a booking in the clock change demo edits one date and preserves both UTC offsets',()=>{
  const args = ['examples/home.json','--busy','New York=examples/home-busy.ics']
  const blocked = run(args)
  assert.equal(blocked.status,1)
  assert.match(blocked.stderr,/2026-03-18 09:30 overlaps busy time.*--strategy repair/)
  const result = run([...args,'--strategy','repair','--json'])
  assert.equal(result.status,0,result.stderr)
  const {repair,home,chosen} = JSON.parse(result.stdout)
  assert.deepEqual([repair.kept,repair.moved,repair.minutesMoved],[5,1,15])
  assert.equal(home.weeks[2].status,'busy')
  assert.deepEqual(chosen.map(s=>s.at),['14:30','13:30','13:45','13:30','13:30','13:30'])
  assert.doesNotMatch(result.stdout,/Another meeting|review-clash/)
})
