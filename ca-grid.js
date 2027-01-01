"use strict";
// One row per reporting key and scope. Null means no supported observation.
// [oil, Jun-Aug oil, history wells, oil cohort, gas, Jun-Aug gas, gas cohort]
const CAGrid=(()=>{
 const oil={id:'oil',title:'Oil',unit:'bbl',at:0,cohort:3,side:'left',
  color:t=>`hsl(${43-23*t} 84% ${83-54*t}%)`};
 const gas={id:'gas',title:'Gas',unit:'Mcf',at:4,cohort:6,side:'right',color:ramp};
 const zero='#948fa8';
 let streams=[oil],scope=CAGridPools['|'],rate=false;
 const index={section:new Map(),township:new Map()};
 function extend(layer,rows){
  const lookup=index[layer];
  for(const r of rows)if(!r.surveyNote&&r.wells)lookup.set(r.name,r);
  for(const r of CASurvey[layer]){
   if(lookup.has(r.name))throw Error('Duplicate grid assignment '+r.name);
   r.layer=layer;bounds(r);attachArea(r);
   if(!r.wells)continue;
   rows.push(r);lookup.set(r.name,r);
   if(layer==='township')towns[r.name]=r;
  }
  const prefix=layer==='section'?'section:':'town:';
  for(const id of Object.keys(CAGridPools['|'])){
   if(!id.startsWith(prefix))continue;
   if(!lookup.has(id.slice(prefix.length))&&!CASurvey.unresolved[id])
    CASurvey.unresolved[id]='No unique verified boundary for this reporting key. Volume retained.';
   if(lookup.has(id.slice(prefix.length))&&CASurvey.unresolved[id])throw Error('Inconsistent grid coverage '+id);
  }
 }
 function stats(r){return r.surveyNote?undefined:scope?.[areaKey(r)]}
 function value(a,s){
  const v=a?.[s.at+Number(rate)];
  return v==null?null:rate?v/3:v;
 }
 function unit(s){return s.unit+(rate?'/mo':'')}
 const number=v=>v==null?'No data':v>0&&v<.001?'under 0.001':fmt(v);
 function reading(r){
  const a=stats(r);
  return streams.map(s=>s.title+' '+number(value(a,s))+' '+unit(s)).join(' · ');
 }
 function label(s){return s.title+' ('+unit(s)+')'+(streams.length===2?' · '+s.side:'')}
 function scale(){
  const on=isOn('production');
  $('gridStreams').hidden=$('gridScales').hidden=$('intervalNote').hidden=!on;
  const mode=document.querySelector('input[name="gridStream"]:checked')?.value||'oil';
  streams=mode==='both'?[oil,gas]:[mode==='gas'?gas:oil];
  rate=$('metric').value==='1';
  scope=CAGridPools[$('formation').value+'|'+$('fCounty').value];
  if(!on)return;
  const cells=index[grid()].values(),bands=NMMap2DBands.on();
  for(const s of streams){s.lo=Infinity;s.hi=0}
  for(const r of cells){
   const a=stats(r);
   for(const s of streams){
    const v=value(a,s);
    if(v>0){s.lo=Math.min(v,s.lo);s.hi=Math.max(v,s.hi)}
   }
  }
  $('gridScales').innerHTML=streams.map(s=>{
   s.min=s.hi?Math.log1p(s.lo):0;
   s.span=Math.log1p(s.hi)-s.min;
   const gradient=bands?NMMap2DBands.gradient(s.color):'linear-gradient(90deg,'+[0,.25,.5,.75,1].map(s.color).join(',')+')';
   return '<div class="grid-scale"><b>'+label(s)+'</b>'+(s.hi?
    '<div class="legend"><span>'+number(s.lo)+'</span><div class="grad" style="background:'+gradient+'"></div><span>'+number(s.hi)+'</span></div>':' · No positive values')+'</div>';
  }).join('');
  $('intervalNote').textContent=names[grid()]+' · '+($('formation').value||'All formations')+' · Positive values use separate log scales. Gray-purple = reported zero. Clear = no data. See Reported areas for keys without a boundary.';
 }
 function legend(add){
  if(!isOn('production'))return;
  for(const s of streams){
   const at=t=>number(Math.expm1(s.min+t*s.span)),entries=[];
   if(s.hi){
    if(!s.span)entries.push({label:at(0),color:s.color(.5)});
    else if(NMMap2DBands.on())for(let i=0;i<8;i++)entries.push({label:at(i/8)+' – '+at((i+1)/8),color:s.color((i+.5)/8)});
    else for(const t of [0,.25,.5,.75,1])entries.push({label:at(t),color:s.color(t)});
   }
   const breaks=entries.map(e=>e.label);
   entries.push({label:'Reported zero',color:zero},{label:'No data · unshaded',color:'transparent'});
   add('production-'+s.id,label(s)+' · '+(rate?'Jun–Aug 2026 average':'Since 2020')+' · log scale',entries,breaks);
  }
 }
 function fill(a,s){
  const v=value(a,s);
  if(v==null)return 'transparent';
  if(v===0)return zero;
  const t=s.span?(Math.log1p(v)-s.min)/s.span:.5;
  return s.color(NMMap2DBands.on()&&s.span?NMMap2DBands.center(NMMap2DBands.index(t)):t);
 }
 function paint(r,path,a,px){
  if(!a)return;
  ctx.globalAlpha=.79;
  if(streams.length===1)ctx.fillStyle=fill(a,streams[0]);
  else{
   // A hard stop at the center of the actual survey bounds, clipped to its rings.
   const halves=ctx.createLinearGradient(px(r.box[0]),0,px(r.box[2]),0);
   halves.addColorStop(.5,fill(a,oil));halves.addColorStop(.5,fill(a,gas));
   ctx.fillStyle=halves;
  }
  ctx.fill(path,'evenodd');
 }
 function exportFields(r){
  const a=stats(r),id=areaKey(r);
  const row={reporting_key:id,boundary:r.surveyNote?'Unallocated survey duplicate':
    CASurvey.unresolved[id]||r.source||sources.get(id)||'BLM PLSS',county_filter:$('fCounty').value||'All',
    formation_filter:$('formation').value||'All',measure:$('metric').selectedOptions[0].text,
    reporting_wells:a?.[2]??null};
  for(const s of streams){
   row[s.id+'_'+s.unit+(rate?'_per_month':'')]=value(a,s);
   if(rate){
    row[s.id+'_'+s.unit+'_Jun_Aug_2026']=a?.[s.at+1]??null;
    row[s.id+'_cohort']=a?.[s.cohort]??null;
   }
  }
  return row;
 }
 function details(r){
  const a=stats(r);
  return '<div class="grid-values"><b>'+esc(reading(r))+'</b><br>'+esc($('metric').selectedOptions[0].text)+
   ' · '+esc($('formation').value||'All formations')+' · '+esc($('fCounty').value||'All counties')+
   '<br>Wells with history · '+fmt(a?.[2])+(rate?streams.map(s=>' · '+s.title+' cohort '+fmt(a?.[s.cohort])).join(''):'')+'</div>';
 }
 function change(){
  stopHover();scale();draw();
  if(selected&&isSurvey(selected)){
   for(const n of document.querySelectorAll('.grid-values'))n.outerHTML=details(selected);
   $('gridReading').textContent=selected.name+' · '+reading(selected);
  }
  showList();save();
 }
 const sources=new Map([...CASurvey.section.map(r=>['section:'+r.name,r.source]),
  ...CASurvey.township.map(r=>['town:'+r.name,r.source])]);
 function isSurvey(r){return ['section','township'].includes(r.layer)||r.layer==='reported'&&/^(section|town):/.test(r.id)}
 return {extend,stats,scale,legend,paint,reading,exportFields,details,isSurvey,change,
  hasValue:a=>!!a&&streams.some(s=>value(a,s)!=null)};
})();
