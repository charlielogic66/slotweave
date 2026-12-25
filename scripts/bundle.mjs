#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const modules = ['core/clock.mjs', 'core/plan.mjs', 'core/series.mjs', 'core/share.mjs', 'core/export.mjs',
  'core/calendar.mjs', 'app/busy.mjs', 'app/weekly.mjs', 'app/repair.mjs', 'app/home.mjs', 'app/main.mjs']

// Slotweave uses one-line named imports and directly exported declarations.
// Fail on other module syntax so a change cannot silently break the download.
function flatten(path, source, exportsByFile) {
  const file = new URL(path, root)
  const names = new Set()
  const code = source
    .replace(/^import[ \t]*\{([\w, \t]+)\}[ \t]*from[ \t]*['"]([.\/\w-]+)['"];?[ \t]*$/gm, (_, list, dependency) => {
      const available = exportsByFile.get(new URL(dependency, file).href)
      for (const name of list.split(',').map(item => item.trim()).filter(Boolean)) {
        if (!available?.has(name)) throw Error(`Cannot inline ${name} from ${dependency} in ${path}`)
      }
      return ''
    })
    .replace(/^export[ \t]+(?=(?:const|function)[ \t]+(\w+))/gm, (_, name) => {
      names.add(name)
      return ''
    })
  if (/^\s*(?:import|export)\b/m.test(code)) throw Error(`Unsupported module syntax in ${path}`)
  if (/<\/script/i.test(code)) throw Error(`Unsafe closing script tag in ${path}`)
  exportsByFile.set(file.href, names)
  return `// ${path}\n${code.trim()}`
}

function insert(html, tag, replacement) {
  const parts = html.split(tag)
  if (parts.length !== 2) throw Error(`Expected exactly one ${tag} in index.html`)
  return parts.join(replacement)
}

export function bundle(load = read) {
  const css = load('app/style.css')
  if (/<\/style/i.test(css)) throw Error('Unsafe closing style tag in app/style.css')
  const exportsByFile = new Map()
  const code = modules.map(path => flatten(path, load(path), exportsByFile)).join('\n;\n')
  const script = `(function () {\n'use strict';\n${code}\n})();`
  // Compile without running the app. This catches collisions between modules.
  new Function(script)

  const license = `<!--\n${load('LICENSE').trim()}\n-->`
  const page = insert(load('index.html'), '<link rel="stylesheet" href="app/style.css">',
    `${license}\n<style>\n${css}\n</style>`)
  // Classic scripts execute immediately, so place startup after the UI.
  const body = insert(page, '<script type="module" src="app/main.mjs"></script>', '')
  return insert(body, '</body>', `<script>\n${script}\n</script>\n</body>`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const html = bundle()
  mkdirSync(new URL('dist/', root), { recursive: true })
  writeFileSync(new URL('dist/slotweave.html', root), html)
  console.log('Built dist/slotweave.html')
}
