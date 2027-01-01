// Sidebar engineering controls. User observations stay separate from the published inventory.
(()=>{
 "use strict";
 const strictNum=v=>typeof v==="number"&&Number.isFinite(v)||typeof v==="string"&&v.trim()!==""&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v)&&Number.isFinite(Number(v));
const coordinateValid=(lon,lat)=>strictNum(lon)&&strictNum(lat)&&Number(lon)>=-126&&Number(lon)<=-113&&Number(lat)>=32&&Number(lat)<=43;
const distance=(p,q)=>111195*Math.hypot((p.lon-q.lon)*Math.cos((p.lat+q.lat)*Math.PI/360),p.lat-q.lat);
function parseCSV(text){
 const rows=[];let row=[],val="",q=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){val+='"';i++;}else{q=false;closed=true;}}else val+=c;continue;}
  if(c==='"'&&!val&&!closed){q=true;continue;}
  if(c===","||c==="\n"||c==="\r"){row.push(val);val="";closed=false;if(c!==","){if(c==="\r"&&text[i+1]==="\n")i++;if(row.some(x=>x!==""))rows.push(row);row=[];}continue;}
  if(closed||c==='"')throw Error("Malformed CSV quoting.");val+=c;
 }
 if(q)throw Error("Unterminated quoted CSV field.");
 if(val||row.length){row.push(val);if(row.some(x=>x!==""))rows.push(row);}
 const keys=rows.shift()?.map(x=>x.trim().toLowerCase())||[];
 if(!keys.length||new Set(keys).size!==keys.length||keys.some(k=>!k))throw Error("CSV header is missing or duplicated.");
 return rows.map((r,i)=>{if(r.length!==keys.length)throw Error("CSV width mismatch at row "+(i+2));return Object.fromEntries(keys.map((k,j)=>[k,r[j]]));});
}
function importData(text,name){
 text=text.replace(/^\uFEFF/,"");
 if(name.toLowerCase().endsWith(".csv"))return {source_name:"",records:parseCSV(text)};
 if(!name.toLowerCase().endsWith(".json"))throw Error("Choose a CSV table or a schema-tagged JSON database export.");
 const x=JSON.parse(text);
 if(!x||!["lea-eddy-reference-import-v1","california-reference-import-v1"].includes(x.schema)||!Array.isArray(x.records))throw Error("Expected schema california-reference-import-v1 with a records array.");
 return x;
}
const units={formation_top:["ft","m"],formation_base:["ft","m"],paired_interval:["ft","m"],pressure_estimate:["psi","kpa"],mud_weight:["ppg"],location:["none"]};
function classifyImport(raw,defaultSource,seen,prior,well,cut){
 const bad=[],warn=[];
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return {bad:["Record must be an object"],warn,raw};
 const recordId=String(raw.record_id??"").trim(),full=String(raw.api??"").trim(),api=api8(full),kind=String(raw.kind??"").trim().toLowerCase(),unit=String(raw.unit??"").trim().toLowerCase(),crs=String(raw.crs??"").trim().toUpperCase(),source=String(raw.source_name||defaultSource||"").trim();
 if(!recordId)bad.push("Missing record_id");
 if(seen.get(recordId)>1)bad.push("Duplicate record_id in this upload");
 if(prior.has(recordId))warn.push("ID already exists in another imported dataset; kept separate");
 if(!api)bad.push("Expected a California API");
 if(!source)bad.push("Source name is required");
 if(!Object.hasOwn(units,kind)||!units[kind].includes(unit))bad.push("Unsupported kind/unit combination");
 if(kind!=="location"&&(!strictNum(raw.value)||Number(raw.value)<=0))bad.push("Expected a positive finite value");
 if(raw.observed_at&&!/^\d{4}-\d\d-\d\d$/.test(String(raw.observed_at)))bad.push("Use YYYY-MM-DD for observed_at");
 if(raw.observed_at&&/^\d{4}-\d\d-\d\d$/.test(String(raw.observed_at))){const dt=new Date(raw.observed_at+"T00:00:00Z");if(isNaN(+dt)||dt.toISOString().slice(0,10)!==raw.observed_at)bad.push("Invalid calendar date");}
 let coordinate=null,schematic=false;
 if(crs==="EPSG:4326"){if(!coordinateValid(raw.longitude,raw.latitude))bad.push("WGS84 coordinates missing or outside California screening bounds");else coordinate={lon:Number(raw.longitude),lat:Number(raw.latitude)};}
 else if(crs==="SCHEMATIC_FT"||crs==="SCHEMATIC_MI"){schematic=true;if(!strictNum(raw.x)||!strictNum(raw.y))bad.push("Schematic coordinates require numeric x and y");warn.push("Schematic coordinates not used for plotting");}
 else if(crs==="NONE"||crs==="API_PROXY"){if([raw.longitude,raw.latitude,raw.x,raw.y].some(v=>v!=null&&String(v).trim()!==""))bad.push("Coordinates supplied without a supported CRS");}
 else bad.push("Declare EPSG:4326, SCHEMATIC_FT, SCHEMATIC_MI, or NONE");
 const p=api&&well.get(api);let reason="",match=null;
 if(!p)reason="No unique WellSTAR API location";
 else if(cut?.[api])reason="Location withheld by the base map’s section check";
 else if(coordinate&&distance(coordinate,{lon:p.x,lat:p.y})>25){reason="Imported coordinate disagrees with WellSTAR proxy by more than 25 m";warn.push(reason);}
 else if(!bad.length){match=p;reason="Joined WellSTAR map point; not a surveyed collar or bottomhole location";}
 if(bad.length){match=null;reason="Validation failed";}
 return {id:recordId,api,full,kind,unit,crs,source,reason,match,bad,warn,raw};
}

 const panel=$('nmIntegratedPanel'),body=$('nmEvidenceCards'),ose=$('osePanel');
 const e=(tag,text,parent)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;parent?.append(el);return el};
 const details=(id,title,parent=body)=>{const d=e('details',null,parent);d.id=id;d.className='nm-integrated-card';e('summary',title,d);return d};
 const button=(parent,id,label,fn)=>{const b=e('button',label,parent);b.type='button';b.id=id;b.onclick=fn;return b};
 const inp=(parent,id,label,type='search',choices=[])=>{
  const line=e('label',null,parent);if(type!=='checkbox')e('span',label,line);
  const field=e(type==='select'?'select':'input',null,line);field.id=id;
  if(type==='select')setOptions(id,choices);else field.type=type;
  if(type==='checkbox'){line.className='row';line.append(' '+label)}
  if(type==='number')field.min=0;
  return field;
 };
 const note=(p,t='')=>{const n=e('div',t,p);n.className='muted';n.setAttribute('aria-live','polite');return n};
 const settings=pref.engineering||{}, fieldIds=[];
 function persist(field){
  fieldIds.push(field.id);
  const v=settings[field.id];
  if(field.type==='checkbox')field.checked=v===true;
  else if(typeof v==='string'&&(!field.options||[...field.options].some(o=>o.value===v)))field.value=v;
 }
 function remember(){
  for(const id of fieldIds){const n=$(id);settings[id]=n.type==='checkbox'?n.checked:n.value}
  settings.page=page;settings.source=sub.value;pref.engineering=settings;save();
 }
 const root=details('nm-reference-data','Reference data & local imports',panel);root.className='';panel.prepend(root);
 e('p','WellSTAR production and activity use the mapped surface location. CHECK · Formation tops and bottom holes are unavailable. Session imports never change public data or case results.',root);
 const pick=inp(root,'caRefDataset','Dataset','select',[['formation','Formation picks (shared point set)'],['production','Recovery reference production'],['activity','Recovery reference activity/status'],['upload','Local session imports']]);
 const sub=inp(root,'caRefSource','Reference source or formation','select');
 const query=inp(root,'caRefQ','Filter by API, ID, well or formation');query.placeholder='API or name';
 const plot=inp(root,'caRefPlot','Plot matched rows (first 1,500 in filter)','checkbox');
 const msg=note(root,'Open this panel to load the reference catalog.'), list=e('div',null,root);list.id='caRefRows';
 const pager=e('div',null,root),prev=button(pager,'caRefPrev','Previous',()=>{page--;render();remember()}),next=button(pager,'caRefNext','Next',()=>{page++;render();remember()}),pg=e('span','',pager);
 const info=e('div','',root);info.id='caRefDetail';info.setAttribute('aria-live','polite');
 const form=details('caImport','Preview a local CSV or JSON database export',root);
 e('p','CSV columns are record_id, api, kind, value, unit, crs, longitude, latitude, x, y, source_name and observed_at. JSON requires schema california-reference-import-v1, source_name and records. Use formation_top, formation_base or paired_interval (ft or m), pressure_estimate (psi or kPa), mud_weight (ppg) or location (none). Use EPSG:4326, API_PROXY, NONE, SCHEMATIC_FT or SCHEMATIC_MI. Plotting uses a visible WellSTAR API with surface coordinates. Supplied locations over 25 m away are withheld.',form);
 const file=inp(form,'caImportFile','Choose a local file','file');file.accept='.csv,.json,text/csv,application/json';
 const report=note(form,'No local file previewed.'),preview=e('pre','',form);
 const add=button(form,'caImportAdd','Add validated rows as a separate dataset',null);
 const backupButton=button(form,'caImportSave','Download current uploaded dataset as JSON',null);
 add.disabled=backupButton.disabled=true;
 e('p','Uploads stay in this browser session. Save a portable JSON copy to use them again.',form);
 let pending=null,importTicket=0,shownDataset=null,page=settings.page||0,rows=[],active=[],captured=null;
 const uploaded=[],importedIds=new Set(),overlay=L.layerGroup(),renderer=L.canvas({padding:.25});
 const showable=r=>!!r&&!r.local&&canSelect(r);
 function choices(){
  const items=pick.value==='upload'?uploaded.map(x=>[x.hash,x.name]):pick.value==='formation'?[['','CHECK · No depth picks']]:
    pick.value==='production'?[['','All reported histories'],...Object.keys(M.pools).sort().map(k=>[k,k])]:
    [['','All WellSTAR statuses'],...Object.keys(M.status).sort().map(k=>[k,k])];
  setOptions(sub.id,items.length?items:[['','No local dataset added']]);
 }
 function sourceRow(r){return pick.value==='upload'?r.match:r}
 function label(r){return pick.value==='upload'?r.id+' · '+r.kind+' · '+r.api:r.id+' · '+r.name+' · '+(pick.value==='activity'?r.status:r.operator)}
 function detail(r){
  if(!rows.includes(r)||!isOn('well'))return;
  const w=sourceRow(r);if(w&&!showable(w))return;
  info.replaceChildren();e('strong',label(r),info);
  const data=pick.value==='upload'?r.raw:{API:w.id,well:w.name,status:w.status,type:w.type,operator:w.operator,county:w.county,directional:w.directional,
   ...(pick.value==='production'?{reported_points:w.points,oil_bbl:w.oil,gas_Mcf:w.gas,water_bbl:w.water,last_report:w.lastReport,production_months:w.prodMonths,injection_months:w.injMonths}:{spud:w.spud,notice:w.permit})};
  note(info,pick.value==='upload'?r.reason:'WellSTAR surface only. CHECK · bottom hole unavailable.');
  e('pre',JSON.stringify(data,null,2),info);
  if(w)button(info,'caRefLocate','Locate well',()=>{if(showable(w))select(w)});
  button(info,'caRefExport','Export selected feature to CSV',()=>{if(rows.includes(r)&&isOn('well')&&(!w||showable(w)))toCSV('reference',[data])});
 }
 function render(){
  page=Math.max(0,Math.min(page,Math.ceil(rows.length/20)-1));list.replaceChildren();info.replaceChildren();
  prev.disabled=page<=0;next.disabled=(page+1)*20>=rows.length;
  pg.textContent=rows.length?' '+fmt(page*20+1)+'–'+fmt(Math.min((page+1)*20,rows.length))+' of '+fmt(rows.length):' 0 records';
  for(const [i,r] of rows.slice(page*20,(page+1)*20).entries())button(list,'caRefRow'+i,label(r)+(sourceRow(r)?' · surface':' · CHECK · unlocated'),()=>detail(r));
 }
 function load(keepPage=false){
  if(!keepPage)page=0;
  const kind=pick.value,f=sub.value,q=query.value.trim().toLowerCase(),on=isOn('well');
  rows=[];active=[];overlay.clearLayers();overlay.remove();
  shownDataset=kind==='upload'?uploaded.find(x=>x.hash===f):null;
  backupButton.disabled=!shownDataset;
  query.disabled=!on||kind==='formation';plot.disabled=!on||kind==='formation';
  if(kind==='formation')msg.textContent='CHECK · WellSTAR reports pool names, without a formation-top or interval-pick catalog.';
  else if(!on)msg.textContent='Turn on Wells to search, locate or plot records.';
  else if(kind==='upload'&&!shownDataset)msg.textContent='No session imports. Preview a file to add records.';
  else {
   const exact=api8(q);
   const scope=kind==='upload'?shownDataset.rows:filtered;
   rows=scope.filter(r=>{
    if(kind==='upload'){
     if(r.match&&!showable(r.match)||!r.match&&apiMap.has(r.api)&&!showable(apiMap.get(r.api)))return false;
     return !q||r.api===exact||[r.id,r.api,r.kind,r.source,r.raw.name,r.raw.formation,r.match?.name].join(' ').toLowerCase().includes(q);
    }
    if(r.local)return false;
    if(kind==='activity'&&f&&r.status!==f)return false;
    if(kind==='production'&&(!(r.prodMonths||r.injMonths)||f&&!r.points?.some(a=>a[4]===f)))return false;
    return !q||r.id===exact||contains(r,q);
   });
   if(plot.checked){
    active=rows.filter(sourceRow).slice(0,1500);
    for(const r of active) {
     const w=sourceRow(r);
     L.circleMarker([w.y,w.x],{renderer,radius:4*NMPointSize.getScale(),color:'#623ba2',fillColor:'#ccadf2',fillOpacity:.65,weight:1.5,bubblingMouseEvents:false})
       .on('click',()=>{if(!plot.checked||!active.includes(r)||!showable(w))return;root.open=true;detail(r);select(w);info.scrollIntoView({block:'nearest'})}).addTo(overlay);
    }
    overlay.addTo(map);
   }
   msg.textContent=fmt(rows.length)+' filtered · '+fmt(active.length)+' plotted · '+(kind==='upload'?'Separate local dataset.':'WellSTAR records. CHECK · No separate Recovery source in this release.');
  }
  render();summary();selection();
 }
 function importSetup(){
  const save=backupButton;
   const keyAwait=async(f)=>{const b=await f.arrayBuffer();if(!crypto?.subtle)throw Error("File hashing unavailable in this browser context.");const sig=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b))).map(x=>x.toString(16).padStart(2,"0")).join("");return [new TextDecoder("utf-8",{fatal:true}).decode(b),sig];};
 file.onchange=async()=>{
  const ticket=++importTicket;pending=null;add.disabled=true;preview.textContent="";
  const f=file.files[0];if(!f)return;
  if(f.size>10*1024*1024){report.textContent="File exceeds the 10 MiB preview limit.";return;}
  report.textContent="Validating local file…";
  try{
   if(!isOn('well'))throw Error('Turn on Wells to match imported records.');await obtain('well');const [text,hash]=await keyAwait(f);if(ticket!==importTicket)return;
   if(uploaded.some(x=>x.hash===hash))throw Error("This exact file is already in the session.");
   const data=importData(text,f.name);if(!data.records.length||data.records.length>25000)throw Error("Preview requires 1–25,000 rows.");
   const seen=new Map();for(const x of data.records){const k=String(x?.record_id??"").trim();seen.set(k,(seen.get(k)||0)+1);}
   const rows=data.records.map(r=>classifyImport(r,data.source_name,seen,importedIds,apiMap,{}));
   const ancestors=[...new Set([data.original_file_sha256,...(Array.isArray(data.declared_ancestor_sha256)?data.declared_ancestor_sha256:[])].filter(x=>typeof x==="string"&&/^[a-f0-9]{64}$/i.test(x)))].slice(0,32);
   pending={name:f.name,hash,rows,ticket,ancestors};const clean=rows.filter(r=>!r.bad.length);
   report.textContent=rows.length+" rows; "+clean.length+" eligible to add; "+(rows.length-clean.length)+" rejected; "+clean.filter(r=>r.match&&canSelect(r.match)).length+" plot-proxy eligible. Nothing added yet.";
   preview.textContent=rows.slice(0,20).map(r=>(r.id||"(missing ID)")+" "+(r.bad?.join("; ")||r.reason)+(r.warn?.length?" | "+r.warn.join("; "):"")).join("\n");
   add.disabled=!clean.length;
  }catch(err){if(ticket===importTicket){pending=null;report.textContent=err.message||String(err);}}
 };
 function commit(){
  if(!pending||pending.ticket!==importTicket||add.disabled)return;
  const p=pending;pending=null;add.disabled=true;
  if(uploaded.some(x=>x.hash===p.hash)){report.textContent="Already added. Nothing replaced.";return;}
  const rows=p.rows.filter(r=>!r.bad.length);
  if(!rows.length)return;
  for(const r of rows)importedIds.add(r.id);
  uploaded.push({name:p.name,hash:p.hash,ancestors:p.ancestors,rows,rejected:p.rows.filter(r=>r.bad.length)});
  report.textContent="Added "+rows.length+" validated rows in a separate session dataset. Rejected rows remain in the import receipt; nothing overwritten.";
  pick.value='upload';choices();sub.value=p.hash;load();remember();
 }
 function backup(){
  if(!shownDataset)return;
  const x=shownDataset;const data={schema:"california-reference-import-v1",source_name:x.name,original_file_sha256:x.hash,declared_ancestor_sha256:x.ancestors,records:x.rows.map(r=>({...r.raw,source_name:r.source})),rejected:x.rejected.map(r=>({record:r.raw,reason:r.bad}))};
  const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));const a=e("a",null,document.body);a.href=u;a.download="California-reference-session-import.json";a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);
 }

  add.onclick=commit;backupButton.onclick=backup;
 }
 importSetup();
 [pick,query,plot].forEach(persist);choices();if([...sub.options].some(o=>o.value===settings.source))sub.value=settings.source;
 pick.onchange=()=>{choices();load()};sub.onchange=plot.onchange=()=>load();query.oninput=()=>{load();remember()};
 root.addEventListener('toggle',()=>{if(root.open)load(true)});
 root.addEventListener('change',ev=>{ev.stopPropagation();remember()});

 const mode=inp(body,'caEvidenceView','Map view: 2D or 3D','select',[['map','2D map'],['mesh','3D interval observations (not depth)'],['top3d','3D reference formation faces']]);
 body.prepend(mode.parentElement);
 const geo=details('caGeoEvidence','Formation layers & 3D'),pres=details('caPressure','Mud weight and pressure');
 body.append(ose);
 const coverage=details('caCellEvidence','Grid summary and coverage'),online=details('caOnline','Online WellSTAR · offline cache');
 const formCode=inp(geo,'caGeoCode','Formation code / name','select'),fq=inp(geo,'caGeoFilter','Filter formations');
 const top=inp(geo,'caGeoTop','Formation top points (shared point set)','checkbox'),base=inp(geo,'caGeoBase','Reported base points','checkbox');
 const model=inp(geo,'caGeoModel','Formation surface on the section grid','checkbox');model.disabled=true;
 const pair=inp(geo,'caGeoPair','Paired interval points','checkbox');
 const noGeo='CHECK · This release has no California formation-top picks, basal depths, paired intervals or modeled surfaces. WellSTAR pool names are reporting labels only.';
 note(geo,noGeo);const geoStatus=note(geo),legend=note(geo);legend.className='nm-domain-legend';
 const find=inp(geo,'caGeoApi','Locate API in this formation');find.placeholder='API with or without hyphens';
 const findStatus=note(geo);
 function locate(){
  findStatus.replaceChildren();const r=apiMap.get(api8(find.value));
  if(!isOn('well')){findStatus.textContent='Turn on Wells to locate a reporting point.';return}
  if(!r||!showable(r)){findStatus.textContent='No visible API match.';return}
  const match=r.points?.some(a=>a[4]===formCode.value);
  findStatus.textContent=match?'CHECK · Pool reported at this API. Only a surface location is available.':'CHECK · No matching pool record or formation pick in the bundled data.';
  if(match)button(findStatus,'caGeoLocateWell','Locate WellSTAR surface',()=>{if(showable(r))select(r)});
 }
 button(geo,'caGeoLocate','Locate formation pick',locate);
 find.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();locate()}};
 const shortcuts=e('div',null,geo);
 for(const [i,n] of ['Salt top','Salt base','Salado top'].entries())button(shortcuts,'caGeoShortcut'+i,n,()=>{(i===1?base:top).checked=true;findStatus.textContent='CHECK · '+n+' has no source pick in this release.';summary();remember()});
 note(geo,'CHECK · Salt, Salado and Marker Bed 126 have no corresponding California workbook.');
 button(geo,'caGeoExport','Export shown formation point records',()=>{}).disabled=true;
 const scale=inp(geo,'caGeoScale','Vertical scale','select',[[1,'1× true scale'],[2,'2× exaggerated'],[4,'4× exaggerated'],[8,'8× exaggerated']]);
 const hint=note(geo,'Drag to rotate, Shift+drag to pan, and scroll to zoom. Home resets orientation. Click a point to inspect it.');
 const reset=button(geo,'caGeoHome','Reset 3D orientation',home),scope=inp(geo,'caGeoScope','3D extent','select',[['selected','Selected 2D section or township'],['region','Regional view']]);
 scope.value='region';
 const jump=inp(geo,'caGeoJump','Hide abrupt recorded-depth faces in 3D (review filter)','checkbox'),jumpNote=note(geo,'CHECK · No reference faces are available to screen for abrupt depth changes.');
 function options(){
  const old=formCode.value||settings.caGeoCode||'',q=fq.value.trim().toLowerCase();
  const items=Object.keys(M.pools).filter(n=>n.toLowerCase().includes(q)).sort().map(n=>[n,n]);
  setOptions(formCode.id,items.length?items:[['','No matching WellSTAR pool']]);
  if(items.some(a=>a[0]===old))formCode.value=old;
 }
 const pressure=inp(pres,'caMudOn','Show mud weight / pressure','checkbox');
 const qty=inp(pres,'caMudQuantity','Quantity','select',[['mud','Reported mud weight (ppg)'],['sourceBhp','Workbook Equivalent BHP (TVD checked, psi)'],['pressure','Recalculated hydrostatic estimate (psi)']]);
 const county=inp(pres,'caMudCounty','County','select',[['','All counties'],...Object.keys(M.county).sort().map(n=>[n,n])]);
 const direction=inp(pres,'caMudDirection','Hole direction','select',[['','All'],['Y','Directional'],['N','Non-directional']]);
 const pq=inp(pres,'caMudQ','Search API, well, or reported formation'),lo=inp(pres,'caMudMin','Min reported station depth (ft convention)','number'),hi=inp(pres,'caMudMax','Max reported station depth (ft convention)','number');
 const mudStatus=note(pres);
 note(pres,'CHECK · No verified station mud weights, paired true vertical depths or pressure workbook are included. A missing pressure is unknown.');
 const mudLocate=inp(pres,'caMudLocate','Locate matching pressure/mud well','select',[['','CHECK · No station records']]);
 button(pres,'caMudExport','Export all matched stations',()=>{}).disabled=true;
 const counts=note(coverage);counts.id='caCellCounts';
 const summarize=button(coverage,'caCellSummarize','Summarize the currently selected grid cell',()=>selection(true));
 const out=button(coverage,'caCellExport','Export current cell counts',()=>{const rows=selection(true);if(rows?.length)toCSV('cell-evidence',rows)});
 function inside(cell,r){
  const [x,y,X,Y]=cell.box;
  if(!(r.x>=x&&r.x<=X&&r.y>=y&&r.y<=Y))return false;
  let inCell=false;
  for(const ring of cell.g)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
   const [a,b]=ring[i],[c,d]=ring[j];
   if((b>r.y)!==(d>r.y)&&r.x<a+(r.y-b)*(c-a)/(d-b))inCell=!inCell;
  }
  return inCell;
 }
 function selection(force=false){
  const cell=selected?.layer===grid()&&canSelect(selected)?selected:null;
  out.disabled=true;
  if(!cell){counts.textContent='Select a section or township on the map to see counts from location-backed enabled layers.';return []}
  if(!force&&!coverage.open){counts.textContent=cell.name;return []}
  const groups=['well','facilities','permits'].filter(isOn).map(k=>[names[k],visible(k)]);
  if(active.length)groups.push(['Reference plot',active.map(sourceRow)]);
  const result=groups.map(([layer,pts])=>({grid_cell:cell.name,grid_id:cell.id,layer,visible_point_features:pts.reduce((n,r)=>n+Number(inside(cell,r)),0),scope:'Enabled surface points inside the surveyed cell. No production or legal inference.'}));
  counts.innerHTML='<b>'+esc(cell.name)+'</b>'+table(result.map(row=>[row.layer,row.visible_point_features]))+(result.length?'Counts cover enabled points only. No inference about production or title.':'Turn on a location-backed point layer.');
  out.disabled=!result.length;return result;
 }
 coverage.ontoggle=()=>selection();

 const card=e('fieldset',null,online),service='https://gis.conservation.ca.gov/server/rest/services/WellSTAR/Wells/MapServer/0';
 e('legend','Online WellSTAR exact API check',card);const a=e('a','Official WellSTAR wells service',card);a.target='_blank';a.rel='noopener';a.href=service;
 e('p','Check one visible API. Saved responses are browser-local observations of a surface point. They never update the bundled inventory or federal results.',card);
 const onlineForm=e('form',null,card),api=inp(onlineForm,'caOnlineApi','Exact California API');api.placeholder='04-030-42000';
 const lookup=button(onlineForm,'caOnlineCheck','Check WellSTAR online',null);lookup.type='submit';
 const cached=button(onlineForm,'caOnlineShow','Show saved result',()=>readOnline(false));
 const download=button(onlineForm,'caOnlineExport','Download displayed record (JSON)',()=>{
  if(!record||!showable(apiMap.get(record.api)))return;
  const a=e('a',null,document.body);a.href=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));a.download='WellSTAR-'+record.api+'.json';a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 });
 const onlineStatus=note(card),dl=e('dl',null,card);let record=null,ticket=0;
 function display(r,message){
  record=r;onlineStatus.textContent=message;download.disabled=!r;dl.replaceChildren();
  if(r)for(const [k,v] of [['API',r.api],['Retrieved (UTC)',r.retrievedAt],['Surface location',r.geometry.y+', '+r.geometry.x],...Object.entries(r.attributes)]){e('dt',k,dl);e('dd',String(v??'Not supplied'),dl)}
 }
 const validRecord=(r,id)=>r?.source===service&&r?.api===id&&api8(r.attributes?.API)===id&&geoValid(r.geometry)&&Number.isFinite(Date.parse(r.retrievedAt));
 const geoValid=g=>g&&Number.isFinite(g.x)&&Number.isFinite(g.y)&&g.x>=-126&&g.x<=-113&&g.y>=32&&g.y<=43;
 async function readOnline(live){
  const id=api8(api.value),w=apiMap.get(id),version=++ticket;
  if(!id||!showable(w))return display(null,'Enter an exact API visible in the current Wells layer.');
  const key='california-wellstar-cache-v1:'+id;
  let prior;try{prior=JSON.parse(localStorage.getItem(key));if(!validRecord(prior,id))prior=null}catch{prior=null}
  if(!live)return display(prior,prior?'Saved observation · current status unverified.':'No saved result for this API.');
  lookup.disabled=true;display(null,'Checking WellSTAR…');
  try {
   const params=new URLSearchParams({where:"API = '04"+id+"'",outFields:"API,WellDesignation,WellTypeLabel,OperatorName,WellStatus,isDirectionallyDrilled,CountyName",outSR:'4326',returnGeometry:true,resultRecordCount:'2',f:'json'});
   const res=await fetch(service+'/query?'+params,{mode:'cors',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(9000)});
   const j=await res.json(),f=j.features?.[0],r={api:id,source:service,retrievedAt:new Date().toISOString(),geometry:f?.geometry,attributes:f?.attributes};
   if(version!==ticket||!showable(w))return;
   if(!res.ok||j.error||j.exceededTransferLimit||j.features?.length!==1||Number(j.spatialReference?.latestWkid||j.spatialReference?.wkid)!==4326||!validRecord(r,id))throw Error('No unique verified response');
   let stored=false;try{localStorage.setItem(key,JSON.stringify(r));stored=true}catch{}
   display(r,'Exact WellSTAR match. '+(stored?'Saved in this browser.':'Storage unavailable.'));
  }catch{if(version===ticket&&showable(w))display(prior,'CHECK · No verified online response. '+(prior?'Showing the previous observation.':'No saved result.'))}
  finally{if(version===ticket)lookup.disabled=false}
 }
 onlineForm.onsubmit=ev=>{ev.preventDefault();readOnline(true)};
 api.oninput=()=>{ticket++;lookup.disabled=false;display(null,'Choose online or saved lookup.')};
 function onlineSync(){
  ticket++;const on=isOn('well');
  api.disabled=lookup.disabled=cached.disabled=!on;
  if(!on||!record||!showable(apiMap.get(record.api)))display(null,on?'Not checked. The bundled snapshot is unchanged.':'Turn on Wells to look up a visible API.');
 }

 // Independent inline observation view. No interpolated surfaces or synthetic geology.
 const view=e('section',null,$('app'));view.id='caEngineeringView';view.hidden=true;
 const canvas=e('canvas',null,view),ctx=canvas.getContext('2d'),message=e('p',null,view),readout=e('output',null,view);
 canvas.tabIndex=0;canvas.setAttribute('aria-label','Rotatable 3D view of entered formation observations');
 button(view,'caBackMap','2D map',back);
 let yaw=-.4,pitch=.62,zoom=1,dx=0,dy=0,drag=null,targets=[];
 function home(){yaw=-.4;pitch=.62;zoom=1;dx=dy=0;paint()}
 function back(){mode.value='map';summary();remember()}
 function paint(){
  if(view.hidden)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const d=Math.min(2,devicePixelRatio||1);canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d);
  const paired=mode.value==='mesh',kind=paired?'paired_interval':'formation_top',cell=selected?.layer===grid()?selected:null;
  const data=active.filter(r=>r.kind===kind&&r.match&&showable(r.match)&&(scope.value==='region'||cell&&inside(cell,r.match)));
  message.textContent=(paired?'3D interval observations · magnitude only':'3D reference formation faces')+' · CHECK · '+(paired?'No bundled paired observations.':'No California face model. No interpolation.')+' '+data.length+' plotted local observations.';
  readout.textContent=scope.value==='selected'&&!cell?'Select a grid cell on the 2D map.':data.length?'Local API surface positions · depth basis unverified':'Add matching local observations and turn on Plot matched rows to inspect them.';
  const ox=w*.5+dx,oy=h*.52+dy;
  const pts=data.map(r=>[r.match.x,r.match.y,+r.raw.value*(r.unit==='m'?3.28084:1),r]);
  const range=k=>{const a=pts.map(p=>p[k]);return a.length?[Math.min(...a),Math.max(...a)]:[0,0]};
  const [x0,x1]=range(0),[y0,y1]=range(1),[z0,z1]=range(2);
  const xf=365221*Math.cos((y0+y1)*Math.PI/360),yf=364000;
  const span=Math.max(1,(x1-x0)*xf,(y1-y0)*yf,z1-z0),unit=Math.min(w,h)*.52*zoom/span;
  function project(x,y,z){
   const u=x*Math.cos(yaw)-y*Math.sin(yaw),v=x*Math.sin(yaw)+y*Math.cos(yaw);
   return [ox+u*unit,oy+(v*Math.sin(pitch)+z*Math.cos(pitch))*unit];
  }
  ctx.lineWidth=1;ctx.strokeStyle='#adbfc9';ctx.font='12px Segoe UI';ctx.fillStyle='#26485a';
  for(const [x,y,z,label] of [[1,0,0,'East'],[0,-1,0,'North'],[0,0,1,paired?'Interval (ft)':'Top (ft)']]){
   const [a,b]=project(x*span*.55,y*span*.55,z*span*.55);ctx.beginPath();ctx.moveTo(ox,oy);ctx.lineTo(a,b);ctx.stroke();ctx.fillText(label,a+3,b);
  }
  targets=pts.map(([x,y,z,r])=>{
   const [a,b]=project((x-(x0+x1)/2)*xf,((y0+y1)/2-y)*yf,(z-(z0+z1)/2)*+scale.value);
   ctx.fillStyle='#177080';ctx.beginPath();ctx.arc(a,b,4*NMPointSize.getScale(),0,Math.PI*2);ctx.fill();return [a,b,r];
  });
 }
 canvas.onpointerdown=ev=>{canvas.setPointerCapture(ev.pointerId);drag={x:ev.clientX,y:ev.clientY}};
 canvas.onpointermove=ev=>{
  if(drag){const x=ev.clientX-drag.x,y=ev.clientY-drag.y;if(ev.shiftKey){dx+=x;dy+=y}else{yaw+=x*.01;pitch+=y*.01}drag={x:ev.clientX,y:ev.clientY};paint()}
  else{const hit=targets.find(([a,b])=>Math.hypot(a-ev.offsetX,b-ev.offsetY)<9);if(hit)readout.textContent=label(hit[2])+' · '+hit[2].raw.value+' '+hit[2].unit}
 };
 canvas.onpointerup=canvas.onpointercancel=()=>{drag=null};
 canvas.onclick=ev=>{const hit=targets.find(([a,b])=>Math.hypot(a-ev.offsetX,b-ev.offsetY)<9);if(hit){root.open=true;detail(hit[2]);info.scrollIntoView({block:'nearest'})}};
 canvas.onwheel=ev=>{ev.preventDefault();zoom=Math.max(.1,Math.min(30,zoom*Math.exp(-ev.deltaY*.001)));paint()};
 canvas.onkeydown=ev=>{if(ev.key==='Home')home()};
 new ResizeObserver(paint).observe(view);
 function summary(){
  const which=[top,base,pair].filter(n=>n.checked),three=mode.value!=='map';
  const states=which.map(n=>n.parentElement.textContent.trim());
  if(pressure.checked)states.push('Mud weight / pressure');
  if($('oseOn').checked)states.push('OSE water diversions');
  const status=states.length?'CHECK · No bundled observations for '+states.join(', ')+'.':'Evidence overlays off.';
  $('nmActiveEvidence').textContent=(active.length?fmt(active.length)+' reference points plotted. ':'')+(states.length||!active.length?status:'');
  for(const n of [qty,county,direction,pq,lo,hi,mudLocate])n.disabled=!pressure.checked;
  mudStatus.textContent=pressure.checked?(lo.value&&hi.value&&+lo.value>+hi.value?'Minimum exceeds maximum. ':'')+'CHECK · '+qty.selectedOptions[0].text+' has no source stations.':'Layer off. Missing TVD means pressure is unknown.';
  geoStatus.textContent=which.length?noGeo:'Select a formation and turn on a layer.';
  legend.textContent=which.length?'CHECK · No supported depth or interval values.':'No formation layer active.';
  for(const n of [scale.parentElement,scope.parentElement,hint,reset])n.hidden=!three;
  jump.parentElement.hidden=jumpNote.hidden=mode.value!=='top3d';
  if(three===view.hidden){view.hidden=!three;$('map').hidden=three;window.dispatchEvent(new Event('nm-main-view'));if(!three)requestAnimationFrame(()=>map.invalidateSize())}
  if(three)requestAnimationFrame(paint);
 }
 [mode,fq,top,base,pair,find,scale,scope,jump,pressure,qty,county,direction,pq,lo,hi,api].forEach(persist);
 options();persist(formCode);
 body.addEventListener('input',ev=>{if(ev.target===fq)options();if(ev.target.closest('#caGeoEvidence'))findStatus.replaceChildren();summary();remember()});
 body.addEventListener('change',ev=>{if(ev.target===mode){if(mode.value!=='map')geo.open=true;home()}summary();remember()});
 $('mw-add').addEventListener('click',()=>{if(!view.hidden)back()},true);
 window.addEventListener('nm-point-size-change',()=>{overlay.eachLayer(m=>m.setRadius(4*NMPointSize.getScale()));paint()});
 function sync(){findStatus.replaceChildren();onlineSync();if(root.open||plot.checked||active.length||rows.length)load(true);else{selection();summary()}}
 window.CAEngineering={sync,selection,back,mode:()=>mode.value,plotCount:()=>active.length};
 sync();
})();
