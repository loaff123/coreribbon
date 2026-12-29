import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {solve,build,sample,clip} from './core.mjs'
import {compare,cutLine} from './baselines.mjs'
import {parse,csv} from './formats.mjs'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const example='examples/fold.json', fold=parse(read(example))
const vertical={survey:[[0,0,0],[100,0,0]],dip:0,azimuth:0,offset:20,thickness:4,uncertainty:1}
const normal=(changes={})=>solve({...vertical,...changes})
function close(a,b,tolerance=1e-8){
  assert.ok(Math.abs(a-b)<=tolerance,`${a} differs from ${b}`)
}
function vector(a,b){
  assert.equal(a.length,b.length)
  a.forEach((x,i)=>close(x,b[i]))
}
function band(b,expected){
  assert.equal(b.intervals.length,expected.length)
  b.intervals.forEach((row,i)=>vector(row,expected[i]))
  close(b.length,expected.reduce((s,[x,y])=>s+(y-x),0))
}

test('Vertical survey gives distinct possible and certain intervals',()=>{
  const r=normal()
  band(r.nominal,[[18,22]])
  band(r.possible,[[17,23]])
  band(r.certain,[[19,21]])
  close(r.mean,4)
  vector(r.critical,[-1,1])
})

test('Zero uncertainty collapses all three bands',()=>{
  const r=normal({uncertainty:0})
  assert.deepEqual(r.nominal,r.possible)
  assert.deepEqual(r.nominal,r.certain)
  close(r.mean,r.nominal.length)
  vector(r.critical,[0])
})

test('Zero-width certain band retains a point until it inverts',()=>{
  band(normal({uncertainty:2}).certain,[[20,20]])
  band(normal({uncertainty:2.000001}).certain,[])
})

test('Boundary contacts survive clipping at collar and toe',()=>{
  band(normal({offset:-2}).nominal,[[0,0]])
  band(normal({offset:102}).nominal,[[100,100]])
  band(normal({offset:102.000001}).nominal,[])
})

test('Inclination and dip are distinct, measured in degrees',()=>{
  band(normal({dip:60}).nominal,[[36,44]])
  band(normal({survey:[[0,60,0],[100,60,0]]}).nominal,[[36,44]])
})

test('Projection uses east, north, down and the signed normal',()=>{
  const r=normal({survey:[[0,90,90],[100,90,90]],dip:90,azimuth:90,offset:-20})
  vector(r.stations[1],[100,100,0,0,-100])
  band(r.nominal,[[18,22]])
  const north=normal({survey:[[0,90,0],[100,90,0]],dip:90,azimuth:90})
  vector(north.stations[1],[100,0,100,0,0])
  band(north.nominal,[])
})

test('Horizontal plateau along a layer face has positive length',()=>{
  const r=normal({survey:[[0,90,0],[40,90,90],[100,90,155]],offset:2})
  band(r.nominal,[[0,100]])
  band(r.certain,[])
  close(r.mean,50)
  vector(r.critical,[-1,0,1])
})

test('The shorter path through azimuth zero stays northward',()=>{
  const r=normal({survey:[[0,90,350],[100,90,10]]})
  const a=Math.PI/18
  vector(r.stations[1],[100,0,100*Math.sin(a)/a,0,0])
})

test('Minimum curvature gives the full quarter circle at intermediate MD',()=>{
  const path=build({...vertical,survey:[[0,0,90],[100,90,90]]})
  const R=200/Math.PI
  for(const t of [0,10,50,100]){
    vector(sample(path,t),[t,R*(1-Math.cos(t/R)),0,R*Math.sin(t/R),R*Math.sin(t/R)])
  }
})

test('Insertion of the correct midpoint station leaves projection unchanged',()=>{
  const r=solve(fold)
  const s=solve({...fold,survey:[fold.survey[0],[50,90,90],...fold.survey.slice(1)]})
  for(const key of ['nominal','possible','certain'])band(s[key],r[key].intervals)
  vector(s.critical,r.critical)
  close(s.mean,r.mean)
})

