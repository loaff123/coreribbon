// All distances are metres. E, N, Down. Angular inputs are degrees.
const rad=Math.PI/180, eps=2e-11
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const sinc=x=>x===0?1:Math.sin(x)/x
const unit=a=>{
  const len=Math.hypot(...a)
  return len?a.map(x=>x/len):[0,0,0]
}
// Reduce about the nearest quadrant before conversion. This keeps the
// cardinal axes exact and avoids subtracting two near-right angles in radians.
function trig(degrees){
  const q=Math.round(degrees/90),r=(Math.round(degrees*1e6)-q*90000000)/1e6*rad
  const s=Math.sin(r),c=Math.cos(r)
  return [[s,c],[c,-s],[-s,-c],[-c,s]][(q%4+4)%4]
}
function direction(i,a){
  const [h,z]=trig(i),[e,n]=trig(a)
  return [h*e,h*n,z]
}
function valid(x,lo,hi){
  return Number.isFinite(x)&&x>=lo&&x<=hi&&Math.round(x*1e6)/1e6===x
}
export function validate(j){
  if(!j||Object.keys(j).sort().join(',')!=='azimuth,dip,offset,survey,thickness,uncertainty'||
    Object.keys(j).length!==6)throw Error('fields')
  if(!valid(j.dip,0,90)||!valid(j.azimuth,0,359.999999)||!valid(j.offset,-20000,20000)||
    !valid(j.thickness,.001,10000)||!(j.uncertainty===0||valid(j.uncertainty,.001,10000)))throw Error('layer')
  if(!Array.isArray(j.survey)||j.survey.length<2||j.survey.length>501)throw Error('size')
  for(const [i,row] of j.survey.entries()){
    if(!Array.isArray(row)||row.length!==3||!valid(row[0],0,10000)||!valid(row[1],0,180)||
      !valid(row[2],0,359.999999)||(i?row[0]-j.survey[i-1][0]<.01-1e-11:row[0]!==0))
      throw Error('row '+(i+1))
  }
  return j
}

// Tangent rotates in an orthonormal frame centred at mid-leg.
// Integral to x is x * sinc(omega*x/2) * tangent(x/2).
function at(leg,t){
  const x=t-leg.start,q=leg.omega*x/2
  const a=q-leg.half
  return leg.y+x*sinc(q)*(leg.c*Math.cos(a)+leg.s*Math.sin(a))
}
function position(leg,t){
  const x=t-leg.start,q=leg.omega*x/2,a=q-leg.half
  const p=leg.origin.map((v,i)=>v+x*sinc(q)*(leg.u[i]*Math.cos(a)+leg.v[i]*Math.sin(a)))
  return [t,...p,at(leg,t)]
}
function bisect(lo,hi,rising,f){
  for(let i=0;i<60;i++){
    const mid=(lo+hi)/2
    if(mid===lo||mid===hi)break
    if((f(mid)<0)===rising)lo=mid
    else hi=mid
  }
  return (lo+hi)/2
}
export function build(input){
  const job=structuredClone(validate(input))
  const {survey,dip,azimuth}=job
  const normal=direction(-dip,azimuth)
  const vectors=survey.map(([,i,a])=>direction(i,a))
  const stations=[[0,0,0,0,0]],legs=[],pieces=[]
  for(let i=1;i<survey.length;i++){
    const start=survey[i-1][0],end=survey[i][0],a=vectors[i-1],b=vectors[i]
    const sum=b.map((x,d)=>x+a[d]),dif=b.map((x,d)=>x-a[d])
    const half=Math.atan2(Math.hypot(...dif),Math.hypot(...sum))
    if(half>75*rad+1e-14)throw Error('bend '+(i+1))
    const u=unit(sum),v=unit(dif)
    const leg={start,end,half,omega:2*half/(end-start),u,v,c:dot(normal,u),s:dot(normal,v),
      origin:stations.at(-1).slice(1,4),y:stations.at(-1)[4]}
    legs.push(leg)
    stations.push(position(leg,end))
    const slope=t=>{
      const q=(t-start)*leg.omega-half
      return leg.c*Math.cos(q)+leg.s*Math.sin(q)
    }
    const knots=[start,end]
    // Less than a half turn, so there is at most one interior reversal.
    const a0=slope(start),a1=slope(end)
    if(a0*a1<0&&Math.min(Math.abs(a0),Math.abs(a1))>1e-15)
      knots.splice(1,0,bisect(start,end,a0<0,slope))
    for(let j=1;j<knots.length;j++){
      const l=knots[j-1],r=knots[j]
      pieces.push({leg,l,r,a:at(leg,l),b:at(leg,r)})
    }
  }
  return {job,stations,legs,pieces}
}
export function sample(path,md){
  if(!Number.isFinite(md)||md<0||md>path.legs.at(-1).end)throw Error('depth')
  let lo=0,hi=path.legs.length-1
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(md<=path.legs[mid].end)hi=mid
    else lo=mid+1
  }
  return position(path.legs[lo],md)
}

