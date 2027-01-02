"use strict";
// California provider for the public two-dimensional map.
const M=CA_META, FMT=new Intl.NumberFormat('en-US',{maximumFractionDigits:3}),fmt=v=>v==null||v===''?'—':typeof v==='number'?FMT.format(v):String(v);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const option=(v,label)=>'<option value="'+esc(v)+'">'+esc(label)+'</option>';
const setOptions=(id,opts)=>{$(id).innerHTML=opts.map(([v,n])=>option(v,n)).join('')};
const CHECK='No qualifying production was credited from the bulk data. This finding is not verified against the register. Check the current Serial Register Page (SRP) and production records.';
const key='california-map-v1',readPref=()=>{try{return JSON.parse(localStorage.getItem(key))||{}}catch(e){return {}}};
let pref=readPref(),picked=new Set(pref.picked||[]),hidden=new Set(pref.hidden||[]),manual=pref.manual||[],selected=null,loading=0,ready=false,version=0;
const names={well:'Wells',permits:'Permits / notices',facilities:'Facilities',field:'Oil & gas fields',Lease:'BLM leases',CA:'Communitization agreements',Unit:'Units',PA:'Participating areas',county:'County boundaries',production:'Production grid',labels:'PLSS labels',surface:'Surface ownership',section:'Sections',township:'Townships',claims:'Mining claims',row:'Rights of way',geothermal:'Geothermal leases',materials:'Mineral materials',nonenergy:'Non-energy leasables',acquisitions:'Acquisitions',lua:'Land use permits / leases',plans:'Locatable plans',notices:'Locatable notices',idle:'Idle wells – ranked',idleExcluded:'Excluded from idle – injection / disposal',startup:'Startup-rate ranking',standing:'Operator activity',mine:'My wells',reported:'Reported areas'};
const fed=['Lease','CA','Unit','PA'],extra=['row','materials','nonenergy','acquisitions','lua','claims','geothermal','plans','notices'];
const colors={well:'#10574f',facilities:'#984784',permits:'#0c8299',field:'#af6f12',county:'#50636d',Lease:'#a43133',CA:'#126241',Unit:'#804fa1',PA:'#387bab',production:'#2171b5',surface:'#7c6a38',section:'#335b79',township:'#335b79',...Object.fromEntries(extra.map((k,i)=>[k,['#935438','#6656a5','#586b26','#ac5f87','#36557f','#9c7328','#c04539','#24876d','#416086'][i]]))};
const wc={Active:'#178055',Idle:'#e28312',Canceled:'#9e5267',New:'#078bcc',Plugged:'#626979',PluggedOnly:'#48576c',NotCalGEMJurisdiction:'#87529a',Unknown:'#8e837e',Local:'#cf2b5e'};
Object.assign(names,{section:'Section grid',township:'Township grid',agreements:'Agreements',stateAgreements:'State agreements (CSLC)',production:'Production (gridded cells)',well:'WellSTAR wells',facilities:'WellSTAR facilities'});
Object.assign(colors,{stateAgreements:'#8d3970',Lease:'#7a3b06',CA:'#d95f02',Unit:'#2166ac',PA:'#0b6e6e',row:'#d48806',materials:'#a0512d',nonenergy:'#e7298a',acquisitions:'#1b9e77',lua:'#7570b3',claims:'#e6ab02',geothermal:'#d95f02',plans:'#66a61e',county:'#444'});
Object.assign(wc,{Active:'#1a9850',New:'#2b7bbb',Canceled:'#c9c9c9',Plugged:'#8c8c8c',PluggedOnly:'#542788'});
window.caWellColor=v=>wc[v==='Cancelled'?'Canceled':v];
const agencyCats=[['BLM','BLM','#e9c535'],['State','State','#4f8fd0'],['Private','Private','#a89f8e'],['USFS','USFS (Forest Service)','#4c9a46'],['NPS','NPS (Park Service)','#8a63bd'],['DoD','DoD (Defense)','#d0577f'],['USBR','USBR (Reclamation)','#e0862a'],['Other federal','Other federal','#2b8c8c'],['BIA','Tribal / BIA','#a071aa'],['Local','Local','#689e5c'],['Undetermined','Undetermined','#7e8b91']];
const ownership=Object.fromEntries(agencyCats.map(([k,n,c])=>[k,c]));
const ownerKey=r=>['BLM','USFS','NPS','USBR','BIA'].includes(r.agency)?r.agency:['USAF','NAVY','ARMY','USMC','DOD','USACE'].includes(r.agency)?'DoD':r.category==='Private / unknown'?'Private':r.category==='Federal'?'Other federal':r.category;
const ownId=k=>'ownCat-'+k.replaceAll(' ','-'),ownerOn=k=>!!$(ownId(k))?.checked;
$('mcp-own-legend').innerHTML=agencyCats.map(([k,n,c])=>'<label class="row"><input type="checkbox" checked data-cat="'+k+'" id="'+ownId(k)+'"><i class="sw" style="background:'+c+'"></i>'+n+'</label>').join('')+'<div class="prov">Uncolored = no visible SMA polygon. Private includes unknown in the source. Surface management does not establish mineral ownership. <a href="sources.html" target="_blank">BLM SMA coverage</a></div>';
const ownBase=L.layerGroup();nmLayersControl.addBaseLayer(ownBase,'Surface ownership (BLM SMA, plain background)');
const ids={well:'lyWells',facilities:'lyFacilities',Lease:'lyLeases',CA:'lyAgree',Unit:'lyAgree',PA:'lyPA',stateAgreements:'lyStateAgree',row:'lyROW',materials:'lyMinMat',nonenergy:'lyNonEnergy',acquisitions:'lyAcq',lua:'lyLPE',claims:'lyMining',geothermal:'lyGeothermal',plans:'lyLocatable',notices:'lyNotices',county:'lyCounty',field:'lyFields',permits:'lyPermits',production:'lyProduction',labels:'lyPlssLabels',surface:null};
// Separate map slots share controls and list views. Only fed enters the
// holding screen, caseMap, reverse well links and No producing categories.
const inventorySlots=['leaseInventory','agreementInventory','paInventory'];
const mlrsLayer={Lease:'leases',CA:'agreements',Unit:'agreements',PA:'participating',
 leaseInventory:'leases',agreementInventory:'agreements',paInventory:'participating',
 row:'rights-of-way',materials:'mineral-materials',nonenergy:'non-energy-leasables',geothermal:'geothermal',lua:'lua-lpe'};