test('An internal turning point produces a single tangent hit at a critical shift',()=>{
  const job={...fold,survey:fold.survey.slice(0,2),offset:5.5}
  const a=Math.PI/15
  const peak=50*(1-Math.cos(a))/a
  const path=build(job)
  const shift=peak-5.2
  band(clip(path,shift),[[50,50]])
  band(clip(path,shift+1e-5),[])
  assert.ok(clip(path,shift-1e-5).length>0)
  vector(solve(job).critical,[-.8,peak-5.8,shift,.8])
})

test('Folded example returns twice before the second station and again later',()=>{
  const r=solve(fold), b=compare(fold)
  assert.equal(r.nominal.intervals.length,3)
  assert.ok(r.nominal.intervals[1][1]<100)
  assert.ok(r.nominal.intervals[2][0]>160)
  close(r.nominal.length,21.589869721650132)
  close(r.mean,21.169929281759618)
  assert.equal(b.chord.intervals.length,1)
  assert.equal(b.balanced.intervals.length,1)
  assert.equal(b.dense.intervals.length,3)
  assert.ok(Math.abs(b.dense.length-r.nominal.length)>.1)
})

test('Slab clipping joins contiguous pieces across station boundaries',()=>{
  const job={...vertical,survey:[0,18,20,22,100].map(md=>[md,0,0])}
  band(solve(job).nominal,[[18,22]])
  for(const b of Object.values(compare(job)))band(b,[[18,22]])
  band(cutLine([[0,1],[3,2],[4,1]],2,3),[[3,3]])
})

test('A single shared translation cannot cover the full possible set',()=>{
  const path=build(vertical)
  for(const d of [-1,0,.25,1])band(clip(path,d),[[18+d,22+d]])
  close(normal().possible.length,6)
})

test('Uniform shifts across the collar have half the mean of a deep slab',()=>{
  const r=normal({uncertainty:10,offset:0})
  close(r.mean,2)
  vector(r.critical,[-10,-2,2,10])
  band(r.possible,[[0,12]])
  band(r.certain,[])
})

test('Integrated curved length agrees with the sine antiderivative',()=>{
  // Projection y=R*sin(md/R) on this quarter circle is in [0,10].
  // Its inclusion probability under the specified shift is (10-y)/20.
  const R=30/Math.PI
  const r=normal({survey:[[0,0,90],[15,90,90]],offset:-10,thickness:20,uncertainty:10})
  close(r.mean,(150-R*R)/20)
})

test('Tiny dogleg at maximum length remains close to a straight line',()=>{
  const r=normal({survey:[[0,0,0],[10000,.000001,0]],offset:9000,thickness:.001,uncertainty:.001})
  band(r.nominal,[[8999.9995,9000.0005]])
  close(r.mean,.001)
})

test('Rotating both the hole and dip direction leaves the intersections fixed',()=>{
  const a={...fold,dip:15,azimuth:233,offset:5}
  const b={...a,survey:a.survey.map(([md,i,z])=>[md,i,(z+140)%360]),azimuth:13}
  const x=solve(a),y=solve(b)
  for(const key of ['nominal','possible','certain'])band(y[key],x[key].intervals)
  close(x.mean,y.mean)
})

test('Survey edits cannot mutate prior geometry or evidence',()=>{
  const j=structuredClone(fold),p=build(j),r=solve(j)
  j.survey[1][0]=10
  j.thickness=42
  assert.deepEqual(r.job,fold)
  assert.deepEqual(clip(p),r.nominal)
})

test('Reject invalid probes and shifts beyond the configured range',()=>{
  const p=build(vertical)
  for(const d of [-1,100.000001,NaN,'4',null])assert.throws(()=>sample(p,d),/depth/)
  for(const d of [-1.01,1.01,NaN,'0',null])assert.throws(()=>clip(p,d),/shift/)
})

test('Allow 150 degrees but reject excessive and antipodal doglegs',()=>{
  assert.doesNotThrow(()=>normal({survey:[[0,0,0],[100,150,0]]}))
  for(const i of [150.000001,180])assert.throws(()=>normal({survey:[[0,0,0],[100,i,0]]}),/bend/)
})

