import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bundle } from '../scripts/bundle.mjs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const fixture = {
  'index.html': `<!doctype html><head>
    <link rel="stylesheet" href="app/style.css">
    <script type="module" src="app/main.mjs"></script>
    </head><body><main></main></body>`,
  'app/style.css': 'body::after { content: "$&" }',
  'app/main.mjs': `import { build } from '../core/plan.mjs'
import { encode, decode } from '../core/share.mjs'
import { summary } from '../core/export.mjs'
const result = build(decode(encode(input)))
report(summary(result.plan, result.chosen))`
}
const sample = (changes = {}) => bundle(path => changes[path] ?? fixture[path] ?? read(path))

test('standalone script runs the real planner after the UI and keeps names private', () => {
  const html = sample()
  assert.ok(html.includes(fixture['app/style.css']))
  assert.ok(html.indexOf('</main>') < html.indexOf('<script>'))
  const [, script] = html.match(/<script>([\s\S]+?)<\/script>/)
  const run = new Function('input', 'report', script + '\nreturn typeof build')
  let output
  assert.equal(run(JSON.parse(read('examples/design.json')), value => { output = value }), 'undefined')
  assert.match(output, /2026-06-03 13:00 UTC/)
  assert.match(output, /London .*14:00 – 15:00/)
})

test('unexpected source changes fail during the build', () => {
  assert.throws(() => sample({ 'index.html': '<html></html>' }), /Expected exactly one/)
  assert.throws(() => sample({ 'app/main.mjs': 'export default 1' }), /Unsupported module syntax/)
  assert.throws(() => sample({ 'app/main.mjs': "import { missing } from '../core/plan.mjs'" }), /Cannot inline missing/)
  assert.throws(() => sample({ 'app/main.mjs': 'const STEP = 0' }), SyntaxError)
  assert.throws(() => sample({ 'app/main.mjs': 'const end = "</SCRIPT>"' }), /closing script/)
  assert.throws(() => sample({ 'app/style.css': '/* </style> */' }), /closing style/)
})

test('real download is self-contained, reproducible and includes the license', () => {
  const html = bundle()
  assert.equal(html, bundle())
  assert.ok(html.includes(read('LICENSE').trim()))
  assert.ok(html.includes(read('app/style.css')))
  assert.equal(html.match(/<script>/g)?.length, 1)
  assert.match(html, /'use strict'/)
  assert.doesNotMatch(html, /<script\b[^>]*src=|<link\b[^>]*rel="stylesheet"/i)
  assert.doesNotMatch(html.match(/<script>([\s\S]+?)<\/script>/)[1], /^\s*(import|export)\b/m)
})
