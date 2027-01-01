// Sidebar engineering controls. User observations stay separate from the published inventory.
(()=>{
 "use strict";

 const body=$('nmEvidenceCards');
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
  pref.engineering=Object.fromEntries(fieldIds.map(id=>[id,settings[id]]));save();
 }
 const showable=r=>!!r&&!r.local&&canSelect(r);
 const geo=details('caGeoEvidence','Reporting pool and API lookup'),pres=details('caPressure','Mud weight and pressure');
 const coverage=details('caCellEvidence','Grid summary and coverage'),online=details('caOnline','Online WellSTAR · offline cache');
 const formCode=inp(geo,'caGeoCode','Reporting pool','select'),fq=inp(geo,'caGeoFilter','Filter reporting pools');
 const find=inp(geo,'caGeoApi','API to check');find.placeholder='API with or without hyphens';
 const findStatus=note(geo);
 function locate(){
  findStatus.replaceChildren();const r=apiMap.get(api8(find.value));
  if(!isOn('well')){findStatus.textContent='Turn on Wells to locate a reporting point.';return}
  if(!r||!showable(r)){findStatus.textContent='No visible API match.';return}
  const match=r.points?.some(a=>a[4]===formCode.value);
  findStatus.textContent=match?'CHECK · Pool reported at this API. Only a surface location is available.':'CHECK · No matching pool record for this API.';
  if(match)button(findStatus,'caGeoLocateWell','Locate WellSTAR surface',()=>{if(showable(r))select(r)});
 }
 button(geo,'caGeoLocate','Check API against pool',locate);
 find.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();locate()}};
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

 function summary(){
  const states=[];
  if(pressure.checked)states.push('Mud weight / pressure');
  const status=states.length?'CHECK · No bundled observations for '+states.join(', ')+'.':'Evidence overlays off.';
  $('nmActiveEvidence').textContent=status;
  for(const n of [qty,county,direction,pq,lo,hi,mudLocate])n.disabled=!pressure.checked;
  mudStatus.textContent=pressure.checked?(lo.value&&hi.value&&+lo.value>+hi.value?'Minimum exceeds maximum. ':'')+'CHECK · '+qty.selectedOptions[0].text+' has no source stations.':'Layer off. Missing TVD means pressure is unknown.';
 }
 [fq,find,pressure,qty,county,direction,pq,lo,hi,api].forEach(persist);
 options();persist(formCode);
 body.addEventListener('input',ev=>{if(ev.target===fq)options();if(ev.target.closest('#caGeoEvidence'))findStatus.replaceChildren();summary();remember()});
 body.addEventListener('change',()=>{summary();remember()});
 function sync(){findStatus.replaceChildren();onlineSync();selection();summary()}
 window.CAEngineering={sync,selection};
 remember();sync();
})();