Object.assign(ids,{leaseInventory:ids.Lease,agreementInventory:ids.CA,paInventory:ids.PA});
Object.assign(names,{leaseInventory:'BLM lease inventory',agreementInventory:'Agreement inventory',paInventory:'Participating area inventory'});
Object.assign(colors,{leaseInventory:'#b78555',agreementInventory:'#616281',paInventory:'#448f91'});
const grid=()=>$('section').checked?'section':'township',blmKeys=[...fed,...extra,...inventorySlots];
const isOn=k=>k==='surface'?agencyCats.some(([a])=>ownerOn(a)):k==='reported'?$('lyProduction').checked:k==='section'||k==='township'?grid()===k&&$('lyProduction').checked:k==='agreements'?isOn('CA')||isOn('Unit'):!!$(ids[k])?.checked&&(!blmKeys.includes(k)||nmBlm.on());
const sw=NMSublayers;
const nmWellSwitchSync=sw.panel($('nmWellSublayers'),['status','type','direction'],{context:'map2d',enabled:()=>isOn('well')||$('lyStartupRank').checked});
const blmAt=document.createElement('div'),blmRows=[...new Set(blmKeys.map(k=>$(ids[k]).closest('label')))];
blmRows[0].before(blmAt);
const nmBlm=sw.group(blmAt,'BLM cases',blmRows,()=>update());
const syncPanels=[nmWellSwitchSync];
for(const k of ['Lease','CA','PA','row','materials','nonenergy','geothermal','lua']){
 const keys=k==='CA'?['agreements','agkind']:[mlrsLayer[k]];
 const h=document.createElement('div');$(ids[k]).closest('label').after(h);
 syncPanels.push(sw.panel(h,keys,{context:'map2d',enabled:()=>isOn(k)}));
}
sw.watch(()=>update());
function allowedCase(r){
 const layer=mlrsLayer[r.layer];
 if(!layer)return true;
 if(!sw.choice(layer,r.disposition||r.disp))return false;
 if(layer!=='agreements')return true;
 const kind=r.kind==='CA'?'Communitization agreements':r.kind==='Unit'?'Unit agreements':'Other agreements';
 return sw.choice('agkind',kind);
}
const wellStatus=r=>r.status==='Canceled'?'Cancelled':r.status||'Local',wellDir=r=>/horizontal/i.test(r.type)?'H':r.directional==='Y'?'D':r.directional||'— not recorded —';
const allowWell=r=>sw.allows(wellStatus(r),r.type,wellDir(r));
// Count the complete verified inventory, before filters or viewport clipping.
function recountWellSTAR(){
 const counts={status:{},type:{},direction:{}};
 let n=0;
 for(const r of db.well){
  if(r.local)continue;
  ++n;
  const s=wellStatus(r),t=r.type,d=wellDir(r);
  counts.status[s]=(counts.status[s]||0)+1;
  counts.type[t]=(counts.type[t]||0)+1;
  counts.direction[d]=(counts.direction[d]||0)+1;
 }
 if(n!==M.rows)throw Error('Incomplete WellSTAR inventory');
 sw.setWellInventory(counts);
 syncManual();
}
function syncManual(){
 const counts={};for(const r of manual)counts[wellStatus(r)]=(counts[wellStatus(r)]||0)+1;
 if(!manual.length&&!sw.inventory.type.Local)return;
 const added=[];
 for(const [key,v,n] of [['type','Local',manual.length],['direction','— not recorded —',manual.length],['status','Local',counts.Local||0]]){
  if(!n){delete sw.inventory[key][v];continue}
  if(!Object.hasOwn(sw.inventory[key],v))added.push([key,v]);sw.inventory[key][v]=n;
 }
 for(const name of Object.keys(M.status))sw.inventory.status[name==='Canceled'?'Cancelled':name]=M.status[name]+(counts[name==='Canceled'?'Cancelled':name]||0);
 sw.syncNew(added);
}
window.caManualChanged=syncManual;
let isolated=pref.isolated||null,eligible=[],filteredSet=new Set(),wellPage=0;
const db={},pending={},payloads={},apiMap=new Map(),caseMap=new Map(),permitsByAPI=new Map(),credited=new Map(),layers=()=>Object.keys(ids).filter(k=>isOn(k)&&!['labels','production'].includes(k)).concat(isOn('production')?[grid()]:[]);
let filtered=[],searched=[],areas={},jurisdiction={},towns={},polyHits=[],pointHits=[],hover=null,nmAngleClick=null,nmCoordinateClick=null;
function caUnzip(b64){
 let bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(b64):Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
}
function CAdata(k,b64){payloads[k]=caUnzip(b64).json()}

