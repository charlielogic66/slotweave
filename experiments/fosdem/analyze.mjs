import { readFileSync, writeFileSync } from 'node:fs'

const study = JSON.parse(readFileSync(new URL('results.json', import.meta.url)))
const pairs = study.rows.filter(r=>r.rooms===2)
const sums = rows => Object.fromEntries(
  ['boards','blockedStarts','controlFits','calendarFits','controlCollisions',
    'recovered','withFit','withInteriorFit'].map(k=>[k,rows.reduce((n,r)=>n+r[k],0)]))
console.table({
  all:sums(study.rows),
  oneRoom:sums(study.rows.filter(r=>r.rooms===1)),
  twoRooms:sums(pairs),
  halfHourPairs:sums(pairs.filter(r=>r.duration===30))
})

const ink = '#162e40', muted = '#466070', full = '#176a84', inner = '#b24714'
const pieces = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 876 602" role="img" aria-labelledby="title desc">',
  '<title id="title">Room pairs with a common gap at FOSDEM 2025</title>',
  '<desc id="desc">Counts out of 595 pairs for each day, meeting length and window. '+
    pairs.map(r=>r.date+' for '+r.duration+' minutes, '+r.withFit+' in 09–18 and '+
      r.withInteriorFit+' in 10–17').join('. ')+'.</desc>',
  '<g font-family="system-ui, sans-serif" style="font-variant-numeric:tabular-nums">'
]
function rect(x,y,w,h,color,radius=0) {
  pieces.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" rx="${radius}"/>`)
}
function label(x,y,value,size=16,weight=500,color=ink,align='start') {
  pieces.push(`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${align}">${value}</text>`)
}
rect(0,0,876,602,'#f5f8fa',18)
label(28,39,'How many room pairs share a break?',26,700)
label(28,69,'Pairs with at least one common gap, out of 595 possible pairs each day',17,450,muted)
for (const [x,color,period] of [[28,full,'09:00–18:00'],[195,inner,'10:00–17:00']]) {
  rect(x,92,20,10,color,2)
  label(x+30,103,period,17,650,color)
}
label(28,151,'Length',16,600,muted)
for (let i=0;i<7;i++) {
  const y = 166+i*56
  if (i%2===0) rect(16,y,844,53,'#fff',6)
  label(91,y+33,pairs[i].duration+' min',16,600,ink,'end')
}
for (const [date,day,x] of [['2025-02-01','Saturday',123],['2025-02-02','Sunday',501]]) {
  label(x,151,day,18,700)
  pairs.filter(r=>r.date===date).forEach((row,i)=>{
    const y = 176+i*56
    for (const [dy,color,count] of [[0,full,row.withFit],[23,inner,row.withInteriorFit]]) {
      rect(x,y+dy,290,10,'#e3ebf0',2)
      rect(x,y+dy,+(290*count/row.boards).toFixed(2),10,color,1)
      label(x+335,y+dy+11,count,16,650,color,'end')
    }
  })
}
label(28,585,'FOSDEM 2025   /   1–2 February   /   Brussels local time   /   15-minute start grid',15,500,muted)
pieces.push('</g>', '</svg>', '')
writeFileSync(new URL('pairs.svg', import.meta.url), pieces.join('\n'))
