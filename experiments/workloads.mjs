// Stratify by the constraints a scheduler can actually see. All teams here
// are synthetic. Keep generation entirely separate from recommendations.
export const cohorts = [
  'Atlantic offices', 'Pacific offices', 'Three continents',
  'Fractional offsets', 'Shift handoff', 'Weekend support'
]

export function generator(seed) {
  // Unsigned 32-bit linear congruential generator for repeatable fixture draws.
  function pick(items) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return items[Math.floor(seed * items.length / 4294967296)]
  }
  const weekdays = [1,2,3,4,5], daily = [0,1,2,3,4,5,6]
  const fmt = q => String(Math.floor(q/4)%24).padStart(2,'0') + ':' +
    String(q%4*15).padStart(2,'0')
  const zone = (...names) => pick(names)
  const east = () => zone('America/New_York','America/Toronto','America/Chicago')
  const west = () => zone('America/Los_Angeles','America/Vancouver','America/Denver')
  const europe = () => zone('Europe/London','Europe/Dublin','Europe/Paris','Europe/Berlin')
  const asia = () => zone('Asia/Tokyo','Asia/Seoul','Asia/Singapore')
  const pacific = () => zone('Australia/Sydney','Pacific/Auckland','Australia/Brisbane')
  function shift(z, q, duration, days, label = z.split('/').pop().replaceAll('_',' ')) {
    return {label,zone:z,start:fmt(q),end:fmt(q+duration),days}
  }
  const office = z => shift(z,pick([32,34,36,38,40]),pick([30,32,34,36]),weekdays)
  return function draw(i) {
    const cohort = cohorts[i%cohorts.length]
    const duration = pick([30,45,60,90])
    let date = pick(['2026-02-25','2026-06-10','2026-09-23'])
    let people
    switch (cohort) {
      case cohorts[0]: people = [east(),europe()].map(office); break
      case cohorts[1]: people = [west(),asia(),pacific()].map(office); break
      case cohorts[2]: people = [west(),europe(),asia()].map(office); break
      case cohorts[3]:
        people = [
          europe(),zone('Asia/Kathmandu','Asia/Kolkata'),zone('Australia/Adelaide','Australia/Darwin')
        ].map(office)
        break
      case cohorts[4]: {
        const z = pick([east(),europe(),pacific()])
        const start = pick([20,22,24,26,28])
        people = ['Early','Late','Night'].map((label,k) =>
          shift(z,start+32*k,pick([30,32,34,36]),daily,label))
        break
      }
      case cohorts[5]:
        date = pick(['2026-03-01','2026-09-27'])
        people = [
          shift(east(),pick([0,2,4]),pick([12,16,20]),[0]),
          shift(west(),pick([80,84,88]),pick([20,24,28]),[6]),
          shift(europe(),pick([20,24,28]),pick([12,16,20]),[0])
        ]
    }
    return {cohort, plan:{title:'Team '+(i+1), date, duration, people}}
  }
}

// Secondary stress test. Five non-overlapping desks give five distinct
// weekly burden vectors. For 16 occurrences this permits 4,845 final totals.
export function stress(k) {
  const people = Array.from({length:5},(_,i) => ({
    label:'Desk '+(i+1), zone:'UTC',
    start:String(i*5).padStart(2,'0')+':00',
    end:String((i*5+4)%24).padStart(2,'0')+':00',
    days:[0,1,2,3,4,5,6]
  }))
  const plan = {title:'Desk cover',date:'2026-03-01',duration:[30,45,60,90][k%4],people}
  return {plan,weeks:14+Math.floor(k/4)}
}
