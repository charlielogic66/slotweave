import { loadSources, xmlReference, importRooms } from './inputs.mjs'
import { study } from './study.mjs'

const [directory,flag,...rest] = process.argv.slice(2)
if (!directory || directory.startsWith('--') || flag && flag!=='--smoke' || rest.length) {
  throw Error('Usage: node experiments/fosdem/run.mjs DIRECTORY [--smoke]')
}
const {text,xml} = loadSources(directory)
const reference = xmlReference(xml)
const calendars = importRooms(text,reference.events)
console.log(JSON.stringify(study(calendars,reference,flag==='--smoke'), null, 2))
