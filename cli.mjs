import {statSync,readFileSync} from 'node:fs'
import {solve} from './core.mjs'
import {compare} from './baselines.mjs'
import {parse,csv} from './formats.mjs'

function read(file){
  const s=statSync(file)
  if(!s.isFile()||s.size>1048576)throw Error('Expected a regular file of at most 1 MiB')
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file))
}
function main([op,file,extra,...rest]){
  const error='Usage: node cli.mjs demo | plan FILE | csv FILE | verify FILE REPORT'
  if(rest.length)throw Error(error)
  if(op==='demo'&&file===undefined){
    const job=parse(read(new URL('./examples/fold.json',import.meta.url)))
    const r=solve(job)
    for(const [name,b] of Object.entries({...compare(job),arc:r.nominal,possible:r.possible,certain:r.certain})){
      console.log(name,b.length.toFixed(3)+' m',b.intervals.map(([a,z])=>a.toFixed(3)+'–'+z.toFixed(3)).join(', ')||'none')
    }
    console.log('Mean over uniform shift',r.mean.toFixed(3)+' m')
    return
  }
  if(!file||!['plan','csv','verify'].includes(op)||(op==='verify')!==!!extra)throw Error(error)
  const report=solve(parse(read(file)))
  if(op==='csv')return process.stdout.write(csv(report))
  const data=JSON.stringify(report)+'\n'
  if(op==='plan')return process.stdout.write(data)
  if(data!==read(extra))throw Error('Report mismatch')
  console.log('Verified')
}
try{main(process.argv.slice(2))}catch(err){
  console.error(err instanceof SyntaxError?'Invalid JSON':err.message)
  process.exitCode=1
}
