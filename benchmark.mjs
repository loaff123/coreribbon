// Synthetic geometry tests. All four methods run once per measured input.
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'
import {solve,build,sample} from './core.mjs'
import {estimate} from './baselines.mjs'

const seed=0x4352424e
let state=seed
function random(){
  state^=state<<13
  state^=state>>>17
  state^=state<<5
  return (state>>>0)/2**32
}
const pick=(a,b)=>a+Math.floor(random()*(b-a+1))
const round=x=>Math.round(x*1e6)/1e6
const groups=['straight','gentle','oblique','return','nearCrest']
function generate(group){
  const azi=pick(0,359)
  if(group==='return'||group==='nearCrest'){
    // Horizontal layer under a hump in down-positive elevation. Position the
    // nearCrest layer between the highest subchord vertex and the true peak.
    const a=pick(6,18),b=pick(6,18),length=pick(60,150)
    const k=(a+b)*Math.PI/180,r=length/k,t=a/(a+b)
    const peak=r*(1-Math.cos(t*k))
    const d=group==='return'?Math.min(t,1-t):Math.abs(t-Math.round(10*t)/10)
    const gap=r*(1-Math.cos(d*k))
    if(gap<0.01)return generate(group)
    return {survey:[[0,90-a,azi],[length,90+b,azi]],dip:0,azimuth:0,
      offset:round(peak-gap*0.5),thickness:round(gap*0.4),uncertainty:round(gap*0.6)}
  }
  let inc=pick(20,70),heading=azi,md=0
  const survey=[[0,inc,heading]],n=pick(4,16)
  const range=group==='straight'?0:group==='gentle'?3:26
  for(let i=0;i<n;i++){
    md+=pick(10,65)
    inc=Math.min(125,Math.max(5,inc+pick(-range,range)))
    heading=(360+heading+pick(-range,range))%360
    survey.push([md,inc,heading])
  }
  const dip=group==='oblique'?pick(35,85):pick(0,20)
  return {survey,dip,azimuth:pick(0,359),thickness:pick(1,500)/100,
    offset:round(md*(group==='oblique'?random()*1.6-0.8:random())),uncertainty:pick(0,100)/100}
}
function orders(names){
  if(!names.length)return [[]]
  return names.flatMap(x=>orders(names.filter(y=>x!==y)).map(z=>[x,...z]))
}
const methods=['chord','dense','balanced'],order=orders([...methods,'arc'])
const times={arc:[],chord:[],dense:[],balanced:[]}
const tolerance=1e-5
function error(ref,p){
  // Distance between predicted sets is total MD of symmetric difference.
  // Track component counts separately since isolated points have zero length.
  let overlap=0
  for(const [a,b] of ref.intervals)for(const [c,d] of p.intervals)
    overlap+=Math.max(0,Math.min(b,d)-Math.max(a,c))
  return Math.max(0,ref.length+p.length-2*overlap)
}
function run({group,job,sequence},warm=false){
  const plans={}
  for(const name of sequence){
    const start=performance.now()
    plans[name]=name==='arc'?solve(job).nominal:estimate(job,name)
    const dt=performance.now()-start
    if(!warm)times[name].push(dt)
  }
  const {arc}=plans
  if(group==='return'||group==='nearCrest'){
    // The projected locus is a cosine with maximum at inclination 90.
    const [[,initial],[md,final]]=job.survey
    const radius=md/((final-initial)*Math.PI/180)
    const angle=(90-initial)*Math.PI/180
    const half=y=>radius*Math.acos(Math.cos(angle)+y/radius)
    const small=half(job.offset+job.thickness/2)
    const large=half(job.offset-job.thickness/2)
    const expected=[-large,-small,small,large].map(s=>s+angle*radius)
    assert.equal(arc.intervals.length,2)
    arc.intervals.flat().forEach((s,i)=>assert.ok(Math.abs(s-expected[i])<=tolerance))
    assert.equal(plans.chord.intervals.length,0)
    if(group==='nearCrest')assert.equal(plans.dense.intervals.length,0)
  }
  const losses=Object.fromEntries(methods.map(m=>[m,error(arc,plans[m])]))
  if(group==='straight')for(const m of methods)assert.ok(losses[m]<tolerance)
  return {group,job,plans,losses}
}
function summarize(rows){
  const count=predicate=>rows.filter(predicate).length
  const contacts=r=>r.plans.arc.intervals.length
  const summary={jobs:rows.length,hit:count(r=>contacts(r)>0)}
  for(const m of methods){
    const n=r=>r.plans[m].intervals.length
    summary[m]={
      completeMiss:count(r=>contacts(r)>0&&!n(r)),
      falseHit:count(r=>!contacts(r)&&n(r)>0),
      componentMismatch:count(r=>contacts(r)!==n(r)),
      agreement:count(r=>contacts(r)===n(r)&&r.losses[m]<=tolerance),
      meanDifferenceMetres:rows.reduce((sum,r)=>sum+r.losses[m],0)/rows.length,
      maxDifferenceMetres:Math.max(...rows.map(r=>r.losses[m]))
    }
  }
  return summary
}

