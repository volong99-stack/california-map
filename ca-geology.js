/* California public geographic display. A pool label never implies a depth or a mesh. */
(()=>{
"use strict";
const pools=Object.keys(M.pools).filter(Boolean).sort(), match=q=>pools.filter(x=>x.toLowerCase().includes(q.trim().toLowerCase()));
const noMesh='CHECK · WellSTAR reporting pools have no supplied formation top, pressure model or 3D mesh.';
let requested=new Set(pref.surfaceRequests||[]);
function tableRows(){
 const a=$('fmNoSurface').checked?match($('fmTableQuery').value):[];
 $('fmTableRows').innerHTML=(a.length?'':'<p>'+noMesh+' Include no-surface rows to review reported pools.</p>')+a.map(x=>'<div><span>'+esc(x)+' · CHECK</span><button data-request="'+esc(x)+'">'+(requested.has(x)?'On · CHECK':'Off')+'</button></div>').join('');
 document.querySelector('.pst-count').textContent=' · '+(requested.size?requested.size+' requested · CHECK':'none on');
}
function results(){
 const q=$('fmSearch').value.trim(),v=$('formation').value;
 $('fmSearchClear').hidden=!q;
 $('fmApplied').hidden=!v;$('fmApplied').innerHTML=v?'<button id="fmRemove">'+esc(v)+' ×</button>':'';
 const a=q?match(q):[];
 $('fmResults').innerHTML=q?(a.length?'<div>'+fmt(a.length)+' reporting pools · grid and area</div>'+a.map(x=>'<button data-pool="'+esc(x)+'">'+esc(x)+' · '+fmt(M.pools[x])+' point references</button>').join(''):'No matching reporting pools.')+'<div class="muted">'+noMesh+'</div>':'';
}
function apply(v){$('formation').value=v;$('fmSearch').value='';results();refresh()}
$('fmSearch').oninput=()=>{results();save()};
$('fmSearchClear').onclick=()=>{$('fmSearch').value='';results();save();$('fmSearch').focus()};
$('fmSearch').onkeydown=e=>{if(e.key==='Enter')document.querySelector('#fmResults button')?.click();if(e.key==='Escape')$('fmSearchClear').click()};
$('fmResults').onclick=e=>{if(e.target.dataset.pool)apply(e.target.dataset.pool)};
$('fmApplied').onclick=()=>apply('');
$('fmTableQuery').oninput=()=>{tableRows();save()};
$('fmTableRows').onclick=e=>{const v=e.target.dataset.request;if(!v)return;requested.has(v)?requested.delete(v):requested.add(v);pref.surfaceRequests=[...requested];save();tableRows()};
$('fmHideAll').onclick=()=>{requested.clear();pref.surfaceRequests=[];save();tableRows()};
function sync(){
 $('lyLongVoNote').hidden=!$('lyLongVo').checked;
 $('lyAllWellsStatus').disabled=!$('lyLongVo').checked;
 $('nmPlssOverlayBox').hidden=!$('lyPlssOverlay').checked;
 $('nmGeoPointsNote').textContent=$('lyFaces').checked?noMesh:'Faces off. '+noMesh;
 results();tableRows();
}
const wb=document.createElement('section');wb.id='nm-3d-workbench';wb.hidden=true;wb.setAttribute('aria-label','Reference 3D geology');document.body.append(wb);
const btn=(id,label)=>'<button type="button" id="wb-'+id+'">'+label+'</button>';
const acts=rows=>rows.map(([id,t])=>btn(id,t)).join('');
const check=(id,text,on=false)=>'<label><input type="checkbox" id="wb-'+id+'" '+(on?'checked':'')+'>'+text+'</label>';
const inp=(id,label,type='number',params='')=>'<label>'+label+'<input id="wb-'+id+'" type="'+type+'" '+params+'></label>';
const range=(id,label,min,max,step,v)=>inp(id,label,'range','min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'"');
const sel=(id,label,options)=>'<label>'+label+'<select id="wb-'+id+'">'+options.map(x=>option(x,x)).join('')+'</select></label>';
const detail=(t,html,op=false)=>'<details '+(op?'open':'')+'><summary>'+t+'</summary>'+html+'</details>';
const help=t=>'<p class="wb-help">'+t+'</p>';
const presets=[['iso','Iso'],['plan','Plan'],['side','Side'],['fit','Fit'],['clear','Clear'],['relief','Relief'],['pan','Pan'],['layers','Layers']];
const ranges=[['tilt','Tilt (degrees above horizontal)',0,90,1,56],['yaw','Yaw (degrees)',-180,180,1,-8],['roll','Roll (degrees)',-180,180,1,0],['zoom','Zoom',.1,500,.1,1],['x','X horizontal scale',.25,5,.05,1],['y','Y horizontal scale',.25,5,.05,1],['z','Vertical exaggeration',.25,50,.25,1]];
wb.innerHTML='<header><div><strong>California · Reference 3D geology</strong><small>BLM geographic grid · local station depths in feet · no modeled surfaces</small></div><div class="wb-quick">'+acts(presets)+'</div>'+btn('back','Return to 2D map')+btn('png','Save view PNG')+'</header>'+
 '<div class="wb-viewport"><canvas class="wb-canvas" aria-label="California survey grid. Drag to rotate, Shift-drag to pan, wheel to zoom."></canvas><div class="wb-caption"><strong id="wb-caption">No formation surface selected</strong>'+noMesh+'</div><div class="wb-status" role="status"></div></div><aside>'+
 inp('q','Find formation','search','placeholder="Name or pool"')+sel('formation','Formation',['Choose a formation',...pools])+
 '<fieldset><legend>Workbench settings</legend>'+check('points','Input well picks')+range('point-size','Point size · 1.0×',.6,3.5,.1,1)+check('plss','PLSS section overlay')+btn('reset-settings','Reset settings')+'</fieldset>'+
 detail('Find formation by name / depth',inp('min','Minimum regional top depth (ft)')+inp('max','Maximum regional top depth (ft)')+acts([['apply','Apply name + depth range'],['clear-depth','Clear depth range'],['salt','Show SALT boundaries']])+help(noMesh))+
 detail('Camera, axis scales and depth clip',acts([['iso2','ISO'],['top','Top / North map'],['north','North side'],['east','East side'],['south','South side'],['west','West side'],['center','Center model'],['true','1× vertical scale']])+ranges.map(a=>range(...a)).join('')+check('lock','Lock orientation (drag pans)')+help('Drag to rotate, Shift-drag to pan, Ctrl-drag to roll. Wheel zooms.')+inp('clip-min','Depth clip minimum (ft)')+inp('clip-max','Depth clip maximum (ft)')+btn('clip','Apply depth clip')+btn('clip-clear','Reset depth clip'))+
 detail('Zoom to township / range',sel('town','BLM township and range',[])+btn('town-go','Zoom to selection')+btn('extent','Full extent'))+
 detail('Surface styling, axes and labels',check('ruler','Show depth ruler (reported feet)',true)+check('axes','Show axes / bounding box',true)+check('compass','Show rotating compass',true)+check('wire','Show wireframe')+check('numbers','Show section numbers')+check('town-label','Show township / range labels')+['Top','Base','Side'].map(n=>range(n+'-opacity',n+' opacity',0,1,.01,.8)).join('')+help(noMesh))+
 detail('Source marker labels',check('api-label','Show visible API labels'))+
 detail('Slices and source limitations',help('CHECK · No source meshes for X or Y slices. Local station depths retain their entered reference.'))+
 detail('All downloaded reference contents',help('California · WellSTAR wells, reported pools, BLM PLSS, MLRS and SMA. No California reference archive or formation meshes were supplied.')+'<a href="sources.html" target="_blank">Sources and limitations</a><br><a href="counts-by-county.csv" download>Download coverage</a>')+
 sel('reference-metric-choice','Reference color and readout',['Source-estimated pressure (psi)','Top depth (ft)','Thickness (ft)'])+help(noMesh)+sel('bands','Color transitions',['Pronounced — 8 value bands','Smooth gradient'])+
 detail('Formation surfaces (0)',sel('add-surface','Add a formation',['Select a formation…',...pools])+'<div id="wb-surfaces" class="wb-help"></div>',true)+
 '<fieldset id="wb-layerbox"><legend>Layers</legend>'+check('model','Top model where supported',true)+check('plane','Surface map plane',true)+check('sections','Section grid lines',true)+check('towns','Township / range lines',true)+sel('labels','Grid label mode',['On hover / no permanent labels','Township / range','Section numbers'])+sel('inspect','Click and hover inspect',['Formation value / visible pick','PLSS grid','Survey stations'])+
 check('fade','Fade supported edges (display only)',true)+check('base','Reference supplied base model',true)+check('shell','Reference supplied side shell',true)+check('pressure','Include source regional pressure estimates',true)+check('rel','Display-only relief geometry')+check('point-panel-toggle','Open the point panel (2D records, tops) on 3D click',true)+check('surveys-toggle','Surveys (SAMPLE + imported)',true)+check('survey-pressure-toggle','Well-path pressure profile',true)+help(noMesh)+'</fieldset>'+
 '<fieldset><legend>Surveys</legend><div id="wb-list"></div>'+btn('survey-frame-all','Frame all on')+btn('survey-readout-btn','Show along-path readout')+check('survey-path-pressure','Pressure profile along the active path',true)+help('CHECK · No measured pressure or supplied pressure model. No California sample survey in this snapshot.')+
 acts([['survey-new-btn','New well'],['survey-loc-btn','Add well by location'],['survey-import','Import survey JSON…'],['survey-edit','Edit stations'],['survey-export','Export JSON'],['survey-remove','Remove'],['survey-restore-samples','Restore sample wells']])+'<input type="file" id="wb-file" hidden accept=".json">'+detail('Formations on the path (evaporites shown by default)',help(noMesh))+'<pre id="wb-readout"></pre></fieldset>'+
 btn('save','Save selected source data (JSON)')+'<fieldset><legend>Readout &amp; source details</legend>'+inp('api','Look up API / UWI','text')+btn('original','Show original records')+btn('clear-record','Clear selection')+detail('Raw values and provenance','<pre id="wb-raw"></pre>',true)+detail('Method and source limits',help('Equirectangular display near 37° N. PLSS and WellSTAR coordinates are geographic. Local surveys are separate from the published surface locations. Connecting segments are straight vectors, with no implied surveyed trajectory.'))+'</fieldset>'+btn('contour','Open 2D formation contours')+
 '</aside><dialog id="wb-editor"><form><strong>Local survey</strong>'+inp('name','Name','text','required maxlength="100"')+'<label>Stations · latitude, longitude, depth in feet<textarea id="wb-stations" rows="9" required></textarea></label><div id="wb-error" role="status"></div><button type="submit">Save stations</button>'+btn('cancel','Cancel')+'</form></dialog>';
const w=k=>$('wb-'+k),on=k=>w(k).checked,num=k=>+w(k).value,click=(k,fn)=>w(k).onclick=fn,cv=wb.querySelector('canvas'),ctx=cv.getContext('2d'),msg=t=>wb.querySelector('.wb-status').textContent=t;
const state=NMMapStates.reference3d,fields=[...wb.querySelectorAll('aside input[id]:not([type=file]),aside select')];
let origin=[-119.5,37.22],dx=0,dy=0,drag=null,selectedRow=null,active=0,project,unproject,frame=0,extras=[],pickedAt=[],paths=[];
const hover=document.createElement('div');
hover.style.cssText='position:absolute;display:none;pointer-events:none;z-index:4;max-width:260px;padding:4px 7px;border-radius:4px;background:#17354a;color:white;font-size:12px';
cv.parentElement.append(hover);
const poolMatches=r=>w('formation').selectedIndex<1||r.points?.some(p=>p[4]===w('formation').value);
const stationVisible=d=>!(w('clip-min').value&&d<num('clip-min')||w('clip-max').value&&d>num('clip-max'));
function selectable(r){
 if(!r)return false;
 if(r.layer==='well')return on('points')&&isOn('well')&&canSelect(r)&&poolMatches(r);
 if(r.depth!=null)return on('surveys-toggle')&&stationVisible(r.depth)&&paths[r.survey]?.on;
 if(r.layer==='section')return (on('sections')||on('plss'))&&num('zoom')>=3;
 if(r.layer==='township')return on('towns');
 return false;
}
function discard(){selectedRow=null;w('raw').textContent='';hover.style.display='none'}
function recheck(){
 if(selectedRow&&!selectable(selectedRow))discard();
 if(!paths[active]?.on||!on('surveys-toggle'))w('readout').textContent='';
}
try{paths=JSON.parse(localStorage.getItem('ca-local-surveys-v1')||'[]')}catch{}
function savePaths(){try{localStorage.setItem('ca-local-surveys-v1',JSON.stringify(paths))}catch{msg('Storage unavailable. Export JSON to keep stations.')}}
function persist(){state.save('ca',{values:Object.fromEntries(fields.map(el=>[el.id,el.type==='checkbox'?el.checked:el.value])),origin,dx,dy,extras,details:[...wb.querySelectorAll('details')].map(d=>d.open)})}
function restore(){
 const v=state.read('ca');dx=v.dx||0;dy=v.dy||0;origin=v.origin||origin;extras=v.extras||[];
 for(const el of fields)if(v.values?.[el.id]!=null)el[el.type==='checkbox'?'checked':'value']=v.values[el.id];
 wb.querySelectorAll('details').forEach((d,i)=>{if(v.details)d.open=!!v.details[i]});
}
function showSurfaces(){
 w('surfaces').innerHTML=extras.map((v,i)=>'<div>'+esc(v)+' · CHECK <button data-delete="'+i+'">Remove</button></div>').join('')+noMesh;
 w('caption').textContent=w('formation').selectedIndex>0?w('formation').value+' · CHECK':'No formation surface selected';
}
function list(){
 w('list').innerHTML=paths.map((p,i)=>'<div><input type="checkbox" data-path="'+i+'" '+(p.on?'checked':'')+' aria-label="Show path"><button data-index="'+i+'">'+(i===active?'● ':'')+esc(p.name)+'</button><button data-frame="'+i+'">Frame</button></div>').join('')||help('No local stations. Import a survey or add a well.');
 for(const id of ['survey-frame-all','survey-edit','survey-remove','survey-export','survey-readout-btn'])w(id).disabled=!paths.length;
}
const pxft=364000;
function draw(){
 if(wb.hidden)return;
 const W=cv.clientWidth,H=cv.clientHeight,d=Math.min(devicePixelRatio,2);cv.width=W*d;cv.height=H*d;ctx.scale(d,d);
 ctx.fillStyle='#f3f7fa';ctx.fillRect(0,0,W,H);
 const scale=Math.min(W/12,H/11.8)*num('zoom'),rad=Math.PI/180,tilt=num('tilt')*rad,yaw=num('yaw')*rad,roll=num('roll')*rad;
 const C=Math.cos(yaw),S=Math.sin(yaw),t=Math.sin(tilt),b=Math.cos(tilt),R=Math.cos(roll),T=Math.sin(roll);
 const sx=.7986*num('x'),sy=num('y'),sz=num('z')/pxft;
 project=(lon,lat,depth=0)=>{
  const x=(lon-origin[0])*sx,y=(origin[1]-lat)*sy,u=C*x-S*y,v=t*(S*x+C*y)+b*depth*sz;
  return [W/2+dx+scale*(u*R-v*T),H/2+dy+scale*(u*T+v*R)];
 };
 unproject=(x,y)=>{
  if(Math.abs(t)<1e-6)return null;
  const a=(x-W/2-dx)/scale,h=(y-H/2-dy)/scale,u=a*R+h*T,v=(h*R-a*T)/t;
  return [origin[0]+(u*C+v*S)/sx,origin[1]-(v*C-u*S)/sy];
 };
 const polygon=(r,stroke,fill,width,stride=1)=>{
  ctx.beginPath();for(const ring of r.g){ctx.moveTo(...project(...ring[0]));for(let i=1;i<ring.length;i+=stride)ctx.lineTo(...project(...ring[i]));ctx.closePath()}
  if(fill){ctx.fillStyle=fill;ctx.fill('evenodd')}ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
 };
 pickedAt=[];
 if(on('plane'))for(const r of db.county||[])polygon(r,'#7e9ba5','#e5ede7',.7,Math.max(1,Math.floor(6/num('zoom'))));
 const label=(q,p)=>{ctx.fillStyle='#17354a';ctx.font='11px system-ui';ctx.fillText(q,p[0]+3,p[1]-3)};
 for(const k of ['section','township']){
  if(k==='section'?!on('sections')&&!on('plss'):!on('towns'))continue;
  if(k==='section'&&num('zoom')<3)continue;
  for(const r of db[k]||[]){
   if(!r.box)continue;
   const [x,y,X,Y]=r.box,p=project((x+X)/2,(y+Y)/2),margin=(X-x+Y-y)*scale*3;
   if(p[0]<-margin||p[1]<-margin||p[0]>W+margin||p[1]>H+margin)continue;
   polygon(r,k==='section'?'#64828f88':'#3b687b99',null,k==='section'?.46:.66);
   if(num('zoom')>(k==='section'?35:9)&&(on(k==='section'?'numbers':'town-label')||w('labels').selectedIndex===(k==='section'?2:1)))label(k==='section'?r.name.slice(-2):r.name,p);
   pickedAt.push([p,r]);
  }
 }
 if(on('points')&&isOn('well')){
  const pool=w('formation').selectedIndex>0?w('formation').value:'';
  for(const r of filtered){
   if(pool&&!r.points?.some(p=>p[4]===pool))continue;
   const p=project(r.x,r.y);if(p[0]<0||p[0]>W||p[1]<0||p[1]>H)continue;
   const size=num('point-size')*(num('zoom')>10?3:1.2);ctx.fillStyle=wc[r.status]||'#126964';ctx.fillRect(p[0]-size/2,p[1]-size/2,size,size);pickedAt.push([p,r]);if(on('api-label')&&num('zoom')>25)label(r.id,p);
  }
 }
 if(on('surveys-toggle'))for(const [i,path] of paths.entries()){
  if(!path.on)continue;ctx.beginPath();let last;
  for(const [lat,lon,depth] of path.stations){
   if(!stationVisible(depth)){last=null;continue}
   const p=project(lon,lat,depth);if(last)ctx.lineTo(...p);else ctx.moveTo(...p);last=p;
   ctx.fillStyle='#a73914';ctx.fillRect(p[0]-2,p[1]-2,4,4);pickedAt.push([p,{name:path.name,lat,lon,depth,survey:i}]);
  }
  ctx.strokeStyle=i===active?'#ad451b':'#266888';ctx.lineWidth=2;ctx.stroke();
 }
 if(on('axes')||on('wire'))polygon({g:[[[-124.55,32.4],[-114.1,32.4],[-114.1,42.08],[-124.55,42.08]]]},'#658a99',null,.7);
 if(on('compass')){ctx.save();ctx.translate(50,90);ctx.rotate((num('yaw')+num('roll'))*rad);ctx.strokeStyle='#164e64';ctx.beginPath();ctx.moveTo(0,18);ctx.lineTo(0,-16);ctx.stroke();label('N',[-6,-15]);ctx.restore()}
 if(on('ruler'))label('Depth · ft   '+(paths.length?'entered stations':'CHECK · no reported depth'),[10,H-50]);
 w('point-size').parentElement.firstChild.nodeValue='Point size · '+num('point-size').toFixed(1)+'×';
}
function redraw(){recheck();hover.style.display='none';cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);persist()}
function fit(){dx=dy=0;origin=[-119.5,37.22];w('zoom').value=1;redraw()}
function pose(tilt,yaw){w('tilt').value=tilt;w('yaw').value=yaw;w('roll').value=0;redraw()}
function frameRows(rows){
 if(!rows.length)return;
 const x=rows.map(p=>p[1]),y=rows.map(p=>p[0]);origin=[(Math.max(...x)+Math.min(...x))/2,(Math.max(...y)+Math.min(...y))/2];dx=dy=0;
 w('zoom').value=7/Math.max(.01,Math.max(...x)-Math.min(...x),Math.max(...y)-Math.min(...y));redraw();
}
function describe(r){return (r.name||r.id)+' · '+(r.layer==='well'?r.id+' · WellSTAR surface only. No endpoint supplied.':r.depth!=null?fmt(r.depth)+' ft · user station':'BLM survey grid')}
function inspect(r){
 if(!selectable(r)){discard();msg('No visible record here. Check the inspection mode and layer switches.');return}
 selectedRow=r;msg(describe(r));
 w('raw').textContent=JSON.stringify({...r,g:undefined,box:undefined},null,2);
 if(on('point-panel-toggle')&&r.layer&&canSelect(r))select(r,false);
}
function close(){discard();wb.hidden=true;state.save('viewer',{open:false});$('map').hidden=false;map.invalidateSize({pan:false})}
async function open(){
 if(!ready)return;
 wb.hidden=false;state.save('viewer',{open:true});
 msg('Choose a reporting pool or inspect the geographic grid. Section lines appear on zoom.');
 if(!db.section)await obtain('section');if(!db.county)await obtain('county');
 showSurfaces();list();draw()
}
window.NMGeoWorkbench={open,close};$('wb-open').onclick=open;click('back',close);
for(const [key,a,b] of [['iso',56,-8],['iso2',56,-8],['plan',90,0],['top',90,0],['side',0,0],['north',0,180],['east',0,-90],['south',0,0],['west',0,90]])click(key,()=>pose(a,b));
for(const k of ['fit','extent','center'])click(k,fit);
click('true',()=>{w('z').value=1;redraw()});
click('layers',()=>w('layerbox').scrollIntoView());
click('pan',()=>{w('lock').checked=!on('lock');w('pan').setAttribute('aria-pressed',on('lock'));redraw()});
click('relief',()=>{w('rel').checked=!on('rel');msg(noMesh);redraw()});
function clear(){discard();w('api').value='';msg('Selection cleared.');redraw()}
click('clear',clear);click('clear-record',clear);
function download(name,b){const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
const json=(n,r)=>download(n+'.json',new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));
click('png',()=>cv.toBlob(blob=>download('California-geology.png',blob)));
click('save',()=>{recheck();json('California-source',selectedRow||{pool:w('formation').value,coverage:noMesh})});
click('original',()=>{const r=apiMap.get(api8(w('api').value));if(!selectable(r)){discard();msg('No visible matching WellSTAR API. Check Wells, Input well picks and the pool filters.');return}inspect(r);frameRows([[r.y,r.x]])});
click('town-go',()=>{const r=towns[w('town').value];if(r){const [x,y,X,Y]=r.box;frameRows([[y,x],[Y,X]]);inspect(r)}else msg('Select a township first.')});
function find(){
 const a=match(w('q').value);setOptions('wb-formation',[['','Choose a formation'],...a.map(n=>[n,n])]);
 if(a.length===1)w('formation').selectedIndex=1;showSurfaces();msg(fmt(a.length)+' reporting pools. '+noMesh);redraw();
}
w('q').oninput=find;click('apply',find);click('clear-depth',()=>{w('min').value=w('max').value='';find()});
click('salt',()=>{w('q').value='Salt';find()});click('clip',redraw);click('clip-clear',()=>{w('clip-min').value=w('clip-max').value='';redraw()});
w('add-surface').onchange=()=>{if(w('add-surface').selectedIndex>0&&!extras.includes(w('add-surface').value))extras.push(w('add-surface').value);showSurfaces();redraw()};
w('surfaces').onclick=e=>{if(e.target.dataset.delete!==undefined){extras.splice(+e.target.dataset.delete,1);showSurfaces();redraw()}};
click('reset-settings',()=>{localStorage.removeItem(state.KEY);location.reload()});
wb.addEventListener('input',e=>{if(e.target.closest('aside')){showSurfaces();if(e.target.id==='wb-points')msg(isOn('well')?'Visible surface locations only. '+noMesh:'Turn on Wells on the main map for surface locations.');else if(e.target.closest('#wb-layerbox')||e.target.type==='checkbox')msg(noMesh);redraw()}});
wb.querySelectorAll('details').forEach(d=>d.ontoggle=()=>{if(!wb.hidden)persist()});
// Invert the active orthographic camera to test the actual grid rings. In a side view
// the grid is edge-on, so only the nearest projected grid centre can be inspected.
function contains(r,[x,y]){
 const [lo,bot,hi,top]=r.box;if(x<lo||x>hi||y<bot||y>top)return false;
 let inside=false;
 for(const ring of r.g)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [a,b]=ring[i],[c,d]=ring[j];
  if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
 }
 return inside;
}
function hit(x,y){
 const mode=w('inspect').selectedIndex,ground=mode===1&&unproject?.(x,y);
 let closest=null,best=16;
 for(const [p,r] of pickedAt){
  if(mode===0?r.layer!=='well':mode===1?!['township','section'].includes(r.layer):r.depth==null)continue;
  if(ground){if(contains(r,ground)&&selectable(r))return r;continue}
  const d=Math.hypot(p[0]-x,p[1]-y);if(d<best&&selectable(r)){closest=r;best=d}
 }
 return closest;
}
cv.onpointerleave=()=>hover.style.display='none';
cv.onpointerdown=e=>{hover.style.display='none';cv.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,dx,dy,num('tilt'),num('yaw'),num('roll')]};
cv.onpointermove=e=>{
 if(!drag){
  const r=hit(e.offsetX,e.offsetY);
  hover.style.display=r?'block':'none';
  if(r){hover.textContent=describe(r);hover.style.left=Math.max(0,Math.min(cv.clientWidth-hover.offsetWidth,e.offsetX+12))+'px';hover.style.top=Math.max(0,Math.min(cv.clientHeight-hover.offsetHeight,e.offsetY+12))+'px'}
  return;
 }
 let x=e.clientX-drag[0],y=e.clientY-drag[1];
 if(on('lock')||e.shiftKey){dx=drag[2]+x;dy=drag[3]+y}else if(e.ctrlKey||e.altKey)w('roll').value=drag[6]+x*.35;
 else{w('yaw').value=drag[5]+x*.3;w('tilt').value=drag[4]-y*.3}redraw()
};
cv.onpointerup=e=>{
 if(drag&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<3){
  inspect(hit(e.offsetX,e.offsetY));
 }drag=null;
};
cv.onpointercancel=()=>{drag=null};cv.onwheel=e=>{e.preventDefault();w('zoom').value=num('zoom')*(e.deltaY<0?1.35:.74);redraw()};
let editing=false;
function editor(edit){
 editing=edit;const item=edit?paths[active]:null;w('name').value=item?.name||'';w('stations').value=item?.stations.map(p=>p.join(', ')).join('\n')||'';w('error').textContent='';w('editor').showModal()
}
function accept(name,rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>10000||typeof name!=='string'||!name.trim())throw Error('Supply a name and 1–10,000 stations.');
 const stations=rows.map(a=>{const p=Array.isArray(a)?a:[a.latitude??a.lat,a.longitude??a.lon??a.lng,a.depth??a.tvd];if(p.length!==3||p.some(n=>n==null||n===''||!Number.isFinite(+n))||+p[0]<32||+p[0]>43||+p[1]<-126||+p[1]>-113)throw Error('Enter latitude, longitude, depth in feet for each California station.');return p.map(Number)});
 discard();w('readout').textContent='';if(!editing)active=paths.length;paths[active]={name:name.slice(0,100),stations,on:true};list();savePaths();frameRows(stations);msg('Local station coordinates · straight connecting vectors only. No holding credit.')
}
click('survey-new-btn',()=>editor(false));click('survey-edit',()=>editor(true));click('cancel',()=>w('editor').close());
w('editor').querySelector('form').onsubmit=e=>{e.preventDefault();try{accept(w('name').value,w('stations').value.trim().split(/\n/).map(l=>l.split(',').map(n=>n.trim())));w('editor').close()}catch(e){w('error').textContent=e.message}};
click('survey-loc-btn',()=>{close();$('mw-add').click()});
click('survey-import',()=>w('file').click());w('file').onchange=async e=>{try{editing=false;const r=JSON.parse(await e.target.files[0].text());accept(r.name,r.stations)}catch(e){msg('CHECK · '+e.message)}w('file').value=''};
click('survey-export',()=>json('California-survey',paths[active]));
click('survey-remove',()=>{discard();paths.splice(active,1);active=0;savePaths();list();w('readout').replaceChildren();redraw()});
click('survey-restore-samples',()=>msg('CHECK · No California sample surveys in the pinned data.'));
click('survey-frame-all',()=>frameRows(paths.filter(p=>p.on).flatMap(p=>p.stations)));
click('survey-readout-btn',()=>{w('readout').textContent=paths[active]?.on&&on('surveys-toggle')?paths[active].stations.map(([y,x,d],i)=>[i+1,y,x,d+' ft'].join(' · ')).join('\n')+'\nCHECK · No pressure data.':'Enable a local survey to inspect it.'});
w('list').onclick=e=>{const ds=e.target.dataset;
 if(ds.path!=null){paths[+ds.path].on=e.target.checked;w('readout').textContent='';savePaths();redraw()}
 if(ds.index!=null){active=+ds.index;w('readout').textContent='';list();msg('Active survey · '+paths[active].name)}
 if(ds.frame!=null)frameRows(paths[+ds.frame].stations)
};
click('contour',()=>{close();window.NMContourWorkbench?.open('ref')});
window.addEventListener('resize',()=>{if(!wb.hidden)redraw()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!wb.hidden&&!w('editor').open)close()});
window.CAGeology={sync,ready(){
 setOptions('wb-town',[['','Choose township / range'],...Object.keys(towns).sort().map(v=>[v,v])]);restore();sync();
 const u=new URLSearchParams(location.search);if(u.has('workbench')||(!u.has('view')&&state.read('viewer').open))open();
}};
})();
