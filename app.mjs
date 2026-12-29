import {solve,build,clip,sample} from './core.mjs'
import {polylines,cutLine} from './baselines.mjs'
import {parse,csv} from './formats.mjs'
const $=id=>document.getElementById(id)
const set=(id,s)=>$(id).textContent=s
const t=(en,cn)=>zh?cn:en
const f=x=>x.toFixed(3)
const m=x=>f(x)+' m'
const sign=x=>(x>0?'+':'')+x.toFixed(6)+' m'
const params=['dip','azimuth','offset','thickness','uncertainty']
let zh=false,failed=false,example=false,zoom=true,shift=0
let targetDepth=null
let data,path,lines,arc,demo,view,scale
const depth=()=>data.stations.at(-1)[0]

function draw(){
  if(!data)return
  const {offset,thickness,uncertainty}=data.job
  const center=offset+shift,h=thickness/2
  const w=Math.max(230,$('chart').clientWidth)
  const l=w<410?54:65,r=w-13,top=18,bottom=244,H=311
  const ys=path.pieces.flatMap(p=>[p.a,p.b])
  const span=Math.max(5*h,uncertainty+h,Math.min(5,depth()/40))
  let min=zoom?center-span:Math.min(center-h,...ys)
  let max=zoom?center+span:Math.max(center+h,...ys)
  const pad=.07*(max-min)
  min-=pad
  max+=pad
  const x=d=>l+(r-l)*d/depth(),y=v=>top+(bottom-top)*(v-min)/(max-min)
  scale={x,y,l,r,w}
  const chart=$('chart')
  chart.setAttribute('viewBox','0 0 '+w+' '+H)
  chart.setAttribute('aria-label',t('Projected borehole, measured depth in metres. ','投影孔迹，沿孔测深单位为米。')+
    view.intervals.length+t(' components. ',' 段。')+m(view.length))
  const grid='#395557',white='#edf7f3',sand='#ffbd68',mint='#69e2c2'
  let svg='<defs><clipPath id="frame"><rect x="'+l+'" y="'+top+'" width="'+(r-l)+'" height="'+(bottom-top)+'"/></clipPath></defs>'
  const line=(x1,y1,x2,y2,c,width=1)=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+width+'"/>'
  const label=(X,Y,s,anchor='middle')=>'<text x="'+X+'" y="'+Y+'" text-anchor="'+anchor+'" fill="'+white+'">'+s+'</text>'
  const ticks=w<450?4:8
  for(let i=0;i<=ticks;i++){
    const d=i*depth()/ticks,X=x(d)
    svg+=line(X,top,X,bottom,grid)+label(X,295,+d.toFixed(depth()<1?5:2),i===ticks?'end':i?'middle':'start')
  }
  for(let i=0;i<=5;i++){
    const v=min+i*(max-min)/5
    svg+=line(l,y(v),r,y(v),grid)+label(l-6,y(v)+4,+v.toFixed(max-min<.1?5:max-min<10?2:1),'end')
  }
  const points=arr=>arr.map(([d,p])=>x(d)+','+y(p)).join(' ')
  svg+='<g clip-path="url(#frame)"><rect x="'+l+'" y="'+y(center-h)+'" width="'+(r-l)+'" height="'+Math.max(1,y(center+h)-y(center-h))+'" fill="#705238"/>'
  for(const v of [center-h,center+h])svg+=line(l,y(v),r,y(v),sand)
  svg+='<polyline fill="none" stroke="'+mint+'" stroke-width="3" points="'+points(arc)+'"/>'
  svg+='<polyline fill="none" stroke="#dde8ec" stroke-width="1.6" stroke-dasharray="5 5" points="'+points(lines.chord)+'"/>'
  for(const [d,p] of lines.chord)svg+='<circle cx="'+x(d)+'" cy="'+y(p)+'" r="3" fill="white"/>'
  svg+='</g>'+line(l,263,r,263,grid,8)+label(l-6,267,t('Hits','交段'),'end')
  for(const [s,e] of view.intervals)svg+=line(x(s),263,Math.max(x(s)+2,x(e)),263,sand,9)
  svg+='<line id="hair" stroke="white" y1="10" y2="275" stroke-dasharray="2 3"/><circle id="pin" r="5" stroke="#102c31" stroke-width="2" fill="white"/>'
  chart.innerHTML=svg
  read()
}
function read(){
  const md=targetDepth??depth()*($('probe').value/1000)
  const [d,e,n,z,v]=sample(path,md)
  const {x,y}=scale
  $('hair').setAttribute('x1',x(md))
  $('hair').setAttribute('x2',x(md))
  $('pin').setAttribute('cx',x(md))
  $('pin').setAttribute('cy',y(v))
  $('pin').setAttribute('visibility',y(v)<18||y(v)>244?'hidden':'visible')
  const inside=view.intervals.some(([a,b])=>a<=md&&md<=b)
  set('md',m(d))
  $('probe').setAttribute('aria-valuetext',m(d))
  set('reading',(inside?t('Inside','层内'):t('Outside','层外'))+t('  ·  Normal ','  ·  法向 ')+m(v)+
    t('  ·  East ','  ·  东 ')+m(e)+t('  ·  North ','  ·  北 ')+m(n)+t('  ·  Down ','  ·  下 ')+m(z))
}
function fill(id,pairs){
  $(id).replaceChildren()
  for(const [key,value] of pairs){
    const row=document.createElement('div'),b=document.createElement('b')
    b.textContent=m(value)
    row.append(key,b)
    $(id).append(row)
  }
}
function table(){
  const out=$('scope').value==='current'?view:data[$('scope').value]
  $('rows').replaceChildren()
  $('empty').hidden=out.intervals.length>0
  set('empty',t('No contact in this selection.','所选范围没有交段。'))
  $('scroll').hidden=!out.intervals.length
  $('scroll').scrollTop=0
  out.intervals.forEach(([a,b],i)=>{
    const tr=$('rows').insertRow()
    const jump=document.createElement('button')
    jump.textContent=i+1
    jump.setAttribute('aria-label',t('Probe midpoint of interval ','定位交段中点 ')+(i+1))
    jump.onclick=()=>{
      targetDepth=(a+b)/2
      $('probe').value=Math.round(targetDepth/depth()*1000)
      read()
      $('probe').focus()
    }
    tr.insertCell().append(jump)
    for(const s of [a.toFixed(6),b.toFixed(6),a===b?t('Touch','相切点'):(b-a).toFixed(6)])
      tr.insertCell().textContent=s
  })
}
function update(){
  const {offset:o,thickness,uncertainty:u}=data.job
  view=clip(path,shift)
  $('shift').value=u?Math.round(shift/u*1000):0
  $('shift').disabled=!u
  $('shift').setAttribute('aria-valuetext',sign(shift))
  $('critical').value=data.critical.includes(shift)?String(shift):''
  set('shifted',sign(shift))
  set('value',f(view.length))
  const nearFace=v=>Math.abs(Math.abs(v-o-shift)-thickness/2)<1e-8
  $('warning').hidden=!path.pieces.some(p=>nearFace(p.a)||nearFace(p.b))
  const estimate=name=>cutLine(lines[name],o+shift-thickness/2,o+shift+thickness/2).length
  fill('comparison',[[t('Station chords','测站连线'),estimate('chord')],[t('10 chords per leg','每段十条弦'),estimate('dense')],[t('Balanced tangent','平衡切线法'),estimate('balanced')]])
  table()
  draw()
}
function render(){
  document.documentElement.lang=zh?'zh-Hans':'en'
  for(const e of document.querySelectorAll('[data-t]'))e.textContent=t(...e.dataset.t.split('|'))
  set('lang',t('简体中文','English'))
  if(failed)set('error',t('Example unavailable. Edit the survey to start.','示例无法载入，请编辑测站。'))
  if(!data)return
  $('results').hidden=false
  const j=data.job,u=j.uncertainty
  set('source',(example?t('Synthetic survey','合成测站'):t('Your survey','自定义测站'))+'  /  '+j.survey.length+t(' stations',' 个测站')+'  /  '+depth()+' m')
  set('context',t('Thickness ','真厚度 ')+j.thickness+t(' m  ·  Dip ',' 米  ·  倾角 ')+j.dip+t('° toward ','°，倾向 ')+j.azimuth+t('°  ·  Centre ','°  ·  中心偏移 ')+j.offset+' m')
  set('zoom',zoom?t('Full range','全范围'):t('Focus layer','聚焦薄层'))
  set('low',-u+' m')
  set('high','+'+u+' m')
  $('critical').replaceChildren(new Option(t('Choose a shift','选择平移位置'),''))
  $('critical').firstChild.disabled=true
  data.critical.forEach((s,i)=>$('critical').add(new Option((i+1)+' · '+sign(s),String(s))))
  const scope=$('scope').value||'current'
  $('scope').setAttribute('aria-label',t('Interval set','交段集合'))
  $('scroll').setAttribute('aria-label',t('Interval table','交段表格'))
  $('scope').replaceChildren()
  const choices={current:t('Current shift','当前平移'),nominal:t('Nominal','名义'),possible:t('Possible','可能'),certain:t('Certain','必然')}
  for(const [id,name] of Object.entries(choices))$('scope').add(new Option(name,id))
  $('scope').value=scope
  fill('summary',[[choices.nominal,data.nominal.length],[choices.possible,data.possible.length],[choices.certain,data.certain.length],[t('Uniform mean','均匀平移均值'),data.mean]])
  update()
}
function apply(job,isDemo=false){
  const r=solve(job)
  path=build(job)
  data=r
  lines=polylines(job)
  arc=[[0,0]]
  for(const p of path.pieces){
    const count=Math.max(5,Math.ceil(450*(p.r-p.l)/depth()))
    for(let j=1;j<=count;j++){
      const d=j===count?p.r:p.l+(p.r-p.l)*j/count
      arc.push([d,sample(path,d)[4]])
    }
  }
  example=isDemo
  shift=0
  zoom=true
  $('scope').value='current'
  targetDepth=null
  $('probe').value=110
  render()
}
function change(value){
  shift=value
  $('scope').value='current'
  update()
}
$('scope').onchange=table
$('lang').onclick=()=>{zh=!zh;render()}
$('zero').onclick=()=>change(0)
$('shift').oninput=()=>change($('shift').value/1000*data.job.uncertainty)
$('critical').onchange=()=>change(Number($('critical').value))
$('probe').oninput=()=>{targetDepth=null;read()}
$('chart').onclick=ev=>{
  targetDepth=null
  const x=ev.clientX-$('chart').getBoundingClientRect().left
  $('probe').value=Math.round(1000*(x-scale.l)/(scale.r-scale.l))
  read()
}
$('zoom').onclick=()=>{zoom=!zoom;render()}
$('help').onclick=()=>$('guide').showModal()
$('reset').onclick=()=>apply(demo,true)
$('edit').onclick=()=>{
  if(data){
    for(const k of params)$(k).value=data.job[k]
    $('survey').value=data.job.survey.map(r=>r.join(',')).join('\n')
  }
  set('invalid','')
  $('editor').showModal()
}
$('cancel').onclick=()=>$('editor').close()
$('form').onsubmit=e=>{
  e.preventDefault()
  const number=x=>/^-?\d+(?:\.\d{1,6})?$/.test(x.trim())?Number(x):NaN
  try{
    if($('survey').value.length>60000)throw Error('size')
    const survey=$('survey').value.trim().split('\n').map(row=>row.split(',').map(number))
    const job={survey}
    for(const k of params)job[k]=number($(k).value)
    apply(job)
    $('editor').close()
  }catch(err){
    const [code,row]=err.message.split(' ')
    set('invalid',({size:t('Use 2–501 rows, at most 60000 characters.','请输入 2 至 501 行，最多六万字符。'),
      row:t('Check depth and angles on row ','请检查测深与角度，行号 ')+row,
      bend:t('Turn exceeds 150° at row ','转角超过 150°，行号 ')+row,
      layer:t('Check layer ranges and decimal places.','请检查地层参数范围和小数位。')
    })[code]||t('Unable to compute.','计算失败。'))
  }
}
function download(name,raw){
  const a=document.createElement('a')
  a.download='coreribbon-'+name
  a.href=URL.createObjectURL(new Blob([raw],{type:name.endsWith('csv')?'text/csv':'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('input').onclick=()=>download('survey.json',JSON.stringify(data.job)+'\n')
$('report').onclick=()=>download('report.json',JSON.stringify(data)+'\n')
$('csv').onclick=()=>download('intervals.csv',csv(data))
new ResizeObserver(draw).observe($('chart'))
render()
fetch('./examples/fold.json').then(r=>{
  if(!r.ok)throw Error()
  return r.text()
}).then(raw=>{
  demo=parse(raw)
  if(!data)apply(demo,true)
  $('reset').disabled=false
}).catch(()=>{failed=true;render()})
