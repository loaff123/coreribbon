import {validate} from './core.mjs'

export function parse(raw){
  // Reject ambiguous JSON before accepting rounded numbers or duplicate keys.
  const job=validate(JSON.parse(raw))
  if(raw.includes('\\')||raw.replace(/[ \t\n\r]+/g,'')!==JSON.stringify(job))
    throw Error('Use unique keys, plain decimals without trailing zeros and no escapes')
  return job
}
export function csv(report){
  const rows=['band,component,from_md_m,to_md_m,length_m,type']
  for(const key of ['nominal','possible','certain']){
    report[key].intervals.forEach(([x,y],i)=>{
      rows.push([key,i+1,x.toFixed(8),y.toFixed(8),(y-x).toFixed(8),x===y?'touch':'interval'].join(','))
    })
  }
  return rows.join('\r\n')+'\r\n'
}
