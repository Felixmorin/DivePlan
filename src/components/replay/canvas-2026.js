import { competitionProgress } from '../../lib/replay/competition-progress'

// Canvas scenes adapted from the supplied DivePlan Replay 2026 prototype.
function loadImage(name) {
 const image = new Image()
 image.src = '/replay-2026/'+name+'.webp'
 return image.decode().then(()=>image)
}

export async function createReplayCanvas(canvas, athleteStats, reduce) {
 let c = canvas.getContext('2d')
 if (!c) throw new Error('Canvas indisponible')
 const [dp,horse,mascot] = await Promise.all([
  loadImage('diveplan'),
  /mustang|plongeon boucherville/i.test(athleteStats.clubName) ? loadImage('mustang').catch(()=>null) : null,
  athleteStats.settings.dnaSettings ? loadImage(athleteStats.settings.dnaSettings.profile === 'perfectionniste' ? 'perseverant' : athleteStats.settings.dnaSettings.profile).catch(()=>null) : null,
  document.fonts.load('100px Sport'),
  document.fonts.load('14px Sans'),
 ])
 const mascotImages = {[athleteStats.settings.dnaSettings?.profile]:mascot}
 let current = 0
 const clamp=x=>Math.min(1,Math.max(0,x)),ease=x=>1-(1-clamp(x))**4,s=Math.sin
 let seed=846,random=()=> (seed=seed*16807%2147483647)/2147483647
 const dust=Array.from({length:360},()=>[random()*400,random()*800,random(),random()*6])
 function glow(x,y,r,color){let g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'transparent');c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)}
 function label(str,x,y,size,spacing,color='white'){c.fillStyle=color;c.font=size+'px Sans';c.letterSpacing=spacing+'px';c.textAlign='center';c.fillText(str,x,y);c.letterSpacing='0px'}
 function ribbon(t,k){
  c.save();c.globalCompositeOperation='lighter'
  let p=ease((t-.06*k)/1.45)
  c.beginPath();c.rect(0,0,p*430,800);c.clip()
  for(let i=0;i<88;i++){
  let a=i/88,b=s(a*3.14),f=t*1.18+a*2.1+k
  c.beginPath()
  if(k===0){c.moveTo(-10,130+112*a+24*s(f));c.bezierCurveTo(92,40+90*a+42*s(f),191,345-96*a,414,90-100*a+34*s(f))}
  if(k===1){c.moveTo(-10,413-121*a+28*s(f));c.bezierCurveTo(126,114+233*a+48*s(f),205,479-130*a,412,221+101*a+60*s(f))}
  if(k===2){c.moveTo(-10,545+158*a+35*s(f));c.bezierCurveTo(113,800-110*a,278,770+90*a+50*s(f),420,470+185*a+42*s(f))}
  c.strokeStyle='rgba(255,'+(12+30*b)+',44,'+(.055+.18*(1-b)**4+.34*(i%17===0)) +')';c.lineWidth=i%17===0?.45:.72;c.stroke()
  }c.restore()
 }
 function draw(t){
  c.setTransform(2.5,0,0,2.5,0,0);c.fillStyle='#050507';c.fillRect(0,0,400,800)
  glow(20,230,274,'#940116');glow(410,100,220,'#ab001d');glow(370,659,230,'#61020d')
  for(let k=0;k<3;k++)ribbon(t,k)
  glow(208,258,184,'#050507');glow(200,265,165,'#000000')
  for(let [x,y,r,h] of dust){c.fillStyle='rgba(255,210,210,'+(.24+.21*s(h+t*2))+')';c.beginPath();c.arc((x+t*6*r)%400,(y+800-t*11*r%800)%800,.13+.9*r**4,0,7);c.fill()}
  c.save()
  let p=ease((t-.17)/1.2)
  c.save();c.beginPath();c.rect(0,65,400*p,230);c.clip();c.translate(-100*(1-p),0)
  c.shadowColor='#ff001888';c.shadowBlur=25;if(horse)c.drawImage(horse,182,198,1166,481,49,117.5+3*s(t*1.55),302,125);c.restore()
  c.save();c.globalAlpha*=ease((t-.65)/.8);if(horse){label('MUSTANG',200,270.5,14,5);label('PLONGEON BOUCHERVILLE',200,289.5,8,2.45,'#ddd7d9')}else displayLine(athleteStats.clubName.toLocaleUpperCase('fr-CA'),268,26);c.restore()
  function big(word,y,w,height,delay,red,centerX=200){
  let progress=ease((t-delay)/1.05)
  c.save();c.beginPath();c.rect(0,y-height-3,400,height+7);c.clip()
  c.translate(centerX-height*.08,y+height*1.15*(1-progress));c.transform(1,0,-.16,1,0,0)
  c.font='100px Sport';c.textAlign='center';c.letterSpacing='-3px';let m=c.measureText(word);c.scale(w/m.width,height/m.actualBoundingBoxAscent)
  let g=c.createLinearGradient(0,-72,0,2);g.addColorStop(0,red?'#ff394a':'white');g.addColorStop(.55,red?'#ef0024':'#fdfdfd');g.addColorStop(1,red?'#ad0018':'#a6a7ae');c.fillStyle=g;c.fillText(word,0,0)
  c.restore()}
  c.save()
  c.globalAlpha*=ease((t-.68)/.73)
  c.drawImage(dp,190,149,1710,392,139,318.5,122,28)
  c.restore()
  big('REPLAY',446.5,341,93,.78,false,196)
  big(String(replayYear),556.5,219,94,1.02,true)
  c.restore()
  c.save()
  c.fillStyle = '#e3052a'
  c.shadowColor = '#ed002d66'
  c.shadowBlur = 35
  c.beginPath()
  c.roundRect(110, 655, 180, 54, 27)
  c.fill()
  c.shadowBlur = 0
  label('Démarrer', 183, 688, 16, 0)
  c.strokeStyle = '#fff'
  c.lineWidth = 2
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(237, 682)
  c.lineTo(255, 682)
  c.lineTo(248, 675)
  c.moveTo(255, 682)
  c.lineTo(248, 689)
  c.stroke()
  c.restore()
 }

 const training = {minutes:athleteStats.trainingMinutes,sessions:athleteStats.completedSessions}
 const fullDays = Math.floor(training.minutes/1440)
 const replayYear = Number(athleteStats.start.slice(0,4))
 const dateFormatter = new Intl.DateTimeFormat('fr-CA',{timeZone:'UTC',day:'numeric',month:'short'})
 const dateLabel = date=>dateFormatter.format(new Date(date))
 const period = dateLabel(athleteStats.start)+' au '+dateLabel(athleteStats.end)+' '+replayYear
 const introLabel = 'DivePlan Replay '+replayYear+' · '+athleteStats.clubName+' · '+period
 const durationLabel = training.minutes===null?'—':Math.floor(training.minutes/60)+' h '+String(training.minutes%60).padStart(2,'0')
 const plannedTrainingTime = athleteStats.trainingTimeBasis === 'planned'
 const countsAttendance = athleteStats.attendanceBasis === 'group-and-individual'
 const plannedHeading = countsAttendance ? 'Tu t’es entraîné' : 'Durée prévue des séances complétées'
 const trainingLabel = countsAttendance
  ? plannedHeading+' du '+period+' · '+durationLabel+' de durée prévue'
  : (plannedTrainingTime ? plannedHeading : 'Temps d’entraînement chronométré')+' du '+period+' · '+durationLabel
 function storyProgress(active, progress) {
  const count = slides.length - 1
  const segmentWidth = (352 - (count - 1) * 6) / count
  for (let index = 0; index < count; index++) {
   const x = 24 + index * (segmentWidth + 6)
   const fill = index < active ? 1 : index === active ? progress : 0
   c.fillStyle = '#ffffff28'
   c.fillRect(x, 76, segmentWidth, 2)
   c.fillStyle = '#f30029'
   c.fillRect(x, 76, segmentWidth * fill, 2)
  }
 }

 function storyHeader(progress) {
  c.drawImage(dp, 190, 149, 1710, 392, 24, 33, 96, 22)
  storyProgress(current - 1, progress)
 }

 const waterline = 450
 const impactTime = 1.1
 const revealEnd = 4.2

 function waterRings(time) {
  const age = time - impactTime
  c.save()
  c.globalCompositeOperation = 'lighter'
  for (let ring=0; ring<12; ring++) {
   const lag = ring*.23
   const elapsed = age-lag
   if (elapsed<0) break
   const radius = 205*Math.log(1+elapsed*1.68)
   const alpha = Math.min(1,elapsed*9)*Math.exp(-elapsed*.68)
   drawWake(radius,alpha,time)
  }
  if (age>2.8) {
   for (let i=0; i<6; i++) {
    const phase = ((age-2.8)*.185+i/6)%1
    drawWake(550*phase,.52*Math.sin(phase*Math.PI)*ease((age-2.8)/.6),time)
   }
  }
  c.restore()
 }
 function drawWake(radius,alpha,time) {
  for (let band = 0; band < 6; band++) {
   const r = radius + band*1.95
   c.beginPath()
   for (let step=0;step<=148;step++) {
    const angle = step*Math.PI/74
    const wobble = s(angle*8+time*2+radius*.01)*1.4+s(angle*17-time)*.64
    const x = (r+wobble)*Math.cos(angle)
    const depth = s(angle)
    const y = (r+wobble)*depth*.216 + .6*s(x*.17+time)
    c.lineTo(200+x,waterline+y)
   }
   const light = band===1 ? 1 : band===0 ? .5 : .24
   c.lineWidth = band===1 ? 1.35 : .75
   c.strokeStyle = 'rgba(255,45,74,' + alpha*light + ')'
   c.stroke()
  }
 }
 function poolSurface(time,energy) {
  c.save()
  c.translate(200,waterline)
  c.scale(1,.33)
  glow(0,0,380,'#9f001e')
  glow(0,0,185,'#d7002e')
  c.restore()
  c.save()
  c.globalCompositeOperation='lighter'
  for (let row=0;row<110;row++) {
   const depth = (row-45)*1.65
   const strength = Math.exp(-Math.abs(depth)*.028)
   c.beginPath()
   for (let x=-4;x<=404;x+=4) {
    const wave = s(x*.051 + row*.38 + time) + .6*s(x*.17-row*.61+time*2)
    const radius = Math.hypot(x-200,depth*4)
    const displacement = energy*3*s(radius*.12-time*7)*Math.exp(-radius*.005)
    c.lineTo(x,waterline+depth+wave+displacement)
   }
   c.strokeStyle='rgba(255,45,70,'+strength*(.12+.12*s(row*11.86))+')'
   c.lineWidth=.65
   c.stroke()
  }
  c.restore()
  waterRings(time)
 }
 function splash(time) {
  const age = time-impactTime
  if (age<0) {
   const y = 108+(waterline-108)*(time/impactTime)**2
   glow(200,y,48,'#008aff99')
   const trail=c.createLinearGradient(0,y-92,0,y)
   trail.addColorStop(0,'#00cfff00')
   trail.addColorStop(1,'#79e6ff')
   c.fillStyle=trail
   c.fillRect(199.4,y-92,1.2,92)
   c.beginPath()
   c.moveTo(200,y-26)
   c.bezierCurveTo(198,y-13,191,y-9,191,y)
   c.bezierCurveTo(191,y+13,209,y+13,209,y)
   c.bezierCurveTo(209,y-9,202,y-13,200,y-26)
   c.fillStyle='#00cfff'
   c.fill()
   glow(197,y-2,5,'#fff')
   return
  }
  if (age>1.6) return
  for (const [x,y,r,phase] of dust) {
   const t = age - phase*.02
   if (t<0) continue
   const dx=(x-200)*1.35*t
   const dy= (320+y*.5)*t*t - (135+r*310)*t
   if (dy>0) continue
   c.fillStyle='rgba(255,'+Math.round(42+phase*28)+',110,'+(.35+r*.65)+')'
   c.beginPath()
   c.arc(200+dx,waterline+dy, .45+r**3*1.8,0,Math.PI*2)
   c.fill()
  }
 }

 function timeFigures(minutes,opacity,context=c) {
  const hours = Math.floor(minutes/60)
  const remaining = String(minutes%60).padStart(2,'0')
  context.save()
  context.globalAlpha *= opacity
  context.textAlign='center'
  const metal=c.createLinearGradient(0,260,0,428)
  metal.addColorStop(0,'#fff')
  metal.addColorStop(.6,'#fff6f7')
  metal.addColorStop(1,'#fa9baf')
  context.fillStyle=metal
  context.font='173px Sport'
  context.letterSpacing='-5px'
  context.textAlign='right'
  context.fillText(hours,235,421,202)
  context.textAlign='center'
  context.letterSpacing='0px'
  context.fillStyle='#ff3858'
  context.font='60px Sport'
  context.fillText('h',261,421)
  context.fillStyle='#fff5f6'
  context.font='82px Sport'
  context.fillText(remaining,331,421,86)
  context.restore()
 }
 const reflectionBuffer = document.createElement('canvas')
 reflectionBuffer.width = 1000
 reflectionBuffer.height = 250
 function drawTraining(time) {
  storyBase()
  const ramp=clamp((time-impactTime-.18)/(revealEnd-impactTime-.18))
  const minutes=Math.round(training.minutes*(ramp**2.5))
  const opacity=ease((time-1.34)/.62)
  const energy=clamp((time-impactTime)*5)*(1-.62*ease((time-revealEnd)/1.4))
  glow(200,418,365,'#580015')
  glow(378,155,262,'#33000d')
  for (const [x,y,r,phase] of dust) {
   c.fillStyle='rgba(255,156,183,'+(.12+.1*s(phase+time))+')'
   c.fillRect(x,(y+time*3*r)%800,.6+r,.6+r)
  }
  poolSurface(time,energy)
  splash(time)
  if (opacity>0) {
   const reflection = reflectionBuffer.getContext('2d')
   reflection.clearRect(0,0,1000,250)
   reflection.save()
   reflection.setTransform(2.5,0,0,2.5,0,-1150)
   reflection.translate(0,waterline*1.52)
   reflection.scale(1,-.52)
   timeFigures(minutes,opacity*.36,reflection)
   reflection.restore()
   c.save()
   for(let line=0;line<50;line++){
    const y=460+line*2
    const x=Math.sin(line*5.74+time*3)*(.6+line*.24)
    c.globalAlpha = (1-line/50)*(.72+.23*s(line*5.6))
    c.drawImage(reflectionBuffer,0,line*5,1000,5,x,y,400,2)
   }
   c.restore()
   const punch = 1+.046*Math.exp(-(((time-revealEnd)/.12)**2))
   c.save()
   c.translate(200,400)
   c.scale(punch,punch)
   c.translate(-200,-400)
   timeFigures(minutes,opacity)
   c.restore()
  }
  storyHeader(clamp(time/6.8))
  reveal(time,1.54,()=>label(plannedTrainingTime ? plannedHeading.toLocaleUpperCase('fr-CA') : 'TEMPS D’ENTRAÎNEMENT',200,216,plannedTrainingTime?10:12,plannedTrainingTime?1.1:2.4,'#ffd9de'))
  reveal(time,5.62,()=>{
   label(fullDays?'Au moins '+fullDays+(fullDays===1?' jour':' jours'):'Du temps passé à t’entraîner',200,638,22,0)
   label('où tu aurais pu faire la grasse matinée…',200,670,14,0,'#ead9df')
  })
 }

 const dayMs=86400000
 const firstDay=Date.parse(athleteStats.start)
 const daysInYear=Math.round((Date.parse(athleteStats.end)-firstDay)/dayMs)+1
 const lights=athleteStats.attendanceDates.map(date=>Math.round((Date.parse(date)-firstDay)/dayMs))
 const equivalentDays=lights.length%7
 const calendarWeeks=Math.ceil(lights.length/7)
 const calendarStep=Math.min(.024,3.6/Math.max(1,lights.length))
 const calendarLabel='Calendrier du '+period+' · '+lights.length+' jours de présence · '+athleteStats.attendanceDates.map(dateLabel).join(', ')
 function gridPoint(index) {
  const row = Math.floor(index/23)
  const columns = Math.min(23,daysInYear-row*23)
  return [200 + (index%23 - (columns-1)/2)*15,154 + row*15]
 }
 function weekPoint(index) {
  const week = Math.floor(index / 7)
  const row = Math.floor(week/3)
  const blocks = Math.min(3,calendarWeeks-row*3)
  return [200 + (week%3 - (blocks-1)/2)*112 + (index%7-3)*13,365+row*Math.min(36,279/Math.max(1,Math.ceil(calendarWeeks/3)-1))]
 }
 function square(x,y,size,color) {
  c.fillStyle=color
  c.beginPath()
  c.roundRect(x-size/2,y-size/2,size,size,2)
  c.fill()
 }
 function unlitGrid(alpha) {
  if (alpha <= 0) return
  c.save()
  c.globalAlpha = alpha
  for (let i=0;i<daysInYear;i++) square(...gridPoint(i),10.5,'#343238')
  c.restore()
 }
 function sessionCaption(count, time) {
  reveal(time,.18,()=>{
   label('Ou ' + count + ' fois',200,470,32,-.6)
   label('sur le bord de la piscine',200,510,23,-.4)
   label('à te dire…',200,544,23,-.4)
  })
  reveal(time,4.99,()=>{
   label('« Elle a l’air frette. »',200,632,30,-.7,'#ff647f')
  })
 }
 function drawSessions(time) {
  scene(time,6)
  const phase = clamp((time-.18)/4.6)
  const exactCount = training.sessions * (.045*phase + .955*phase**2.65)
  const count = Math.min(training.sessions,Math.ceil(exactCount))
  sessionCaption(count,time)
  unlitGrid(1)
  for(let i=0;i<Math.ceil(lights.length*phase);i++) {
   const flash = clamp(1-(lights.length*phase-i)/2.4) * clamp((5.05-time)/.27)
   const [x,y] = gridPoint(lights[i])
   if(flash) glow(x,y,22*flash,'#ff173f')
   square(x,y,10.5+flash*2,flash>.55 ? '#ff8393' : '#ff1c40')
  }
 }

 function drawCalendar(time) {
  scene(time,6.5)
  const fade = 1-ease(time/.68)
  c.save()
  c.globalAlpha = fade
  if (fade > 0) {
   c.translate(0,-20*(1-fade))
   sessionCaption(training.sessions,6)
  }
  c.restore()
  const shift = clamp(time/.76)
  const gridShift = 203 * shift * shift * (3-2*shift)
  c.save()
  c.translate(0,gridShift)
  unlitGrid(fade)
  c.restore()
  const complete = Math.min(lights.length,Math.max(0,Math.floor((time-1.58)/calendarStep)+1))
  reveal(time,.68,()=>{
   label(lights.length+(lights.length===1?' JOUR DE PRÉSENCE':' JOURS DE PRÉSENCE'),200,142,13,2.6,'#ff8b9b')
   label(period,200,175,16,0)
   const weeks = Math.floor(complete/7)
   if (weeks > 0) displayLine(weeks + (weeks===1 ? ' SEMAINE' : ' SEMAINES'),267,66)
  })
  for(let week=0; week<calendarWeeks; week++) {
   const [x,y] = weekPoint(week*7)
   c.save()
   c.globalAlpha = ease((time-.78-week*Math.min(.09,4/Math.max(1,calendarWeeks)))/.5)
   c.fillStyle = '#27232a'
   c.beginPath()
   c.roundRect(x-12,y-13,102,26,6)
   c.fill()
   c.restore()
  }
  for(let i=0;i<lights.length;i++) {
   const t = clamp((time-.76-i*calendarStep)/.82)
   const mix = t*t*(3-2*t)
   const [x,y] = gridPoint(lights[i])
   const [targetX,targetY] = weekPoint(i)
   const arc = Math.sin(t*Math.PI)
   square(x+(targetX-x)*mix,y+gridShift+(targetY-y-gridShift)*mix-25*arc,10.5-.5*mix+arc,'#ff1c40')
  }
  reveal(time,4.68,()=>label('+ '+equivalentDays+(equivalentDays===1?' JOUR':' JOURS'),200,312,18,3,'#ff6b82'))
  reveal(time,5.67,()=>{
   label('Même le dimanche',200,660,22,0)
   label('aurait demandé congé.',200,689,18,0,'#ffd4da')
  })
 }

 const groupDives = athleteStats.groupDives
 const transitionDuration = 6
 function storyBase() {
  if(c.canvas.width===1080 && c.canvas.height===1920){
   c.setTransform(2.4,0,0,2.4,60,0)
   c.fillStyle='#080609'
   c.fillRect(-25,0,450,800)
  }else c.setTransform(2.5,0,0,2.5,0,0)
  c.fillStyle = '#080609'
  c.fillRect(0,0,400,800)
 }
 function headline(text, y, size, color, progress = 1) {
  c.save()
  c.globalAlpha *= progress
  c.fillStyle = color
  c.font = size + 'px Sport'
  c.textAlign = 'left'
  c.fillText(text, 28, y + 25 * (1 - progress), 344)
  c.restore()
 }
 function ripples(time) {
  c.save()
  c.translate(-92, 574)
  for (let i = 0; i < 11; i++) {
   const phase = (time * .49 + i / 11) % 1
   c.strokeStyle = 'rgba(255,38,63,' + (.92 * Math.sin(phase * Math.PI)) + ')'
   c.lineWidth = 1 + 4 * phase
   c.beginPath()
   c.arc(0, 0, 80 + 510 * phase, -.29, .29)
   c.stroke()
  }
  c.restore()
 }
 function drawTransition(time) {
  storyBase()
  const redIn = ease((time - 1.52) / .39)
  const redOut = ease((time - 4.1) / .4)
  if (redOut < 1) {
   glow(351,212,330,'#9a001c')
   ribbon(time + 2,2)
   headline(training.sessions.toString(), 355, 145, '#fff', ease(time / .36))
   headline('ENTRAÎNEMENTS.', 422, 54, '#fff', ease((time - .12) / .36))
   c.save()
   c.globalAlpha = ease((time - .39) / .35)
   label('C’est bien beau, tout ça.', 158, 480, 20, 0, '#ff7384')
   c.restore()
  }
  if (redIn > 0) {
   c.save()
   c.beginPath()
   c.arc(-100,410,690 * redIn,0,Math.PI*2)
   c.clip()
   c.fillStyle = '#cc0022'
   c.fillRect(0,0,400,800)
   glow(380,325,450,'#ff3049')
   glow(20,800,375,'#700015')
   c.fillStyle = '#33000a9c'
   c.fillRect(0,0,400,94)
   const lines = ['Mais on espère que', 't’as pas juste attendu', 'ton tour sur le bord', 'de la piscine…']
   for (let i = 0; i < lines.length; i++) {
    const enter = ease((time - 1.68 - .065*i) / .31)
    c.save()
    c.globalAlpha = enter
    c.font = '28px Sans'
    c.textAlign = 'left'
    c.fillStyle = '#fff'
    c.fillText(lines[i], 28, 297 + i * 41 + (1-enter)*18, 344)
    c.restore()
   }
   const glance = ease((time - 2.75) / .22) - ease((time - 3.65) / .22)
   const blink = 1 - .92 * Math.exp(-Math.pow((time - 3.48) / .055,2))
   for (const x of [48,90]) {
    c.save()
    c.translate(x,495)
    const scale = ease((time - 2.12) / .31)
    c.scale(scale,scale*blink)
    c.fillStyle = '#fff'
    c.beginPath()
    c.ellipse(0,0,18,27,0,0,2*Math.PI)
    c.fill()
    c.fillStyle = '#170a10'
    c.beginPath()
    c.arc(-6 + 12 * glance,3,10,0,2*Math.PI)
    c.fill()
    c.restore()
   }
   c.restore()
  }
  if (redOut > 0) {
   c.save()
   c.beginPath()
   c.arc(-100,410,690 * redOut,0,Math.PI*2)
   c.clip()
   c.fillStyle = '#080609'
   c.fillRect(0,0,400,800)
   glow(20,535,300,'#50000f')
   headline('FAISONS', 300, 77, '#fff', ease((time-4.19)/.36))
   headline('LE COMPTE.', 392, 82, '#ff2347', ease((time-4.36)/.4))
   ripples(time - 4.1)
   c.restore()
  }
  storyHeader(clamp(time / transitionDuration))
 }

 const personalDives=athleteStats.repetitions.reduce((sum,row)=>sum+row.total,0)
 const totalHeight=athleteStats.repetitions.reduce((sum,row)=>sum+(row.height??0)*row.total,0)
 const hasUnknownHeight=athleteStats.repetitions.some(row=>row.height===null)
 const share = groupDives > 0 ? personalDives / groupDives : 0
 const groupDuration = 11
 const numberFR = value => value.toLocaleString('fr-CA')
 const percentFR = value => (100 * value).toFixed(1).replace('.', ',') + ' %'

 function displayLine(text, baseline, size, color = '#fff', width = 346) {
  c.textAlign = 'center'
  c.font = size + 'px Sport'
  c.fillStyle = color
  c.fillText(text,200,baseline,width)
 }

 function drawBoard(time) {
  const launch = ease((time - 2.12) / .33)
  const after = Math.max(0,time - 2.35)
  const bend = 42 * ease(time / 1.55) - 89 * launch +
   47 * (1 - Math.cos(19 * after) * Math.exp(-3.1 * after))
  c.save()
  c.translate(0, 510)
  c.lineCap = 'round'
  c.strokeStyle = '#ff2246'
  c.shadowColor = '#ff002b'
  c.shadowBlur = 22
  c.lineWidth = 10
  c.beginPath()
  c.moveTo(-10,0)
  c.bezierCurveTo(135,0,212,0,350,bend)
  c.stroke()
  c.shadowBlur = 0
  c.strokeStyle = '#ffb3bf'
  c.lineWidth = 1.5
  c.stroke()
  c.fillStyle = '#e7d8dc'
  c.beginPath()
  c.moveTo(68,7)
  c.lineTo(50,39)
  c.lineTo(86,39)
  c.fill()
  if (after > 0) {
   c.globalAlpha = 1 - ease(after / 1.1)
   c.translate(292, -69 - after * 96)
   c.rotate(-.22)
   label('BOÏNG !',0,0,22,0)
  }
  c.restore()
 }

 function drawGroup(time) {
  storyBase()
  glow(20,535,310,'#660015')
  glow(405,180,210,'#51000b')
  c.save()
  c.globalAlpha = .58
  ribbon(time + 1.3,2)
  c.restore()
  storyHeader(clamp(time / groupDuration))
  if (time < 5.12) {
   c.save()
   c.globalAlpha = 1 - ease((time - 4.84) / .28)
   drawBoard(time)
   if (time < 2.46) {
    const lift = clamp((time - 2.12) / .34)
    c.save()
    c.translate(0, 15 * ease(time / 1.55) - 620 * lift * lift)
    headline('TON GROUPE A FAIT', 245, 41, '#fff', ease(time/.4))
    headline(numberFR(Math.round(groupDives * ease(time/1.55))), 383, 118, '#fff', ease(time/.4))
    headline('PLONGEONS', 464, 67, '#ff2347', ease(time/.55))
    c.restore()
   } else {
    const reveal = ease((time - 2.46) / .35)
    c.save()
    c.globalAlpha *= reveal
    c.translate(0, -32 * (1 - reveal))
    displayLine('AUCUN TREMPLIN',308,53)
    displayLine('N’A ÉTÉ ÉPARGNÉ',374,53,'#ff3756')
    label('durant cette saison.',200,421,22,0)
    c.restore()
   }
   c.restore()
  }
  if (time >= 4.93 && time < 8.6) {
   const progress = ease((time - 5.18) / 1.25)
   c.save()
   c.globalAlpha = ease((time - 4.93) / .42) * (1 - ease((time - 8.27) / .33))
   displayLine('ET TOI DANS TOUT ÇA ?',205,38)
   for (const [fraction,color] of [[0.99999,'#4a313b'], [share * progress,'#ff2147']]) {
    c.beginPath()
    c.strokeStyle = color
    c.lineWidth = 15
    c.lineCap = 'round'
    c.arc(200,385,116,-Math.PI/2,Math.PI*(2*fraction-.5))
    c.stroke()
   }
   displayLine(percentFR(share * progress),410,60)
   c.globalAlpha *= ease((time - 5.79) / .55)
   label(numberFR(personalDives)+' sur '+numberFR(groupDives)+' plongeons',200,583,16,0)
   label('étaient les tiens.',200,616,22,0,'#ff637c')
   c.restore()
  }
  if (time >= 8.42) {
   c.save()
   c.globalAlpha = ease((time - 8.42) / .38)
   label('Mais assez parlé des autres.',200,300,20,0)
   c.globalAlpha *= ease((time - 8.87) / .36)
   displayLine('PARLONS DE',386,56)
   const punch = ease((time - 9.22) / .42)
   c.globalAlpha *= punch
   displayLine('TOI.',550 + 48 * (1 - punch),166,'#ff2347')
   c.restore()
  }
 }

 const totalText = numberFR(personalDives)
 const heightText = totalHeight>=1000?(totalHeight/1000).toLocaleString('fr-CA',{maximumFractionDigits:1})+' km':totalHeight.toLocaleString('fr-CA',{maximumFractionDigits:1})+' m'
 const towerCount = Math.round(totalHeight / 330)
 const towerLabel = towerCount ? '≈ '+towerCount+(towerCount===1?' tour Eiffel':' tours Eiffel') : 'Moins d’une tour Eiffel'


 function scene(time, duration) {
  storyBase()
  glow(390,250,310,'#760018')
  glow(0,620,270,'#610012')
  c.save()
  c.globalAlpha = .46
  ribbon(time + 2, 2)
  c.restore()
  storyHeader(clamp(time / duration))
 }
 function reveal(time, delay, paint) {
  const progress = ease((time - delay) / .56)
  if (!progress) return
  c.save()
  c.globalAlpha *= progress
  c.translate(0, 20 * (1 - progress))
  paint()
  c.restore()
 }

 // Build individual glyphs once, preserving the exact spacing of each line.
 function sentenceGlyphs() {
  const lines = [
   {text:'Ton sport consiste',y:322,size:27,delay:.49},
   {text:'littéralement à tomber.',y:361,size:27,delay:.67},
   {text:'Et tu l’as fait…',y:439,size:25,delay:1.98}
  ]
  const glyphs=[]
  for(const line of lines) {
   c.font=line.size+'px Sans'
   const width=c.measureText(line.text).width
   for(let index=0;index<line.text.length;index++) {
    const letter=line.text[index]
    if(letter===' ') continue
    const before=c.measureText(line.text.slice(0,index)).width
    const advance=c.measureText(letter).width
    const x=200-width/2+before+advance/2
    glyphs.push({letter,x,y:line.y,size:line.size,delay:line.delay + index*.009,
     vx:(x-200)*.61+Math.sin(index*7.17+line.y)*62,
     vy:-112-Math.abs(Math.sin(index*3.37+line.y))*163,
     spin:Math.sin(index*8.13+line.y)*3.4})
   }
  }
  return glyphs
 }
 let impactGlyphs
 const collisionTime = 4.35
 const personalDuration = 11.6
 function smoothStep(value) {
  const t = clamp(value)
  return t*t*(3-2*t)
 }

 function impactNumber(age) {
  const fall = clamp(1 + age/.8)
  if (!fall) return
  const elapsed = Math.max(age,0)
  const position = 435 - 505*(1-fall*fall)
  const settle = 10*Math.sin(elapsed*19)*Math.exp(-elapsed*8)
  const compression = .05*Math.sin(elapsed*26)*Math.exp(-elapsed*12)
  c.save()
  c.translate(200,position+settle)
  c.scale(1+compression*.5,1-compression)
  c.font='145px Sport'
  c.textAlign='center'
  const metal=c.createLinearGradient(0,-132,0,8)
  metal.addColorStop(0,'#fff')
  metal.addColorStop(.7,'#fff6f7')
  metal.addColorStop(1,'#f59cae')
  c.fillStyle=metal
  c.shadowColor='rgba(7,1,4,.94)'
  c.shadowBlur=22
  if (age < 0) {
   c.globalAlpha=smoothStep((position-100)/130)
   const intensity=c.globalAlpha
   for(let i=6;i>0;i--) {
    c.globalAlpha=intensity*(7-i)*.012
    c.fillText(totalText,0,-i*fall*4,350)
   }
   c.globalAlpha=intensity
  }
  c.fillText(totalText,0,0,350)
  c.restore()
 }

 function shockwave(age) {
  if (age<0 || age>1.1) return
  c.save()
  c.translate(200,425)
  c.scale(1,.42)
  const remaining=1-age/1.1
  glow(0,0,260,'rgba(241,0,40,'+.68*remaining**5+')')
  c.shadowColor='#ff002e'
  c.shadowBlur=19
  for(const delay of [0,.075]) {
   const t=clamp((age-delay)/1.1)
   if(t===0) continue
   c.strokeStyle='rgba(255,55,84,'+(.9*(1-t)**2)+')'
   c.lineWidth=1+3*(1-t)**3
   c.beginPath()
   c.arc(0,0,490*(1-(1-t)**2),0,2*Math.PI)
   c.stroke()
  }
  c.restore()
 }
 function drawPersonal(time) {
  const age=time-collisionTime
  const motion=reduce ? 0 : 1
  const handoff=smoothStep(time/.72)
  storyBase()
  glow(20,535,310,'#660015')
  glow(405,180,210,'#51000b')
  c.save()
  c.globalAlpha=.58
  ribbon(groupDuration+1.3,2)
  c.restore()
  if (handoff<1) {
   c.save()
   c.globalAlpha=1-handoff
   c.translate(0,-38*handoff)
   if(groupDives) label('Mais assez parlé des autres.',200,300,20,0)
   displayLine('PARLONS DE',386,56)
   displayLine('TOI.',550,166,'#ff2347')
   c.restore()
  }
  c.save()
  c.beginPath()
  c.rect(0,95,400,705)
  c.clip()
  c.globalAlpha=1-smoothStep((time-11)/.6)
  if (age>=0 && motion) {
   const shake=Math.exp(-age*10)
   c.translate(3*Math.sin(age*63)*shake,6*Math.sin(age*53)*shake)
   shockwave(age)
  }
  // Delay measurement until the embedded font has loaded.
  if (!impactGlyphs) impactGlyphs=sentenceGlyphs()
  if (age<1.6) {
   for(const glyph of impactGlyphs) {
    const enter=smoothStep((time-glyph.delay)/.62)
    if (!enter) continue
    const contact = (glyph.y-435)/1250 + .00032*Math.abs(glyph.x-200)
    const flight=Math.max(0,age-contact)
    const x=glyph.x+glyph.vx*flight
    const y=glyph.y+glyph.vy*flight+700*flight*flight
    if(y>840) continue
    c.save()
    c.globalAlpha*=enter*(1-.55*smoothStep(flight/.19))*(1-smoothStep((y-694)/110))
    c.translate(x,y+14*(1-enter))
    c.rotate(glyph.spin*flight)
    c.font=glyph.size+'px Sans'
    c.textAlign='center'
    c.fillStyle='#fff2f5'
    c.fillText(glyph.letter,0,0)
    c.restore()
   }
  }
  impactNumber(age)
  reveal(time,5.53,()=>displayLine('FOIS',507,50,'#ff3a5e'))
  reveal(time,6.68,()=>label('Volontairement.',200,571,25,0))
  c.restore()
  storyHeader(clamp(time/personalDuration))
 }

 const heightDuration = 12
 const summitTime = 5.95
 const towerHeight = 1500
 let towerTexture

 // Draw the lattice once. The camera pans over the cached structure at full resolution.
 function buildTower() {
  const texture = document.createElement('canvas')
  texture.width = 1560
  texture.height = 4590
  const pen = texture.getContext('2d')
  pen.setTransform(3,0,0,-3,780,4554)
  const steel = pen.createLinearGradient(-240,0,240,0)
  for (const [stop,color] of [[0,'#890017'],[.22,'#ff5b66'],[.38,'#c20729'],[.53,'#ff394e'],[.72,'#f60832'],[1,'#720014']]) steel.addColorStop(stop,color)
  function beam(x,y,endX,endY,width,color=steel) {
   pen.strokeStyle=color
   pen.lineWidth=width
   pen.beginPath()
   pen.moveTo(x,y)
   pen.lineTo(endX,endY)
   pen.stroke()
  }
  function platform(y,w,h) {
   pen.fillStyle='#410513'
   pen.fillRect(-w,y,w*2,h)
   for(let x=-w+2;x<w-2;x+=5) beam(x,y,x,y+h,1.2,'#ff4b55')
   for(let k=0;k<=2;k++) beam(-w-3,y+k*h/2,w+3,y+k*h/2,k===0?4:2)
   beam(-w-4,y+h+1,w+4,y+h+1,1,'#ffc1aa')
   for(let x=-w;x<w;x+=9) beam(x,y+h,x,y+h+5,.8)
   beam(-w,y+h+5,w,y+h+5,.9)
  }
  // Each level gives the elevation, outside and inside edges of one pier.
  const levels=[[0,228,160],[80,189,126],[160,157,101],[255,125,73],[360,102,57],[520,72,33],[680,52,17],[865,36,8],[1070,25,5],[1260,19,4],[1340,18,4]]
  for (const side of [-1,1]) {
   pen.save()
   pen.scale(side,1)
   for(let i=1;i<levels.length;i++) {
    const [base,outer,inner]=levels[i-1]
    const [top,outerTop,innerTop]=levels[i]
    const rows=Math.ceil((top-base)/((outer-inner)*.82))
    const thickness=Math.max(2,(outer-inner)*.11)
    for(let row=0;row<rows;row++) {
     const t=row/rows
     const y=base+(top-base)*t
     const dy=(top-base)/rows
     const out=outer+(outerTop-outer)*t
     const inside=inner+(innerTop-inner)*t
     const nextOut=out+(outerTop-outer)/rows
     const nextInside=inside+(innerTop-inner)/rows
     beam(inside,y,out,y,thickness*.52)
     beam(inside,y,nextOut,y+dy,thickness*.47)
     beam(out,y,nextInside,y+dy,thickness*.47)
     beam((out+inside)/2,y,(nextOut+nextInside)/2,y+dy,thickness*.24,'#b42139')
     beam(inside,y,nextInside,y+dy,thickness)
     beam(out,y,nextOut,y+dy,thickness)
     beam(out+thickness*.42,y,nextOut+thickness*.42,y+dy,.9,'#ff998f')
     if(base>=520) beam(inside,y,-nextInside,y+dy,1.35)
    }
   }
   pen.fillStyle=steel
   pen.fillRect(148,-5,92,12)
   pen.fillRect(155,7,80,7)
   pen.restore()
  }
  for(let i=-32;i<=32;i++) {
   const x=i*3
   const y=206-.0057*x*x
   beam(x,y,x,251,1.1)
   if(i!==32) beam(x,y,x+3,206-.0057*(x+3)**2,7)
  }
  platform(251,140,22)
  platform(516,84,17)
  platform(1328,29,18)
  platform(1350,23,10)
  for(const side of [-1,1]) {
   beam(17*side,1360,6*side,1400,3)
   beam(6*side,1400,3*side,1440,2)
  }
  for(let y=1361;y<1440;y+=6) {
   const w=Math.max(4,17-(y-1360)*.25)
   beam(-w,y,w,y,1.8)
  }
  beam(0,1360,0,1459,5)
  beam(0,1459,0,towerHeight,2.3,'#ff8080')
  for(let y=1444;y<1493;y+=12) beam(-3,y,3,y,2)
  return texture
 }

 function drawHeight(time, towerOpacity = 1) {
  if (!towerTexture) towerTexture=buildTower()
  const progress = clamp((time-.95)/(summitTime-.95))
  const climb = progress**3*(10-15*progress+6*progress**2)
  const zoom = .78 + .93*climb
  const base = 745 + (455-745)*climb + towerHeight*zoom*climb
  const tip = base-towerHeight*zoom
  storyBase()
  glow(200,615-138*climb,395,'#600016')
  glow(315,325,290,'#37000b')
  for(const [x,y,size] of dust) {
   const position = (y + climb*(135+size*360))%800
   c.fillStyle='rgba(255,190,188,'+(.13+.24*size)+')'
   c.fillRect(x,position,.55+size,.55+size)
  }
  c.save()
  c.beginPath()
  c.rect(0,88,400,712)
  c.clip()
  const horizon = 648 - 553*smoothStep((time-1.1)/1.95)
  const haze=c.createLinearGradient(0,horizon-100,0,horizon+100)
  haze.addColorStop(0,'#080609')
  haze.addColorStop(1,'#08060900')
  c.globalAlpha=towerOpacity
  c.drawImage(towerTexture,200-260*zoom,tip-12*zoom,520*zoom,1530*zoom)
  c.fillStyle=haze
  c.fillRect(0,88,400,712)
  const edge=c.createLinearGradient(0,88,0,161)
  edge.addColorStop(0,'#080609')
  edge.addColorStop(1,'#08060900')
  c.fillStyle=edge
  c.fillRect(0,88,400,73)
  if(tip>74) {
   c.globalAlpha=towerOpacity*smoothStep((tip-74)/90)
   glow(200,tip,58,'#ff1339aa')
   glow(200,tip,9,'#ffbda8')
   c.fillStyle='#fff'
   c.beginPath()
   c.arc(200,tip,2.3,0,2*Math.PI)
   c.fill()
  }
  c.restore()
  const intro = ease(time/.8)*(1-smoothStep((time-1.02)/.93))
  if(intro>0) {
   c.save()
   c.globalAlpha=intro
   c.translate(0,-45*(1-intro))
   label('PRENONS UN PEU',200,270,13,3,'#ff8694')
   displayLine('DE HAUTEUR.',357,63)
   c.restore()
  }
  const shade=c.createLinearGradient(0,490,0,790)
  shade.addColorStop(0,'#08060900')
  shade.addColorStop(.52,'#080609fa')
  shade.addColorStop(1,'#080609')
  c.save()
  c.globalAlpha=smoothStep((time-5.5)/1.5)
  c.fillStyle=shade
  c.fillRect(0,490,400,310)
  c.restore()
  c.save()
  c.globalAlpha=1-smoothStep((time-11)/.8)
  reveal(time,summitTime,()=>{
   displayLine(heightText,254,101,'#fff',337)
   label(hasUnknownHeight ? 'de hauteur cumulée mesurable' : 'de hauteur cumulée',200,301,20,0,'#ffe8ea')
  })
  reveal(time,7.24,()=>label(towerLabel,200,378,32,-.7,'#ff5069'))
  reveal(time,8.95,()=>{
   label('Heureusement qu’on avait',200,647,19,0)
   label('rempli la piscine.',200,683,25,0,'#ff7a8d')
  })
  c.restore()
  if (time>=heightDuration) return
  storyHeader(clamp(time/heightDuration))
 }

 const favoriteDuration = 11.8
 // All completed repetitions for the selected athlete and period, before ranking.
 const allCounts=athleteStats.repetitions
 const perCode = new Map()
 for(const {code,total,height} of allCounts){
  const key=code?.trim().toUpperCase(), n=Number(total)
  if(!key || !Number.isSafeInteger(n) || n<=0)continue
  const entry=perCode.get(key) ?? {code:key,count:0,heights:new Set()}
  entry.count+=n
  entry.heights.add(height ?? null)
  perCode.set(key,entry)
 }
 const ranking = [...perCode.values()].sort((a,b)=>b.count-a.count).slice(0,5).map(({code,count,heights})=>{
  const labels=[...heights].filter(height=>height!==null).sort((a,b)=>a-b).map(height=>numberFR(height)+' m')
  if(heights.has(null))labels.push('Hauteur inconnue')
  return {code,count,heightLabel:labels.join(' · ')}
 })
 const favorite = ranking[0]
 const heartCenter = {x:200,y:404}
 const curveSamples = Array.from({length:201},(_,i)=>{
  const a = Math.PI + i*Math.PI/100
  return {
   x:200 + 139*Math.sin(a)**3,
   y:382 - 9.2*(13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a))
  }
 })

 // Equal spacing keeps the beacon moving smoothly through the lobes and the tip.
 const lengths = [0]
 for(let i=1;i<curveSamples.length;i++) {
  const a=curveSamples[i-1], b=curveSamples[i]
  lengths.push(lengths[i-1]+Math.hypot(b.x-a.x,b.y-a.y))
 }
 const outline=curveSamples.map((point,index)=>{
  const distance=lengths[200]*(index/200)
  const end=Math.max(1,lengths.findIndex(value=>value>=distance))
  const a=curveSamples[end-1], b=curveSamples[end]
  const t=(distance-lengths[end-1])/(lengths[end]-lengths[end-1])
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}
 })

 function loveSky() {
  storyBase()
  glow(200,477,395,'#600016')
  glow(315,325,290,'#37000b')
  for(const [x,y,size] of dust) {
   c.fillStyle='rgba(255,190,188,'+(.13+.24*size)+')'
   c.fillRect(x,(y+135+size*360)%800,.55+size,.55+size)
  }
 }
 function beacon(x,y,brightness) {
  c.save()
  c.globalAlpha*=brightness
  glow(x,y,44,'#ff0043cc')
  glow(x,y,12,'#ff234d')
  c.fillStyle='#fff2eb'
  c.beginPath()
  c.arc(x,y,3.3,0,Math.PI*2)
  c.fill()
  c.restore()
 }
 function contour(start,end) {
  c.beginPath()
  c.moveTo(outline[start].x,outline[start].y)
  for(let i=start+1;i<=end;i++) c.lineTo(outline[i].x,outline[i].y)
 }
 function heartFill() {
  const red=c.createLinearGradient(0,250,0,543)
  red.addColorStop(0,'#ff4563')
  red.addColorStop(.48,'#e10030')
  red.addColorStop(1,'#63001d')
  return red
 }
 function drawFavorite(time, layerOnly=false) {
  if (!layerOnly) {
  if(time < 1.7 && totalHeight) {
   drawHeight(heightDuration,1-smoothStep((time-.35)/1.35))
  } else loveSky()
  }
  const leave = smoothStep((time-.35)/1.35)
  const trace = smoothStep((time-1.7)/3.75)
  const fill = smoothStep((time-5.2)/.8)
  const beat = (time-5.4)%1.55
  const pulse = 1+fill*(1-smoothStep((time-10)/1.25))*
   (.034*Math.exp(-(((beat-.3)/.17)**2))+.016*Math.exp(-(((beat-.61)/.15)**2)))
  c.save()
  c.globalAlpha=1-smoothStep((time-5.02)/.58)
  reveal(time,.26,()=>label('Et parmi tous tes plongeons…',200,176,19,0))
  reveal(time,2.08,()=>{
   label('Il y en a un pour lequel',200,652,20,0)
   label('tu avais un faible.',200,686,24,0,'#ff8599')
  })
  c.restore()
  c.save()
  c.translate(200,400)
  c.scale(pulse,pulse)
  c.translate(-200,-400)
  const tipIndex = Math.min(199,Math.floor(trace*200))
  const fraction=trace*200-tipIndex
  const tip=outline[tipIndex], following=outline[tipIndex+1]
  const x=tip.x+(following.x-tip.x)*fraction
  const y=tip.y+(following.y-tip.y)*fraction
  if(trace>0) {
   contour(0,tipIndex)
   c.lineTo(x,y)
   c.shadowColor='#ff003c'
   c.shadowBlur=23
   c.strokeStyle='#ff214d'
   c.lineWidth=3.2
   c.stroke()
   c.lineWidth=1
   c.strokeStyle='#ffc0b8'
   c.stroke()
   if(fill>0) {
    c.globalAlpha*=fill
    contour(0,200)
    c.fillStyle=heartFill()
    c.fill()
   }
  }
  c.restore()
  if(leave<1) {
   beacon(200+80*Math.sin(leave*Math.PI),455+(outline[0].y-455)*leave-74*Math.sin(leave*Math.PI*2),1)
  } else beacon(x,y,1-fill)
  if(favorite)reveal(time,5.48,()=>{
   label('Ton plongeon préféré',200,187,22,0)
   displayLine(favorite.code,417,78,'#fff',199)
   c.fillStyle='#fff0f3';c.font='16px Sans';c.textAlign='center'
   c.fillText(favorite.heightLabel,200,450,170)
  })
  reveal(time,7.4,()=>label('Une belle histoire d’amour…',200,626,20,0))
  reveal(time,9.56,()=>label('Mais tu n’as pas été très fidèle.',200,673,19,0,'#ff8296'))
  const split = smoothStep((time-10.35)/1.15)
  if(split>0) {
   c.save()
   contour(0,200)
   c.clip()
   c.beginPath()
   c.moveTo(200,313)
   const crack=[[181,350],[210,388],[190,423],[222,460],[193,500],[200,545]]
   const amount = split*crack.length
   let last=[200,313]
   for(let i=0;i<crack.length;i++) {
    const part=clamp(amount-i)
    const p=crack[i]
    c.lineTo(last[0]+(p[0]-last[0])*part,last[1]+(p[1]-last[1])*part)
    if(part<1) break
    last=p
   }
   c.strokeStyle='#16020a'
   c.lineWidth=4*split
   c.stroke()
   c.restore()
  }
  if(layerOnly) return
  storyHeader(clamp(time/favoriteDuration))
 }

 // Split the heart into pointed shards, then reshape each shard into a segment of a bar.
 function flyShards(time) {
  const colors=['#ff284e','#fb2f51','#ed244a','#e02649','#db2142']
  const n=ranking.length
  if(!n) return
  const perRow=10
  const total=n*perRow
  const red=heartFill()
  for(let i=0;i<total;i++) {
   const a=outline[Math.round(200*i/total)]
   const b=outline[Math.round(200*(i+1)/total)]
   const row=Math.floor(i/perRow)
   const col=i%perRow
   const t=clamp((time-.1-row*.12-col*.03)/1.42)
   const move=smoothStep(t)
   const burst=Math.sin(t*Math.PI)*(1-t)*.68
   const width=304*ranking[row].count/ranking[0].count/perRow
   const left=66+col*width
   const y=262+row*79
   const corners=[heartCenter,a,b,heartCenter]
   const targets=[[left,y],[left+width+.2,y],[left+width+.2,y+7],[left,y+7]]
   const dx=(a.x-200)*burst*1.52
   const dy=(a.y-400)*burst*1.28
   c.beginPath()
   for(let k=0;k<4;k++){
    const p=corners[k], target=targets[k]
    c.lineTo(p.x+(target[0]-p.x)*move+dx,p.y+(target[1]-p.y)*move+dy)
   }
   c.closePath()
   c.fillStyle=t<.5?red:colors[row]
   c.fill()
   c.strokeStyle='rgba(255,107,132,'+(1-move)*.62+')'
   c.lineWidth=.65
   c.stroke()
  }
 }
 function drawRanking(time) {
  loveSky()
  if(time<.54) {
   c.save()
   c.globalAlpha=1-smoothStep(time/.54)
   drawFavorite(favoriteDuration,true)
   c.restore()
  }
  c.save()
  c.globalAlpha=smoothStep((time-.28)/.42)
  displayLine('TON TOP '+ranking.length,157,53)
  label('Plongeons les plus travaillés',200,189,14,0,'#ff98aa')
  for(let row=0;row<ranking.length;row++){
   c.fillStyle='#382127'
   c.fillRect(66,262+row*79,304,7)
  }
  c.restore()
  c.save()
  c.globalAlpha=smoothStep(time/.23)
  flyShards(time)
  c.restore()
  ranking.forEach(({code,count,heightLabel},row)=>{
   const elapsed=time-1.04-row*.19
   const amount=smoothStep(elapsed/.94)
   const baseline=250+79*row
   c.save()
   c.globalAlpha=smoothStep(elapsed/.55)
   c.translate(0,8*(1-amount))
   label('0'+(row+1),36,baseline,14,0,'#ff6b88')
   c.textAlign='left'
   c.font='29px Sport'
   c.fillStyle='white'
   c.fillText(code,66,baseline,126)
   c.font='14px Sans'
   c.textAlign='right'
   c.fillText(numberFR(Math.round(count*amount))+' répétitions',370,baseline,165)
   c.textAlign='left'
   c.fillStyle='#ffafbe'
   c.font='12px Sans'
   c.fillText(heightLabel,66,baseline+37,304)
   c.restore()
  })
  if(ranking.length>1) reveal(time,3.58,()=>{
   label('Visiblement, tu avais',200,655,20,0)
   label('plusieurs coups de cœur.',200,688,23,0,'#ff7894')
  })
  else if (!ranking.length) label('Classement indisponible',200,407,18,0)
  storyHeader(clamp(time/6.5))
 }

 const families = ['Avant', 'Arrière', 'Renversé', 'Retourné'];
 const directionIntro = 'Mais cette année, tu avais surtout tendance à aller dans une certaine direction…';
 const jokes = [
     'On t’a dit d’aller de l’avant dans la vie. Tu as pris ça un peu trop au sérieux.',
     'Tu as tourné le dos à tes problèmes {nombre} fois.',
     'Pourquoi faire simple quand on peut tout renverser ?',
     'Même quand tu pars, tu ne peux pas t’empêcher de revenir. Le tremplin doit te manquer.'
 ];


 const counts=[0,0,0,0]
 for(const row of allCounts) if(row.family) counts[row.family-1]+=row.total
 function getDirection(counts, choice, custom) {
     const total = counts.reduce((sum, n) => sum + n, 0);
     if (!total || !Number.isSafeInteger(total)) return null;
     // Stable tie-break in family code order.
     const index = /^[1-4]$/.test(choice) ? Number(choice) - 1 : counts.indexOf(Math.max(...counts));
     const n = counts[index];
     if (!n) return null;
     const count = n.toLocaleString('fr-CA');
     const share = n / total;
     const percent = share.toLocaleString('fr-CA', {style:'percent', maximumFractionDigits:1});
     const joke = (custom.trim() || jokes[index]).replaceAll('{nombre}', count);
     return {index, family: families[index], counts, n, count, total, share, percent, joke};
 }

 const settings=athleteStats.settings.directionSettings
 const direction=getDirection(counts,settings.family,settings.joke)
 function captionLines(str,y){
  let size=20,lines
  do{
   c.font=size+'px Sans'
   lines=['']
   for(let word of str.split(/\s+/)){
    let last=lines.length-1, line=(lines[last]+' '+word).trim()
    if(lines[last] && c.measureText(line).width>336) lines.push(word)
    else lines[last]=line
   }
   if(lines.length*size*1.37<=160 || size<=13) break
   size--
  }while(true)
  c.textAlign='center'
  lines.forEach((line,i)=>{
   c.fillStyle=i===lines.length-1?'#ff869d':'white'
   c.fillText(line,200,y+(i-(lines.length-1)/2)*size*1.37,342)
  })
 }
 function drawDirection(t){
  if(t<.65){
   drawRanking(6.5)
   c.fillStyle='rgba(10,6,9,'+smoothStep(t/.65)+')'
   c.fillRect(0,88,400,648)
  }else loveSky()
  const d=direction
  if(!d){label('Aucun plongeon admissible',200,400,19,0);return}
  c.save()
  c.globalAlpha=smoothStep((t-.55)/.52)*(1-smoothStep((t-3.35)/.58))
  reveal(t,.5,()=>label('Mais cette année,',200,347,25,0))
  reveal(t,.88,()=>label('tu avais surtout tendance',200,381,23,0))
  reveal(t,1.18,()=>label('à aller dans',200,415,23,0))
  reveal(t,1.5,()=>displayLine('UNE CERTAINE DIRECTION…',475,37,'#ff4564'))
  c.restore()
  reveal(t,3.7,()=>label('Ta direction préférée',200,158,21,0))
  const p=smoothStep((t-3.65)/1.85),a=Math.PI*p
  c.save()
  c.translate(200,278)
  c.globalAlpha=smoothStep((t-3.56)/.39)
  if(d.index===0){
   const z=.18+1.44*smoothStep(p/.64)-.62*smoothStep((p-.64)/.36)
   c.scale(z,z)
  }else if(d.index===1){
   c.scale(-Math.cos(a),1+.12*Math.sin(a))
  }else if(d.index===2){
   c.rotate(Math.PI*2*p)
  }else{
   c.translate(405*Math.sin(a),-65*Math.sin(a))
   c.rotate(p<.5?0:Math.PI*2*(p-1))
  }
  for(let i=0;i<5;i++){
   c.save()
   c.translate(0,-12*i*(1-p))
   c.globalAlpha*=i===0?1:.28*(1-p)
   if(i===0)glow(0,0,190,'#ff002955')
   c.font='88px Sport';c.textAlign='center'
   if(!i){c.fillStyle='#fff';c.fillText(d.family.toUpperCase(),0,32,350)}
   else{c.strokeStyle='#ff3454';c.lineWidth=1;c.strokeText(d.family.toUpperCase(),0,32,350)}
   c.restore()
  }
  c.restore()
  reveal(t,5.32,()=>{
   displayLine(numberFR(Math.round(d.n*ease((t-5.32)/1.12))),433,100,'#ff284e')
   label(d.n===1?'plongeon':'plongeons',200,466,20,0)
  })
  reveal(t,6.22,()=>{
   const q=ease((t-6.22)/1.04)
   for(let i=0;i<60;i++){
    c.fillStyle=(i+.5)/60<=q*d.share?'#ff2149':'#50313a'
    c.fillRect(51+i*5,499,3,12)
   }
   beacon(51+297*q*d.share,505,q)
   label(d.percent+' des '+numberFR(d.total)+' plongeons admissibles',200,546,15,0,'#ffdce3')
  })
  reveal(t,7.25,()=>captionLines(d.joke,646))
  if(t>=.65){
   storyHeader(clamp(t/10.8))
  }
 }
 function directionLabel(){
  return direction?directionIntro+' Ta direction préférée. '+direction.family+', '+direction.count+' plongeons, '+direction.percent+' des plongeons admissibles. '+direction.joke:'Aucun plongeon admissible'
 }

 const firstName=String(athleteStats.firstName||'').trim()
 const helixEntranceDuration=2.85
 function drawReplayHelix(time, opacity=1){
  const rotate=smoothStep((time+.48)/1.95)
  const assembly=smoothStep((time+helixEntranceDuration)/3.55)
  const phase=time*1.32+.62*Math.max(0,time-3)**3
  const zoom=1+.12*smoothStep((time-3.45)/1.45)
  const samples=Array.from({length:57},(_,i)=>{
   const x=i*5.9-165.2
   const wave=x*.035-phase
   const y=Math.sin(wave)*(81+4*Math.cos(x*.011))
   const progress=smoothStep(clamp((assembly-i*.002)/.88))
   const drift=(1-progress)*40
   return {x,y,z:Math.cos(wave),progress,drift,i}
  })
  const strandPoint=(sample,side)=>[
   sample.x+sample.drift*Math.cos(sample.i*2.4+side),
   sample.y*side+sample.drift*Math.sin(sample.i*2.4+side)
  ]
  c.save()
  c.translate(200,382+35*rotate)
  c.rotate(-Math.PI/2*(1-rotate))
  c.scale(zoom,(.59+.28*rotate)*zoom)
  c.globalAlpha*=opacity*smoothStep((time+helixEntranceDuration)/.7)
  c.lineCap='round'
  for(const sample of samples){
   if(sample.i%3!==0)continue
   c.strokeStyle='rgba(255,183,201,'+(.25*sample.progress)+')'
   c.lineWidth=1.35
   c.beginPath();c.moveTo(...strandPoint(sample,1));c.lineTo(...strandPoint(sample,-1));c.stroke()
  }
  for(const side of [-1,1]){
   for(let i=1;i<samples.length;i++){
    const sample=samples[i]
    const depth=(sample.z*side+1)/2
    const opacity=(.12+depth*.46)*sample.progress
    c.strokeStyle=side===1?'rgba(255,42,84,'+opacity+')':'rgba(255,222,226,'+opacity+')'
    c.lineWidth=1.2+1.45*depth
    c.beginPath();c.moveTo(...strandPoint(samples[i-1],side));c.lineTo(...strandPoint(sample,side));c.stroke()
   }
  }
  const particles=samples.flatMap(sample=>[-1,1].map(side=>({sample,side,depth:(sample.z*side+1)/2})))
  particles.sort((a,b)=>a.depth-b.depth)
  for(const {sample,side,depth} of particles){
   const [x,y]=strandPoint(sample,side)
   const radius=1.6+1.9*depth
   c.save()
   c.globalAlpha*=.43+depth*.57
   if(depth>.8 && sample.i%3===0){
    ellipse(x,y,radius*2.3,radius*2.3,side===1?'#ff204932':'#ffe4ea26')
   }
   ellipse(x,y,radius,radius,side===1?'#ff4263':'#fff0ee')
   if(depth>.65)ellipse(x-.55,y-.7,radius*.31,radius*.31,'#fff9f6')
   c.restore()
  }
  c.restore()
 }
 const dnaProfiles = {
  infatigable: {
   name:'L’Infatigable', phrase:'Tu te présentes, tu travailles, tu recommences.',
   angle:-.16, arms:[[-102,1],[98,59]], feet:[[-70,141],[69,111]], accent:'#ff4263'
  },
  explorateur: {
   name:'L’Explorateur', phrase:'Tu avances en découvrant.',
   angle:-.09, arms:[[-83,69],[105,-51]], feet:[[-56,142],[57,129]], accent:'#ff94a9'
  },
  batisseur: {
   name:'Le Bâtisseur', phrase:'Tu construis quelque chose de solide.',
   angle:.08, arms:[[-77,25],[87,29]], feet:[[-48,143],[55,143]], accent:'#ff6657'
  },
  cascadeur: {
   name:'Le Cascadeur', phrase:'Les grands défis t’attirent.',
   angle:-.32, arms:[[-103,-32],[105,-51]], feet:[[-86,94],[90,101]], accent:'#ff3058'
  },
  perfectionniste: {
   name:'Le Persévérant', phrase:'Tu te relèves et tu réessaies.',
   angle:.12, arms:[[-60,26],[77,58]], feet:[[-45,143],[51,143]], accent:'#ff719c'
  },
  technicien: {
   name:'Le Technicien', phrase:'Chez toi, la précision n’arrive pas par hasard.',
   angle:0, arms:[[-97,38],[98,38]], feet:[[-36,143],[36,143]], accent:'#ffb0bc'
  }
 }
 const dnaSettings=athleteStats.settings.dnaSettings
 function getDna() {
  const key=dnaSettings?.profile
  if(!Object.hasOwn(dnaProfiles,key))return null
  return {...dnaProfiles[key], key}
 }
 const dnaDuration=13
 function ellipse(x,y,rx,ry,color){
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill()
 }
 function cartoonPath(points,color,width) {
  c.beginPath()
  points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y))
  c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke()
 }
 function cartoonBox(x,y,w,h,r,color){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
 }
 function profileEffects(profile,t){
  const color=profile.accent
  glow(200,405,207,color+'48')
  c.save();c.translate(200,406)
  switch(profile.key){
   case 'infatigable':
    for(let i=0;i<9;i++){
     const x=((i*73-t*108)%340+340)%340-170, y=-110+i*28
     cartoonPath([[x,y],[x+28+i*2,y]],color+'7a',2)
    }
    break
   case 'explorateur':
    c.rotate(t*.13)
    for(let i=0;i<8;i++){
     c.rotate(Math.PI/4);star(0,-143,5+i%3*3,color)
     cartoonPath([[0,-119],[0,-130]],color+'60',2)
    }
    break
   case 'batisseur':
    for(let i=0;i<3;i++){
     const x=118+i*13
     const level=76-i*45
     const intensity=.28+.18*Math.sin(t*1.8-i)
     c.save()
     c.globalAlpha*=intensity
     for(const side of [-1,1]){
      cartoonPath([[side*92,level],[side*x,level],[side*x,level-26]],'#ff536e',1.4)
      ellipse(side*x,level-26,2.3,2.3,'#ffbdc6')
     }
     c.restore()
    }
    break
   case 'cascadeur':
    for(let i=0;i<14;i++){
     const a=i*Math.PI/7,d=108+((i*7+t*27)%29)
     cartoonPath([[Math.cos(a)*d,Math.sin(a)*d],[Math.cos(a)*(d+18),Math.sin(a)*(d+18)]],color+'9c',3)
    }
    break
   case 'perfectionniste':
    for(let i=0;i<3;i++){
     const r=102+i*22
     c.beginPath();c.arc(0,0,r,t*.5+i,t*.5+i+4.8);c.strokeStyle=color+'57';c.lineWidth=2;c.stroke()
    }
    break
   case 'technicien':
    for(let i=-5;i<=5;i++){
     cartoonPath([[i*28,-140],[i*28,140]],color+'2b',1)
     cartoonPath([[-140,i*28],[140,i*28]],color+'2b',1)
    }
    const sweep=125*Math.sin(t*1.5)
    cartoonPath([[-140,sweep],[140,sweep]],color+'99',2)
    break
  }
  c.restore()
 }
 function drawMascot(profile,t, centerY=382, scale=.93, float=4*Math.sin(t*3)){
  const mascotArt=mascotImages[profile.key]
  if(mascotArt?.naturalWidth){
   const transition=clamp((.93-scale)/.135)
   const height=343-137*transition
   const ratio=mascotArt.naturalWidth/mascotArt.naturalHeight
   const width=Math.min(height*ratio,310-125*transition)
   const fittedHeight=width/ratio
   const y=centerY+float+5*transition
   c.save()
   c.imageSmoothingEnabled=true
   c.imageSmoothingQuality='high'
   ellipse(200,y+fittedHeight*.49,width*.49,5,'#0c0209a6')
   c.drawImage(mascotArt,200-width/2,y-fittedHeight/2,width,fittedHeight)
   c.restore()
   return
  }
  const {key,accent,arms,feet,angle}=profile
  const skin='#ffd3bd', ink='#220d1b', suit='#a11635'
  c.save()
  c.translate(200,centerY+float)
  c.scale(scale,scale)
  c.rotate(angle)
  if(key==='explorateur'){
   cartoonBox(-61,-4,98,113,25,'#55182e')
   cartoonBox(-61,24,24,62,10,accent)
  }
  for(let i=0;i<2;i++){
   const side=i===0?-1:1
   const [fx,fy]=feet[i], [hx,hy]=arms[i]
   const knee=[fx*.72,fy-37]
   const hand=[hx,hy]
   const elbow=[side*64,hy*.55+23]
   cartoonPath([[side*23,69],knee,[fx,fy]],ink,30)
   cartoonPath([[side*23,69],knee,[fx,fy]],suit,22)
   cartoonBox(fx-16+side*5,fy-5,36,17,7,ink)
   cartoonPath([[fx-12+side*5,fy+8],[fx+13+side*5,fy+8]],accent,4)
   cartoonPath([[side*34,4],elbow,hand],ink,26)
   cartoonPath([[side*34,4],elbow,hand],skin,18)
   ellipse(hx,hy,12,12,skin)
  }
  cartoonBox(-45,-15,90,109,26,ink)
  const uniform=c.createLinearGradient(-42,-6,43,81)
  uniform.addColorStop(0,accent);uniform.addColorStop(1,suit)
  cartoonBox(-40,-10,80,97,22,uniform)
  cartoonPath([[-35,58],[36,58]],'#72152f',4)
  cartoonPath([[-26,13],[-14,36],[-3,13]],'#fff2e9',4)
  ellipse(0,-57,62,66,ink)
  ellipse(0,-54,55,58,skin)
  ellipse(-51,-46,12,14,skin);ellipse(51,-46,12,14,skin)
  c.beginPath();c.moveTo(-53,-57);c.bezierCurveTo(-70,-124,65,-143,55,-59)
  c.bezierCurveTo(34,-67,29,-88,12,-83);c.bezierCurveTo(-1,-74,-21,-80,-53,-57)
  c.fillStyle='#432333';c.fill()
  for(const side of [-1,1]){
   ellipse(side*21,-48,7,9,ink);ellipse(side*21+2,-51,2,2,'white')
   ellipse(side*35,-33,9,4,'#ee8a91')
  }
  c.beginPath();c.moveTo(-13,-29);c.quadraticCurveTo(0,-15,15,-31);c.lineWidth=3;c.strokeStyle=ink;c.stroke()
  switch(key){
   case 'infatigable':
    cartoonPath([[-52,-77],[50,-77]],accent,13);cartoonPath([[49,-76],[70,-62],[83,-66]],accent,7)
    cartoonBox(84,46,23,26,6,ink);ellipse(95,58,7,7,'#fff0f0')
    break
   case 'explorateur':
    ellipse(0,-108,36,32,accent);cartoonBox(-64,-96,128,12,6,ink)
    ellipse(108,-55,19,19,ink);ellipse(108,-55,14,14,'#fff1e9')
    star(108,-55,11,suit)
    break
   case 'cascadeur':
    ellipse(0,-107,52,26,accent)
    cartoonPath([[-51,-83],[53,-83]],ink,9)
    cartoonBox(-49,-92,98,23,10,ink);cartoonBox(-41,-89,82,14,6,'#ff8fad')
    cartoonPath([[-32,-79],[6,-87]],'white',3)
    cartoonPath([[18,2],[-3,24],[19,23],[1,47]],'#fff1dd',4)
    break
   case 'perfectionniste':
    cartoonBox(-49,2,87,90,9,ink);cartoonBox(-42,10,72,75,6,'#fff2e5')
    cartoonBox(-22,3,37,13,4,accent)
    for(let i=0;i<3;i++){
     const y=30+i*17
     cartoonPath([[-33,y],[-29,y+4],[-22,y-4]],suit,2)
     cartoonPath([[-13,y],[16,y]],'#b4717e',2)
    }
    cartoonPath([[74,57],[46,78]],'#ffd9bd',7)
    break
   case 'technicien':
    for(const x of [-23,23]){
     ellipse(x,-49,21,16,ink)
     c.globalAlpha*=.55;ellipse(x,-49,17,12,'#fdb3cc');c.globalAlpha/=.55
     cartoonPath([[x-11,-49],[x+11,-49]],'#fff3ed',2)
    }
    cartoonPath([[-5,-50],[5,-50]],ink,5)
    cartoonPath([[-104,38],[104,38]],'#fff1e9',12)
    for(let i=-4;i<=4;i++)cartoonPath([[i*21,34],[i*21,40]],suit,2)
    break
  }
  c.restore()
 }
 function dnaLabel(){
  const profile=getDna()
  return profile?'Ton ADN d’athlète. '+profile.name+'. '+profile.phrase:'Ton ADN d’athlète. Le coach peut choisir ton profil.'
 }
 function dna(t){
  loveSky()
  const profile=getDna()
  const burst=smoothStep((t-4.9)/1.05)
  const sceneReveal=smoothStep((t-5.7)/1.05)
  if(burst<1){
   const entranceOpacity=hasMoments?1:smoothStep(t/.55)
   drawReplayHelix(t,(1-burst)*entranceOpacity)
  }
  c.save()
  c.globalAlpha=1-smoothStep((t-4.35)/.86)
  ;['Toutes ces heures.','Tous ces plongeons.','Tous ces efforts.'].forEach((line,i)=>{
   reveal(t,i*.68,()=>label(line,200,182+i*35,21,0))
  })
  reveal(t,2.5,()=>{
   displayLine('MAIS QU’EST-CE QUI FAIT DE TOI',595,35)
   displayLine('UN PLONGEUR UNIQUE ?',642,48,'#ff819b')
  })
  c.restore()
  if(t>=4.9 && t<8){
   const age=t-4.9
   c.save()
   c.globalAlpha=(1-smoothStep((age-.56)/2.5))*smoothStep(age/.29)
   glow(200,407,170,'#ffd3da80')
   for(let i=0;i<145;i++){
    const angle=i*2.39996
    const speed=27+i%19*12
    const x=200+Math.cos(angle)*age*speed + Math.sin(i*.6)*91
    const y=407+Math.sin(angle)*age*speed
    ellipse(x,y,1+i%4*.65,1+i%4*.65,i%3?'#ff355b':'#fff2e8')
   }
   c.restore()
  }
  if(profile && sceneReveal>0){
   c.save()
   c.globalAlpha=sceneReveal
   profileEffects(profile,t-5.7)
   drawMascot(profile,t-5.7)
   c.restore()
   drawDnaIdentity(t,profile)
  }else if(sceneReveal>0){
   reveal(t,6.1,()=>label('Ton coach pourra choisir ton profil ADN.',200,414,17,0))
  }
  storyHeader(clamp(t/dnaDuration))
 }

 function drawDnaIdentity(t,profile,opacity=1){
  c.save()
  c.globalAlpha*=opacity
   reveal(t,6.22,()=>displayLine(profile.name.toLocaleUpperCase('fr-CA'),190,95))
   reveal(t,7.05,()=>{
    c.fillStyle='#ff315766';c.fillRect(72,564,256,1)
    c.font='16px Sans';c.textAlign='center';c.fillStyle='#fff2ee';c.fillText(profile.phrase,200,607,350)
   })
  c.restore()
 }

 const nextReplayYear=replayYear+1
 const finaleDuration=9.4
 const congratulations=firstName?'BRAVO, '+firstName.toLocaleUpperCase('fr-CA')+' !':'BRAVO À TOI !'
 const recap=[
  ['Plongeons',personalDives ? totalText : '—'],
  [plannedTrainingTime ? 'Durée prévue' : 'Temps d’entraînement',durationLabel],
  [countsAttendance ? 'Présences' : 'Séances',numberFR(training.sessions)],
  favorite ? ['Plongeon préféré',favorite.code,favorite.heightLabel] : ['Plongeon préféré','—']
 ]
 function finaleConfetti(t, centerY) {
  const age=t-4.1
  if(age<0)return
  for(let i=0;i<500;i++){
   const elapsed=age-(i%11)*.035
   if(elapsed<0)continue
   const angle=i*2.39996
   const speed=43+(i%23)*5.1
   const x=200+Math.cos(angle)*speed*elapsed
   const y=centerY+Math.sin(angle)*speed*elapsed*.54+26*elapsed*elapsed
   const fade=1-smoothStep((elapsed-1.28)/1.5)
   if(fade<=0 || x<2 || x>398 || y<174 || y>407)continue
   c.save();c.translate(x,y);c.rotate(angle+elapsed*(1+i%5))
   c.globalAlpha=fade*smoothStep(elapsed/.19)*.85
   c.fillStyle=i%3?'#ff3258':'#fff4ee'
   c.fillRect(-2,-3,2+2*Math.abs(Math.cos(elapsed*5+i)),6+i%4)
   c.restore()
  }
 }
 function victoryBackdrop(t, y){
  c.save()
  const fade=smoothStep(t/1.3)
  c.globalAlpha=fade
  glow(200,y,213,'#ff003590')
  const ring=c.createLinearGradient(0,y-112,0,y+111)
  ring.addColorStop(0,'#ff355a')
  ring.addColorStop(.52,'#ad032e')
  ring.addColorStop(1,'#330116')
  ellipse(200,y,108,108,ring)
  c.strokeStyle='#ff78997d'
  c.lineWidth=.8
  for(const r of [114,119]){
   c.beginPath();c.arc(200,y,r,0,Math.PI*2);c.stroke()
  }
  for(let i=0;i<96;i++){
   const angle=i*Math.PI/48
   const r=i%4===0?128:123
   c.strokeStyle=i%4===0?'#ff97a894':'#ff587660'
   c.beginPath()
   for(const radius of [120,r])c.lineTo(200+radius*Math.cos(angle),y+radius*Math.sin(angle))
   c.stroke()
  }
  c.font='104px Sport'
  c.textAlign='center'
  c.lineWidth=1
  c.strokeStyle='#ff5978af'
  const yearText=String(replayYear)
  c.strokeText(yearText.slice(0,2),52,y+39,81)
  c.strokeText(yearText.slice(2),348,y+39,81)
  for(let i=0;i<76;i++){
   const a=i*2.39996
   const radius=98+(i*37)%77
   const x=200+radius*Math.cos(a)
   const py=y+radius*.76*Math.sin(a)+5*Math.sin(t+i)
   const size=1.2+1.1*Math.cos(i*4+t)
   if(i%7===0)star(x,py,size+2.5,'#fff1dc')
   else if(i%3===0){
    c.save()
    c.translate(x,py)
    c.rotate(a)
    c.fillStyle=i%2?'#ff688c':'#fff1dc'
    c.fillRect(-1.5,-3,3,6)
    c.restore()
   }
   else ellipse(x,py,size,size,i%3?'#ff174a':'#ffdbdc')
  }
  c.restore()
 }
 function victoryTitle(t){
  const entrance=clamp((t-.65)/.55)
  if(!entrance)return
  const scale=1+.38*(1-ease(entrance))+.045*Math.sin(entrance*Math.PI)
  c.save()
  c.globalAlpha=entrance
  c.translate(200,150)
  c.transform(scale,-.04,-.09,scale,0,0)
  c.font='67px Sport'
  c.shadowColor='#ff174a'
  c.shadowBlur=32*Math.sin(Math.PI*clamp((t-.75)/1.3))
  c.textAlign='right';c.fillStyle='#fff9f3';c.fillText('QUELLE',-3,20,169)
  c.textAlign='left';c.fillStyle='#ff244c';c.fillText('ANNÉE !',7,20,169)
  c.restore()
 }
 function finale(t, exportCard=false) {
  const elapsed=Math.min(t,finaleDuration)
  const settle=smoothStep(elapsed/1.58)
  const profile=getDna()
  const mascotTime=dnaDuration-5.7+elapsed
  const mascotY=382-96*settle
  loveSky()
  if(profile && settle<1){
   c.save()
   c.globalAlpha=1-smoothStep(elapsed/.63)
   profileEffects(profile,mascotTime)
   drawDnaIdentity(dnaDuration+elapsed,profile)
   c.restore()
  }
  victoryBackdrop(elapsed,296)
  if(profile){
   drawMascot(profile,mascotTime,mascotY,.93-.135*settle,4*(1-settle)*Math.sin(mascotTime*3))
  }else{
   c.save()
   c.globalAlpha=settle
   star(200,296,68,'#fff1ec')
   star(200,296,48,'#e42248')
   c.restore()
  }
  finaleConfetti(elapsed,mascotY)
  victoryTitle(elapsed)
  if(exportCard){
   c.drawImage(dp,190,149,1710,392,24,40,96,22)
   label('REPLAY  '+replayYear,322,57,12,1.5,'#ffd8dc')
  }else storyHeader(clamp(elapsed/finaleDuration))
  reveal(elapsed,1.56,()=>{
   c.save()
   c.translate(200,444)
   c.transform(1,-.035,-.07,1,0,0)
   c.fillStyle='#0d060c'
   const name=firstName.toLocaleUpperCase('fr-CA')
   c.font='57px Sport'
   c.textAlign='center'
   const width=Math.min(366,Math.max(196,c.measureText(name).width+48))
   c.fillRect(-width/2,-47,width,54)
   c.fillStyle='#ff2951'
   c.fillRect(-width/2,-47,4,54)
   c.fillRect(width/2-4,-47,4,54)
   c.fillStyle='#fff6ee'
   c.fillText(name||'REPLAY '+replayYear,0,1,width-24)
   c.restore()
  })
  reveal(elapsed,1.95,()=>{
   if(profile)label(profile.name,200,473,17,.5,'#ff95a8')
  })
  reveal(elapsed,2.28,()=>{
   const rule=c.createLinearGradient(28,0,372,0)
   rule.addColorStop(0,'#ff244c00');rule.addColorStop(.5,'#ff6081b3');rule.addColorStop(1,'#ff244c00')
   c.fillStyle=rule
   for(const y of [487,547,favorite?614:606])c.fillRect(28,y,344,1)
   c.fillStyle='#ff53764a';c.fillRect(200,495,1,104)
  })
  recap.forEach(([title,value,detail],i)=>{
   const p=ease((elapsed-2.5-i*.36)/.82)
   if(!p)return
   c.save()
   c.globalAlpha=p
   const x=200+(i%2?86:-86)*(1+.56*(1-p))
   const y=522+Math.floor(i/2)*59+18*(1-p)
   c.fillStyle='#fff7f3';c.font='35px Sport';c.textAlign='center'
   c.fillText(value,x,y,144)
   c.fillStyle='#ffbdc7';c.font='12px Sans'
   c.fillText(title,x,y+16,152)
   if(detail){
    c.font='9px Sans'
    c.fillText(detail,x,y+27,152)
   }
   c.restore()
  })
  reveal(elapsed,5.12,()=>displayLine(congratulations,653,47))
  reveal(elapsed,6.31,()=>label('Et ce n’est que le début.',200,679,15,0,'#ffddd9'))
  reveal(elapsed,7.39,()=>displayLine(nextReplayYear+'. ENCORE PLUS HAUT.',717,35,'#ff4165'))
 }
 function makeShareCard(){
  const output=document.createElement('canvas')
  output.width=1080
  output.height=1920
  const originalContext=c
  try{
   c=output.getContext('2d')
   finale(finaleDuration,true)
  }finally{c=originalContext}
  return output
 }

 const results=[...athleteStats.settings.results].sort((a,b)=>a.date.localeCompare(b.date))
 const bestScore=results.filter(r=>r.points!==undefined).sort((a,b)=>b.points-a.points)[0]
 const bestDive=results.filter(r=>r.bestDive).sort((a,b)=>b.bestDive.mark-a.bestDive.mark)[0]
 const competition={
  dates:[...new Set(results.map(r=>r.date))].map(dateLabel),
  personalRecords:results.filter(r=>r.personalRecord).length,
  bestScore,
  bestDive:bestDive && {...bestDive.bestDive,height:bestDive.height},
 }
 const seasonProgress=athleteStats.progress
 const chartHeight=seasonProgress?.height
 const hasProgress=Boolean(seasonProgress)
 const hasMoments=competition.dates.length>0
 const progressIntroDuration = 4.4
 const chartDrawingDelay = 1.05
 const progressDuration = 13.8
 const defaultMomentsIntroDuration = 2.45
 const momentsIntroDuration = 5.25
 const momentsIntroExtension = momentsIntroDuration - defaultMomentsIntroDuration
 const helixEntranceTime = 13 + momentsIntroExtension
 const momentsDuration = helixEntranceTime + helixEntranceDuration
 const pink = '#ff3157'
 const pale = '#ffafbe'
 const formatScore = (n,d=1) => n.toLocaleString('fr-CA',{minimumFractionDigits:d,maximumFractionDigits:d})
 const competitionSeries=competitionProgress(results,athleteStats.start,athleteStats.end)
 const competitionPageDuration=10.4
 const competitionProgressDuration=competitionPageDuration*Math.max(1,competitionSeries.length)
 const competitionProgressLabel='Évolution des scores en compétition · '+(competitionSeries.length
  ? competitionSeries.map(series=>series.height+' m : '+series.points.map(point=>formatScore(point.points)+' le '+dateLabel(point.date)).join(', ')+(series.change===null?' · Évolution non calculable':' · '+formatCompetitionChange(series.change))).join('. ')
  : 'Aucun score officiel renseigné sur cette période.')
 function formatCompetitionChange(change) {
  return change.toLocaleString('fr-CA',{style:'percent',signDisplay:'exceptZero',minimumFractionDigits:1,maximumFractionDigits:1})
 }
 function drawCompetitionProgress(time) {
  loveSky()
  const index=Math.min(competitionSeries.length-1,Math.floor(time/competitionPageDuration))
  const series=competitionSeries[index]
  const t=series?time-index*competitionPageDuration:time
  const improved=series?.change>0
  reveal(t,0,()=>{
   displayLine(improved?'TU N’ES PLUS AU MÊME':'TES SCORES EN',143,41)
   displayLine(improved?'POINT QU’AU DÉPART.':'COMPÉTITION.',188,41)
  })
  if(!series){
   reveal(t,.6,()=>{
    label('CHAQUE COMPÉTITION COMPTE.',200,337,16,1,pale)
    label('Aucun score officiel renseigné',200,391,15,0)
    label('sur cette période.',200,417,15,0)
    label('Tes prochains résultats écriront la suite.',200,557,14,0,pale)
   })
  }else{
   const phase=t-1.05
   const scores=series.points.map(point=>point.points)
   const low=Math.min(...scores), high=Math.max(...scores), range=Math.max(1,high-low)
   const firstDate=Date.parse(series.points[0].date), lastDate=Date.parse(series.points.at(-1).date)
   const points=series.points.map((point,i)=>[
    lastDate>firstDate?43+(Date.parse(point.date)-firstDate)/(lastDate-firstDate)*309:43+i*309/Math.max(1,scores.length-1),
    high===low?369:453-(point.points-low)/range*189,
   ])
   reveal(t,.2,()=>label('ÉVOLUTION · '+series.height+' '+(series.height===1?'MÈTRE':'MÈTRES'),200,230,12,2,pale))
   c.save()
   c.globalAlpha*=ease(t/.65)
   c.strokeStyle='#ffffff24';c.lineWidth=1;c.setLineDash([4,5])
   for(let y=270;y<=475;y+=51){c.beginPath();c.moveTo(36,y);c.lineTo(365,y);c.stroke()}
   c.setLineDash([])
   if(phase>=0){
    const travel=smoothStep(phase/3.25)*Math.max(0,points.length-1)
    const segment=Math.min(Math.max(0,points.length-2),Math.floor(travel))
    const next=points[Math.min(segment+1,points.length-1)]
    const cursor=points[segment].map((value,i)=>value+(next[i]-value)*(travel-segment))
    const trail=[...points.slice(0,segment+1),cursor]
    const plot=()=>{c.beginPath();c.moveTo(...trail[0]);trail.slice(1).forEach(point=>c.lineTo(...point))}
    plot();c.lineTo(cursor[0],476);c.lineTo(trail[0][0],476);c.closePath()
    const shade=c.createLinearGradient(0,255,0,476);shade.addColorStop(0,'#ff315750');shade.addColorStop(1,'#ff315700')
    c.fillStyle=shade;c.fill()
    plot();c.strokeStyle=pink;c.lineWidth=4;c.lineJoin='round';c.lineCap='round';c.stroke()
    beacon(...cursor,1)
    c.fillStyle='white';c.beginPath();c.arc(...points[0],4,0,Math.PI*2);c.fill()
   }
   c.restore()
   reveal(phase,.3,()=>label(formatScore(scores[0]),62,points[0][1]-17,17,0))
   if(points.length>1)reveal(phase,3.25,()=>label(formatScore(scores.at(-1)),335,points.at(-1)[1]-18,19,0))
   label(dateLabel(series.points[0].date).toLocaleUpperCase('fr-CA'),94,509,10,1,pale)
   if(points.length>1)label(dateLabel(series.points.at(-1).date).toLocaleUpperCase('fr-CA'),309,509,10,1,pale)
   reveal(phase,3.5,()=>{
    const summaries=competitionSeries.length===1?[series]:[series,competitionSeries[(index+1)%competitionSeries.length]].sort((a,b)=>a.height-b.height)
    summaries.forEach((item,i)=>{
     const x=summaries.length===1?115:28+i*178
     c.fillStyle='#ffffff0b';c.fillRect(x,536,169,85)
     label(item.height+' '+(item.height===1?'MÈTRE':'MÈTRES'),x+84,561,13,1.5,pale)
     c.font='40px Sport';c.textAlign='center';c.fillStyle=pink
     c.fillText(item.change===null?'—':formatCompetitionChange(item.change),x+84,605,158)
    })
   })
   reveal(phase,4.6,()=>label(series.change===null?'Deux dates et un score initial positif':'Le progrès n’est pas toujours une ligne droite.',200,666,series.change===null?13:14,0))
   reveal(phase,5.3,()=>label(series.change===null?'permettent de calculer ton évolution.':improved?'Mais regarde jusqu’où tu es arrivé.':'Chaque compétition fait partie du chemin.',200,705,15,0,pale))
   if(competitionSeries.length>1)label('HAUTEUR '+(index+1)+' / '+competitionSeries.length,200,740,9,1,pale)
  }
  label('Résultats officiels · '+period,200,765,9,0,'#bcaab0')
  storyHeader(clamp(time/competitionProgressDuration))
 }
 function couplet(t, lines, lineInterval=.57) {
  loveSky()
  lines.forEach((line,i)=>reveal(t,.10+i*lineInterval,()=>displayLine(line,344+i*54,33,i<2?'white':pale)))
 }
 function scoreChange(scores) {
  if(!scores?.length || scores[0]===0)return null
  return ((scores.at(-1)-scores[0])/scores[0]).toLocaleString('fr-CA',{style:'percent',signDisplay:'exceptZero',minimumFractionDigits:1,maximumFractionDigits:1})
 }
 function drawProgress(t) {
  if(t<progressIntroDuration){
   couplet(t,['PEU IMPORTE LA DIRECTION','QUE TU PRENAIS…','L’IMPORTANT, C’EST LE CHEMIN','QUE TU AS PARCOURU.'])
  }else{
   loveSky()
   const headingTime=t-progressIntroDuration
   const phase=headingTime-chartDrawingDelay
   const series=seasonProgress.scores
   const low=Math.min(...series), high=Math.max(...series), range=Math.max(1,high-low)
   const points=series.map((n,i)=>[43+i*309/(series.length-1),453-(n-low)/range*189])
   const travel=smoothStep(phase/3.75)*(points.length-1)
   const segment=Math.min(points.length-2,Math.floor(travel)), fraction=travel-segment
   const cursor=points[segment].map((v,i)=>v+(points[segment+1][i]-v)*fraction)
   reveal(headingTime,0,()=>{
    displayLine('REGARDE LE CHEMIN',143,41)
    displayLine('PARCOURU.',188,41)
    label('SIMULATIONS · '+seasonProgress.code+' · '+chartHeight+' m',200,230,12,2,pale)
   })
   c.save()
   c.globalAlpha=smoothStep(headingTime/.65)
   c.beginPath();c.rect(20,241,360,259);c.clip()
   const follow=Math.max(0,cursor[0]-238)*(1-smoothStep((phase-3)/1.1))
   c.translate(-follow,0)
   c.strokeStyle='#ffffff24';c.lineWidth=1;c.setLineDash([4,5])
   for(let y=270;y<=475;y+=51){c.beginPath();c.moveTo(36,y);c.lineTo(365,y);c.stroke()}
   c.setLineDash([])
   if(phase>=0){
   c.globalAlpha=smoothStep(phase/.3)
   const trail=[...points.slice(0,segment+1),cursor]
   function plot(){
    c.beginPath();c.moveTo(...trail[0]);trail.slice(1).forEach(point=>c.lineTo(...point))
   }
   plot();c.lineTo(cursor[0],476);c.lineTo(trail[0][0],476);c.closePath()
   const shade=c.createLinearGradient(0,255,0,476);shade.addColorStop(0,'#ff315750');shade.addColorStop(1,'#ff315700')
   c.fillStyle=shade;c.fill()
   plot();c.strokeStyle=pink;c.lineWidth=4;c.lineJoin='round';c.lineCap='round';c.stroke()
   beacon(...cursor,1)
   c.fillStyle='white';c.beginPath();c.arc(...points[0],4,0,Math.PI*2);c.fill()
   }
   c.restore()
   reveal(phase,.5,()=>label(formatScore(series[0]),52,points[0][1]-16,17,0))
   reveal(phase,3.75,()=>label(formatScore(series.at(-1)),340,points.at(-1)[1]-18,19,0))
   label(dateLabel(seasonProgress.dates[0]).toLocaleUpperCase('fr-CA'),94,509,10,1,pale)
   label(dateLabel(seasonProgress.dates[1]).toLocaleUpperCase('fr-CA'),309,509,10,1,pale)
   reveal(phase,4,()=>{
     const change=scoreChange(series)
     const x=115
    c.fillStyle='#ffffff0b';c.fillRect(x,536,169,85)
    label('NOTE MOYENNE',x+84,561,13,1.5,pale)
    c.font='40px Sport';c.textAlign='center';c.fillStyle=pink;c.fillText(change??'—',x+84,605,158)
   })
   reveal(phase,5.45,()=>label('Le progrès n’est pas toujours une ligne droite.',200,666,14,0))
   reveal(phase,6.15,()=>label('Mais regarde jusqu’où tu es arrivé.',200,705,16,0,pale))
  }
  storyHeader(clamp(t/progressDuration))
 }
 function star(x,y,r,color) {
  c.beginPath()
  for(let i=0;i<10;i++){
   const a=i*Math.PI/5-Math.PI/2, radius=i%2?r*.43:r
   c.lineTo(x+Math.cos(a)*radius,y+Math.sin(a)*radius)
  }
  c.closePath();c.fillStyle=color;c.fill()
 }
 function trophy() {
  c.save();c.translate(200,245)
  c.strokeStyle=pink;c.lineWidth=4;c.lineJoin='round'
  c.beginPath();c.moveTo(-51,-55);c.lineTo(51,-55);c.lineTo(51,-5)
  c.bezierCurveTo(51,61,-51,61,-51,-5);c.closePath();c.stroke()
  for(const side of [-1,1]){
   c.beginPath();c.moveTo(side*51,-39);c.lineTo(side*78,-39)
   c.quadraticCurveTo(side*83,22,side*46,21);c.stroke()
  }
  c.beginPath();c.moveTo(0,43);c.lineTo(0,76);c.moveTo(-30,76);c.lineTo(30,76)
  c.lineTo(30,92);c.moveTo(-43,92);c.lineTo(43,92);c.stroke()
  star(0,-9,31,pink)
  c.restore()
 }
 function awards(t) {
  loveSky()
  const appear=getDna()?1-smoothStep((t-13)/1.15):1
  c.save();c.globalAlpha=appear
  reveal(t,2.65,()=>displayLine('TES MOMENTS DE GLOIRE.',145,59))
  reveal(t,2.65,trophy)
  const gather=smoothStep((t-4.15)/.64)
  competition.dates.slice(0,6).forEach((date,i)=>reveal(t,2.8+i*.13,()=>{
   c.save();c.globalAlpha*=1-gather
   label(date,107,347+i*17+(391-(347+i*17))*gather,11,1,pale)
   c.restore()
  }))
  reveal(t,4.42,()=>{
   c.font='57px Sport';c.textAlign='center';c.fillStyle='white';c.fillText(competition.dates.length,107,407)
   label('COMPÉTITIONS',107,430,12,1,pale)
  })
  const records=competition.personalRecords??0
  const recordsShown=Math.min(9,records)
  for(let i=0;i<recordsShown;i++)reveal(t,4.6+i*.15,()=>{
   const x=293+(i-(recordsShown-1)/2)*16
   star(x,353,7.6,'#ff7694')
  })
  if(records>0)reveal(t,5.1,()=>{
   c.font='57px Sport';c.textAlign='center';c.fillStyle='white';c.fillText(records,293,407)
   label('RECORDS PERSONNELS',293,430,12,1,pale)
  })
  const bestScore=competition.bestScore
  if(bestScore)reveal(t,5.85,()=>{
   c.fillStyle='#ffffff0b';c.fillRect(30,454,340,107)
   label('TON MEILLEUR SCORE',200,478,12,2,pale)
   const flash=clamp((t-5.85)/.7)
   displayLine(formatScore(flash<1?bestScore.points*(.77+Math.floor(flash*13)/56):bestScore.points,2),527,58)
   label(bestScore.height+' m',200,550,14,0)
  })
  const bestDive=competition.bestDive
  if(bestDive)reveal(t,7.55,()=>{
   label('TON MEILLEUR PLONGEON',200,595,12,2,pale)
   label(bestDive.code+' · '+bestDive.height+' m',111,636,24,0)
   label(formatScore(bestDive.mark),308,636,29,0)
  })
  reveal(t,9.2,()=>label('Prends un instant pour être fier de toi.',200,673,15,0))
  reveal(t,10.25,()=>displayLine('TU L’AS MÉRITÉ.',725,44,pale))
  c.restore()
 }
 function helixTransition(t) {
  drawReplayHelix(t-helixEntranceDuration)
  c.save()
  c.globalAlpha=1-smoothStep((t-helixEntranceDuration+.38)/.38)
  drawHelixBridgeText(t)
  c.restore()
 }
 function drawHelixBridgeText(t) {
  reveal(t,.5,()=>{
   displayLine('MAIS TES RÉSULTATS NE RACONTENT',138,31)
   displayLine('PAS TOUTE TON HISTOIRE.',178,36)
  })

 }
 function drawMoments(t) {
  if(t<momentsIntroDuration){
   couplet(t,['UNE ANNÉE, CE N’EST PAS','SEULEMENT UNE QUESTION DE CHIFFRES.','C’EST AUSSI DES MOMENTS','DONT TU PEUX ÊTRE FIER.'],.88)
  }else{
   awards(t-momentsIntroExtension)
   if(getDna() && t>=helixEntranceTime)helixTransition(t-helixEntranceTime)
  }
  storyHeader(clamp(t/momentsDuration))
 }

 const slides = [
  {draw,label:introLabel,still:3},
  ...(training.minutes===null ? [] : [{draw:drawTraining,label:trainingLabel,still:7}]),
  ...(training.sessions ? [
   {draw:drawSessions,label:training.sessions+(countsAttendance
    ? (training.sessions===1?' présence':' présences') : (training.sessions===1?' séance terminée':' séances terminées'))+' du '+period+'. « Elle a l’air frette. »',still:7},
   {draw:drawCalendar,label:calendarLabel,still:7},
   ...(personalDives?[{draw:drawTransition,label:training.sessions+' entraînements. Faisons le compte.',duration:transitionDuration,still:t=>t<1.6?1.25:t<4.2?3:5.6}]:[]),
  ]:[]),
  ...(groupDives ? [{draw:drawGroup,duration:groupDuration,label:'Ton groupe a fait '+numberFR(groupDives)+' plongeons. Ta part · '+percentFR(share)+'.',still:t=>t<2.35?2:t<4.95?4:t<8.42?7:10}]:[]),
  ...(personalDives ? [{draw:drawPersonal,duration:personalDuration,label:totalText+' plongeons personnels.',still:10}]:[]),
  ...(totalHeight ? [{draw:drawHeight,duration:heightDuration,label:heightText+' de hauteur cumulée mesurable. '+towerLabel+'.',still:11}]:[]),
  ...(favorite ? [
   {draw:drawFavorite,duration:favoriteDuration,label:'Ton plongeon préféré · '+favorite.code+' · '+favorite.heightLabel+'.',still:t=>t<5.4?4.8:t<9.5?8.5:10.3},
   {draw:drawRanking,duration:6.5,label:'Top '+ranking.length+'. '+ranking.map(item=>item.code+' · '+item.heightLabel+' · '+item.count+' répétitions').join(', '),still:6},
  ]:[]),
  ...(direction ? [{draw:drawDirection,duration:10.8,label:directionLabel(),still:10.4}]:[]),
  ...(hasProgress ? [{draw:drawProgress,duration:progressDuration,still:12.8,label:'Progression en simulation · '+seasonProgress.code+' · '+chartHeight+' m · '+seasonProgress.scores.map(n=>formatScore(n)).join(' à ')+' · '+seasonProgress.dates.map(dateLabel).join(' au ')}]:[]),
  {draw:drawCompetitionProgress,duration:competitionProgressDuration,still:t=>Math.floor(Math.min(t,competitionProgressDuration-.01)/competitionPageDuration)*competitionPageDuration+9.4,label:competitionProgressLabel},
  ...(hasMoments ? [{draw:drawMoments,duration:getDna()?momentsDuration:helixEntranceTime,still:t=>t<momentsIntroDuration?momentsIntroDuration-.01:t>=helixEntranceTime?momentsDuration-.02:10.8+momentsIntroExtension,
    label:'Tes moments de gloire · '+competition.dates.join(', ')+'. '+competition.personalRecords+' records personnels. '+(competition.bestScore?'Meilleur score '+formatScore(competition.bestScore.points,2)+'. ':'')+(competition.bestDive?'Meilleur plongeon '+competition.bestDive.code+', '+formatScore(competition.bestDive.mark)+'. ':'')}]:[]),
  ...(getDna() ? [{draw:dna,duration:dnaDuration,still:10.8,label:dnaLabel()}]:[]),
  {draw:finale,still:finaleDuration,label:'Quelle année ! '+firstName+' '+(getDna()?.name??'')+'. '+recap.flat().join(' ')+'. '+congratulations+' '+nextReplayYear+'. Encore plus haut.'},
 ]
 return {
  slides: slides.map(({label,duration})=>({label,duration})),
  render(index,elapsed) {
   current = index
   const scene = slides[index]
   const t = reduce ? (typeof scene.still==='function'?scene.still(elapsed):scene.still) : elapsed
   scene.draw(t)
  },
  makeShareCard,
 }
}