function root({leg,l,r,a,b},y){
  if(Math.abs(a-y)<=eps)return l
  if(Math.abs(b-y)<=eps)return r
  return bisect(l,r,b>a,t=>at(leg,t)-y)
}
function band(path,center,h){
  const intervals=[]
  if(h<0)return {intervals,length:0}
  const low=center-h,high=center+h
  for(const p of path.pieces){
    const {a,b,l,r}=p
    if(Math.max(a,b)<low-eps||Math.min(a,b)>high+eps)continue
    const x=a<low-eps?root(p,low):a>high+eps?root(p,high):l
    const y=b<low-eps?root(p,low):b>high+eps?root(p,high):r
    const last=intervals.at(-1)
    if(last&&x<=last[1]+eps)last[1]=Math.max(last[1],y)
    else intervals.push([x,y])
  }
  return {intervals,length:intervals.reduce((v,[x,y])=>v+y-x,0)}
}
export function clip(path,shift=0){
  const {offset,thickness,uncertainty}=path.job
  if(!Number.isFinite(shift)||Math.abs(shift)>uncertainty)throw Error('shift')
  return band(path,offset+shift,thickness/2)
}

// Mean projected position over a subarc. Integrate symmetrically so
// the tangent contribution cancels. The series avoids division by zero.
function average(leg,l,r){
  const t=(l+r)/2,h=(r-l)/2,z=leg.omega*h
  const a=(t-leg.start)*leg.omega-leg.half
  const bend=leg.s*Math.cos(a)-leg.c*Math.sin(a)
  const factor=z<.01?z*(1/6-z*z*(1/120-z*z/5040)):(1-sinc(z))/z
  return at(leg,t)+h*bend*factor
}
function expected(path){
  const {offset:o,thickness,uncertainty:u}=path.job,h=thickness/2
  let total=0
  const cuts=[...new Set([o-h-u,o-h+u,o+h-u,o+h+u])]
  for(const p of path.pieces){
    const ticks=[p.l,p.r]
    for(const c of cuts)if(c>Math.min(p.a,p.b)+eps&&c<Math.max(p.a,p.b)-eps)ticks.push(root(p,c))
    ticks.sort((a,b)=>a-b)
    for(let i=1;i<ticks.length;i++){
      const l=ticks[i-1],r=ticks[i]
      // Inclusion probability is affine between consecutive breakpoints.
      const d=average(p.leg,l,r)-o
      const overlap=Math.max(0,Math.min(u,d+h)-Math.max(-u,d-h))
      total+=(r-l)*overlap/(2*u)
    }
  }
  return total
}
export function solve(job){
  const path=build(job)
  const {offset:o,thickness,uncertainty:u}=job,h=thickness/2
  const critical=[-u]
  const shifts=path.pieces.flatMap(p=>[p.a-o-h,p.a-o+h,p.b-o-h,p.b-o+h]).sort((a,b)=>a-b)
  for(const s of shifts)if(s>critical.at(-1)+eps&&s<u-eps)critical.push(s)
  if(u)critical.push(u)
  const nominal=clip(path)
  return {job:path.job,stations:path.stations,nominal,possible:band(path,o,h+u),
    certain:band(path,o,h-u),mean:u?expected(path):nominal.length,critical}
}
