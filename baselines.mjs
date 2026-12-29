// All polylines map measured depth to distance along the plane normal.
// Linear interpolation preserves the original MD scale, even for short chords.
import {build, sample} from './core.mjs'

const rad=Math.PI/180
function line(job,name,path){
  const {survey,dip,azimuth}=job
  if(name==='balanced'){
    // Each increment is the average of the two tangent vectors times the
    // course length. Project before summing by linearity.
    const out=[]
    let previous=0,height=0
    for(const [i,[md,inc,azi]] of survey.entries()){
      const slope=Math.cos(inc*rad)*Math.cos(dip*rad)
        -Math.sin(inc*rad)*Math.sin(dip*rad)*Math.cos((azi-azimuth)*rad)
      if(i)height+=(md-survey[i-1][0])*(previous+slope)/2
      out.push([md,height])
      previous=slope
    }
    return out
  }
  if(name!=='chord'&&name!=='dense')throw Error('Unknown polyline')
  const steps=name==='dense'?10:1
  const out=[[0,0]]
  for(let i=1;i<survey.length;i++){
    const a=survey[i-1][0],b=survey[i][0]
    for(let k=1;k<=steps;k++){
      const md=k===steps?b:a+(b-a)*k/steps
      out.push([md,sample(path,md)[4]])
    }
  }
  return out
}

export function polylines(job){
  const path=build(job)
  return Object.fromEntries(['chord','dense','balanced'].map(name=>[name,line(job,name,path)]))
}

export function cutLine(points,low,high){
  const intervals=[]
  if(low>high)return {intervals,length:0}
  function snap(y){
    return Math.abs(y-low)<=2e-11?low:Math.abs(y-high)<=2e-11?high:y
  }
  for(let i=1;i<points.length;i++){
    const [a,u]=points[i-1],[b,v]=points[i]
    const x=snap(u),y=snap(v)
    if(Math.max(x,y)<low||Math.min(x,y)>high)continue
    const cross=z=>z===x?a:z===y?b:a+(z-x)/(y-x)*(b-a)
    const s=x<low?cross(low):x>high?cross(high):a
    const e=y<low?cross(low):y>high?cross(high):b
    const tail=intervals.at(-1)
    if(tail&&s<=tail[1]+2e-11)tail[1]=Math.max(tail[1],e)
    else intervals.push([s,e])
  }
  return {intervals,length:intervals.reduce((sum,[s,e])=>sum+(e-s),0)}
}

export function estimate(job,name){
  const {offset,thickness}=job
  return cutLine(line(job,name,build(job)),offset-thickness/2,offset+thickness/2)
}

export function compare(job){
  const {offset,thickness}=job
  return Object.fromEntries(Object.entries(polylines(job)).map(([name,points])=>
    [name,cutLine(points,offset-thickness/2,offset+thickness/2)]))
}