// The section index stores the original survey order and bounds. Only sections
// actually drawn, selected or exported need arrays of coordinate pairs. All
// coordinates are exact signed microdegrees, with deltas reset per ring.
function CAsectionIndex(b64){
 payloads.section=caUnzip(b64).arrayBuffer().then(buffer=>{
  const bytes=new DataView(buffer).getUint32(0,true);
  const records=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,bytes)));
  const words=new Int32Array(buffer,4+bytes);
  class Section{
   #offset;
   #rings;
   constructor(record,i){
    this.id=record[0];this.name=record[1];this.layer='section';this.#offset=i;
    this.box=[words[i+1]/1e6,words[i+2]/1e6,words[i+3]/1e6,words[i+4]/1e6];
    if(record[2])this.surveyNote='CHECK · more than one survey feature has this label';
   }
   get g(){
    if(this.#rings)return this.#rings;
    const start=this.#offset,end=start+words[start],rings=[];
    for(let i=start+5;i<end;){
     const n=words[i++],ring=[];
     if(n<=0||i+2*n>end)throw Error('Invalid section boundary');
     let x=0,y=0;
     for(let j=0;j<n;j++)ring.push([(x+=words[i++])/1e6,(y+=words[i++])/1e6]);
     rings.push(ring);
    }
    return this.#rings=rings;
   }
  }
  let i=0;
  for(let n=0;n<records.length;n++){
   if(!(words[i]>5))throw Error('Invalid section index');
   records[n]=new Section(records[n],i);i+=words[i];
  }
  if(i!==words.length)throw Error('Incomplete section index');
  return records;
 });
}
function status(msg){$('loading').textContent=msg}
const once={};
async function script(path){if(!once[path])once[path]=loadScript(path);return once[path]}
async function data(k,file=k){
 await script('data/'+file+'.js');
 let x=await payloads[k];delete payloads[k];return x;
}
function bounds(r){
 if(!r.g)return;
 let x0=180,y0=90,x1=-180,y1=-90;
 for(const ring of r.g)for(const a of ring){if(a[0]<x0)x0=a[0];if(a[0]>x1)x1=a[0];if(a[1]<y0)y0=a[1];if(a[1]>y1)y1=a[1]}
 r.box=[x0,y0,x1,y1];
}
// Read status through the active receipt, including on points loaded before a
// background check finished. Keep it out of agency fields, searches and CSVs.
const pointSource={well:'calgem-wells',permits:'calgem-permits',field:'calgem-fields',
 county:'geo-counties',surface:'geo-sma',Lease:'mlrs-leases',leaseInventory:'mlrs-leases',
 CA:'mlrs-agreements',Unit:'mlrs-agreements',agreementInventory:'mlrs-agreements',
 PA:'mlrs-participating_areas',paInventory:'mlrs-participating_areas'};