test('Reject wrong dimensions, reversed MD, extra fields and invalid layer values',()=>{
  for(const survey of [null,[],[[0,0,0]],Array.from({length:502},(_,i)=>[i,0,0]),
    [[1,0,0],[2,0,0]],[[0,0,0],[.009999,0,0]],[[0,0,0],[12,0,0],[11,0,0]],
    [[0,0,0],[10,0,360]],[[0,0,0],[10,-1,0]],[[0,0,0],[10,0]],[[0,0,0],[10001,0,0]]])
    assert.throws(()=>normal({survey}))
  for(const bad of [{other:2},{offset:Infinity},{dip:91},{azimuth:-1},{thickness:true},
    {thickness:.000999},{uncertainty:.000001},{uncertainty:-1},{offset:3.0000001}])
    assert.throws(()=>normal(bad))
})

test('Input parser accepts whitespace but rejects duplicate keys and noncanonical tokens',()=>{
  const raw=JSON.stringify(vertical)
  assert.deepEqual(parse(' \n'+raw+'\t'),vertical)
  for(const s of [raw.replace('{','{"dip":1,'),raw.replace('dip','d\\u0069p'),
    raw.replace(':20',':20.0'),raw.replace(':20',':2e1'),raw.replace(':20',':20.0000000000000001')])
    assert.throws(()=>parse(s))
})

test('CSV preserves isolated contacts and omits empty bands',()=>{
  const text=csv(normal({offset:-2}))
  assert.equal(text.split('\r\n').length,4)
  assert.match(text,/nominal,1,0\.00000000,0\.00000000,0\.00000000,touch/)
  assert.ok(!text.includes('certain'))
})

function cli(...args){
  return spawnSync(process.execPath,['cli.mjs',...args],{cwd:import.meta.dirname,encoding:'utf8'})
}
test('CLI demo and saved unshifted report reproduce exactly',()=>{
  assert.match(cli('demo').stdout,/arc 21\.590 m/)
  assert.equal(cli('plan',example).stdout,read('evidence/plan.json'))
  assert.equal(cli('csv',example).stdout,csv(solve(fold)))
  const good=cli('verify',example,'evidence/plan.json')
  assert.equal(good.status,0)
  assert.equal(good.stdout,'Verified\n')
})

test('CLI detects a damaged entry MD',()=>{
  const bad=cli('verify',example,'evidence/damaged.json')
  assert.equal(bad.status,1)
  assert.match(bad.stderr,/Report mismatch/)
  assert.equal(bad.stdout,'')
})

test('Bad command lines do not leave a partial report on stdout',()=>{
  for(const args of [[],['plan','.'],['plan','LICENSE'],['demo','extra'],['verify',example],
    ['csv',example,'extra'],['verify',example,'evidence/plan.json','extra']]){
    const res=cli(...args)
    assert.equal(res.status,1)
    assert.equal(res.stdout,'')
  }
})

test('Nearly parallel hole only touches the vertical face at collar',()=>{
  const x=normal({survey:[[0,.0001,.000003],[10000,.0001,.000003]],dip:90,azimuth:90,
    offset:.001,thickness:.002,uncertainty:.001})
  band(x.nominal,[[0,0]])
})

test('A shallow crest with subnanometre projected excess spans measurable MD',()=>{
  const x=normal({survey:[[0,89.99,0],[9461,90.01,0]],offset:.413314,thickness:.001,uncertainty:.001})
  const a=.01*Math.PI/180,R=9461/(2*a),peak=2*R*Math.sin(a/2)**2
  const expected=4*R*Math.asin(Math.sqrt((peak-.412814)/(2*R)))
  close(x.nominal.length,expected,1e-5)
})

test('USGS 142A processed angles, local 100 to 500 ft segment with a hypothetical layer',()=>{
  const job=parse(read('examples/usgs142a.json'))
  const r=solve(job)
  assert.equal(cli('plan','examples/usgs142a.json').stdout,read('evidence/usgs142a.json'))
  // Endpoint differences of rounded positions in DS 1058, Table 3.
  const published=[6.5-1.1,-1.5-(-.2),499.95-99.99]
  const delta=r.stations.at(-1).slice(1,4).map((x,i)=>x/.3048-published[i])
  vector(delta,[-.25920088693,-.02719399508,.00343136319])
  assert.ok(r.certain.length>0&&r.possible.length>r.nominal.length)
})