const inputs=[]
for(let i=0;i<120;i++)for(const group of groups)
  inputs.push({group,job:generate(group),sequence:order[i%order.length]})
for(const row of inputs.slice(0,25))run(row,true)
const rows=inputs.map(x=>run(x))
const examples={
  straightTie:rows.find(r=>r.group==='straight'&&r.plans.arc.length>0),
  noIntersection:rows.find(r=>r.group==='gentle'&&!r.plans.arc.length&&!r.plans.chord.length),
  ordinaryError:rows.find(r=>r.group==='gentle'&&r.losses.chord>0.01),
  obliqueError:rows.find(r=>r.group==='oblique'&&r.losses.balanced>0.01),
  balancedTopology:rows.find(r=>r.group==='oblique'&&r.plans.balanced.intervals.length!==r.plans.arc.intervals.length),
  chordMiss:rows.find(r=>r.group==='return'&&r.plans.dense.intervals.length===2),
  denseMiss:rows.find(r=>r.group==='nearCrest')
}
for(const example of Object.values(examples))assert.ok(example)
const ms={}
for(const [name,values] of Object.entries(times)){
  values.sort((a,b)=>a-b)
  const at=q=>+values[Math.ceil(q*values.length)-1].toFixed(6)
  ms[name]={p50:at(.5),p95:at(.95),max:at(1)}
}

// 250 alternating down-positive crests. Each crosses both layer faces twice.
const job={survey:Array.from({length:501},(_,i)=>[20*i,i%2?100:80,0]),
  dip:0,azimuth:0,offset:0.5,thickness:0.24,uncertainty:0.2}
const begin=performance.now(),report=solve(job)
ms.stress=+(performance.now()-begin).toFixed(6)
const path=build(job)
assert.equal(report.nominal.intervals.length,500)
assert.equal(report.possible.intervals.length,500)
assert.equal(report.certain.length,0)
for(const [a,b] of report.nominal.intervals){
  for(const md of [a,b]){
    const y=sample(path,md)[4]
    assert.ok(Math.abs(Math.abs(y-job.offset)-job.thickness/2)<tolerance)
  }
}
assert.ok(report.mean>0&&report.mean<=report.possible.length)
const stress={job,components:report.nominal.intervals.length,
  length:report.nominal.length,mean:report.mean,possible:report.possible.length}
const rssKiB=process.resourceUsage().maxRSS
console.log(JSON.stringify({seed,warmups:25,groups,tolerance,
  design:'Synthetic only. 120 per group, all 24 method orders five times per group. One thread and no timeout. All methods rebuild the same path. Arc also computes mean, critical offsets and envelopes. Baselines time only nominal output. Timings exclude verification.',
  measures:'All differences use the continuous minimum curvature model as reference. Difference in metres is the length of the symmetric difference of MD sets. Agreement also requires equal component count. Complete miss means predicting no intersection at all. Return and nearCrest are selected hard cases. Linux peak process RSS in KiB.',
  all:summarize(rows),byGroup:Object.fromEntries(groups.map(g=>[g,summarize(rows.filter(r=>r.group===g))])),
  examples,stress,ms,rssKiB},null,2))
if(ms.stress>=3000||rssKiB>=384*1024)process.exitCode=1
