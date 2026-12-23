import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
  t.after(() => rmSync(dir, { recursive: true, force: true }))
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