const facilitySource={Tank:'calgem-tanks','Pit/Sump':'calgem-pits',Setting:'calgem-settings'};
function sourceId(r){
 if(r.local)return null;
 if(r.layer==='facilities')return facilitySource[r.Kind];
 if(r.layer==='section'||r.layer==='township')
  return (r.source?.startsWith('CalGEM PLSS')?'calgem-reporting-':'geo-')+r.layer;
 return pointSource[r.layer]||(extra.includes(r.layer)?'mlrs-'+r.layer:null);
}
const sourceDescriptor={get(){
 const id=sourceId(this);
 const row=window.CAFreshness?.source(id);
 if(row)return row;
 // Compiled registers and summaries have no one-to-one source key.
 const fallback={id,status:'FLAGGED',flagged:true,reason:'Source status unavailable.'};
 if(this.layer==='stateAgreements'){
  const inputs=Array.isArray(window.CAFreshSources)?window.CAFreshSources.filter(s=>s.layers.includes('State agreements')):[];
  const vintages=new Set(inputs.map(s=>s.vintage));
  if(vintages.size===1)fallback.vintage=inputs[0].vintage;
  fallback.reason='Compiled register with no single change signal. See individual CSLC documents and layers in Data freshness.';
 }
 if(this.layer==='reported'){
  fallback.reason='Calculated total across multiple WellSTAR files. See each annual source in Data freshness.';
  fallback.vintage='No separate verification date for this total.';
 }
 return fallback;
}};
function bindSource(r){Object.defineProperty(r,'sourceUpdate',sourceDescriptor)}
function put(k,arr){
 const copies=new Map();
 if(k==='township')for(const r of arr)copies.set(r.name,(copies.get(r.name)||0)+1);
 for(const r of arr){r.layer=k;bounds(r);
  bindSource(r);
  if(fed.includes(k)){caseMap.set(r.id,r);for(let api of r.apis){if(!credited.has(api))credited.set(api,[]);credited.get(api).push(r.id)}}
  if(k==='permits'){const a=r.API8;if(!permitsByAPI.has(a))permitsByAPI.set(a,[]);permitsByAPI.get(a).push(r)}
  if(k==='township')towns[r.name]=r;
  if(copies.get(r.name)>1)r.surveyNote='CHECK · more than one survey feature has this label';
  attachArea(r);
 }
 if(k==='township')CAGrid.extend(k,arr);
 db[k]=arr;
}
function attachArea(r){
 const a=areas[areaKey(r)];
 if(a&&!r.surveyNote){r.oil=a[0];r.oil3=a[1];r.wells=a[2];r.oil3wells=a[3]}
}
function areaKey(r){if(r.layer==='reported')return r.id;return (r.layer==='township'?'town':r.layer)+':'+r.name}
// Allocate each well with a stable property layout. Check the column order once so a
// different source schema or a short row still uses its own keys, in source order.
function wellFields(a){
 return {
  id:a[0], name:a[1], x:a[2], y:a[3], county:a[4],
  status:a[5], type:a[6], operator:a[7], field:a[8], area:a[9],
  spud:a[10], permit:a[11], directional:a[12], town:a[13], section:a[14],
  lease:a[15], number:a[16], code:a[17], district:a[18], confidential:a[19],
  oid:a[20], source:a[21], hpz:a[22], place:a[23], surface:a[24],
  points:a[25], oil:a[26], gas:a[27], water:a[28], injFluid:a[29],
  injGas:a[30], oil3:a[31], startup:a[32], zeroMonths:a[33], prodMonths:a[34],
  injMonths:a[35], firstProd:a[36], lastProd:a[37], lastInj:a[38], lastReport:a[39],
  estimatedMonths:a[40], lastReportedProd:a[41], lastReportedInj:a[42], startupEnd:a[43]
 };
}
const fixedColumns=Object.keys(wellFields([]));
const fixedSchema=M.columns.length===fixedColumns.length&&fixedColumns.every((name,i)=>name===M.columns[i]);
function decodeWell(a){
 if(fixedSchema&&a.length===fixedColumns.length)return wellFields(a);
 const r={};
 for(let j=0;j<a.length;j++)r[M.columns[j]]=a[j];
 return r;
}
// Source status, the original zero streak and the black-ring legend are independent.
const idleStatus=r=>r.status==='Active'||r.status==='Idle';
function meetsIdleGate(r){return r.zeroMonths>3&&idleStatus(r)}
// The exception index is scoped to the reviewed historical injectors at this cutoff.
function idleRole(r){return !r.local && CAIdleRoles[r.id]}
function excludedFromIdle(r){return !r.local&&!r.idleClass&&meetsIdleGate(r)&&(injector(r)||!!idleRole(r))}
const injectionTypes=new Set(['Water Disposal','Gas Disposal','Injection','Air Injection','Pressure Maintenance','Steamflood','Waterflood']);
const idleCutoff=202608;
const monthNumber=ym=>Math.floor(ym/100)*12+ym%100;
const idleMonths=r=>r.idleMonths??r.zeroMonths;
function injectionScreen(r){
 if(r.local||!idleStatus(r)||!injectionTypes.has(r.type))return null;
 const extra=CAInjectionActivity[r.id], last=extra?.last??r.lastInj;
 // Use the common screening month. Later positive rows veto inactivity.
 const months=last?Math.max(0,monthNumber(idleCutoff)-monthNumber(last)):extra?.minimum;
 const mixed=!!extra?.mixed||!!(r.lastProd&&monthNumber(r.lastProd)>monthNumber(idleCutoff)-4);
 const estimated=extra?.last?extra.estimated:last&&last!==r.lastReportedInj;
 const evidence=last?(estimated?'Estimated':'Reported')+(extra?.daysOnly?' · days only':' · volume'):'Reported zeros only';
 return {last,months,mixed,evidence};
}
function setIdle(r){
 r.idle=meetsIdleGate(r)&&!excludedFromIdle(r);
 const inj=injectionScreen(r);
 if(!inj||inj.mixed||!(inj.months>=24))return;
 r.idle=true;
 r.idleClass='CRITICAL';
 r.idleMonths=inj.months;
 r.idleMonthsMinimum=!inj.last;
 r.lastInjectionDate=inj.last?new Date(Date.UTC(Math.floor(inj.last/100),inj.last%100,0)).toISOString().slice(0,10):null;
 r.injectionEvidence=inj.evidence;
}
function inIdleBand(r,band){
 const months=idleMonths(r);
 if(band==='critical')return r.idleClass==='CRITICAL';
 if(band==='4-6')return months<=6;
 if(band==='7-12')return months>=7&&months<=12;
 if(band==='13-36')return months>=13&&months<=36;
 if(band==='>36')return months>36;
 return true;
}
async function obtain(k){
 if(db[k])return;
 if(fed.includes(k))k='federal';
 if(pending[k])return pending[k];
 pending[k]=(async()=>{
  if(k==='well'){
   const rows=[],request=version;
   // Fetch classification in parallel with the first part. Decode at most one
   // part ahead while indexing the previous one, always in original API order.
   let [batch]=await Promise.all([data('well0'),obtain('jurisdiction')]);
   for(let part=0;part<M.parts;part++){
    if(request===version&&isOn('well'))status('Indexing wells · '+fmt(rows.length)+' / '+fmt(M.rows));
    const next=part+1<M.parts?data('well'+(part+1)):null;
    for(let i=0;i<batch.length;i++){
     const r=decodeWell(batch[i]),j=jurisdiction[r.id];
     r.layer='well';r.surface=j?.[0]||r.surface;r.jurisdiction=j?.[1]||'Unresolved';
     setIdle(r);
     if(idleRole(r))r.injectionRoleAug2026=idleRole(r);
     r.producerIdle=r.idle&&['Oil & Gas','Gas','Dry Gas','Liquefied Gas'].includes(r.type);
     r.geometrySource='WellSTAR surface only · CHECK · no surveyed, actual or proposed endpoint supplied';
     bindSource(r);
     rows.push(r);apiMap.set(r.id,r);
    }
    batch=null;
    if(next)batch=await next;
   }
   if(apiMap.size!==M.rows)throw Error('API index mismatch');
   window.NMManualWells?.refreshStatus();for(const r of manual){rows.push(r);apiMap.set(r.id,r)}
   db.well=rows;
   recountWellSTAR();
  }else if(k==='federal'){
   const all=await data(k);
   await CARegister.federal(all);
   for(const f of fed)put(f,all.filter(r=>r.kind===f));
  }else if(mlrsLayer[k]){
   await script('ca-mlrs.js');
   put(k,await CAMLRS.load(k,mlrsLayer[k]));
  }else if(k==='stateAgreements'){
   put(k,await CARegister.state());
  }else if(k==='section'){
   const [rows]=await Promise.all([data(k,'section-index'),obtain('areas')]);
   for(const r of rows)attachArea(r);
   CAGrid.extend(k,rows);
   db[k]=rows;
  }else if(k==='areas'){areas=await data(k);db.areas=areas;db.reported=Object.entries(areas).map(([id,a])=>({layer:'reported',id,name:id.split(':')[1],wells:a[2],oil:a[0],oil3:a[1],oil3wells:a[3],mappingNote:CASurvey.unresolved[id]}))}
  else if(k==='jurisdiction'){jurisdiction=await data(k);db.jurisdiction=jurisdiction}
  else {
   const rows=await data(k);
   // Survey, field and county rows use the area totals in put(), even when their reads finish first.
   if(k==='township'||k==='county'||k==='field')await obtain('areas');
   put(k,rows);
  }
 })();return pending[k];
}
function choice(id,src,defaultName){
 setOptions(id,[['',defaultName],...Object.keys(src).sort().map(k=>[k,k+' ('+fmt(src[k])+')'])])
}
choice('fCounty',M.county,'All reporting areas');choice('fStatus',M.status,'Any status');choice('fType',M.type,'Any well type');choice('formation',M.pools,'All formations');
const skipScope='form,#nmIntegratedPanel,#ca-decline,#mw-editor,#nmCasePick,#nocap-panel,#startupRankPanel,#areaPanel,#dca-box,#ca-auto-fit,#autofit-county,#autofit-box,#activeLayerList,#nmPickedList,#results,#detail,#nmEvidenceCards';
const savedInputs=()=>Array.from(document.querySelectorAll('#side input[id],#side select[id]')).filter(el=>!el.closest(skipScope)&&el.id!=='ptSizeRange');
function restoreInputs(){for(const el of savedInputs()){let v=pref.values?.[el.id];if(v==null)continue;if(['radio','checkbox'].includes(el.type))el.checked=v;else if(el.tagName!=='SELECT'||[...el.options].some(o=>o.value===v))el.value=v}}
function save(){
 if(!ready)return;
 pref.values=Object.fromEntries(savedInputs().map(el=>[el.id,['radio','checkbox'].includes(el.type)?el.checked:el.value]));
 Object.assign(pref,{isolated,pickedOpen:!$('nmPickedList').hidden,picked:[...picked],hidden:[...hidden],camera:[map.getCenter().lat,map.getCenter().lng,map.getZoom()],base:map.hasLayer(ownBase)?'ownership':map.hasLayer(baseSat)?'sat':map.hasLayer(baseStreet)?'street':'none',open:[...document.querySelectorAll('#side details[id][open]')].map(d=>d.id)});
 try{localStorage.setItem(key,JSON.stringify(pref))}catch(e){status('Browser storage full. Export your list before leaving.')}
}
function secs(){setOptions('fSec',[['','Any section'],...Array.from({length:36},(_,i)=>[String(i+1).padStart(2,'0'),String(i+1)])]);$('fSec').disabled=!$('fTwp').value}
function counts(){
 $('fTwp').disabled=!isOn('production')&&!isOn('well');$('fSec').disabled=$('fTwp').disabled||!$('fTwp').value;
 const county=$('fCounty').value;
 $('areaCounty').disabled=!county||!areas['county:'+county];
 $('areaCounty').textContent=county?'Analyze '+county:'Select a county above to analyze it';
 $('nmHiddenWellsRestore').hidden=!hidden.size;$('nmHiddenWellsRestore').textContent='Hidden wells ('+fmt(hidden.size)+') - restore all';
 $('nmWellIsolation').hidden=!isolated&&!$('nmMatchWells').checked&&!$('nmPickedOnly').checked;
 $('nmIsolateCount').textContent='Showing only - '+fmt(filtered.length)+' wells';
 $('showIdleExcluded').disabled=!isOn('well');
 $('showIdleExcluded').textContent=idleExclusionLabel();
 $('idleCount').textContent=$('fIdle').checked?fmt(filtered.length)+' visible idle wells':'';
 $('spudCount').textContent=$('fSpud').value?fmt(filtered.length)+' visible wells in window':'';
 $('bhNote').hidden=!$('lyBottomHole').checked;
 $('wellDateSource').hidden=$('fWellDate').value!=='apd';
 $('wellDateSource').textContent='CHECK · WellSTAR latest approved notice is a proxy. A notice is not necessarily a drilling permit.';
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
  const digits=q.replace(/[\s.\-]/g,'');
  if(/^04\d{10}$/.test(digits))return false;
  const a=api8(q);if(a&&apiMap.has(a))return r.id===a;
  return [r.manual?.api,r.manual?.apd,r.manual?.pool,r.id,r.name,r.lease,r.operator,r.field,r.code,r.town,r.type,r.status,r.jurisdiction,r.county].some(v=>v&&String(v).toLowerCase().includes(q))||r.points?.some(p=>p.some(v=>String(v).toLowerCase().includes(q)))||(isOn('permits')&&permitsByAPI.get(r.id)?.some(p=>p.id.includes(q)));
 }
 return Object.keys(r).some(k=>!['g','box','layer','url','links','via','overlaps','fallback','apis','reviewApis','parent'].includes(k)&&String(r[k]??'').toLowerCase().includes(q));
}
function filters(){
 const juris=$('juris').value,q=$('q').value.trim().toLowerCase(),only=$('nmPickedOnly').checked,match=$('nmMatchWells').checked;
 const [county,st,type,formation,band,spud,start,end,town,sec]=['fCounty','fStatus','fType','formation','fIdleBand','fSpud','fWellFrom','fWellTo','fTwp','fSec'].map(id=>$(id).value);
 const producerOnly=$('fProducerOnly').checked;
 const dateField=$('fWellDate').value==='apd'?'permit':'spud',idle=$('fIdle').checked,cut=spud?new Date(Date.parse(M.asOf+'T00:00:00Z')-Number(spud)*86400000).toISOString().slice(0,10):'';
 $('fIdleBand').disabled=!idle;$('clearWellDates').disabled=!start&&!end;
 $('wellDateCount').textContent=(start||end)?'Inclusive dates. Undated records are excluded.':'All dates. Set either or both bounds, inclusive.';
 filtered=[];searched=[];eligible=[];syncManual();let undated=0;
 if($('fStatus').dataset.for!==county){
  const stats=county&&db.well?{}:M.status;
  if(stats!==M.status)for(const r of db.well)if(r.county===county)stats[r.status]=(stats[r.status]||0)+1;
  choice('fStatus',Object.fromEntries(Object.keys(M.status).map(s=>[s,stats[s]||0])),'Any status');$('fStatus').value=st;$('fStatus').dataset.for=county;
 }

 if(isOn('well'))for(const r of db.well||[]){
  if(!allowWell(r)||juris&&juris!==r.jurisdiction||county&&r.county!==county||st&&r.status!==st||type&&r.type!==type||town&&town!==r.town||sec&&sec!==r.section||cut&&(!r.spud||r.spud<cut||r.spud>M.asOf)||formation&&!r.points?.some(p=>p[4]===formation))continue;
  if(producerOnly&&!r.producerIdle)continue;
  if(idle&&(!r.idle||!inIdleBand(r,band)))continue;
  if((start||end)&&!r[dateField])undated++;
  if((start||end)&&(!r[dateField]||start&&r[dateField]<start||end&&r[dateField]>end))continue;
  eligible.push(r);
  if(q&&q.replaceAll('-','').length>=3){if(contains(r,q))searched.push(r);else if(match)continue}
  if(hidden.has(r.id)||only&&!picked.has(r.id)||isolated&&isolated!==r.id)continue;
  filtered.push(r)
 }
 filteredSet=new Set(filtered);
 if(start||end)$('wellDateCount').textContent=start&&end&&start>end?'CHECK · From is later than To.':fmt(filtered.length)+' shown · '+fmt(undated)+' without this date. Both limits inclusive.';
 $('qClear').hidden=!q;$('q').disabled=$('nmMatchWells').disabled=!isOn('well');
 $('status').textContent=!isOn('well')?'':q?fmt(searched.length)+' matching wells · '+fmt(filtered.length)+' shown':fmt(filtered.length)+' wells shown';
 $('results').innerHTML=!isOn('well')||q.replaceAll('-','').length<3?'':searched.length?
 '<div class="nm-search-heading">WellSTAR surfaces · Check suffixes in Monthly records</div><button id="addMatches" class="nm-pick nm-pick-all">Add all matching ('+fmt(searched.length)+')</button><button id="removeMatches" class="nm-pick nm-pick-all">Remove all matching</button>'+searched.slice(0,40).map(wellButton).join('')+(searched.length>40?'<button class="nm-pick" id="browseSearch">Browse all matches</button>':''):'<div class="muted">No matching wells.</div>';
 const rawAPI=q.replace(/[\s.\-]/g,'');
 if(isOn('well')&&/^04\d{10}$/.test(rawAPI))$('results').innerHTML='<button type="button" class="res" data-archive-api="'+rawAPI+'">Search monthly records for '+rawAPI+'</button><span class="muted">A reporting suffix cannot identify a surface by itself.</span>';
 renderPicked();counts();window.CAAnalytics?.sync();window.CAFederal?.refresh();window.CAEngineering?.sync();window.CAGeology?.sync();
}
function renderPicked(){
 $('nmPickedCount').textContent='My wells ('+fmt(picked.size)+')';
 for(const id of ['nmPickedOnly','nmPickedClear','nmPickedToggle','nmPickedExport'])$(id).disabled=!picked.size;
 const rows=myRows();$('nmPickedExport').disabled=!rows.length;
 const pages=Math.ceil(rows.length/100);wellPage=Math.min(wellPage,Math.max(0,pages-1));
 $('nmPickedList').innerHTML=(pages>1?'<button data-wpage="-1" '+(!wellPage?'disabled':'')+'>Previous</button> '+(wellPage+1)+' / '+pages+' <button data-wpage="1" '+(wellPage+1===pages?'disabled':'')+'>Next</button>':'')+rows.slice(wellPage*100,wellPage*100+100).map(r=>'<div class="nm-picked-row"><button class="res" data-well="'+esc(r.id)+'"><b>'+esc(r.id)+'</b> '+esc(r.name)+'<span class="muted">'+esc(r.operator)+'</span></button><button class="nm-picked-x nm-pick" aria-label="Remove '+esc(r.id)+'" data-well-pick="'+esc(r.id)+'">×</button></div>').join('')+(picked.size>rows.length?'<div class="muted">'+fmt(picked.size-rows.length)+' saved wells outside visible layers or filters.</div>':'');
}
function myRows(){return Array.from(picked,api=>apiMap.get(api)).filter(r=>filteredSet.has(r))}
function wellButton(r){return '<div class="nm-well-row"><label><input type="checkbox" data-well-toggle="'+esc(r.id)+'" aria-label="Show '+esc(r.id)+'" '+(!hidden.has(r.id)?'checked':'')+'></label><button class="res" data-well="'+esc(r.id)+'" data-api="'+esc(r.id)+'"><b>'+esc(r.id)+'</b> '+esc(r.name)+'<br>'+esc(r.operator)+'</button><button class="nm-pick '+(picked.has(r.id)?'is-picked':'')+'" data-well-pick="'+esc(r.id)+'">'+(picked.has(r.id)?'Remove':'Add')+'</button></div>'}
function visible(k){
 if(!isOn(k))return [];
 if(k==='well')return filtered;
 if(k==='surface')return (db.surface||[]).filter(r=>ownerOn(ownerKey(r)));
 if(k==='agreements')return [...visible('CA'),...visible('Unit'),...visible('agreementInventory')];
 if(mlrsLayer[k])return (db[k]||[]).filter(allowedCase);
 return db[k]||[];
}
function canSelect(r){
 if(!r||!isOn(r.layer))return false;
 if(r.layer==='well')return filteredSet.has(r);
 if(r.layer==='surface')return ownerOn(ownerKey(r));
 return allowedCase(r);
}
async function update(){
 let seq=++version;status('Loading visible layers…');syncPanels.forEach(f=>f());
 clearCard(false);stopHover();filtered=[];filteredSet.clear();searched=[];eligible=[];
 window.CAFederal?.invalidate();window.CAAnalytics?.sync();pointHits=[];polyHits=[];allRows=[];$('exportLayer').disabled=true;
 for(const id of ['layerRows','results','nmPickedList'])$(id).replaceChildren();
 $('q').disabled=!isOn('well'); $('nmPickedExport').disabled=true;
 const todo=layers().concat(isOn('labels')?[grid()]:[],[$('fCounty').value?'well':'township']);
 if(todo.some(k=>!db[k]))draw();
 await Promise.all(todo.map(obtain));
 if(seq!==version)return;
 filters();scaleGrid();draw();showList();save();status('');
}
function scaleGrid(){CAGrid.scale()}
// Index only immutable source rows and only for local draws. Full lists, filters
// and exports continue to use db. Manual wells can be edited in place and their
// paths can enter the view from an offscreen surface, so always test them.
const localLayers=new Set(['section','township','well','facilities','permits','claims','row','materials','geothermal','lua','leaseInventory']);
const spatialIndexes=new WeakMap();
function spatialIndex(rows,count){
 const cells=new Map(),unbounded=[];
 for(let i=0;i<count;i++){
  const r=rows[i],b=r.box;
  const x=Math.floor((b?b[0]:r.x)*4),y=Math.floor((b?b[1]:r.y)*4);
  const X=b?Math.floor(b[2]*4):x,Y=b?Math.floor(b[3]*4):y;
  if(!Number.isFinite(x+y+X+Y)||(X-x+1)*(Y-y+1)>128){unbounded.push(i);continue}
  for(let j=x;j<=X;j++)for(let l=y;l<=Y;l++){
   const key=j*1024+l;
   let cell=cells.get(key);
   if(!cell)cells.set(key,cell=[]);
   cell.push(i);
  }
 }
 const index={cells,unbounded};
 spatialIndexes.set(rows,index);
 return index;
}
function inView(k,box,labels=false){
 const rows=db[k]||[];
 if(!localLayers.has(k)||rows.length<1000||box.getEast()-box.getWest()>3)return labels?rows:visible(k);
 const count=k==='well'?M.rows:rows.length;
 const {cells,unbounded}=spatialIndexes.get(rows)||spatialIndex(rows,count);
 // A mask de-duplicates overlapping cells and retains original paint and hit order.
 const include=new Uint8Array(count);
 for(const i of unbounded)include[i]=1;
 const east=Math.floor(box.getEast()*4),north=Math.floor(box.getNorth()*4);
 for(let x=Math.floor(box.getWest()*4);x<=east;x++)for(let y=Math.floor(box.getSouth()*4);y<=north;y++){
  const cell=cells.get(x*1024+y);
  if(cell)for(const i of cell)include[i]=1;
 }
 const out=[];
 for(let i=0;i<rows.length;i++){
  if(i<count&&!include[i])continue;
  if(k==='well'?filteredSet.has(rows[i]):!mlrsLayer[k]||allowedCase(rows[i]))out.push(rows[i]);
 }
 return out;
}
// Large ownership features contain thousands of contours. Combine bounded
// paths in pairs instead of repeatedly growing one native path. Keep the
// original ring order and one even-odd fill, outline and hit path per feature.
function featurePath(rings,px,py){
 let path=new Path2D(),vertices=0,parts;
 for(const ring of rings){
  if(!ring.length)continue;
  if(vertices>=2048){
   (parts||=[]).push(path);
   path=new Path2D();vertices=0;
  }
  vertices+=ring.length;
  path.moveTo(px(ring[0][0]),py(ring[0][1]));
  for(let i=1;i<ring.length;i++)path.lineTo(px(ring[i][0]),py(ring[i][1]));
  path.closePath();
 }
 if(!parts)return path;
 parts.push(path);
 for(let stride=1;stride<parts.length;stride*=2){
  for(let i=0;i+stride<parts.length;i+=2*stride)parts[i].addPath(parts[i+stride]);
 }
 return parts[0];
}
const canvas=L.DomUtil.create('canvas','leaflet-zoom-hide',map.getPanes().overlayPane),ctx=canvas.getContext('2d');
function draw(){
 const {x:w,y:h}=map.getSize();if(!w||!h)return;
 const dpr=Math.min(2,devicePixelRatio||1);canvas.width=w*dpr;canvas.height=h*dpr;canvas.style.width=w+'px';canvas.style.height=h+'px';ctx.scale(dpr,dpr);
 L.DomUtil.setPosition(canvas,map.containerPointToLayerPoint([0,0]));
 const box=map.getBounds(),west=box.getWest(),east=box.getEast(),south=box.getSouth(),north=box.getNorth(),z=map.getZoom(),size=NMPointSize.getScale();
 const origin=map.containerPointToLayerPoint([0,0]).add(map.getPixelOrigin()),sc=map.options.crs.scale(z),px=x=>sc*(.5+x/360)-origin.x,py=y=>sc*(.5-Math.asinh(Math.tan(y*Math.PI/180))/(2*Math.PI))-origin.y;
 pointHits=[];polyHits=[];const keyitems=[];
 const cols=['surface',grid(),'county','field',...extra,...inventorySlots,...fed,'stateAgreements'];
 for(const k of cols){
  if(!isOn(k)||!db[k])continue;
  let isGrid=k===grid(),line=colors[k],labels=[],idx=0;
  for(const r of inView(k,box)){
   if((blmKeys.includes(k)||k==='stateAgreements')&&window.CAFederal?.allowed(r)===false)continue;
   if(!r.box||r.box[0]>east||r.box[1]>north||r.box[2]<west||r.box[3]<south)continue;
   const a=isGrid&&r.wells?CAGrid.stats(r):null,hasData=isGrid&&CAGrid.hasValue(a);
   if(isGrid&&!a&&z<(k==='section'?9:7)&&selected!==r)continue;
   const path=featurePath(k==='CA'||k==='Unit'?CARegister.rings(r):r.g,px,py);
   const chosen=selected===r,highlight=screenHighlight?.has(r);
   const c=k==='surface'?ownership[ownerKey(r)]:line;
   if(isGrid)CAGrid.paint(r,path,a,px);
   else{
    ctx.globalAlpha=chosen?.36:highlight?.34:k==='county'?0:k==='surface'?(map.hasLayer(ownBase)?.62:.42):k==='field'?.2:.16;
    ctx.fillStyle=chosen?'#ef5350':c;ctx.fill(path,'evenodd');
   }
   ctx.globalAlpha=1;ctx.lineWidth=chosen?3:highlight?2:isGrid?.55:k==='county'?2:k==='surface'?.6:1.3;
   ctx.strokeStyle=chosen?'#d4242a':highlight?'#ef5924':isGrid?(hasData?'#334c69af':'#617d986b'):k==='county'?'#444':c;
   ctx.stroke(path);
   polyHits.push([r,path]);idx++;
   if(k==='field'&&z>=10){
    let x=(px(r.box[0])+px(r.box[2]))/2,y=(py(r.box[1])+py(r.box[3]))/2;
    if(ctx.isPointInPath(path,x*dpr,y*dpr,'evenodd'))labels.push([k==='section'?r.name.split(' ').pop():r.name,x,y])
   }
  }
  if(idx&&k!=='surface')keyitems.push([line,names[k]]);
  ctx.font='11px Segoe UI';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#ffffffcf';ctx.fillStyle='#344652';
  for(const [s,x,y] of labels){ctx.strokeText(s,x,y);ctx.fillText(s,x,y)}
 }
 drawLabels(box,z,px,py);
 for(const k of ['facilities','permits','well']){
  if(!isOn(k))continue;
  const radius=(z<9?1.7:z<12?2.7:4.5)*size;
  const seen=new Set();
  for(const r of inView(k,box)){
   if(!r.local&&(r.x<west||r.x>east||r.y<south||r.y>north))continue;
   let x=px(r.x),y=py(r.y),c=wc[r.status]||colors[k],chosen=r===selected||k==='well'&&picked.has(r.id),rad=chosen?radius+2:radius;
   if(r.local)window.NMManualUI?.drawPath(r,ctx,px,py,rad,z,pointHits);
   pointHits.push([r,x,y,rad]);seen.add(c);
   ctx.fillStyle=c;if(z<9&&!chosen)ctx.fillRect(x-rad/2,y-rad/2,rad,rad);
   else{ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.fill();if(chosen||z>=13||injector(r)){ctx.lineWidth=chosen?2:injector(r)?1.5:.6;ctx.strokeStyle=chosen?'#f72142':injector(r)?'#111':'white';ctx.stroke()}}
  }
  if(k==='well'){for(const [s,c] of Object.entries(wc))if(seen.has(c))keyitems.push([c,s])}
  else if(seen.size)keyitems.push([colors[k],names[k]])
 }
 window.NMMapExtras?.renderLegend();
}
function injector(r){return r.layer==='well'&&/disposal|inject|flood|pressure maintenance|cyclic steam/i.test(r.type)}
function drawLabels(box,z,px,py){
 canvas.dataset.labels='0';if(!isOn('labels'))return;
 let count=0;
 for(const k of ['township','section']){
  if(k==='township'?z<(grid()==='section'?11:9):grid()!=='section'||z<12)continue;
  ctx.font=k==='township'?'600 13px system-ui':'600 11px system-ui';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#ffffffdf';ctx.fillStyle=k==='township'?'#7a1f1f':'#2b3440';
  for(const r of inView(k,box,true)){if(!r.box)continue;const [x,y,X,Y]=r.box,lng=(x+X)/2,lat=(y+Y)/2;
   if(lng<box.getWest()||lng>box.getEast()||lat<box.getSouth()||lat>box.getNorth())continue;
   const label=k==='township'?r.name:z>=14?r.name.slice(0,-2)+'Sec '+r.name.slice(-2):r.name.split(' ').pop();
   const l=px(lng),t=py(lat+(k==='township'&&z>=12?.012:0));ctx.strokeText(label,l,t);ctx.fillText(label,l,t);count++;
  }
 }
 canvas.dataset.labels=String(count);
}
function hits(pt){
 const d=Math.min(2,devicePixelRatio||1),ans=[];
 for(let i=pointHits.length-1;i>=0;i--){let [r,x,y,radius]=pointHits[i];if(Math.abs(pt.x-x)<radius+3&&Math.abs(pt.y-y)<radius+3&&isOn(r.layer))ans.push(r)}
 window.NMManualUI?.lineHits(pt,ans);
 for(let i=polyHits.length-1;i>=0;i--){let [r,path]=polyHits[i];if(isOn(r.layer)&&ctx.isPointInPath(path,pt.x*d,pt.y*d,'evenodd'))ans.push(r)}
 return [...new Set(ans)].filter(canSelect)
}
function gridAtPoint(ll){return hits(map.latLngToContainerPoint(ll)).find(r=>r.layer===grid())}
let openTip;
function stopHover(){clearTimeout(hover);if(openTip){openTip.remove();openTip=null}}
map.on('moveend resize',()=>{if(ready){stopHover();draw();save()}});
map.on('baselayerchange',()=>{if(!ready)return;draw();showList();save()});
map.on('mouseout movestart',stopHover);
map.on('mousemove',e=>{stopHover();if(nmAreaArmed||nmAngleClick||nmCoordinateClick)return;hover=setTimeout(()=>{let a=hits(e.containerPoint);if(a.length)openTip=L.tooltip({interactive:false,opacity:.96}).setLatLng(e.latlng).setContent(a.slice(0,4).map(r=>esc(names[r.layer]+' · '+(r.name||r.id)+(r.layer===grid()?' · '+CAGrid.reading(r):''))).join('<br>')+(a.length>4?'<br>+'+(a.length-4)+' more':'')).openOn(map)},120)});
map.on('click',e=>{stopHover();if(nmAngleClick)return nmAngleClick(e.latlng);if(nmCoordinateClick)return nmCoordinateClick(e.latlng);if(window.CAAnalytics?.rankClick(e))return;let a=hits(e.containerPoint);if(a.length)select(a[0],false,a,e.latlng);else blankPoint(e.latlng)});

