"use strict";
// California provider for the public two-dimensional map.
const M=CA_META, FMT=new Intl.NumberFormat('en-US',{maximumFractionDigits:3}),fmt=v=>v==null||v===''?'—':typeof v==='number'?FMT.format(v):String(v);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const option=(v,label)=>'<option value="'+esc(v)+'">'+esc(label)+'</option>';
const setOptions=(id,opts)=>{$(id).innerHTML=opts.map(([v,n])=>option(v,n)).join('')};
const CHECK='No qualifying production was credited from the bulk data. This finding is not verified against the register. Check the current Serial Register Page (SRP) and production records.';
const key='california-map-v1',readPref=()=>{try{return JSON.parse(localStorage.getItem(key))||{}}catch(e){return {}}};
let pref=readPref(),picked=new Set(pref.picked||[]),hidden=new Set(pref.hidden||[]),manual=pref.manual||[],selected=null,loading=0,ready=false,version=0;
const names={well:'Wells',permits:'Permits / notices',facilities:'Facilities',field:'Oil & gas fields',Lease:'BLM leases',CA:'Communitization agreements',Unit:'Units',PA:'Participating areas',county:'County boundaries',production:'Production grid',labels:'PLSS labels',surface:'Surface ownership',section:'Sections',township:'Townships',claims:'Mining claims',row:'Rights of way',geothermal:'Geothermal leases',materials:'Mineral materials',nonenergy:'Non-energy leasables',acquisitions:'Acquisitions',lua:'Land use permits / leases',plans:'Locatable plans',notices:'Locatable notices',idle:'Idle wells – ranked',startup:'Startup-rate ranking',standing:'Operator activity',mine:'My wells',reported:'Reported areas'};
const fed=['Lease','CA','Unit','PA'],extra=['row','materials','nonenergy','acquisitions','lua','claims','geothermal','plans','notices'];
const colors={well:'#10574f',facilities:'#984784',permits:'#0c8299',field:'#af6f12',county:'#50636d',Lease:'#a43133',CA:'#126241',Unit:'#804fa1',PA:'#387bab',production:'#2171b5',surface:'#7c6a38',section:'#335b79',township:'#335b79',...Object.fromEntries(extra.map((k,i)=>[k,['#935438','#6656a5','#586b26','#ac5f87','#36557f','#9c7328','#c04539','#24876d','#416086'][i]]))};
const wc={Active:'#178055',Idle:'#e28312',Canceled:'#9e5267',New:'#078bcc',Plugged:'#626979',PluggedOnly:'#48576c',NotCalGEMJurisdiction:'#87529a',Unknown:'#8e837e',Local:'#cf2b5e'};
const ownership={'Federal':'#d6b553','State':'#5096d3','Tribal / BIA':'#a071aa','Private / unknown':'#989487','Local':'#689e5c','Undetermined':'#7e8b91'};
const ids={well:'lyWells',field:'lyFields',permits:'lyPermits',facilities:'lyFacilities',Lease:'lyLeases',CA:'lyAgree',Unit:'lyUnits',PA:'lyPA',county:'lyCounty',production:'lyProduction',labels:'lyPlssLabels',surface:'lySurface'};
const primary=Object.keys(ids);
for(const k of extra)ids[k]='ly'+k;
const totals={well:M.rows,field:516,facilities:23012,permits:8538,county:58,Lease:367,CA:30,Unit:29,PA:13,surface:303,claims:29426,row:9899,geothermal:67,materials:237,nonenergy:32,acquisitions:5808,lua:649,plans:192,notices:99};
const init=['field','Lease','CA','Unit','PA','county','production','labels'];
function switches(keys){return keys.map(k=>'<label class="row"><input type="checkbox" id="'+ids[k]+'" '+(init.includes(k)?'checked':'')+'><i class="dot" style="background:'+(colors[k]||'#65788e')+'"></i>'+names[k]+'<small>'+(totals[k]?fmt(totals[k]):'')+'</small></label>').join('')}
$('mainlayers').innerHTML=switches(primary);
$('otherlayers').innerHTML=switches(extra);
$('owners').innerHTML=Object.keys(ownership).map((s,i)=>'<label class="row"><input id="own'+i+'" type="checkbox" checked><i class="dot" style="background:'+ownership[s]+'"></i>'+s+'</label>').join('');
const grid=()=>$('section').checked?'section':'township';
const isOn=k=>k==='reported'?$('lyProduction').checked:k==='section'||k==='township'?grid()===k&&$('lyProduction').checked:!!$(ids[k])?.checked;
const db={},pending={},payloads={},apiMap=new Map(),caseMap=new Map(),permitsByAPI=new Map(),credited=new Map(),layers=()=>Object.keys(ids).filter(k=>isOn(k)&&!['labels','production'].includes(k)).concat(isOn('production')?[grid()]:[]);
let filtered=[],searched=[],areas={},jurisdiction={},towns={},polyHits=[],pointHits=[],gridMin=0,gridMax=0,hover=null,nmAngleClick=null,nmCoordinateClick=null;
function CAdata(k,b64){
 let bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(b64):Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
 payloads[k]=new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
function status(msg){$('loading').textContent=msg}
const once={};
async function script(path){if(!once[path])once[path]=loadScript(path);return once[path]}
async function data(k){
 await script('data/'+k+'.js');
 let x=await payloads[k];delete payloads[k];return x;
}
function bounds(r){
 if(!r.g)return;
 let x0=180,y0=90,x1=-180,y1=-90;
 for(const ring of r.g)for(const a of ring){if(a[0]<x0)x0=a[0];if(a[0]>x1)x1=a[0];if(a[1]<y0)y0=a[1];if(a[1]>y1)y1=a[1]}
 r.box=[x0,y0,x1,y1];
}
function put(k,arr){
 const copies=new Map();
 if(k==='section'||k==='township')for(const r of arr)copies.set(r.name,(copies.get(r.name)||0)+1);
 for(const r of arr){r.layer=k;bounds(r);
  if(fed.includes(k)){caseMap.set(r.id,r);for(let api of r.apis){if(!credited.has(api))credited.set(api,[]);credited.get(api).push(r.id)}}
  if(k==='permits'){const a=r.API8;if(!permitsByAPI.has(a))permitsByAPI.set(a,[]);permitsByAPI.get(a).push(r)}
  if(k==='township')towns[r.name]=r;
  if(copies.get(r.name)>1)r.surveyNote='CHECK · more than one survey feature has this label';let a=areas[areaKey(r)];if(a&&!r.surveyNote){r.oil=a[0];r.oil3=a[1];r.wells=a[2];r.oil3wells=a[3]}
 }
 db[k]=arr;
}
function areaKey(r){if(r.layer==='reported')return r.id;return (r.layer==='township'?'town':r.layer)+':'+r.name}
async function obtain(k){
 if(db[k])return;
 if(fed.includes(k))k='federal';
 if(pending[k])return pending[k];
 pending[k]=(async()=>{
  if(k==='well'){
   const rows=[];
   for(let part=0;part<M.parts;part++){
    status('Indexing wells · '+fmt(rows.length)+' / '+fmt(M.rows));
    const batch=await data('well'+part);
    for(let i=0;i<batch.length;i++){
     const a=batch[i],r={};for(let j=0;j<a.length;j++)r[M.columns[j]]=a[j];
     r.layer='well';r.surface=jurisdiction[r.id]?.[0]||r.surface;r.jurisdiction=jurisdiction[r.id]?.[1]||'CHECK · minerals unresolved';
     r.idle=r.zeroMonths>3&&['Active','Idle'].includes(r.status);
     rows.push(r);apiMap.set(r.id,r);
    }
   }
   if(apiMap.size!==M.rows)throw Error('API index mismatch');
   for(const r of manual){rows.push(r);apiMap.set(r.id,r)}
   db.well=rows;
  }else if(k==='federal'){
   let all=await data(k);for(let f of fed)put(f,all.filter(r=>r.kind===f));
  }else if(k==='areas'){areas=await data(k);db.areas=areas;db.reported=Object.entries(areas).map(([id,a])=>({layer:'reported',id,name:id.split(':')[1],wells:a[2],oil:a[0],oil3:a[1],oil3wells:a[3]}))}
  else if(k==='jurisdiction'){jurisdiction=await data(k);db.jurisdiction=jurisdiction}
  else put(k,await data(k));
 })();return pending[k];
}
function choice(id,src,defaultName){
 setOptions(id,[['',defaultName],...Object.keys(src).sort().map(k=>[k,k+' ('+fmt(src[k])+')'])])
}
choice('fCounty',M.county,'All reporting areas');choice('fStatus',M.status,'Any status');choice('fType',M.type,'Any well type');choice('formation',M.pools,'All reported pools');
const savedInputs=()=>Array.from(document.querySelectorAll('#side input[id],#side select[id]')).filter(el=>!el.closest('form')&&el.id!=='ptSizeRange');
function restoreInputs(){for(const el of savedInputs()){let v=pref.values?.[el.id];if(v==null)continue;if(['radio','checkbox'].includes(el.type))el.checked=v;else if(el.tagName!=='SELECT'||[...el.options].some(o=>o.value===v))el.value=v}}
function save(){
 if(!ready)return;
 pref.values=Object.fromEntries(savedInputs().map(el=>[el.id,['radio','checkbox'].includes(el.type)?el.checked:el.value]));
 Object.assign(pref,{manual,picked:[...picked],hidden:[...hidden],camera:[map.getCenter().lat,map.getCenter().lng,map.getZoom()],base:map.hasLayer(baseSat)?'sat':map.hasLayer(baseStreet)?'street':'none',open:[...document.querySelectorAll('#side details[open]')].map(d=>d.id)});
 try{localStorage.setItem(key,JSON.stringify(pref))}catch(e){status('Browser storage full. Export your list before leaving.')}
}
function secs(){setOptions('fSec',[['','Any section'],...Array.from({length:36},(_,i)=>[String(i+1).padStart(2,'0'),String(i+1)])]);$('fSec').disabled=!$('fTwp').value}
function counts(){
 $('startupRank').disabled=$('idleRank').disabled=!isOn('well');$('areaList').disabled=!isOn('production');
 $('fTwp').disabled=!isOn('production')&&!isOn('well');$('fSec').disabled=$('fTwp').disabled||!$('fTwp').value;
 $('nmPickedExport').disabled=!isOn('well')||!filtered.some(r=>picked.has(r.id));
 $('layersOnList').innerHTML=layers().map(k=>'<div>'+names[k]+' · '+fmt(visible(k).length)+'</div>').join('')||'All layers off';
 $('areaCounty').disabled=!$('fCounty').value||!isOn('well')||!areas['county:'+$('fCounty').value];
 $('restore').hidden=!hidden.size||!isOn('well');$('restore').textContent='Restore hidden wells ('+hidden.size+')';
}
function api8(val){
 const d=String(val).replace(/[\s.\-]/g,'');if(!/^\d+$/.test(d))return '';
 if(d.length===8)return d;
 if([10,12,14].includes(d.length)&&d.startsWith('04'))return d.slice(2,10);
 if(d.length===12&&d.endsWith('0000'))return d.slice(0,8);
 return '';
}
function contains(r,q){
 if(!q)return true;
 if(r.layer==='well'){
  const a=api8(q);if(a&&apiMap.has(a))return r.id===a;
  return [r.id,r.name,r.lease,r.operator,r.field,r.code,r.town,r.type,r.status,r.jurisdiction,r.county].some(v=>v&&v.toLowerCase().includes(q))||r.points?.some(p=>p.some(v=>String(v).toLowerCase().includes(q)))||(isOn('permits')&&permitsByAPI.get(r.id)?.some(p=>p.id.includes(q)));
 }
 return Object.keys(r).some(k=>!['g','box','layer','url','links','via','overlaps','fallback','apis','reviewApis','parent'].includes(k)&&String(r[k]??'').toLowerCase().includes(q));
}
function filters(){
 const juris=$('juris').value,q=$('q').value.trim().toLowerCase(),only=$('nmPickedOnly').checked,match=$('nmMatchWells').checked;
 const [county,st,type,formation,band,spud,start,end,town,sec]=['fCounty','fStatus','fType','formation','fIdleBand','fSpud','fWellFrom','fWellTo','fTwp','fSec'].map(id=>$(id).value);
 const dateField=$('fWellDate').value==='apd'?'permit':'spud',idle=$('fIdle').checked,cut=spud?new Date(Date.UTC(2026,11,31)-Number(spud)*86400000).toISOString().slice(0,10):'';
 $('fIdleBand').disabled=!idle;$('clearWellDates').disabled=!start&&!end;
 $('wellDateCount').textContent=(start||end)?'Inclusive dates. Undated records are excluded.':'All dates. Set either or both bounds, inclusive.';
 filtered=[];searched=[];
 if(isOn('well'))for(const r of db.well||[]){
  if(juris&&juris!==r.jurisdiction||hidden.has(r.id)||only&&!picked.has(r.id)||county&&r.county!==county||st&&r.status!==st||type&&r.type!==type||town&&town!==r.town||sec&&sec!==r.section||cut&&(!r.spud||r.spud<cut||r.spud>'2026-12-31')||formation&&!r.points?.some(p=>p[4]===formation))continue;
  if(idle&&(!r.idle||band==='4–6'&&r.zeroMonths>6||band==='7–12'&&(r.zeroMonths<7||r.zeroMonths>12)||band==='13–36'&&(r.zeroMonths<13||r.zeroMonths>36)||band==='37+'&&r.zeroMonths<37))continue;
  if((start||end)&&(!r[dateField]||start&&r[dateField]<start||end&&r[dateField]>end))continue;
  if(q){if(contains(r,q))searched.push(r);else if(match)continue}
  filtered.push(r)
 }
 $('qClear').hidden=!q;
 $('status').textContent=!isOn('well')?'Turn on Wells to search or select wells.':q?fmt(searched.length)+' matching well'+(searched.length===1?'':'s')+' · '+fmt(filtered.length)+' shown':fmt(filtered.length)+' wells shown';
 $('results').innerHTML=searched.slice(0,40).map(wellButton).join('')+(searched.length>40?'<button id="browseSearch">Browse all matches</button>':'');
 $('q').disabled=$('nmMatchWells').disabled=!isOn('well');$('nmPickedCount').textContent='My wells ('+picked.size+')';
 for(const id of ['nmPickedOnly','nmPickedExport','nmPickedClear','nmPickedToggle'])$(id).disabled=!picked.size||!isOn('well');
 $('nmPickedList').innerHTML=isOn('well')?filtered.filter(r=>picked.has(r.id)).slice(0,100).map(wellButton).join(''):'';
 counts();
}
function wellButton(r){return '<div class="nm-well-row"><label><input type="checkbox" data-pick="'+esc(r.id)+'" aria-label="Pick '+esc(r.id)+'" '+(picked.has(r.id)?'checked':'')+'></label><button class="res" data-well="'+esc(r.id)+'"><b>'+esc(r.id)+'</b> '+esc(r.name)+'<br>'+esc(r.operator)+'</button></div>'}
function visible(k){
 if(!isOn(k))return [];
 if(k==='well')return filtered;
 if(k==='surface')return (db.surface||[]).filter(r=>$('own'+Object.keys(ownership).indexOf(r.category))?.checked);
 return db[k]||[];
}
async function update(){
 let seq=++version;status('Loading visible layers…');
 clearCard();stopHover();filtered=[];pointHits=[];polyHits=[];draw();allRows=[];$('exportLayer').disabled=true;$('rows').replaceChildren();$('results').replaceChildren();$('nmPickedList').replaceChildren();
 await Promise.all(layers().map(obtain));
 if(seq!==version)return;
 filters();scaleGrid();draw();showList();save();status('Ready · '+fmt(M.rows)+' unique well APIs');
}
function scaleGrid(){
 let lo=Infinity,hi=0,m=+$('metric').value;
 for(let r of db[grid()]||[]){let v=r.surveyNote?null:areas[areaKey(r)]?.[m];if(v>0){lo=Math.min(lo,v);hi=Math.max(hi,v)}}
 gridMin=lo===Infinity?0:lo;gridMax=hi;
 $('legLo').textContent=fmt(gridMin);$('legHi').textContent=fmt(gridMax);
 document.querySelector('.grad').style.background=NMMap2DBands.gradient(ramp);
 $('legMid').textContent='8 equal bands on log scale · non-directional wells';
}
const canvas=L.DomUtil.create('canvas','leaflet-zoom-hide',map.getPanes().overlayPane),ctx=canvas.getContext('2d');
function draw(){
 const {x:w,y:h}=map.getSize();if(!w||!h)return;
 const dpr=Math.min(2,devicePixelRatio||1);canvas.width=w*dpr;canvas.height=h*dpr;canvas.style.width=w+'px';canvas.style.height=h+'px';ctx.scale(dpr,dpr);
 L.DomUtil.setPosition(canvas,map.containerPointToLayerPoint([0,0]));
 const box=map.getBounds(),west=box.getWest(),east=box.getEast(),south=box.getSouth(),north=box.getNorth(),z=map.getZoom(),size=NMPointSize.getScale();
 const origin=map.containerPointToLayerPoint([0,0]).add(map.getPixelOrigin()),sc=map.options.crs.scale(z),px=x=>sc*(.5+x/360)-origin.x,py=y=>sc*(.5-Math.asinh(Math.tan(y*Math.PI/180))/(2*Math.PI))-origin.y;
 pointHits=[];polyHits=[];const keyitems=[],metric=+$('metric').value,fillColor=v=>gridColor((Math.log1p(v)-Math.log1p(gridMin))/Math.max(1e-9,Math.log1p(gridMax)-Math.log1p(gridMin)));
 const cols=['surface',grid(),'county','field',...extra,...fed];
 for(const k of cols){
  if(!isOn(k)||!db[k])continue;
  let isGrid=k===grid(),line=colors[k],labels=[],idx=0;
  for(const r of visible(k)){
   if(!r.box||r.box[0]>east||r.box[1]>north||r.box[2]<west||r.box[3]<south)continue;
   let value=isGrid&&!r.surveyNote?areas[areaKey(r)]?.[metric]:null;
   if(isGrid&&!value&&z<(k==='section'?10:7))continue;
   let path=new Path2D();
   for(const ring of r.g){if(!ring.length)continue;path.moveTo(px(ring[0][0]),py(ring[0][1]));for(let i=1;i<ring.length;i++)path.lineTo(px(ring[i][0]),py(ring[i][1]));path.closePath()}
   const chosen=selected===r,highlight=screenHighlight?.has(r);
   const c=k==='surface'?ownership[r.category]:isGrid&&value>0?fillColor(value):line;
   ctx.globalAlpha=chosen?.36:highlight?.34:isGrid?(value>0?.65:0):k==='county'?.045:k==='surface'?.26:k==='field'?.2:.16;ctx.fillStyle=chosen?'#ef5350':c;ctx.fill(path,'evenodd');
   ctx.globalAlpha=1;ctx.lineWidth=chosen?3:highlight?2:isGrid?.55:k==='county'?1.1:1.3;
   ctx.strokeStyle=chosen?'#d4242a':highlight?'#ef5924':isGrid?'#617d986b':k==='county'?'#50636d99':c;
   if(!isGrid||z>=9||chosen)ctx.stroke(path);
   polyHits.push([r,path]);idx++;
   if(k==='county'&&z>=5.5&&z<10||isGrid&&isOn('labels')&&z>=(k==='section'?12:9)||k==='field'&&z>=10){
    let x=(px(r.box[0])+px(r.box[2]))/2,y=(py(r.box[1])+py(r.box[3]))/2;
    if(ctx.isPointInPath(path,x*dpr,y*dpr,'evenodd'))labels.push([k==='section'?r.name.split(' ').pop():r.name,x,y])
   }
  }
  if(idx&&k!=='surface')keyitems.push([line,names[k]]);
  ctx.font='11px Segoe UI';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#ffffffcf';ctx.fillStyle='#344652';
  for(const [s,x,y] of labels){ctx.strokeText(s,x,y);ctx.fillText(s,x,y)}
 }
 for(const k of ['facilities','permits','well']){
  if(!isOn(k))continue;
  const radius=(z<9?1.7:z<12?2.7:4.5)*size;
  const seen=new Set();
  for(const r of visible(k)){
   if(r.x<west||r.x>east||r.y<south||r.y>north)continue;
   let x=px(r.x),y=py(r.y),c=wc[r.status]||colors[k],chosen=r===selected||k==='well'&&picked.has(r.id),rad=chosen?radius+2:radius;
   if(r.path?.length){
    let a=x,b=y;
    for(const [lat,lon] of r.path){
     const X=px(lon),Y=py(lat),theta=Math.atan2(Y-b,X-a);
     ctx.strokeStyle=c;ctx.fillStyle=c;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(X,Y);ctx.stroke();
     ctx.save();ctx.translate(X,Y);ctx.rotate(theta);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-10,-4);ctx.lineTo(-10,4);ctx.closePath();ctx.fill();ctx.restore();
     pointHits.push([r,X,Y,rad]);a=X;b=Y
    }
   }
   pointHits.push([r,x,y,rad]);seen.add(c);
   ctx.fillStyle=c;if(z<9&&!chosen)ctx.fillRect(x-rad/2,y-rad/2,rad,rad);
   else{ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.fill();if(chosen||z>=13){ctx.lineWidth=chosen?2:.6;ctx.strokeStyle=chosen?'#f72142':'white';ctx.stroke()}}
  }
  if(k==='well'){for(const [s,c] of Object.entries(wc))if(seen.has(c))keyitems.push([c,s])}
  else if(seen.size)keyitems.push([colors[k],names[k]])
 }
 $('mapkey').innerHTML=keyitems.map(([c,n])=>'<span><i style="background:'+c+'"></i>'+esc(n)+'</span>').join('');
}
function hits(pt){
 const d=Math.min(2,devicePixelRatio||1),ans=[];
 for(let i=pointHits.length-1;i>=0;i--){let [r,x,y,radius]=pointHits[i];if(Math.abs(pt.x-x)<radius+3&&Math.abs(pt.y-y)<radius+3&&isOn(r.layer))ans.push(r)}
 for(let i=polyHits.length-1;i>=0;i--){let [r,path]=polyHits[i];if(isOn(r.layer)&&ctx.isPointInPath(path,pt.x*d,pt.y*d,'evenodd'))ans.push(r)}
 return ans
}
function gridAtPoint(ll){return hits(map.latLngToContainerPoint(ll)).find(r=>r.layer===grid())}
let openTip;
function stopHover(){clearTimeout(hover);if(openTip){openTip.remove();openTip=null}}
map.on('moveend resize',()=>{stopHover();draw();save()});
map.on('baselayerchange',save);
map.on('mouseout movestart',stopHover);
map.on('mousemove',e=>{stopHover();if(nmAngleClick||nmCoordinateClick)return;hover=setTimeout(()=>{let a=hits(e.containerPoint);if(a.length)openTip=L.tooltip({interactive:false,opacity:.96}).setLatLng(e.latlng).setContent(a.slice(0,4).map(r=>esc(names[r.layer]+' · '+(r.name||r.id))).join('<br>')+(a.length>4?'<br>+'+(a.length-4)+' more':'')).openOn(map)},220)});
map.on('click',e=>{stopHover();if(nmAngleClick)return nmAngleClick(e.latlng);if(nmCoordinateClick)return nmCoordinateClick(e.latlng);let a=hits(e.containerPoint);if(a.length)select(a[0],false,a);else clearCard()});

