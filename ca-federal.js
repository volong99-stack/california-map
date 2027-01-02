/* California adapter for the public lease picker and No producing panel.
   Results and evidence are read from the existing WellSTAR / MLRS / ONRR screen.
   The review controls never recompute a holding verdict. */
(()=>{"use strict";
const PAGE=40,MIN_CHARS=2,MAX_ZOOM=14;
const NO_POLYGON="CHECK · No polygon on file — nothing to zoom to";
const el=(tag,cls,text,parent)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);if(parent)parent.append(n);return n;};
const fmtN=x=>Number(x).toLocaleString("en-US",{maximumFractionDigits:2});
// Hyphens and whitespace are dropped from the query and from the stored value alike.
const norm=v=>String(v??"").trim().toLowerCase().replace(/[-\s]/g,"");
// Consolidated lessee name, plus the recorded name when it differs (operator-links.js).
function opNote(cons,rec){return (rec&&rec!==cons)?cons+" (recorded as "+rec+")":cons;}
const keyOf=(slot,nr,n)=>slot+"|"+nr+(n>1?"|"+n:"");
const hasPolygon=f=>{const g=f?.geometry,polys=g?.type==="Polygon"?[g.coordinates]:g?.type==="MultiPolygon"?g.coordinates:null;return !!polys?.some(p=>p?.[0]?.length);};
const acresText=x=>{const a=fmtN(x);return a+(a==="1"?" acre":" acres");};
const sameFeature=(a,b)=>JSON.stringify([a.properties,a.geometry])===JSON.stringify([b.properties,b.geometry]);
// [west, south, east, north] of a record with a polygon.
function boxOf(e){
 let w=Infinity,s=Infinity,r=-Infinity,t=-Infinity;
 const g=e.feature.geometry;
 for(const p of g.type==="Polygon"?[g.coordinates]:g.coordinates)for(const [x,y] of p?.[0]||[]){if(x<w)w=x;if(x>r)r=x;if(y<s)s=y;if(y>t)t=y;}
 return [w,s,r,t];
}
// [lat, lng] inside the polygon: the bounds center when it is inside, else the middle of the widest
// stretch at the mid-height of one of its parts (the center can lie outside, or in a hole).
function insideOf(e){
 const [w,s,r,t]=boxOf(e),g=e.feature.geometry,x=(w+r)/2,y=(s+t)/2;
 const spans=(poly,at)=>{const xs=[];
  for(const ring of poly)for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>at)!==(b[1]>at))xs.push((b[0]-a[0])*(at-a[1])/(b[1]-a[1])+a[0]);}
  xs.sort((a,b)=>a-b);const out=[];for(let i=0;i+1<xs.length;i+=2)out.push([xs[i],xs[i+1]]);return out;};
 const polys=(g.type==="Polygon"?[g.coordinates]:g.coordinates).filter(p=>p?.[0]?.length);
 if(polys.some(p=>spans(p,y).some(([a,b])=>x>a&&x<b)))return [y,x];
 let best=null,width=0;
 for(const p of polys){
  const ys=p[0].map(q=>q[1]),at=(ys.reduce((a,b)=>Math.min(a,b))+ys.reduce((a,b)=>Math.max(a,b)))/2;
  for(const [a,b] of spans(p,at))if(b-a>width){width=b-a;best=[at,(a+b)/2];}
 }
 return best||[y,x];
}
// "acres|west,south,east,north": tells records that share a serial apart whatever their file order.
function fingerprint(e){
 return (e.acres==null?"":Number(e.acres).toFixed(2))+"|"+(e.polygon?boxOf(e).map(v=>v.toFixed(4)).join(","):"");
}
function mount(api){
 const {host,map,L,prefs}=api,layerOn=api.layerOn||(()=>true);

 const sources=new Map([...api.slots.map(([slot,label])=>[slot,{slot,label,load:()=>api.loadCases(slot)}]),
  ["stateLease",{slot:"stateLease",label:"State lease",load:api.loadStateLeases}]]);
 const byKey=new Map(); // every indexed record; the key of a collapsed duplicate leads to the record kept
 let showOnly=false,selLayer=null; // "Show only my list": selection-only map display for this pick list
 let showSet=null;
 // ---------- index ----------
 function ensure(src){
  return src.ready??=(async()=>{
   const fc=await src.load();
   if(!Array.isArray(fc?.features))throw Error("no features in the data file");
   const seen=new Map(),state=src.slot==="stateLease",entries=[]; // seen: serial -> {n: features read, kept: distinct records}
   for(const feature of fc.features){
    const p=feature.properties||{},nr=String((state?p.id:p.nr)??"").trim(),name=String((state?p.lessee:p.name)??"").trim(),
     recorded=state?String(p.lesseeRecorded??"").trim():"";
    let same=seen.get(nr);if(!same)seen.set(nr,same={n:0,kept:[]});
    const n=++same.n,key=keyOf(src.slot,nr,n),twin=same.kept.find(k=>sameFeature(k.feature,feature));
    if(twin){byKey.set(key,twin);continue;} // n still counts every feature, so positions saved earlier stay valid
    const e={slot:src.slot,label:src.label,nr,n,name,recorded,disp:state?p.status:p.disp,acres:p.acres,feature,
     polygon:hasPolygon(feature),key,qNr:norm(nr),qName:norm(name+(recorded&&recorded!==name?" | "+recorded:"")),rec:same.kept.length+1};
    same.kept.push(e);entries.push(e);byKey.set(key,e);
   }
   for(const e of entries)e.of=seen.get(e.nr).kept.length;
   src.features=new Set(fc.features); // the same objects the map layers draw, collapsed duplicates included
   src.entries=entries;src.error=false;
   relink(src);
  })().catch(e=>{src.ready=null;src.error=true;throw e;});
 }

 // ---------- markup ----------
 el("h3",null,"Lease & agreement search",host);
 const wrap=el("div","nm-search-wrap",null,host),input=el("input",null,null,wrap);
 input.type="text";input.id="nmCaseSearch";input.autocomplete="off";input.placeholder="Serial number or case name";
 input.setAttribute("aria-label","Search leases, agreements and other cases by serial number or name");
 input.setAttribute("aria-controls","nmCaseResults");
 const clear=el("button","nm-search-clear","×",wrap);clear.type="button";clear.hidden=true;clear.setAttribute("aria-label","Clear lease and agreement search");
 const status=el("div","muted",null,host);status.setAttribute("role","status");
 const addAll=el("button","nm-pick","Add all",host);addAll.type="button";addAll.id="nmCaseAddAll";addAll.disabled=true;
 addAll.title="Add every record matching this search to my leases and agreements, including those beyond the rows listed";
 const removeAll=el("button","nm-pick","Remove all matching",host);removeAll.type="button";removeAll.id="nmCaseRemoveAll";removeAll.disabled=true;
 removeAll.title="Remove every record matching this search from my leases and agreements. Records that do not match stay on the list";
 const results=el("div",null,null,host);results.id="nmCaseResults";
 const head=el("div",null,null,host);head.id="nmMyCases";head.setAttribute("role","group");head.setAttribute("aria-label","My leases and agreements");
 const count=el("strong",null,null,head);count.setAttribute("role","status");
 const toggleList=el("button","nm-pick",null,head);toggleList.type="button";toggleList.id="nmCaseToggle";toggleList.setAttribute("aria-controls","nmCaseList");
 const exportList=el("button","nm-pick","Export",head);exportList.type="button";exportList.id="nmCaseExport";exportList.title="Download this list as CSV";
 const clearList=el("button","nm-pick","Clear list",head);clearList.type="button";
 const showOnlyLab=el("label",null,null,head);showOnlyLab.title="Show only the records on this list: their outlines are drawn, the map fits to them, and the case layers draw nothing else. The list itself is kept either way";
 const showOnlyBox=el("input",null,null,showOnlyLab);showOnlyBox.type="checkbox";showOnlyBox.id="nmCaseShowOnly";
 showOnlyLab.append(" Show only my list");
 showOnlyBox.onchange=()=>{showOnly=showOnlyBox.checked;save();renderSelection(true);};
 const list=el("div",null,null,host);list.id="nmCaseList";

 // ---------- highlight, zoom, record ----------
 let outline=null,outlined=null; // outlined: the record opened last. Its outline is drawn only while its category is on
 function paintOutline(){
  const on=!!outlined&&api.active(outlined.feature)&&(!showSet||showSet.has(api.raw(outlined.feature)));
  if(outline&&!on){map.removeLayer(outline);outline=null;}
  if(on&&!outline)outline=shapeOf(outlined).addTo(map);
 }
 function clearHighlight(){
  outlined=null;
  if(outline){map.removeLayer(outline);outline=null;}
 }
 // Same outline as the click panel's own highlight. Its pane passes clicks through.
 const shapeOf=e=>L.geoJSON(e.feature,{pane:"nmClickPin",interactive:false,style:{color:"#c2410c",weight:3,dashArray:"6 4",fill:true,fillColor:"#f97316",fillOpacity:.08}});
 function openEntry(e,withPanel){
  if(!api.active(e.feature))return;
  api.open(e.slot,e.feature); // beginDetail() inside this call clears the previous outline
  if(!e.polygon)return;
  const bounds=shapeOf(e).getBounds();
  if(!bounds.isValid())return;
  outlined=e;paintOutline();
  // The panel reads the pixel position of its point, so the map must not still be moving.
  map.fitBounds(bounds,{maxZoom:MAX_ZOOM,...(withPanel?{animate:false}:{})});
  if(withPanel)api.openPanel?.(L.latLng(insideOf(e)));
 }
 map.on("click",clearHighlight);
 document.addEventListener("keydown",e=>{if(e.key==="Escape")clearHighlight();});
 const pointPanel=document.getElementById("mcp-panel");
 if(pointPanel)new MutationObserver(()=>{if(pointPanel.hidden)clearHighlight();}).observe(pointPanel,{attributes:true,attributeFilter:["hidden"]});

 // ---------- rows ----------
 function recordButton(e,parent,withPanel=false){
  const b=el("button","res",null,parent);b.type="button";
  el("b",null,e.label+" · "+(e.nr||"no serial number"),b);
  el("span","muted",e.name?(e.slot==="stateLease"?"Lessee: ":"")+opNote(e.name,e.recorded):"No name on file",b);
  el("span","muted",[e.disp||"No disposition on file",e.acres==null?"Acres not on file":acresText(e.acres),
   e.of>1?"record "+e.rec+" of "+e.of+" with this serial":null].filter(Boolean).join(" · "),b);
  if(e.feature.properties.legacy)el("span","muted","Legacy · "+e.feature.properties.legacy,b);
  if(!e.polygon)el("span","muted nm-case-nopoly",NO_POLYGON,b);
  b.disabled=!api.active(e.feature);
  b.onclick=()=>openEntry(e,withPanel);
  return b;
 }

 // ---------- selected list ----------
 const picked=new Map(); // key -> {slot, nr, n, fp}; fp is absent on entries saved before fingerprints
 for(const x of [].concat(prefs.read("cases").picked||[])){
  if(!x||!sources.has(x.slot)||typeof x.nr!=="string")continue;
  const n=Number.isInteger(x.n)&&x.n>1?x.n:1;
  picked.set(keyOf(x.slot,x.nr,n),{slot:x.slot,nr:x.nr,n,fp:typeof x.fp==="string"?x.fp:undefined});
 }
 showOnly=prefs.read("cases").showOnly===true;showOnlyBox.checked=showOnly;
 let listOpen=prefs.read("cases").listOpen; // undefined until the Open / Close button is used: the list is then open
 function paintOpen(){
  const open=listOpen!==false;
  list.hidden=!open;toggleList.textContent=open?"Close":"Open";
  toggleList.setAttribute("aria-label",(open?"Close":"Open")+" the list of my leases and agreements");
  toggleList.setAttribute("aria-expanded",String(open));
 }
 toggleList.onclick=()=>{listOpen=listOpen===false;save();paintOpen();};
 function save(){prefs.save("cases",{picked:[...picked.values()].map(({slot,nr,n,fp})=>({slot,nr,...(n>1?{n}:{}),...(fp?{fp}:{})})),showOnly,listOpen});}
 function findRecord(src,id){
  const hits=id.fp?src.entries.filter(e=>e.nr===id.nr&&fingerprint(e)===id.fp):[];
  return hits.find(e=>e.n===id.n)||hits[0]||byKey.get(keyOf(id.slot,id.nr,id.n));
 }
 // Once a category is indexed, its saved entries move to the key of the record they resolve to.
 // Two entries for one case merge, and entries saved without a fingerprint get one.
 function relink(src){
  const saved=[...picked];picked.clear();
  for(const [key,id] of saved){
   const e=id.slot===src.slot?findRecord(src,id):null;
   if(!e)picked.set(key,id);
   else picked.set(e.key,{slot:e.slot,nr:e.nr,n:e.n,fp:!id.fp||picked.has(e.key)?fingerprint(e):id.fp});
  }
  save(); // writes only when something changed
  renderList(); // the rows' own buttons hold keys, so they are redrawn with the new ones
 }
 function paintPick(b){
  const on=picked.has(b.dataset.casePick);
  b.textContent=on?"Remove":"Add";b.classList.toggle("is-picked",on);
  b.setAttribute("aria-label",(on?"Remove ":"Add ")+b.dataset.caseName+(on?" from":" to")+" my leases and agreements");
 }
 function pickedChanged(){save();renderList();for(const b of results.querySelectorAll("button[data-case-pick]"))paintPick(b);paintAddAll();renderSelection(true);}
 function paintAddAll(){
  const total=currentHits.length,left=currentHits.reduce((n,e)=>n+(picked.has(e.key)?0:1),0);
  addAll.disabled=searchLoading||!total||!left;
  addAll.textContent="Add all"+(total?" ("+fmtN(left)+(left<total?" new of "+fmtN(total):"")+")":"");
  const listed=total-left;
  removeAll.disabled=searchLoading||!listed;
  removeAll.textContent="Remove all matching"+(listed?" ("+fmtN(listed)+")":"");
 }
 function addEntries(entries){
  const added=[];
  for(const e of entries){if(picked.has(e.key))continue;picked.set(e.key,{slot:e.slot,nr:e.nr,n:e.n,fp:fingerprint(e)});added.push(e);}
  if(!added.length){paintAddAll();return;}
  showOnly=true; // Adding turns "Show only my list" on: the map refreshes to the selection.
  pickedChanged();
 }
 addAll.onclick=()=>addEntries(currentHits);
 // The map's "Select area" rectangle: records of the categories that are on whose bounds center lies in it.
 // Records without a polygon have no location and are skipped.
 async function selectInBounds(bounds){
  const hits=[],failed=[];
  for(const src of sources.values()){
   if(!layerOn(src.slot))continue;
   try{await ensure(src);}catch{failed.push(src.label);continue;}
   for(const e of src.entries){
    if(!e.polygon||!api.active(e.feature))continue;
    const [w,s,r,t]=boxOf(e);
    if(bounds.contains([(s+t)/2,(w+r)/2]))hits.push(e);
   }
  }
  const found=hits.filter(e=>api.active(e.feature)); // a layer may have been switched off while files loaded
  addEntries(found);
  return {found:found.length,failed};
 }
 // The inverse of Add all: only records matching the current search leave the list.
 removeAll.onclick=()=>{
  let removed=0;
  for(const e of currentHits)if(picked.delete(e.key))removed++;
  if(removed)pickedChanged();else paintAddAll();
 };
 // ---------- "Show only my list" display ----------
 // While the toggle is on and the list is non-empty, the picked records are
 // what the map shows: their dashed outlines are drawn, the map fits to
 // them, and the general case layers draw nothing else. The toggle never
 // touches the list itself; only Clear list empties it. Picks of a category that is off are not
 // outlined; they come back when it is switched on again.
 function paintShowOnly(){showOnlyBox.checked=showOnly;showOnlyBox.disabled=!picked.size;}
 function pickedFeatures(onlyOn){
  const feats=[];
  for(const key of picked.keys()){const e=byKey.get(key);if(e&&e.polygon&&(!onlyOn||layerOn(e.slot)))feats.push(e.feature);}
  return feats.filter(api.active);
 }

 function allowed(r){return !showSet||showSet.has(r);}
 function renderSelection(fit){
  paintShowOnly();
  if(selLayer){map.removeLayer(selLayer);selLayer=null;}
  showSet=null;
  if(showOnly&&picked.size){
   const feats=pickedFeatures(true);
   showSet=new Set(feats.map(api.raw));
   if(feats.length){
    selLayer=L.geoJSON({type:"FeatureCollection",features:feats},{pane:"nmClickPin",interactive:false,style:{color:"#c2410c",weight:3,dashArray:"6 4",fill:true,fillColor:"#f97316",fillOpacity:.08}}).addTo(map);
    if(fit){const bounds=selLayer.getBounds();if(bounds.isValid())map.fitBounds(bounds,{maxZoom:MAX_ZOOM});}
   }
  }
  paintOutline();
  if(ready&&(fit||showSet))draw();
 }
 let listLimit=100;
 function renderList(){
  const scroll=list.scrollTop;
  count.textContent="My leases & agreements ("+picked.size.toLocaleString("en-US")+")";
  clearList.disabled=toggleList.disabled=exportList.disabled=!picked.size;
  paintOpen();
  list.replaceChildren();let nOff=0,shown=0;
  for(const [key,id] of picked){
   const rec=byKey.get(key);if(!rec||!api.active(rec.feature)){nOff++;continue;}
   if(++shown>listLimit)continue;
   const row=el("div","nm-case-row",null,list),src=sources.get(id.slot),e=byKey.get(key),name=src.label+" "+(id.nr||"without serial number");
   if(e)recordButton(e,row,true);
   else{
    const b=el("button","res",null,row);b.type="button";
    el("b",null,src.label+" · "+(id.nr||"no serial number"),b);
    el("span","muted",src.error?"Record could not load. Click to retry.":src.entries?"Not found in the current data file":"Loading record…",b);
    b.disabled=!src.error;
    b.onclick=()=>resolve([src]);
   }
   const x=el("button","nm-pick nm-case-x","×",row);x.type="button";x.title="Remove from this list";
   x.setAttribute("aria-label","Remove "+name+" from my leases and agreements");
   x.onclick=()=>{
    const at=[...picked.keys()].indexOf(key);picked.delete(key);pickedChanged();
    const left=list.querySelectorAll(".nm-case-x");(left[Math.min(at,left.length-1)]||input).focus({preventScroll:true});
   };
  }
  if(shown>listLimit){const more=el("button","nm-pick","Show "+Math.min(100,shown-listLimit)+" more",list);more.type="button";more.onclick=()=>{listLimit+=100;renderList()};}
  if(nOff)el("div","muted",fmtN(nOff)+" saved records hidden by layer switches.",list);
  exportList.disabled=!shown;
  list.scrollTop=scroll;
  paintShowOnly();renderSelection(false);
 }
 clearList.onclick=()=>{picked.clear();pickedChanged();};
 // One CSV row per list entry. An entry whose record cannot be read keeps its category and serial.
 exportList.onclick=async()=>{
  for(const slot of new Set([...picked.values()].map(id=>id.slot)))if(layerOn(slot))try{await ensure(sources.get(slot));}catch{}
  const rows=[...picked].filter(([key])=>api.active(byKey.get(key)?.feature)).map(([key,id])=>{
   const e=byKey.get(key);
   return {"Category":sources.get(id.slot).label,"Serial":id.nr,"Name / Lessee":e?.name,"Name (recorded)":e?.recorded||e?.name,
    "Disposition / Status":e?.disp,"Acres":e?.acres,"Location":e?.polygon?"Mapped":"CHECK"};
  });
  if(rows.length)api.download(rows,"California-my-leases-agreements.csv");
 };
 async function resolve(srcs){
  for(const src of srcs){src.error=false;renderList();try{await ensure(src);}catch{}renderList();}
 }

 // ---------- search ----------
 let timer=null,run=0,shown=PAGE,currentHits=[],searchLoading=false;
 function renderResults(q,loading){
  const exact=[],other=[],scroll=results.scrollTop;
  const searched=[...sources.values()].filter(s=>layerOn(s.slot)),off=[...sources.values()].filter(s=>!layerOn(s.slot)).map(s=>s.label);
  for(const src of searched)for(const e of src.entries||[]){
   if(!api.active(e.feature))continue;
   if(e.qNr===q||norm(e.feature.properties.legacy)===q)exact.push(e);
   else if(e.qNr.includes(q)||e.qName.includes(q)||norm(e.feature.properties.legacy).includes(q)||norm(e.feature.properties.operator).includes(q))other.push(e);
  }
  const hits=exact.concat(other),failed=searched.filter(s=>s.error).map(s=>s.label);
  currentHits=hits;searchLoading=!!loading;
  results.replaceChildren();
  for(const e of hits.slice(0,shown)){
   const row=el("div","nm-case-row",null,results);recordButton(e,row);
   const b=el("button","nm-pick",null,row);b.type="button";b.dataset.casePick=e.key;b.dataset.caseName=e.label+" "+(e.nr||e.name);
   b.onclick=()=>{if(picked.delete(e.key))pickedChanged();else{picked.set(e.key,{slot:e.slot,nr:e.nr,n:e.n,fp:fingerprint(e)});showOnly=true;pickedChanged();}};
   paintPick(b);
  }
  if(hits.length>shown){const more=el("button","nm-pick nm-pick-all","Show "+Math.min(PAGE,hits.length-shown)+" more",results);more.type="button";more.onclick=()=>{shown+=PAGE;renderResults(q,loading);};}
  results.scrollTop=scroll;
  paintAddAll();
  status.textContent=[loading?"Loading "+loading+" records…":null,
   hits.length?"Showing "+fmtN(Math.min(shown,hits.length))+" of "+fmtN(hits.length)+" matches":loading||!searched.length?null:"No matches",
   failed.length?"Could not load: "+failed.join(", ")+". Edit the search to retry":null,
   off.length?"Not searched (layer off): "+off.join(", "):null].filter(Boolean).join(" · ");
 }
 async function search(){
  const mine=++run,q=norm(input.value);shown=PAGE;results.scrollTop=0;
  if(q.length<MIN_CHARS){results.replaceChildren();currentHits=[];searchLoading=false;paintAddAll();status.textContent=q?"Type at least "+MIN_CHARS+" characters.":"";return;}
  // One file at a time, so matches from loaded categories appear while larger files are read.
  for(const src of sources.values()){
   if(src.entries||!layerOn(src.slot))continue;
   renderResults(q,src.label.toLowerCase());
   try{await ensure(src);}catch{}
   if(mine!==run)return;
  }
  renderResults(q,null);
  renderList(); // a saved record whose file failed earlier may have loaded now
 }
 const queueSearch=()=>{clearTimeout(timer);++run;timer=setTimeout(search,180);};
 input.addEventListener("input",()=>{clear.hidden=!input.value;queueSearch();});
 // A layer checkbox or the "Show BLM cases" switch changed. Records of a layer now off leave Add all and Remove all
 // at once, before the search reruns, and the outlines on the map follow.

 function refreshSearch(){
  clearTimeout(timer);++run;
  const pending=[...new Set([...picked.values()].map(x=>x.slot))].map(s=>sources.get(s)).filter(s=>layerOn(s.slot)&&!s.entries&&!s.ready);
  if(pending.length)resolve(pending);
  currentHits=currentHits.filter(e=>api.active(e.feature));paintAddAll();
  renderList();
  if(norm(input.value).length>=MIN_CHARS)search();else if(results.firstChild)results.replaceChildren();
 }
 clear.onclick=()=>{input.value="";clear.hidden=true;clearTimeout(timer);search();input.focus();};

 renderList();
 const needed=new Set([...picked.values()].map(x=>x.slot));
 if(needed.size)resolve([...needed].filter(layerOn).map(s=>sources.get(s)));
 return {clearHighlight,refreshSearch,selectInBounds,allowed,status:()=>({picked:[...picked.keys()],highlighted:!!outline,
  loaded:Object.fromEntries([...sources.values()].map(s=>[s.slot,s.entries?s.entries.length:null]))})};
}
window.NMLeasePick={mount};
})();

(function(root){
 "use strict";
 const state={panel:null,current:null,highlight:null,idleRank:null};
 const prefs={read:k=>pref[k]||{},save(k,v){pref[k]=Object.assign({},pref[k],v);save();}};
 const keys=[...blmKeys,"stateAgreements"], labels={leaseInventory:"Lease inventory",agreementInventory:"Agreement inventory",paInventory:"Participating area inventory",stateAgreements:"State agreement",Lease:"Lease",CA:"Agreement · CA",Unit:"Agreement · unit",PA:"Participating area",row:"Right of way",materials:"Mineral materials",nonenergy:"Non-energy leasable",acquisitions:"Acquisition",lua:"LUA lease/permit/easement",claims:"Mining claim",geothermal:"Geothermal lease",plans:"Locatable plan",notices:"Locatable notice"};
 const records=new WeakMap();
 let active=new Set(), wells=new Set(), booted=false;
 const caseOn=k=>keys.includes(k)&&isOn(k);
 const apiFor=f=>records.get(f);
 function feature(r){
   const f={type:"Feature",properties:{nr:r.id,name:r.name,disp:r.disposition||r.status,acres:r.acres,legacy:r.legacy,operator:r.operator},geometry:window.CARegister.geometry(r)};
   records.set(f,r);return f;
 }
 if(!map.getPane("nmClickPin")){const p=map.createPane("nmClickPin");p.style.zIndex=645;p.style.pointerEvents="none";}
 const picker=root.NMLeasePickUI=root.NMLeasePick.mount({host:$("nmCasePick"),map,L,prefs,slots:keys.map(k=>[k,labels[k]]),
  layerOn:caseOn,active:f=>!!f&&active.has(apiFor(f)),raw:apiFor,
  loadCases:async k=>{await obtain(k);return {type:"FeatureCollection",features:db[k].map(feature)};},
  loadStateLeases:async()=>({features:[]}),
  open:(k,f)=>{const r=apiFor(f);if(active.has(r))select(r,false);},
  openPanel:ll=>{const r=selected;if(!r||!active.has(r))return;const rows=hits(map.latLngToContainerPoint(ll));select(r,false,[r,...rows.filter(a=>a!==r)]);},
  download:rows=>toCSV("my-leases-agreements",rows)});
 const digits=v=>String(v??"").replace(/\D/g,"");
 const getMap=()=>map,getL=()=>L;
 const gate={leases:"Lease",cas:"CA",pas:"PA",unitChecks:"Unit",idleRank:"well",standing:"well"};
 const namesFor={leases:"BLM leases",cas:"Agreements · communitization",pas:"Participating areas",unitChecks:"Agreements · units",idleRank:"Wells",standing:"Wells"};
  function csvEscape(v) {
    var s = v == null ? "" : String(v); if(typeof v==="string"&&/^[=+@\-\t\r]/.test(s))s="'"+s;
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadText(text, filename) {
    var blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  // This preference group belongs to the existing 2D settings store and its Reset action.
  // Persist only IDs and view choices. Resolve a saved selection from current rows on reload.
  var ncPrefs, ncParked, ncRestore, ncSavedScroll = 0;
  function ncInitPrefs() {
    var store = prefs, saved = {};
    try { if (store) saved = store.read("noCapableWell") || {}; } catch (e) {}
    ncPrefs = {
      enabled: saved.enabled !== false, cleanFirst: saved.cleanFirst===true, collapsed: saved.collapsed === true,
      folded: new Set(Array.isArray(saved.folded) ? saved.folded : []),
      pick: saved.pick || null, size:saved.size,
      save: function (patch) { try { if (store) store.save("noCapableWell", patch); } catch (e) {} }
    };
    ncRestore = saved.view || null;
  }
  function ncClearState() {
    var clear = document.getElementById("nocap-clear");
    if (clear) clear.disabled = !ncParked && !state.highlight && !ncPrefs.pick;
  }
  function ncPick(pick) {
    if (!ncPrefs) return;
    ncParked = null;
    ncPrefs.pick = pick;
    ncPrefs.save({ pick: pick });
    ncClearState();
  }
  function ncView() {
    var c = state.current;
    if (!ncPrefs || !c) return;
    ncPrefs.save({view:{category:c.category || c.kind, bucket:c.bucket || null}});
    ncClearState();
  }
  function ncDisclosure(btn, target, folded, title) {
    target.hidden = folded;
    btn.setAttribute("aria-expanded", String(!folded));
    btn.setAttribute("aria-controls", target.id);
    var action = folded ? "Expand" : "Collapse";
    btn.setAttribute("aria-label", action + " " + title);
    btn.title = action + " " + title;
    btn.textContent = (folded ? "▾ " : "▴ ") + (btn.id === "nocap-fold" ? action : "Details");
  }
  function ncCase(li, top, category, row, index) {
    var id = category + "/" + row.serial, title = "details for " + row.serial;
    var body = el("div", {id:"nocap-detail-" + index, class:"nocap-case-detail"});
    var fold = el("button", {type:"button",class:"nocap-detail-toggle"});
    while (top.nextSibling) body.appendChild(top.nextSibling);
    li.appendChild(body);
    top.className = "nocap-case-heading";
    top.insertBefore(fold,top.firstChild);
    ncDisclosure(fold,body,ncPrefs.folded.has(id),title);
    fold.addEventListener("click",function(e){
      e.stopPropagation();
      if (body.hidden) ncPrefs.folded.delete(id); else ncPrefs.folded.add(id);
      ncDisclosure(fold,body,!body.hidden,title);
      ncPrefs.save({folded:Array.from(ncPrefs.folded)});
    });
  }
  function ncPark() {
    var m = getMap(), layer = state.highlight;
    if (m && layer && m.hasLayer(layer)) {
      ncParked = layer;
      m.removeLayer(layer);
      state.highlight = null;
    }
  }
  function ncResize(panel, head, fold) {
    var saved = ncPrefs.size, start;
    var size = saved && (saved.mode === "large" || (saved.mode === "custom" && Number.isFinite(saved.w) && Number.isFinite(saved.h))) ? saved : {mode:"standard"};
    var bigger = el("button",{id:"nocap-size",type:"button","aria-controls":"nocap-body"});
    var grip = el("button",{id:"nocap-grip",type:"button","aria-label":"Resize panel using arrow keys or drag"});
    grip.title = "Drag this corner to resize, or use the arrow keys";
    head.insertBefore(bigger,fold);
    panel.appendChild(grip);
    function bounds() {
      var w = Math.round(Math.min(root.innerWidth-16,Math.max(390,root.innerWidth*0.84)));
      var h = Math.round(Math.min(root.innerHeight-97,Math.max(265,root.innerHeight*0.84)));
      return {maxW:w,maxH:h,minW:Math.min(w,390),minH:Math.min(265,h)};
    }
    function fit(n, min, max) { return Math.min(max,Math.max(min,n)); }
    function draw() {
      var b = bounds(), large = size.mode === "large", auto = size.mode === "standard";
      panel.style.maxWidth = b.maxW+"px";
      panel.style.maxHeight = (auto ? Math.min(b.maxH,620,root.innerHeight*(root.innerWidth<=620?0.30:0.68)) : b.maxH)+"px";
      panel.style.width = auto ? "" : (large ? b.maxW : fit(size.w,b.minW,b.maxW))+"px";
      panel.style.height = auto || ncPrefs.collapsed ? "" : (large ? b.maxH : fit(size.h,b.minH,b.maxH))+"px";
      bigger.textContent = large ? "Contract" : "Enlarge";
      bigger.title = large ? "Return to standard panel size" : "Use large panel size";
      bigger.setAttribute("aria-pressed",String(large));
      if (!panel.hidden) {
        panel.style.left = fit(parseFloat(panel.style.left || "12"),0,root.innerWidth-panel.offsetWidth)+"px";
        if (panel.style.top) panel.style.top = fit(parseFloat(panel.style.top),51,root.innerHeight-panel.offsetHeight-44)+"px";
      }
    }
    function saveSize(){ ncPrefs.save({size:size}); }
    function resize(rect,dx,dy) {
      var b=bounds();
      size = {mode:"custom",w:fit(Math.round(rect.width+dx),b.minW,b.maxW),h:fit(Math.round(rect.height-dy),b.minH,b.maxH)};
      if (panel.style.top) panel.style.top = Math.max(0,rect.bottom-size.h)+"px";
      draw();
    }
    bigger.addEventListener("click",function(){
      size = {mode:size.mode === "large" ? "standard" : "large"};
      draw();
      saveSize();
    });
    grip.addEventListener("pointerdown",function(e){
      if (e.button!==0 || start) return;
      start = {x:e.clientX,y:e.clientY,id:e.pointerId,rect:panel.getBoundingClientRect()};
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    grip.addEventListener("pointermove",function(e){
      if(start && start.id===e.pointerId) resize(start.rect,e.clientX-start.x,e.clientY-start.y);
    });
    function end(e) {
      if (!start || start.id!==e.pointerId) return;
      start = null;
      saveSize();
    }
    ["pointerup","pointercancel","lostpointercapture"].forEach(function(type){grip.addEventListener(type,end);});
    grip.addEventListener("keydown",function(e){
      var delta={ArrowLeft:[-24,0],ArrowRight:[24,0],ArrowDown:[0,24],ArrowUp:[0,-24]}[e.key];
      if (!delta) return;
      e.preventDefault();
      resize(panel.getBoundingClientRect(),delta[0],delta[1]);
      saveSize();
    });
    if (root.addEventListener) root.addEventListener("resize",draw);
    return draw;
  }
  function ncControls(panel, head, body, close) {
    ncInitPrefs();
    body.id = "nocap-body";
    var fold = el("button",{id:"nocap-fold",type:"button"});
    head.insertBefore(fold,close);
    var drawSize = ncResize(panel, head, fold);
    function showHeader() {
      ncDisclosure(fold,body,ncPrefs.collapsed,"no producing-capable well panel");
      panel.classList.toggle("nocap-folded",ncPrefs.collapsed);
      drawSize();
    }
    fold.addEventListener("click",function(){
      ncPrefs.collapsed = !ncPrefs.collapsed;
      ncPrefs.save({collapsed:ncPrefs.collapsed});
      showHeader();
    });
    showHeader();
    var bar = el("div",{id:"nocap-switchbar"});
    var toggle = document.getElementById("nocap-display") || el("button",{id:"nocap-display",type:"button",role:"switch","aria-label":"No producing-capable well display"});
    var clear = el("button",{id:"nocap-clear",type:"button"},"Clear highlight");
    toggle.setAttribute("aria-controls",panel.id);
    if (!toggle.parentNode) document.body.appendChild(toggle);
    toggle.hidden=false;
    var mapArea = document.getElementById("map");
    function anchor(){
      var box=mapArea && mapArea.getBoundingClientRect();
      var left=box && box.width ? box.left+52 : 12;
      var available=root.innerWidth-toggle.offsetWidth-10;
      toggle.style.left=Math.max(5,Math.min(left,available))+"px";
      toggle.style.top=Math.max(10,Math.round(box?.top||0)+10)+"px";
    }
    if (mapArea && root.ResizeObserver) new root.ResizeObserver(anchor).observe(mapArea);
    root.addEventListener("resize",anchor);
    anchor();
    bar.appendChild(clear);
    body.insertBefore(bar,body.firstChild);
    body.querySelector("#nocap-chips").addEventListener("click",ncView);
    function showDisplay() {
      panel.hidden = !ncPrefs.enabled;
      drawSize();
      toggle.setAttribute("aria-checked", String(ncPrefs.enabled));
      toggle.textContent = "No producing";
      toggle.setAttribute("aria-expanded",String(ncPrefs.enabled));
      toggle.setAttribute("aria-label","No producing");
      anchor();
      toggle.title = ncPrefs.enabled ? "Hide results and map highlight" : "Show results and map highlight";
      clear.disabled = !ncPrefs.pick && !state.highlight && !ncParked;
    }
    toggle.addEventListener("click", function(){
      ncPrefs.enabled = !ncPrefs.enabled;
      ncPrefs.save({enabled:ncPrefs.enabled});
      if (!ncPrefs.enabled) {
        ncSavedScroll = body.scrollTop;
        ncPark();
      } else if (ncParked && !state.highlight && getMap()) {
        state.highlight = ncParked.addTo(getMap());
        ncParked = null;
      }
      showDisplay();
      if (ncPrefs.enabled) {
        ncResume();
        body.scrollTop = ncSavedScroll;
      }
    });
    clear.addEventListener("click",function(){ clearHighlight(); });
    close.addEventListener("click",function(){
      if (ncPrefs.enabled) toggle.click();
      toggle.focus();
    });
    showDisplay();
  }
  function clearHighlight() {
    var m = getMap();
    if (state.highlight && m) m.removeLayer(state.highlight);
    state.highlight = null;
    ncPick(null);
  }
  function highlightFeature(feature, restoring) {
    var m = getMap();
    var Lf = getL();
    if (!m || !Lf || !feature) return;
    if (!m.getPane("nmNoCapPane")) {
      m.createPane("nmNoCapPane");
      m.getPane("nmNoCapPane").style.zIndex = "650";
      m.getPane("nmNoCapPane").style.pointerEvents = "none";
    }
    clearHighlight();
    if(!active.has(feature)||!feature.g?.length)return;
    state.highlight = Lf.polygon(feature.g.map(r=>r.map(p=>[p[1],p[0]])), {interactive:false,
      pane: "nmNoCapPane",
      color: "#d0006f", weight: 4, opacity: 1, fillColor: "#ff4fa3", fillOpacity: 0.28
    }).addTo(m);
    try {
      if (restoring) return;
      var b = state.highlight.getBounds();
      if (b && b.isValid()) m.fitBounds(b, { padding: [28, 28], maxZoom: 14 });
    } catch (e) {}
  }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    if (text != null) n.textContent = text;
    return n;
  }

  function makeDraggable(panel, handle) {
    var drag = null;
    handle.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest("button")) return;
      var rect = panel.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener("pointermove", function (e) {
      if (!drag || drag.id !== e.pointerId) return;
      panel.style.left = Math.max(0, Math.min(window.innerWidth - panel.offsetWidth, e.clientX - drag.dx)) + "px";
      panel.style.top = Math.max(51, Math.min(window.innerHeight - panel.offsetHeight - 44, e.clientY - drag.dy)) + "px";
      panel.style.bottom = "auto";
    });
    function end(e) { if (drag && drag.id === e.pointerId) drag = null; }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function setBusy(busy, text) {
    var panel = state.panel;
    if (!panel) return;
    panel.querySelectorAll("button[data-nocap-run]").forEach(function (b) { b.disabled = busy; });
    if (text != null) panel.querySelector("#nocap-status").textContent = text;
    if (!busy) ncView();
  }

  var CASE_CHIPS = [
    ["listed", "Listed"],
    ["check", "CHECK"],
    ["capability", "Shut-in / TA review"],
    ["units", "Unit activity"],
    ["timing", "Allocation timing"],
    ["caTerm", "CA term"],
    ["unknown", "Term unknown"],
    ["aside", "Set aside"],
    ["pending", "Owner decision pending"],
    ["future", "Not yet effective"],
    ["allocations", "Reviewed agreements"],
    ["srp", "Closed agreements · leases"], ["held", "Held bucket"], ["all","All cases"]
  ];
  function termText(row) {
    var t = row.term;
    if (row.bucket === "future") return "EFFECTIVE FROM " + t.eff;
    if (row.bucket === "aside") return "TERM SET ASIDE";
    if (t.status === "UNKNOWN") return "TERM UNKNOWN";
    if (t.estimated) return "COMPUTED TERM END · " + t.end;
    return "RECORDED END DATE · " + t.end;
  }

  // Each renderer owns a display order. Source rows remain in the verified order
  // for exports, highlights and counts. Never assign a rank while rendering.
  function ncQueryControls(body) {
    var group = el("div", { id:"nocap-query" });
    var input = el("input", {id:"nocap-search",type:"search",autocomplete:"off",spellcheck:"false",
      placeholder:"Serial, operator, well name or API","aria-label":"Search by serial, operator, well name or API","aria-controls":"nocap-list"});
    var reset = el("button",{id:"nocap-default",type:"button",class:"nocap-btn"},"Default order");
    reset.disabled = true;
    group.appendChild(input);
    group.appendChild(reset);
    group.appendChild(el("div",{id:"nocap-matches",role:"status","aria-live":"polite"}));
    body.appendChild(group);
  }
  function ncListOrder(rows, fields, keys, draw) {
    var panel = state.panel, box = panel.querySelector("#nocap-search"), reset = panel.querySelector("#nocap-default");
    var count = panel.querySelector("#nocap-matches"), sortKey = null, direction = 1;
    var collator = new Intl.Collator("en-US",{numeric:true,sensitivity:"base"});
    var searches = new Map();
    function searchable(r) {
      if (!searches.has(r)) searches.set(r,fields(r).join("\n").toLowerCase());
      return searches.get(r);
    }
    function compare(a,b) {
      var key=keys[sortKey], x=typeof key==="function" ? key(a) : a[key], y=typeof key==="function" ? key(b) : b[key];
      var xm=x==null || x==="", ym=y==null || y==="";
      if (xm || ym) return Number(xm)-Number(ym);
      return direction*(typeof x==="number" && typeof y==="number" ? x-y : collator.compare(String(x),String(y)));
    }
    function update() {
      var q=box.value.trim().toLowerCase();
      if (/^[\d\s-]+$/.test(q) && /\d/.test(q)) q=digits(q);
      else if(/^ca[\da-z -]+$/i.test(q))q=q.replace(/[ -]/g,"");
      var subset=q ? rows.filter(function(r){ return searchable(r).includes(q); }) : rows.slice();
      if (sortKey!==null) subset.sort(compare);
      draw(subset,sortKey!==null);
      var active="";
      panel.querySelectorAll(".nocap-sort[data-sort-key]").forEach(function(btn){
        var key=Number(btn.dataset.sortKey), sorted=key===sortKey;
        var order=direction===1 ? "ascending" : "descending";
        if (sorted) {
          btn.dataset.direction=order;
          active=" · "+btn.textContent+" "+order;
        } else btn.removeAttribute("data-direction");
        btn.title="Sort by "+btn.textContent+" "+(sorted && direction===1 ? "descending" : "ascending");
        var th=btn.closest("th");
        if (th) {
          if (sorted) th.setAttribute("aria-sort",order);
          else th.removeAttribute("aria-sort");
        }
      });
      reset.disabled=sortKey===null;
      count.textContent=subset.length.toLocaleString("en-US")+" of "+rows.length.toLocaleString("en-US")+
        (q ? " rows match" : " rows")+active;
    }
    function button(label,index) {
      var btn=el("button",{type:"button",class:"nocap-sort","data-sort-key":index},label);
      btn.onclick=function(){
        direction=sortKey===index ? -direction : 1;
        sortKey=index;
        update();
        // A standing-table sort can replace the grouped header.
        if (!btn.isConnected) {
          var next=panel.querySelector('.nocap-sort[data-sort-key="'+index+'"]');
          if (next) next.focus({preventScroll:true});
        }
      };
      return btn;
    }
    function headers(hr) {
      Array.from(hr.children).forEach(function(th,index){
        th.setAttribute("scope","col");
        var btn=button(th.textContent,index);
        th.replaceChildren(btn);
        th.onclick=function(e){if(e.target===th)btn.click();};
      });
    }
    box.oninput=update;
    reset.onclick=function(){sortKey=null; direction=1; update();};
    return {button:button,headers:headers,update:update};
  }

  function filterIdleRank(rows, bucket) {
    if (!bucket || bucket === "all") return rows.slice();
    if (bucket === "critical") return rows.filter(r=>r.idleClass==="CRITICAL");
    return rows.filter(function (r) { return r.bucket === bucket; });
  }

  function idleRankCsv(rows) {
    var lines = ["rank,api,well_kind,jurisdiction,surface_jurisdiction,mineral_jurisdiction,well_name,operator,status,county,last_producing_month,months_idle,days_idle,idle_class,last_injection_date,months_are_minimum,injection_evidence"];
    rows.forEach(function (r) {
      lines.push([
        r.rank, r.api, r.kind, r.jurisdiction, r.surface, r.mineral, r.name, r.operator, r.status, r.county, r.last, r.months,
        r.days == null ? "" : r.days, r.idleClass, r.lastInjection, r.minimum, r.evidence
      ].map(csvEscape).join(","));
    });
    return lines.join("\n");
  }

  function highlightWell(row, restoring) {
    var m = getMap();
    var Lf = getL();
    if (!m|| !Lf|| !row ||row.lat==null||row.lng==null||!wells.has(row.api))return;
    if (!m.getPane("nmNoCapPane")) {
      m.createPane("nmNoCapPane");
      m.getPane("nmNoCapPane").style.zIndex = "650";
      m.getPane("nmNoCapPane").style.pointerEvents = "none";
    }
    clearHighlight();
    state.highlight = Lf.circleMarker([row.lat, row.lng], {
      pane: "nmNoCapPane",
      interactive:false,radius: 11,
      color: "#d0006f",
      weight: 4,
      opacity: 1,
      fillColor: "#ff4fa3",
      fillOpacity: 0.55
    }).addTo(m);
    if (state.highlight) ncPick({category:"idleRank",api:row.api});
    if (restoring) return;
    try { m.setView([row.lat, row.lng], Math.max(m.getZoom() || 0, 14)); } catch (e) {}
  }

  function clearIdleChrome() {
    var panel = state.panel;
    if (!panel) return;
    panel.querySelectorAll(".nocap-sort-fields").forEach(function(n){n.remove();});
    panel.querySelector("#nocap-search").oninput=null;
    panel.querySelector("#nocap-default").disabled=true;
    panel.querySelector("#nocap-default").onclick=null;
    panel.querySelector("#nocap-matches").textContent="";
    panel.classList.remove("nocap-standing-wide");
    var chips = panel.querySelector("#nocap-chips");
    if (chips) chips.textContent = "";
    var more = panel.querySelector("#nocap-more");
    if (more) more.hidden = true;
  }

  var IDLE_PAGE = 500;
  var IDLE_CHIPS = [
    ["all", "All"],
    ["critical", "CRITICAL"],
    ["active", "Active"],
    ["ta", "Temporary Abandonment"],
    ["ta-expired", "TA expired"],
    ["plugged", "Plugged"],
    ["other", "other"],["idle","Idle"]
  ];

  function idleCounts(rows) {
    var c = { all: rows.length, critical: 0, active: 0, idle: 0, ta: 0, "ta-expired": 0, plugged: 0, other: 0 };
    rows.forEach(function (r) { c[r.bucket] = (c[r.bucket] || 0) + 1; if(r.idleClass==="CRITICAL")c.critical++; });
    return c;
  }

  function renderIdleRank(prep, bucket, shown) {
    clearIdleChrome();
    var panel = state.panel;
    var list = panel.querySelector("#nocap-list");
    var chips = panel.querySelector("#nocap-chips");
    var more = panel.querySelector("#nocap-more");
    bucket = bucket || "all";
    if(!state.idleRank)state.idleRank=idleRanking();
    var all = state.idleRank;
    var filtered = filterIdleRank(all, bucket);
    shown = Math.min(filtered.length, shown || IDLE_PAGE);
    state.current = { kind: "idleRank", bucket: bucket, rows: filtered, shown: shown, all: all };
    panel.querySelector("#nocap-csv").disabled = filtered.length === 0;
    var counts = idleCounts(all);
    var longest = filtered[0];
    panel.querySelector("#nocap-status").textContent =
      filtered.length.toLocaleString("en-US") + " idle wells" +
      (bucket === "all" ? "" : bucket === "critical" ? " in the CRITICAL class" : " in this status filter") +
      " of " + all.length.toLocaleString("en-US") +
      ", ranked longest idle first" +
      (longest?.idleClass ? ". Longest " + (longest.minimum ? "≥ " : "") + longest.months + " months without injection." :
       longest && longest.days != null ? ". Most idle: " + longest.days.toLocaleString("en-US") + " days, last produced " + longest.last + "." : ".");

    chips.textContent = "";
    IDLE_CHIPS.forEach(function (pair) {
      var b = el("button", {
        type: "button",
        class: "nocap-chip" + (pair[0] === bucket ? " nocap-chip-on" : ""),
        "data-nocap-chip": pair[0]
      }, pair[1] + " (" + counts[pair[0]].toLocaleString("en-US") + ")");
      b.addEventListener("click", function () { renderIdleRank(prep, pair[0], IDLE_PAGE); });
      chips.appendChild(b);
    });

    list.textContent = "";
    var review = el("button", {type:"button", class:"nocap-chip"}, idleExclusionLabel());
    review.onclick = showIdleExclusions;
    chips.appendChild(review);
    list.appendChild(el("div", {class:"nocap-idle-note"}, "WellSTAR Active or Idle. CRITICAL means at least 24 months without injection for dedicated injection or disposal wells through August 2026. ≥ marks a minimum from reported zeros when the last date is unknown. Other wells keep the four-month confirmed zero screen and mixed-use exclusions. Injection days end at the cutoff. Production days run through today. Federal requires surface and mineral evidence. CHECK · no California TA or TA-expiry field."));
    var table = el("table", { class: "nocap-idle-table" });
    var displayed=filtered, initial=shown, searchPage=IDLE_PAGE, activeQuery="";
    var order=ncListOrder(filtered,function(r){return [r.api,"04"+r.api+"0000",r.kind,r.name,r.operator,r.jurisdiction,r.surface,r.mineral,r.county,r.status,r.idleClass];},
      ["rank","api","idleClass","months","lastInjection","kind","jurisdiction","surface","mineral","name","operator","status","county","last","days","evidence"],
      function(matches){
        displayed=matches;
        var query=panel.querySelector("#nocap-search").value.trim();
        if(query!==activeQuery) searchPage=IDLE_PAGE;
        activeQuery=query;
        shown=Math.min(displayed.length,query ? searchPage : initial);
        state.current.shown=shown;
        tbody.textContent="";
        addRows(0,shown);
        syncMore();
      });
    var hr = el("tr");
    ["Rank", "API", "Idle class", "Months idle", "Last injection", "Well kind", "Jurisdiction", "Surface jurisdiction", "Mineral jurisdiction", "Well name", "Operator", "Status", "County", "Last producing month", "Days idle", "Injection evidence"].forEach(function (h) {
      hr.appendChild(el("th", null, h));
    });
    order.headers(hr);
    table.appendChild(hr);
    var tbody = el("tbody");
    table.appendChild(tbody);
    function addRows(from, to) {
      for (var i = from; i < to; i++) {
        var row = displayed[i];
        var tr = el("tr", { class: "nocap-case" });
        [row.rank, row.api, row.idleClass, (row.minimum?"≥ ":"")+row.months, row.minimum?"Unknown":row.lastInjection, row.kind, row.jurisdiction, row.surface, row.mineral, row.name, row.operator, row.status, row.county, row.last, row.days ?? "", row.evidence].forEach(function (v) {
          tr.appendChild(el("td", null, String(v)));
        });
        (function (picked) {
          tr.addEventListener("click", function () { highlightWell(picked); });
        })(row);
        tbody.appendChild(tr);
      }
    }
    var container=el("div",{class:"nocap-idle-scroll"});
    container.appendChild(table);
    list.appendChild(container);

    function syncMore() {
      if (shown >= displayed.length) {
        more.hidden = true;
        more.textContent = "";
      } else {
        more.hidden = false;
        more.textContent = "Show more (showing " + shown.toLocaleString("en-US") + " of " + displayed.length.toLocaleString("en-US") + ")";
      }
    }
    more.onclick = function () {
      var next = Math.min(displayed.length, shown + IDLE_PAGE);
      addRows(shown, next);
      shown = next;
      if (activeQuery) searchPage=shown; else initial=shown;
      state.current.shown = shown;
      syncMore();
    };
    order.update();
    panel.querySelector("#nocap-foot").textContent = footerText(prep);
    return { all: all, filtered: filtered, shown: shown, counts: counts };
  }

  function renderStanding(standing, prep) {
    var panel=state.panel, sm=standing.summary;
    clearIdleChrome();
    panel.classList.add("nocap-standing-wide");
    var list=panel.querySelector("#nocap-list");
    list.replaceChildren();
    state.current={kind:"standing",standing:standing};
    panel.querySelector("#nocap-csv").disabled=!sm.ocdAvailable;
    panel.querySelector("#nocap-foot").textContent=footerText(prep);
    var status=panel.querySelector("#nocap-status");
    status.textContent="CHECK · No official California operator-standing register in this pull. Groups use visible WellSTAR records. They do not establish compliance.";
    list.appendChild(el("div",{class:"nocap-meta",id:"nocap-standing-note"},
      "Map estimate counts ranked wells with at least 14 idle months, including CRITICAL injection and disposal wells. Share uses that statewide filtered total. Producing counts positive oil or gas reports since August 2026. Shut-in and the official count and difference need verification."));
    var groups=el("div",{class:"nocap-operator-groups"}),cache=new Map();
    list.appendChild(groups);
    function group(first,clean,displayed){
      var title=clean?"No wells in the map estimate":"In the map estimate · review", wrap=el("section",{"data-group":clean?"clean":"flagged"});
      var count=clean?standing.good.length:standing.bad.length;
      var header=el("div",{class:"nocap-ocd-bar"});
      header.appendChild(el("strong",null,title+" ("+n(count)+")"));
      ["up","down"].forEach(function(direction){
        var btn=el("button",{type:"button",class:"nocap-btn","data-move":direction,"aria-label":"Move "+title+" "+direction},direction==="up"?"↑ Up":"↓ Down");
        btn.disabled=(direction==="up")===first;
        btn.onclick=function(){
          ncPrefs.cleanFirst=!ncPrefs.cleanFirst;
          ncPrefs.save({cleanFirst:ncPrefs.cleanFirst});
          order.update();
          var next=groups.querySelector('[data-group="'+(clean?"clean":"flagged")+'"] button:not(:disabled)');
          if(next)next.focus({preventScroll:true});
        };
        header.appendChild(btn);
      });
      wrap.appendChild(header);
      var table=el("table",{"aria-label":title}),head=el("thead"),hr=el("tr"),body=el("tbody");
      ["Rank","Operator","Operator code","Official count","Map share","Map estimate","Difference","Operated","Producing","Shut-in"].forEach(function(h){hr.appendChild(el("th",null,h));});
      order.headers(hr);head.appendChild(hr);table.appendChild(head);
      displayed.forEach(function(o){
        if(o.good!==clean)return;
        if(!cache.has(o)){
          var tr=el("tr",{"data-rank":o.rank});
          [o.rank,o.operator,o.ogrid||"—","CHECK",pct(o),o.panelAgainst,"CHECK",o.wells,o.producing,"CHECK"].forEach(function(v){
            tr.appendChild(el("td",null,String(v)));
          });
          const op=tr.children[1], go=el("button",{class:"nocap-jump",type:"button"},o.operator);
          go.onclick=()=>{if(isOn("well"))openList("layers","well",o.ogrid||o.operator);};op.replaceChildren(go);
          cache.set(o,tr);
        }
        body.appendChild(cache.get(o));
      });
      table.appendChild(body);
      var scroll=el("div",{class:"nocap-standing-scroll",tabindex:"0"});
      scroll.appendChild(table); wrap.appendChild(scroll);
      return wrap;
    }
    var order=ncListOrder(standing.bad.concat(standing.good),function(o){
      return [o.operator,o.ogrid].concat(o.ocdRows.map(r=>r.id+"\n04"+r.id+"0000\n"+r.name));
    },["rank","operator","ogrid","against","share","panelAgainst","delta","wells","producing","shutin"],function(displayed){
      var x=groups.querySelector(".nocap-standing-scroll"),left=x?x.scrollLeft:0;
      groups.replaceChildren(group(true,ncPrefs.cleanFirst,displayed),group(false,!ncPrefs.cleanFirst,displayed));
      if(left)groups.querySelectorAll(".nocap-standing-scroll").forEach(function(a){a.scrollLeft=left;});
    });
    order.update();
  }

  function mount() {
    if (state.panel) return state.panel;

    var panel = el("div", { id: "nocap-panel" });
    var head = el("div", { class: "nocap-head" });
    head.appendChild(el("span", null, "No producing-capable well"));
    var close = el("button", { type: "button", title: "Hide panel" }, "×");
    close.id = "nocap-close";
    close.setAttribute("aria-label","Hide no producing panel and map highlight");
    head.appendChild(close);
    panel.appendChild(head);
    var body = el("div", { class: "nocap-body" });
    ncQueryControls(body);
    var actions = el("div", { class: "nocap-actions" });
    [
      ["standing", "Operator standing with CalGEM"],
      ["leases", "Leases — no capable well"],
      ["cas", "CAs — no capable well"],
      ["pas", "PAs — no capable well"],
      ["unitChecks", "Unit CHECK"],
      ["idleRank", "Idle wells - ranked"]
    ].forEach(function (pair) {
      var b = el("button", { type: "button", class: "nocap-btn", "data-nocap-run": pair[0] }, pair[1]);
      b.addEventListener("click", function () { runCategory(pair[0]); });
      actions.appendChild(b);
    });
    var csv = el("button", { type: "button", class: "nocap-btn", id: "nocap-csv" }, "Download CSV");
    csv.disabled = true;
    csv.addEventListener("click", function () {
      if (!state.current) return;
      if(state.current.kind==="standing")return standingCsv(state.current.standing);
      else if (state.current.kind === "idleRank") downloadText(idleRankCsv(state.current.rows), "idle-wells-ranked.csv");
      else if (state.current.rows?.length)exportCases(state.current);
    });
    actions.appendChild(csv);
    body.appendChild(actions);
    body.appendChild(el("div", { id: "nocap-fresh" }, "WellSTAR / MLRS snapshot · Dec 31, 2026. Screen from August 2026. ONRR cross-reference · Dec 2, 2025."));
    body.appendChild(el("div", { id: "nocap-status" }, "Choose a category. Enable its layer to search and highlight results. The recorded screening decisions stay fixed."));
    body.appendChild(el("div", { id: "nocap-chips" }));
    body.appendChild(el("ul", { id: "nocap-list" }));
    var more = el("button", { type: "button", class: "nocap-btn", id: "nocap-more" }, "Show more");
    more.hidden = true;
    body.appendChild(more);
    body.appendChild(el("div", { id: "nocap-foot" }));
    ncControls(panel, head, body, close);
    panel.appendChild(body);
    document.body.appendChild(panel);
    makeDraggable(panel, head);
    state.panel = panel;

    return panel;
  }

// Spatial context from the same Round 1 point-in-polygon join. Only non-directional
// API identifiers are indexed. Screen membership and status come from the case record.
const inCase={"CACA105468563":[],"CACA105446930":["02984175","02985779","02988326"],"CACA105523259":["03035777","03035779","03034155","03036496","03034156","03037936","03036495","03050609","03034154","03037934","03035775","03036497","03034157","03036494","03036492","03036493"],"CACA105387470":[],"CACA105684969":["03040316","03040317","03031602","03035891","03031603","03035892","03039139","03039140","03040318","03037330","03037331","03035894","03037334","03039142","03040319","03035895","03039144","03035896","03037335","03040321","03037332","03035893","03037333","03039141","03039143","03040322"],"CACA105387303":["02935910","02935908","02935909","02935911","02935912","03033953","03036991"],"CACA105382031":[],"CACA105683671":[],"CACA105513039":["03044343","03044346"],"CACA105444915":["09520753"],"CACA105396663":[],"CACA105307144":["02912351"],"CACA105546957":[],"CACA105386268":["03045342","03043014","03044144","03047604"],"CACA105398335":["03048180","03047816"],"CACA105683670":[],"CACA105375537":[],"CACA105513040":[],"CACA105513043":[],"CACA105556356":[],"CACA105503172":["03026925"],"CACA105470525":["03045450","03041458","03047322","03043134","03040401","03038850","03040578"],"CACA105382030":["02902693","02902695"],"CACA105683231":[],"CACA105513044":[],"CACA105682781":[],"CACA105552617":["11121887","11102806","11102807","11102808","11102811","11102816","11120194","11121886","11102818","11102700","11102819","11102759","11102825","11102831","11102762","11102763","11102764","11121508","11102744","11121115","11122216","11122153","11122154","11120557","11120844"],"CACA105382028":[],"CACA105550537":["03034331"],"CACA105513046":[],"CACA105555042":["03009107","03044093","03009881","03010034","03010036","03011720"],"CACA105449900":["02925378","03014856"],"CACA105679193":["02936529","03038100","03034228","03038101","03034229","03064152"],"CACA105513045":[],"CACA105555314":[],"CACA105502192":["03068651"],"CACA105382027":[],"CACA105382029":["03041524"],"CACA105503167":["02958496","02958209","02958855"],"CACA105321630":["02984583","02961989","02957858","02984584","02959175"],"CACA105469519":["03724229"],"CACA105443943":["02925244","02925254","02961226","02907442","02925246","02925248","02948622","02925249","02925250","02907513","02925252","02949273","02971614","02971615","02969967","02907511","02907514"],"CACA105450981":["03037861","03033106","03033107","03031861","03032390"],"CACA105467320":[],"CACA105463437":["02970571","02957201"],"CACA105556357":["02939298","02939300"],"CACA105557078":["03043933","02940927","03011218","03011220","03011221","03011223","03011930","03011931","03011932","03014878","03043930","03043932","03053182","02940856","03050760","03009930","03011928","03011929","03043847","03043872"],"CACA105468093":["02942331"],"CACA105320213":[],"CACA105559276":["02955688","02912175"],"CACA105467333":["02900489","02900490","02900491"],"CACA105469111":["07920768","07920848","07920795","07920770"],"CACA105553312":["02947778","02936021","02913255","02938099","03055014","03038969","03055839","03055838","03055840","02938096","02938098"],"CACA105465339":["02965907"],"CACA105504939":["02980909"],"CACA105320014":["02922211","03025284","02956714","03040308","02962665","02966837","03024346","03029710","03029713","02964066","03029717","03029718","03029826","03031499","03031507","03043166","03038242","03031829","02959744","02967939","03016241","03016242","03021149","03027014","03029711","03029712","03029714","03029715","02957048","02957051","02964067","03029719","03029822","03029823","03029825","03029602","03029827","03029828","03029829","03031498","03031501","03031502","03031828","03031504","03031505","03031506","03041968","03043165","03014876","03014877"],"CACA105467311":[],"CACA105481568":[],"CACA105556593":["02919037","02919043","02919028"],"CACA105307278":[],"CACA105481569":[],"CACA105481572":[],"CACA105502697":["02942328","02908845"],"CACA105505330":["11102837","11120062","11102845","11102755","11102850","11102854","11102855","11101574","11106195","11102838","11102839","11102619","11102842","11102843","11102844","11102645","11102694","11102848","11120712","11102849","11100262","11102639","11120262","11120112","11100138","11122094","11120040","11122155","11122205","11122206","11102841","11120048"],"CACA105510069":["02939143","02939144"],"CACA105445442":["02983653"],"CACA105481571":[],"CACA105481573":[],"CACA105542585":[],"CACA105681810":[],"CACA105559024":["03717077"],"CACA105449894":["03037262","03037263","03037264","03037265","03037266","02919250","02987999","02988000"],"CACA105444783":["08321612","08303260","08303264","08303212","08303232","08303235"],"CACA105465530":["08300850","08300686","08303370","08300771","08300654","08303369","08303292"],"CACA105556973":["11121656","11122145","11122146","11122202","11122212","11120979"],"CACA105561646":[],"CACA105471547":["02918281"],"CACA105681811":[],"CACA105504602":["03700678"],"CACA105442978":["03022270","02945079","02945421","03017841","02945423","02945083","02945433","02945089","03052488","03041790","02970408","02970411","03034708","02970000","03008526","02970002","03032563","02970008","03041772","03041773","03058924","02986348","03006588","02977425","02977426","03019878","03062902","03062905","03008555","03008556","03009601","03045391","03017741","03028055","03045393","03024926","03034628","03008558","03041789","03039037","03024928","03034630","03009933","03041792","03017743","02977318","03008560","03041771","02977041","03019880","03045399","03052494","03039040","03032529","02977042","03001776","03039041","03028052","02969882","02986829","03024929","02986350","03005350"],"CACA105446164":[],"CACA105450920":["07900874"],"CACA105312554":["07900090","07900920","07900089"],"CACA105444497":["11121656","11102732","11102715","11102716","11102737","11120979"],"CACA105469784":["02912276","02912274","02912275","02912277","02912278","02912279"],"CACA105471654":["03120105"],"CACA105419671":["02935480","02953335","03043660"],"CACA105446370":[],"CACA105465343":["02908013","02968542","02972727","02914840","02950274","02914841","02972641","02973555","02914911","03031214","02914843","02950327","02914845","02950275","02968543","02914916","02942450","02914918","02950970","02952872","02952930","02952931","02954352","02954544","02956646","02956647","02956648","02956649","02956650","02956651","02969953","02957682","02914705","02973791","02958832","02973792","02958833","02958834","02958836","02961045","02961046","02961048","02967181","02966915","02967182","02967220","02966916","02961857","02966983","02967184","02961049","02967185","02967149","02967221","02966918","02961471","02961472","02961473","02961474","02961881","02964222","02964809","02966714","02966998","02966999","02968508","02973114","02952548","02967511","03029800","03035031","02914908","03030598","02914910","02914912","02914834","02950948","02914919","02952491","02914920","02914921","02914922","02914923","02954351","02954543","02914701","02956652","02957681","02958835","02964220","02964223","02966715","03052656","03055384","02966875","02967557","03029799","03060262","03056339"],"CACA105464345":[],"CACA105504572":["02120006","02120298","02120297","02120636","02120009"],"CACA105465808":["03700678"],"CACA105366836":["07901021","07900965"],"CACA105503760":["11121887","11121826","11102615","11102806","11102807","11102808","11102811","11102816","11120194","11121886","11102818","11102700","11102819","11102759","11102825","11102831","11102762","11102763","11102764","11102789","11121508","11121254","11121115","11122216","11120557","11120844"],"CACA105561033":["02912284"],"CACA105420876":["02919730","02951960","02946638"],"CACA105467318":[],"CACA105450023":[],"CACA105463092":["11103834","11103845","11103846","11103847","11103848","11103835","11103850","11103851","11103826","11103838","11103839","11103842"],"CACA105558970":[],"CACA105450268":["08303280","08303284","08303291","08301105","08303303","08303307","08303311","08303321","08303329","08303335","08303343","08303344","08303351","08303354","08303288","08303332","08300741"],"CACA105558299":["08322281","08300641","08300659","08300655","08300269","08303317","08303320","08300425","08303342","08301034","08322285","08303325","08300076"],"CACA105503657":["11102797","11102637","11121799","11102740","11102651","11100159","11102657","11102652","11102641","11102742","11100201","11102655","11120975","11121483","11121123","11121281","11100200","11120280"],"CACA105448225":[],"CACA105559466":["03120430","03120541"],"CACA105463154":["03120433","03120435"],"CACA105510077":["02919726","02919738"],"CACA105449731":["02909806","02952783","02925768","02925772","02925773","02925766","02925775","02925779","02925774","02925777"],"CACA105468329":[],"CACA105556451":[],"CACA105462923":["02988697","02979834"],"CACA105471206":[],"CACA105466751":["02915739","02915742","02915743","02941642","02948165","03002068","03002734","03002967","03005550","03009683","03068427","03068420","03068437","03068438","03068421","03068471","03068470","03068467","03068428","03068446","03068441","03023253","02915749","02915750","02915751","02915752","02915753","02901349","02941916","02943129","02943571","02945497","02945804","02947071","02947233","02946210","02946635","02946636","03002066","03002067","03002966","03005041","03019425","03037380","03037382","03037383","03037384","03054454","03058887","03023254","03015072","02915754"],"CACA105553388":[],"CACA105383389":[],"CACA105447162":["03100509","03100505","03100531","03100511","03100533","03100515","03100536","03100537","03100487","03100517","03100538"],"CACA105687962":[],"CACA105560108":[],"CACA105468487":["03100438","03100440","03100436","03100442","03100021"],"CACA105450649":[],"CACA105466551":["01905719"],"CACA105443895":["02914726","02900083","03033665","03065016","03064300","02942681","02942682","03030555","03031864","03032478","03032479","03032481","03032482","03032483","03032576","03032904","03033202","03033203","03033116","03033204","03040750","03033120","03040751","03066234","03066236","03068940","02914724","03043028"],"CACA105444649":["02910141","02910143","02949197","02957287","02910140","02949882","02957754","02957755","02960783","02960784"],"CACA105447104":["01904608","01904609","01904610","01904611","01904613","01904614","01904615","01904616","01900086","01923511","01904619","01904620","01921516","01921518","01904625","01900084","01904630","01904631","01921520","01904637","01904639","01904605","01904617","01922325","01904607","01922162","01904622","01922163","01904632"],"CACA105443725":["02942965","02942966","02912308","02912309","02942278","02942783","02942784"],"CACA105471501":["02900231","02963169","02942964","02944119","02944133","02944708","02944709","02944716"],"CACA105448217":[],"CACA105553149":["02120006","02100043","02120298","02120297","02120636","02120009","02120243"],"CACA105555048":["02925727","02925731","03022469","02925733","02925734"],"CACA105469515":[],"CACA105465151":[],"CACA105391826":[],"CACA105560050":["02925799","02925805","02925789","02925790","02925792","02950969","02952667","02925800","02925801","02925785","02901076","02901077","02925802","02925804"],"CACA105449088":["01905818","01905835","01905837","01905824","01905827","01905814","01905831","01905833","01905832","01905821"],"CACA105449097":[],"CACA105365152":[],"CACA105466860":["03017760","03017761","03017763","03020125","03017764","03017765","03021190","03021191","03021601","03021882","03024678","03024679","03024680","03026244","03026954","03043827","03040080","03043829","03044048","03043833","02941711","02945457","03019655","03019664","03019665","03019666","03021186","03021188","03026869","03026870","03019657","03043688","03019660","03019662","03021881"],"CACA105553779":["02916983","02916986","02916987","03054890","03036911","03048728","03051991","02916991","03038532","02916996","02918003","03043013","02918039","03040455","02916988","02916985","03043290","02916993","02916998","03040454","03041346","03041347","03041348","03041349","03039181","03022157","03041397"],"CACA105559570":["02925109","02946958"],"CACA105400256":["02917439"],"CACA105557511":[],"CACA105471657":["03044688"],"CACA105464080":["01905378","01905379","01905380"],"CACA105557778":["11103261","11103270","11103257","11103258","11103259","11103260","11103262","11103263","11103264","11103266","11103271","11103254","11103255"],"CACA105445814":[],"CACA105442552":["07900944","07900921","07900922","07900928"],"CACA105557088":["08303223","08303225","08303228","08303240","08303243","08300316","08303247","08303255","08303270","08303273","08303210","08303251","08303367","08303277"],"CACA105445639":["11121887","11120062","11121826","11121800","11102615","11102806","11102807","11102808","11102811","11102816","11120194","11121886","11102818","11102700","11102819","11102759","11102825","11102831","11102762","11102763","11102764","11121508","11120712","11120112","11121254","11121115","11122216","11120557","11120844"],"CACA105467548":[],"CACA105366846":[],"CACA105446383":[],"CACA105447835":[],"CACA105468220":["02918116","02918111","02918117"],"CACA105443254":["06900092","06900086","06900090"],"CACA105503300":[],"CACA105510070":["02937413","02979438","02980118","02968323","02959367","03021552","03023119","03025283","02915724","03022890","02925012","02925001","03020860","03020992","02925002","02938828","03021534","03023118","03023925","03023926","03023927","03023928","03025281","03025282","03032140","02967722","02968198"],"CACA105556264":["02914079","02914082"],"CACA105556038":["02948021","02954065","02954066","02959037","02959493","02959498","02959499","02960576","02960577","02960580","02960632","02960635","02961340","02961374","02962869","02962877","02969878","02972478","02972479","02975282","02975776","02975777","02975778","02975779","02975786","02977709","02977715","02979259","02980437","02980442","02980443","02980444","02980447","02980449","02982204","02982205","02983633","02984157","02925669","02984846","02984841","02984842","02989423","02925671","02967578","03001873","03001862","03002777","03002858","03002859","03002862","03002863","03002864","03002867","03002866","03002872","03020662","03021488","03021133","03022127","03022128","03022129","03027357","03039113","03039114","02925703","02925706","02925710","03022116","03030351","03030353","03030354","03039606","03044810","03044811","03044815","03044816","03020542","02943905","03021039","02961060","03021040","03020543","03025309","03020545","02961056","02961057","02961058","03023288","02969886","03039122","02943693","02984491","02973657","02971002","03020565","02971003","03023289","03028516","02978450","02943697","02984458","02971005","02977947","02981015","02984699","02984461","02984462","02973702","02971060","02981270","02943914","02943916","02961064","02961065","03000855","02943911","02961066","02961067","03044819","02984463","03011922","03023290","02984464","03004597","02964134","02964137","02964145","02962673","02962674","02964157","02964153","03002853","02977039","03001879","03001880","02937173","02901388","03020564","02947522","02947523","02948022","02948025","02948893","02954070","02954074","02954077","02959497","02962850","02962875","02969877","02970472","02969880","02972480","02975782","02975787","02977445","02977713","02979260","02980438","02980441","02980446","02980448","03000758","03001885","03001887","03002870","03002873","03003260","03004166","03005195","03008616","03008617","03008618","03009361","03010463","03011921","03020031","03021036","03022115","03023286","03027343","03027358","03039120","02967485","02985359","03027344","03028514","03028515","03030352","03034453","03034454","03034457","03038254","03038255","03038256","03039604","03039605","03039607","03039608","03041482","03041483","03041485","03041486","03041487","03041488","03044813","03044814","03044817","03044818","02961059","03020544","02981269","03020546","03019551","03008313","02961062","02943530","02984455","02973699","02975517","02984457","02973660","02969887","02973662","02973663","02973664","02943480","02971007","02977040","03044820","03009354","03044821","02964128","02964129","03039609","02962671","03038257","03041493","03041494","03041495","03044823","02962672","03038258","03039610","03041496","03041497","03041498","03041499","03041500","03041501","02964143","03038261","03041502","03041503","03041489","03038262","03041490","03038263","03038264","03039611","03041492","03005287","02977037","03005318","03021012","02977943","02945125","02969884","03008613"],"CACA105560580":[],"CACA105445018":["02910700","03047307","03048188","03043974","02944850","03032676","03030985","03030986","03034961","03036883","03036884","03038104","03038105","03038106","03038107","03043977","03038108","03043978","03043979","03038109","03048179","03039857","03050549"],"CACA105554187":["02942117","02951043","02908903","02908912","02963286","02963287","02963288","02963289","03058474","02960335","02944448","02960336","02954280","02908921","02944225","02900087","02944398","02908925","03058472","03058496"],"CACA105441949":["02921621","02921623","02921625","02954083","03025229","02962766","02958413","02958415","02901399","02941701","02947044","02958073","02958074","02958075","02943358","02947045","02941698","02946416","02974742","02941693","02946417","02941700","03021979","03022874","02955549","02955547","03024514","03025228","02974740","02955548","02958416","02958798"],"CACA105318946":["11100665","11120768","11120774"],"CACA105466340":["07901017","07900943","07900908","07901028","07900913","07900947"],"CACA105502481":["02923868"],"CACA105365817":["02908750"],"CACA105502571":["08301338","08301339","08301340","08301341"],"CACA105556252":[],"CACA105552324":["02950199","02957968","02948800","03024916","02951892","02952446","02952447","02952448","02952694","02953375","02953378","02966064","02966065","03003263","03015039"],"CACA105557375":["02947778","02936021","02913255","02938099","03055014","03038969","03055839","03055838","03055840","02938096","02938098"],"CACA105556867":["02941270","02943463","02969178","02971232","02986851","02985037","02986822","02941812","02971237","02971238","02971241","02985059","02986823","02971242","02986857","02986864","02976606","02985039","02986859","02986825","03037259","02973738","02941741","02971236","02962261","02982409"],"CACA105461915":[],"CACA105365158":["01905151","01905152","01905163","01905155","01905164","01905147","01905150"],"CACA105445433":[],"CACA105445851":["02938553","02981007","02981008","03016443","03049803","03053093","03054103","03053095","02938554","03018641","02953292","02932899","02983237","02937432","03034062","03035340","03016307","03017451","03022833","03018826","03022761","03030231","03042287","03049060","03016305","03060424","03026816","03032129","03032130","03032131","02946741","03039796","02952260","03039797","02947368","02952261","02947369","02948549","02979255","02948550","02948551","02981006","02981122","02985390","03016444","02943207","03031773","03016445","03016446","03016447","03031552","03032132","03042889","03005267","03042890","03042891","03042892","03042893","03018642","03029210","03018643","03018644","03018645","03025608","03019507","03019508","03004480","03034061","03032133","03051435","03039801","03042894","02950916","02952131","03037188","03005268","03037227","03037228","03051438","03037229","02951910","02952134","02952135","02952136","02979251","03035335","03051069","03035337","03035338","03036438","02979252","03035339","03035341","02979254","03055465","03027548","03036915","03049059","03034656","03034657","03017452","03018827","03018828","03020337","03024936","03039748","03016234","03016304","03016306","03042288","03045482","03050020","03052213","03062276","03062277","03062278","03060914","03052212","03060924","03060919","03060916","03062274","03062275"],"CACA105367208":["02947838","02954449","02954450","02949244","02953009","02954355","02954356","02954359","02954358"],"CACA105463079":["02925208"],"CACA105466272":[],"CACA105418691":["03100509","03100511","03100486"],"CACA105560682":["03100505"],"CACA105379271":[],"CACA105469927":["02942944","02940867","02942936","02942945","02956644","02957541","02959450","02960781","02960782"],"CACA105447054":["02960128","03018994","02960005","03039526"],"CACA105503899":[],"CACA105420880":[],"CACA105464472":["03026956","02979496","03027785","03009474","03026979","03029096","02918012","02918014","02918015","02918016","03009475","03025221","02918021","02918022","03010346","03026898","03029477","02918027","03010347","02918032","03019487","03025041","03022906","03017322","02918034","03040582","03040583","03042973","03042974","03042975"],"CACA105559787":["02912116","02912117","02912118","02912113","02912114","02912120","02912121"],"CACA105466854":["01905952"],"CACA105465106":["03016772","03020871"],"CACA105312562":[],"CACA105462700":[],"CACA105680131":["02911011","02911087","02909662","02911168","02911169","02911020","02911098","02911171","02956014","02911230","02911021","02911172","02951260","02911100","02945339","02911101","02911233","02911173","03024196","02941336","02964772","02911028","02911103","02911029","02911104","02945243","02951207","02959441","03034446","02909972","02911031","02953419","02911012","02911032","02911033","02911109","02945319","03029253","02911110","02945171","02945234","02945241","02911112","02911077","02956012","02911038","02911080","02956013","02959442","02986345","02911222","02911116","02911117","02986344","02911119","02958009","02947234","02911042","02911122","02958006","02971547","02945321","03045801","02911014","02911247","03037109","02911127","02950287","02911129","03037210","02911130","02945361","03005742","02969954","02911131","02911132","02911015","02911091","02913353","02913406","02913344","02913356","02913357","02911134","02913376","02913345","02911255","02911136","02913378","02913362","02913363","02913380","02984872","02911054","02911139","02913384","02911140","02965844","03033088","02911141","02911057","02911142","03034642","02911092","02911143","02911144","02911145","02986347","02911060","02968743","02943573","02959440","02911153","02911064","02911066","02911157","02911158","03037821","02911160","02911161","02911162","02911069","03034626","02911167","02909671","03007898","02965847","03034841","03051649","03034125","02911238","02972657","02965845","02945813","02945320","03034898","02986346","02911224","02972659","02971548","03037251","03029254","02913407","02913360","02913377","02913361","02969543","02913382","02978448","02913385","02969955","03018497","03047321","03017998","03029169","03032577","03037728","03044231","03032339","03028483","03044599","03034126","03054764","03032578","03029144","03042093","03032959","03033089","02964770","02964771","03054763"],"CACA105450028":[],"CACA105464336":["02941254","03006503","03006516","02962782","02962783","03024868","03039984","03011775","03039985","03011760","02923164","02960099","02923167","02963615","02963616","03002781","02963620","03028031","03020423","03015292","02963626","02960102","02962792","02923174","02962794","02963629","02960105","03027303","02962795","02962796","03009331","02969897","02963617","03013147","03012940","02963642","03013149","03012579","02947658","02947408","02963643","02960107","03012583","02960109","03015297","03004233","03012586","03027304","03007518","03007514","03012591","03027305","03012947","03035659","03030859","02923188","03038095","02923210","03009001","03011046","03011047","03009005","03011050","03011051","03011057","03014838","03014841","03033612","03023587","03024867","02945342","03007509","02923276","03011761","03009333","02960096","02960097","02985445","02960101","02967576","03011792","03027302","03035742","03028420","03011793","03011766","03011794","03011795","02963614","03006821","02945035","02948581","03033555","03015291","02963621","02963622","02963623","03033500","03039986","03019625","03023589","03033611","02962793","03012573","02963627","03012574","02963630","02963631","02963632","02963633","03020424","03033501","02963634","02963635","02963636","02962797","02963639","03012577","03012937","03028415","03032572","02969893","02963641","03013148","03032573","03020425","03032579","03023584","03033502","03020426","03012581","03012582","03015295","03032574","02960110","03032575","03033503","03004096","03004097","03004098","03004099","03004100","03004232","03004924","03020427","03013152","03012944","03004932","03008826","03004933","03025858","03007516","03027955","03012590","03007513","03023585","03034828","03013525","03015299","02989191","03013660","03013155","03035660","03035661","03035662","02923185","02923186","03022166","02923211","03022167","03008998","03008999","03011043","03009002","03009003","03009004","03012949","03014869","03023581","03023582","03016397","03018992","03014871","03014872"],"CACA105553160":[],"CACA105465877":[],"CACA105465419":[],"CACA105442715":[],"CACA105447666":["02918068","02918053","02918076","03037954","02918042","02918043","03017747","03025042","03032443","02918048","03018762","03025043","03029349","03025060","03035394","03021421","03025044","02918071","03021168","02918044","02918051","02918052","02918054","02918046","02918057","02918073","03036580","02918074","02918075","03039554","03037401"],"CACA105450887":["02918004","02918005","02916997","02918006","02918011","03037391","03038796","03039187","03009335","03009337"],"CACA105505567":["02916983","02916986","02916987","03054890","03036911","03048728","03051991","02916991","03044426","03038532","03053396","02916996","02918003","02918004","02918005","03026956","03043013","02918039","03040455","02946951","02947362","03033731","03042188","02953853","02979496","02916988","02916985","03043290","02916993","02916997","02916998","03027785","02918000","02918001","03009474","02918006","03026979","03029096","02918011","02918012","02918014","02918015","02918016","03009475","03025221","02918021","02918022","03010346","03026898","03029477","02918027","03010347","02918032","03019487","03025041","03022906","03017322","02918034","03037391","03038796","03040582","03040583","03040454","03041346","03041347","03041348","03041349","03040643","03040874","03039181","03042973","03042974","03042975","03039187","02918041","03009335","03009336","03009337","03022157","03041397"],"CACA105442285":["02960214","02965292","02963536","02965291","02960211","02960212","02960213","02916108"],"CACA105552573":["02969053","02969183"],"CACA105462157":["11120661"],"CACA105441971":[],"CACA105462886":["03046960","02956788","02974270","03000190","02974275","03030467","03046957","02937603","03042958","02971386","03039804","02973157","02958332","03040404","03040405","02959444","03042955","03033505","03037388","02961557","03042956","03037386","02965874","02973156","02973118","02973119","03039802","03039803","03023117","03059367","03062279","03056992","03022786","03027402","03062051","03063366","03060911","03027547","03062038","03062039","03060910","03056461","03060912","03053195","03049318","03053196","03056462","03046707","03021388","03055469","03059366","03059368","03062273","03042290","03045523","03049319","03053197","03056463","03059372","03049061","03055700","03064733","03053399","03053400","03049062","03042291","03042292","03059520","03063558","03063559","03046708","03042293","03022183","03022184","03027385","03019984","03039749","03022763","03022790","03022789","03039750","03039751","03039752","03039753","03039754","03021183","03022185","03022186","03062034","03022765","03022788","03064644","03059458","03059467","03059459","03062253","03059546","03061965","03062256","03061973","03034658","03034660","03042289","03042702","03042703","03067142","03067139"],"CACA105561523":[],"CACA105449692":["03701191","03701192","03701195","03701197","03701198","03701203","03701206","03701207","03701209","03701225","03701214"],"CACA105446551":["03701210"],"CACA105445443":["07900932"],"CACA105447935":["02913538","02913539"],"CACA105465006":["02900904","02904004","02904006","02904007","02904005"],"CACA105446889":["02962838","02939694","02939696","02939697"],"CACA105467314":[],"CACA105464801":["03006815","03020592","02951815","02972462"],"CACA105558641":["02937413","02979438","02980118","02968323","02959367","03021552","03023119","03025283","02915724","03022890","02925012","02925001","03020860","03020992","02925002","02938828","03021534","03023118","03023925","03023926","03023927","03023928","03025281","03025282","03032140","02967722","02968198"],"CACA105560157":["11121880","11102600","11121875","11120697","11102627","11102593","11102594","11121876","11102595","11121877","11102735","11121878","11102596","11102736","11102601","11121879","11102626","11102603","11120102","11120520","11120552","11120211","11120230"],"CACA105321784":["11102797","11102637","11121799","11102740","11102651","11100159","11102657","11102652","11102641","11102742","11100201","11102655","11120975","11121483","11102744","11121123","11121281","11122153","11122154","11100200","11120280"],"CACA105471280":["03100474","03100389","03100386"],"CACA105463085":["02945147","02941309","02941564","02964088","02941978","02968834"],"CACA105503011":[],"CACA105390793":[],"CACA105447581":["01905898","01905880","01905881","01905882","01905885","01905900","01905897","01905895"],"CACA105471540":["01905915","01905898","01905880","01905881","01905882","01905885","01905900","01905910","01905912","01905897","01905895"],"CACA105392156":[],"CACA105502547":["02912624","02912625","02912626","02912627"],"CACA105467825":["02949289","02947366","02959346","02948371"],"CACA105466110":["02912198","02972753"],"CACA105462924":["02912305","02912306","02912307","02942801"],"CACA105557075":["02925322","02925323","02925324","02925326","02925327","03041392"],"CACA105470732":["03022890","02938828","02967722","02968198"],"CACA105552006":["03100477","03100391"],"CACA105387573":["02967990","02937179","02909546","02937201","02937203","02937204","02937205","02937206","02937198"],"CACA105391823":[],"CACA105450784":["01905780","01905783","01905768","01905773","01905767","01905777","01905763","01905769","01905762","01905895","01925366"],"CACA105443688":[],"CACA105555581":[],"CACA105392155":["02951262","02945286","02943581","03036284","02909916","02915845","02901879","02915852","02909507","03007968","03006153","03005403","02958005","02909919","02956009","03035715","02915833","02915837","03036283","02915841","02909925","03063566","03029268","03037858","02909873","03005402"],"CACA105400257":["02901848","02902693","02901855","02901882","02901980","02901864","02901983","02901984","02901877","02901878","02901870","02901881","02902695","02901858","02901843","02901850","02901874","02909513","02901979","02901863","02901866","02901869","03042565","02901871","02901880","02901873","03053768","03062766"],"CACA105451679":[],"CACA105465798":["02974716","02912643","02912644"],"CACA105443980":["02914054","02987403","02985330","02985331","02914048","03002050","02914051","02987404","03000784"],"CACA105502275":["02912202","02959645","02978279","02978280","02974312"],"CACA105443442":["02918041","03009336"],"CACA105401296":["02938553","02981007","02981008","03016443","03049803","03053093","03054103","03053095","02938554","03018641","02953292","02932899","02983237","02937432","03034062","03035340","03016307","03017451","03022833","03018826","03022761","03030231","03042287","03049060","03016305","03060424","03026816","03032129","03032130","03032131","02946741","03039796","02952260","03039797","02947368","02952261","02947369","02948549","02979255","02948550","02948551","02981006","02981122","02985390","03016444","02943207","03031773","03016445","03016446","03016447","03031552","03032132","03042889","03005267","03042890","03042891","03042892","03042893","03018642","03029210","03018643","03018644","03018645","03025608","03019507","03019508","03004480","03034061","03032133","03051435","03039801","03042894","02950916","02952131","03037188","03005268","03037227","03037228","03051438","03037229","02951910","02952134","02952135","02952136","02979251","03035335","03051069","03035337","03035338","03036438","02979252","03035339","03035341","02979254","03055465","03027548","03036915","03049059","03034656","03034657","03017452","03018827","03018828","03020337","03024936","03039748","03016234","03016304","03016306","03042288","03045482","03050020","03052213","03062276","03062277","03062278","03060914","03052212","03060924","03060919","03060916","03062274","03062275"],"CACA105447934":[],"CACA105556304":[],"CACA105443940":["03030964","03030246","03033780","03033781","03023746"],"CACA105557543":["03100383","03100384","03100346","03100473","03100385","03100024","03100341","03100476","03100352","03100390","03100470"],"CACA105687961":[],"CACA105465338":["02905307","02905308"],"CACA105447247":["02914893","02914896","02914897","02914886","02914892","02914885","02900901"],"CACA105561682":["01905784"],"CACA105380473":["02915043","02952376","02915846","02915830","02915832","02915834","02915839","02915851","03037987","02915831","03033492","02915835","02915836","02915838","02915840","02915842","03035840","02915843","02915844","02915847","03036245","02915850","03000416","02943039"],"CACA105471549":["01905959","03100002","01905949","01905956"],"CACA105451670":["02942277","02912299","02912300","02912301","02912304"],"CACA105462607":[],"CACA105505237":["03006598","02962771"],"CACA105312779":["01904608","01904609","01904610","01904611","01904613","01904614","01904615","01904616","01900086","01923511","01904619","01904620","01921516","01921518","01904625","01900084","01904630","01904631","01921520","01904637","01904639","01904605","01904617","01922325","01904607","01922162","01904622","01922163","01904632"],"CACA105448699":["02912293"],"CACA105465534":[],"CACA105503012":["02910852","02900228","02900230"],"CACA105466738":[],"CACA105559738":["02932910","02932911","02919377","02919353","02919357","02919358","03003995","02919363","02919365","03035340","02932909","02919369","02947369","02919371","02919372","02919374","03031773","03031552","02919355","03029210","03040955","03025608","03034772","03040482","02919364","03035335","03051069","03035337","03035338","03036438","02919366","03035339","03035341"],"CACA105415482":["02938260","02941453"],"CACA105469317":["03020567","03005833","02971557","03011935","03040807","03040808"],"CACA105471273":["03713468","03713341","03713453","03713459","03722303","03713441","03723533","03723252","03724329","03713328","03724117","03724069","03724051","03724028","03724063","03724213","03724050","03730055","03713330","03721367","03721694","03721695","03714162","03714305","03713935","03721723","03713938","03713939","03713497","03713498","03713943","03713500","03713944","03714252","03714254","03714255","03721692","03713950","03714197","03714198","03722372","03722071","03714165","03714277","03713918","03723550","03714296","03723546","03722973","03723251","03724162","03713319","03714193","03730075","03724107","03730555","03713329","03724020","03730324","03730088","03721368","03713494","03713495","03713496","03713916","03713942","03706373","03723543","03721366","03724302","03724157","03724218","03724303","03723255","03730553","03722930","03723513"],"CACA105552116":["02952628","02952629","02964336","02954913","02955193","02964338","02964340","02923949","02923951","02953758","02954908","02964335","02955192","02964337","02923948","02923950"],"CACA105502213":["02936007","02936008","02968171","02936010","02968836","02936002","03042972"],"CACA105557365":["03010422","02964057","02967398","02967410","02967411","02967415","02968145","02970218","02974101","02975284","02975346","02985025","02989842","03007303","03007304","03026595","03026597","03027239","03069668","03013560","03036162","03054312","02964479","02967392","02967393","02967397","02967400","02967409","02967413","02967416","02968146","02968156","02974102","02974103","02989840","03007301","03026596"],"CACA105367222":["02908886"],"CACA105443727":["02910313"],"CACA105450133":[],"CACA105552989":["02901405","02941654"],"CACA105468293":["02925318","02965851","02925316","02925317","02925320","02965595"],"CACA105468909":["02971751","02969661","02901194","02977007","02975575","02977011","03010361","02965080","02988826","02935842","02953038","02950089","03001445","03001448","03001450","03025749","02962038","02973681","02967241","02983491","03001707","03003554","03003557","03018797","03015001","03038757","02955203","02945102","03019877","03043838","03062001","03055811","02988815","02988816","03005282","02965453","02965454","02969660","02968684","02968685","02968687","02968689","03002755","02975572","03009787","03020766","03008962","02977010","03020770","02979973","03025764","02985095","02980453","02988825","02988819","02988821","03044809","02935844","02901395","03020762","03043011","02960727","03001443","02951435","03039737","03020763","03039738","02973680","02967240","03039602","02983487","02980456","03007737","03020765","02935861","03038474","03038475","03018776","03025767","03018777","02979719","02962039","02983489","02965391","03007738","02975245","03003552","03039739","02943087","02967242","02953048","02980763","03018779","02978752","02965081","03038480","03043012","03002698","02975246","03018773","03018774","03025765","03038477","03011579","03020771","03020828","03014998","02965449","03020772","03020773","02945097","02955199","03019876","02955200","02955202","02946669","03016233","02945685","03020774","02965459","02945104","03031935","03038438","03043709","03043706","03040284","03043710","03043711","03040285","03010419","03010418","03043712","03040286","03043707","03040287","03043708","03040288","03010416","03055295","03055870","02965450","02965452"],"CACA105553384":["02962963","03005461","03007498","03007499","03007500","03010482","03041364","03041369","03041370","03041365","03041366"],"CACA105442678":["01901754","01901760","01901741"],"CACA105556258":["02914054","02987403","02914048","02914051","02987404","03000784"],"CACA105441973":["02915055","02938810","02959895","02982531","02982532","02982533","02938808","02938341","02915054","02902327","02938343","02964939","03027549","03030230","03030410","03034653","02964436","02964437","02964950","02965083","02965244","02938402","02938403","02938404","02938807","02959896","02982527","02982528","02959897","02960961","02982529","02960962","02982530","02967766","03039485","02982534","03039481","02938811","02984138","02984140","02938809","02960963","02962377","02980761","03062243","03062236","03069176","03069360","03065310","03065184","03069273","03065319","03065185","03069275","03065313","03065188","03066885","03065316","03065186","03065321","03069283","03069285","03069279","03066869","03066844","03065187","03065317","03062237","03066843","03069281","03066886","03066764","03065312","03069178","03069177","03069181","03069180","03069179","03069277"],"CACA105318941":["02915724"],"CACA105316980":["03711684","03711692","03721807","03722336","03711693","03711689","03722357"],"CACA105559028":["02921603","02921608","02921611","02941314","02956789","02921598","02958176","02958177","02921602"],"CACA105554966":["03027319","02941515","03062164","02905571","02905572","03057047","02905574","02905578","02905580","02905582","02905583","02905586","02941085","03033573","02945462","02945463","02948533","03057048","02905500","03027863","03039784","02923010","02905505","02945459","02962669","02962411","02949421","02905509","02923014","02949423","03040013","03004450","02919037","03004452","03019638","02974746","02982523","02955500","02923941","02919043","02932868","02978865","03008656","03001525","02977565","02905528","02905529","02986576","02987753","02987633","02937345","02905532","02943947","02905537","02985542","02974726","02974727","03004462","03006253","02905541","02941077","02905486","03005937","02905548","02948685","02943948","03006585","02905554","02905556","02905559","02932869","03011487","02905563","02949844","03013327","02905569","02905570","03026312","02988401","02988408","02971403","02941872","03006003","02941874","03011161","02921923","03012200","02921924","03026330","03012153","02941577","02962883","03025118","02941856","02921940","02962780","03001179","03009536","03004275","02921958","03009531","03009524","03022526","02962719","02951806","02946785","02976761","02950080","03028414","03009520","02943592","03008322","02985711","03009519","02979884","02971653","03005065","03033609","02971655","03042962","03020311","02973158","03004303","02979886","03008326","02971670","02943603","02979887","03004281","03022084","02979889","03005072","03008328","03002916","02971674","03009518","02982635","02950082","03009517","03009526","03024865","03004414","02941984","02923024","03033495","03011514","03011603","03033498","03011738","03008089","03007164","02921840","03012132","02943110","03009452","03000862","03003843","02985715","03040063","03013853","02979892","03010973","02989691","03010977","03000867","02976765","02986107","03010837","03007674","03010838","03010980","03013848","03010982","02943623","03000868","03027791","03010984","03020320","02986122","03001744","02986124","03010855","03068865","02988523","02988524","02989699","02989700","02989702","03012959","02988529","03012767","03012962","03001746","03012733","03012769","03012761","02988534","03012183","03012764","03012765","02988538","03012184","03012185","02986702","02947611","03012189","03001001","03012190","03012191","02960526","02988542","03004865","02985723","03013184","02986704","03004866","03020342","02971399","03012194","03012364","03018201","03031830","02985727","03012366","03004867","02986707","02983045","03002287","03004869","02988556","03027904","03012376","02983046","03004871","03012377","03001750","02985732","03012381","03013064","03027905","03026897","03040070","02988560","03001401","02960529","02901209","02943012","02966165","02921983","02921985","02960531","03032953","03032954","02955460","02955461","02955462","02968528","02941512","02985549","02953228","03022364","02954570","02954571","02954572","02954573","02954574","02954575","02955459","03023610","03025107","03062496","03062498","03027320","02941081","02974752","03013330","03013331","03021139","02901039","03013332","03020578","02941516","02941517","02941083","02974816","02974817","03019639","02974818","02970501","03063785","02970502","02941511","02970504","02948534","02974819","03058423","02962412","02951805","02951807","03039783","02974803","02919028","02980760","02945458","02974805","03020492","02962668","02974807","02970505","03020579","02948530","02974808","03040012","02923015","03019637","02974809","03027864","02970508","03004087","02983009","02989219","03010195","03004453","03007184","03012085","02970510","02977720","03004456","02977723","03001329","03004458","03021734","02982058","02988194","02987751","02970511","02982051","02974810","02974811","03007182","03006252","03013400","02979910","03011560","02980764","02979914","03013401","03011565","03011889","02989712","03025345","03025346","03025347","03006304","03006303","03013362","03011462","03011463","03013328","03026313","02971414","02976423","02971416","03009514","03007666","02941487","02921921","02969667","02954113","02941402","03039780","03009523","03016733","03008341","02945345","02951808","02943589","03002907","02979880","02962721","02943591","02951809","03004278","02982631","03008321","03005063","02970061","03005064","02970062","03002909","02970063","03016734","03004279","03002910","02971654","02971656","03005066","03005067","02979885","03020312","02971659","03021724","02971665","02947754","02971667","03005069","03042792","03020314","03004280","03002914","02971672","03013723","03004282","03018025","03005070","02971673","02943104","03020315","03004284","02974400","02979890","03005073","03018198","03005074","02971678","03005075","03013724","03008339","02971686","02923083","02971688","03012129","02974563","03039988","03006216","02974579","02947640","02901037","02961765","03000860","03001321","02947757","03001322","02941405","03004449","03011604","02989688","03012131","03000861","03022107","03001325","03004448","03011606","03040064","03000865","03010974","02989690","02921844","03011138","02943112","02986110","02950393","03003845","03011741","02986114","03021727","03020318","03021725","03010849","03001743","02950392","03011620","02986121","03010851","03011018","03010852","03011743","03021726","02986125","02989698","03001745","03007673","02986117","03012175","03011020","03010856","03012965","03003848","03018199","03012726","02974659","02986126","02974663","03005078","03012179","03005080","03000997","03012785","03018200","03008333","02988533","02971396","02971397","03013066","03007672","03013133","03012788","02960524","03012766","03013134","03013135","03002281","02985722","02988541","03018026","03013180","03013061","02988543","02978541","03007671","03012192","03002903","03007889","03009450","03004491","03002284","02985724","03020343","02988546","03014500","03027902","02985726","02988547","03012362","03012363","02983043","03015406","03013062","02983044","03001747","03018027","03012365","02985728","03012367","02988549","03024866","03040068","03018028","03040069","02988553","03012369","02985729","03012371","02988554","03004868","03014501","03013185","03012373","02988555","03001748","03001749","03012375","03027300","03031831","03018029","03004870","03040116","03042793","03007668","03012378","03004492","03020346","02983047","02986708","03014504","03001751","03012380","03015415","03004873","03001753","03013065","03014505","02988559","03035655","02988561","03004874","02986709","03035657","03021336","02943639","02947410","02943021","02901031","03032949","03032952","03032956","03032957","03032958","03030860","03011099","03030861","03011092","03022529","03018536","03018539","03018540","03018542","03018543","03023795","03011528","03016609","03033517","03016771","03012383","03012384","03012385","03016610","03012389","03012390","03012391","03016762","03014420","03018639","03011526","03014421","03014422","03014424","03014427","03042795","03011527","02973246","02982925","03065899","03023583","03014514","03011856","03014519","03038179","03038180","03065673","03023745","03034614","03050233","03056273","03034615","03034616","03034617","03034618","03034619","03069529","03069062"],"CACA105445326":["02918218","03046705","02918234","03032444","02918220","03040323","02918228","02918229","02918222","02918223","02918224","02918226","03040118","03040119","03040078"],"CACA105552325":["02959707","02976547","02959695","02959711","02959696","02959712","02959697","02959698","02959699","02959714","02959715","02959702","02959716","02959701","02959703","02959718","02959705","02959719","02959706","02959704","02959708","02959709","02959710","02961572","02961573","02961831"],"CACA105445447":["02920759","02910960","02920749","02920750","02904120","02920752","02957991","02920761","02955424","02920754","02920760","02985277","02920764","02920781","02920746","02920765","03045315","02920767","02920755","02920756","02920758","02920780","02920782","03042359"],"CACA105450896":["02950253","02913273","02951006","02951991","02952766"],"CACA105449955":["02912451","03054997","02912452","02912460","03021479","03021485","03016625","03021487","03017948","02957339","03021480","03021482","03021484","03016731","03016627","03016628","03017949","03016629","02912449"],"CACA105448628":["02913946","02954862","02913947","02957916","02913948","02957917","02957918","02961392","02955949","02955938","02913950","02962132"],"CACA105415500":["03027319","02941515","02905571","02905572","03057047","02905574","02905578","02905580","02905582","02905583","02905586","02941085","03033573","02945462","02945463","02948533","03057048","02905500","03027863","03039784","02923010","02905505","02945459","02962669","02962411","02949421","02905509","02923014","02949423","03040013","03004450","02919037","03004452","03019638","02974746","02982523","02955500","02923941","02919043","03008656","02905528","02905529","02937345","02905532","02943947","02905537","02985542","02974726","02974727","03004462","03006253","02905541","02941077","02905486","03005937","02905548","02948685","02943948","03006585","02905554","02905556","02905559","03011487","02905563","02949844","03013327","02905569","02905570","03026312","02941872","02941874","03012200","03026330","02962883","02962719","02951806","02923024","03008089","03007164","03012132","03003843","02955460","02955461","02955462","02968528","02941512","02985549","02953228","03022364","02954570","02954571","02954572","02954573","02954574","02954575","02955459","03023610","03025107","03027320","02941081","02974752","03013330","03013331","03021139","02901039","03013332","03020578","02941516","02941517","02941083","02974816","02974817","03019639","02974818","02970501","03063785","02970502","02941511","02970504","02948534","02974819","03058423","02962412","02951805","02951807","03039783","02974803","02919028","02980760","02945458","02974805","03020492","02962668","02974807","02970505","03020579","02948530","02974808","03040012","02923015","03019637","02974809","03027864","02970508","03004087","02983009","02989219","03010195","03004453","03007184","03012085","02970510","02977720","03004456","02977723","03001329","03004458","03021734","02970511","02974810","02974811","03007182","03006252","03013400","02979910","03011560","02980764","02979914","03013401","03011565","03011889","02989712","03025345","03025346","03025347","03006304","03006303","03013362","03011462","03011463","03013328","03026313","02954113","02951808","02962721","02951809","02974400","03012129","03039988","03006216","02901037","03001321","03001322","02941405","03004449","03012131","03022107","03001325","03004448","03023795","03016771","02973246","02982925","03065899","03023583","03014514","03011856","03014519","03023745","03069529","03069062"],"CACA105554730":["02947526"],"CACA105504241":[],"CACA105469067":["02985942"],"CACA105467818":["11104079","11104080","11104081","11104082","11104083"],"CACA105466369":["11101439","11101447","11101448","11101440","11101441","11101442","11101444","11101445","11101446"],"CACA105554346":["02964856","02965377","02971354","02978520","02967016","03011692","02943322","02943483","02945174","02965709","03013007","02955220","02961444","02965710","02982695","03005635","03007523","03007524","03008620","03011696","02913143","03008763"],"CACA105556308":["03035134","03024481","03023271","03025632","03040805","03025815","03027376","03053082","03033105","03027378","03003410","03024170","03027197","03024420","03026457","03026422","03035436","03026512","03024423","03026459","03035437","03024488","03024833","03024489","03025247","03023284","03026462","03025249","03035439","03003649","03025239","03023285","03035443","03026466","03026468","03027098","03027970","03026349","03027979","03025235","03063800","03026847","03012008","03001333","03024472","03026848","03033283","03025932","03027371","03024476","03024416","03041413","03008365","03027374","03036212","03027375","03027377","03025816","03024483","03063809","03024828","03024484","03023873","03024139","03023935","03026854","03033738","03027379","03010829","03027380","03027194","03025817","03027195","03027196","03024168","03024486","03024140","03024831","03026856","03026419","03026857","03025636","03005295","03027198","03041052","03024829","03023941","03024419","03023275","03026456","03025244","03027200","03025821","03027202","03024141","03024421","03023277","03024422","03026458","03025245","03026423","03025246","03027203","03025823","03024171","02957256","02958602","03024424","03023280","03023281","03026461","03026037","03035438","03023283","03003460","03003461","03003463","03026465","03043543","03025265","03026042","03025266","03027966","03006771","03027969","03008458","03027971","03027972","03027102","03006630","03040803","03029819","03027973","03027974","03027975","03003399","03027976","03027978","03025026","03025230","03006631","03003401","03003403","03003402","03035938","03027701","03003016","03027702","03025231","03041412","02961400","03006633","03003020","03027705","03038901","03027706","03027111","03025925","03025233","03025234","03025034","03025035","03004072","02961401","03003405","03012003","03012004","03027414","03027415","03050183","03024479","03035232","03025236","03025627","03041050","03040804","03033282","03012006","03003025","03010828","03012007","03003024","03027417","03012010","03036210","03027418","03027419","03030940","03024826","03024414","03024138","03024473","03024480","03024415","03026849","03025630","03051290","03012009","03003407","03003026","03026680","03002999","03027423","03025814","03023868"],"CACA105559650":["03033739","03046355","03032874","03035550","03032875","03041818","03041820","03042126","03033743","03041840","03041843","03041845","03048513","03041848","03042106","03042107","03044393","03050167","03044395","03066118","03038550","03044405","03044406","03010879","03044417","03064894","03045065","03044419","03044422","03045148","03066356","03066359","03027999","03030009","03028002","03030010","03028004","03030011","03029918","03029919","03028247","03028250","03035795","03065629","03065630","03065617","03066104","03066035","03066034","03066107","03066101","03066103","03066224","03066054","03066102","03066222","03066221","03066117","03066120","03066123","03067112","03067122","03066600","03067111","03067110","03066619","03066625","03067032","03066615","03066636","03066536","03066566","03066327","03042914","03042915","03027501","03066105"],"CACA105443261":["02915603","02915605","02967387","02967389","02915594","02915596","02915597","02915598","02915606"],"CACA105505326":["02912098","02974823","02962384","02961447","02912099","02961449","02962385","03023921","02912100","02912101","02956498","02958874","02966925","02969621","02969622"],"CACA105557161":["02914073","02966994","02914071"],"CACA105561702":["02959841","02959842","02959847","02959848","02959845"],"CACA105481567":[],"CACA105542586":[],"CACA105559229":[],"CACA105560432":["11102797","11102637","11121799","11102740","11102651","11100159","11102657","11102652","11102641","11102742","11100201","11102655","11120975","11121483","11121123","11121281","11100200","11120280"],"CACA105450922":[],"CACA105463107":[],"CACA105557464":["11102734"],"CACA105471281":["02966338"],"CACA105561581":["03052559"],"CACA105466351":[],"CACA105558297":["02940660","02942008"],"CACA105321631":[],"CACA105502677":["02947387"],"CACA105464115":["03120417","03100046","03100049","03120381","03120393","03120394","03120405","03120406","03120418","03100050","03100052","03100054","03100055","03120407","03120408","03120382","03120395","03120409","03120419"],"CACA105465076":[],"CACA105442059":[],"CACA105681809":[],"CACA105462071":["11103214","11103215","11103216","11103217","11103219","11103220","11103221","11103222","11103228","11103239","11103209","11103210","11103211","11103212"],"CACA105505616":["11103805","11103818","11103820"],"CACA105466101":["03706222","03713468","03714305","03714277","03714296","03724157","03723255"],"CACA105447986":["03717080"],"CACA105447489":["08303295","08303327","08303348","08300656","08303331"],"CACA105449083":["11121887","11102806","11102807","11102808","11102811","11102816","11120194","11121886","11102818","11102700","11102819","11102759","11102825","11102831","11102762","11102763","11102764","11121508","11121115","11122216","11120557","11120844"],"CACA105447584":["02952502","02951315","02951995"],"CACA105463434":["11102789"],"CACA105447159":["03100233","03100234","03120540"],"CACA105470735":["02959916","02937678"],"CACA105502696":["02908858","02908842","02908843","02908861","02908862","02908863","02908850","02908867","02908868","02908869","02908870","02954752","02908851","02908852","02908853","02908854","02908856","03001792","03023488","03031927"],"CACA105555495":["02929277","02929278","02929280","02929273","02929275","02929274"],"CACA105503292":[],"CACA105391849":["03042555","03054786"],"CACA105465652":["02976340"],"CACA105446533":["02916040","02916041","02916042","02954121","02916043"],"CACA105371055":["02989355","02989356","03014855","03007427","02972287","03013584","02921267","02921271","02921276","03003189","02972290","02989346","03001819","03000570","03006366","03011936","03000684","03013632","03003185","03014858","03007297","03026515","03037258","03032331","03031542","03031600","03031484","03041396","03031601","03038651","03003181","03018647","02969751","03037257","03000554","03031450","03031832","02983568","03031936","03031663","03038620","03000556","03000557","02989874","03000271","03000224","03000288","03000275","03000159","03000558","02970686","03050397","03030045","03003187","03003190","03018099","03013586","02970687","02970688","03013629","03013631","03006732","03008820","03001867","03018101","03050398","03043300","03006347","03018100","03013634","03002806","03037256","03041394","03043291","03043292","03038569","03031411","03032326","03031412","03032327","03032328","03038636","03032329","03032330","03013583","03038646","03031598","03038647","03038648","03051992","03041395","03038649","03038665","03038666","03043295","03038638","03038639","03032335","03032336","03038640","03038641","03038642","03038643","03045405","03038644","03038653","03038655","03002805","03050400","03043348","03032316","03043349","03032318","03038656","03043350","03032319","03032321","02983569","03041406","03038619","03038621","03038622","02983570","03028371","03049888","03048192","03049889","03040745","03063996","03062610","03063874","03061889","03062717","03063995","03067705","03067787","03067702","03063997","03064057","03062721","03064056","03062723","03067704","03062724","03064042","03062603","03070042","03063877","03063875","03063878","03062631","03063879","03062602","03062607","03062609","03062633","03007300","03038570","03038571","03062262","03062263","03062635","03067700","03062632","03022967","03022966","03039450","03039451","03039452","03022969","03022970"],"CACA105554747":["02935276","02935269"],"CACA105449356":["02938430","02938431","02938433","02968175"],"CACA105560861":["11102591","11102623","11102600","11102721","11102667","11102722","11102714","11121875","11102675","11120697","11102627","11102676","11102593","11102677","11102594","11121876","11102595","11121877","11102735","11102678","11102705","11102679","11121878","11102596","11102736","11102601","11102680","11121879","11102681","11102682","11102626","11102603","11120102","11120520","11120552","11120211","11120230"],"CACA105558231":["01905138","01905136"],"CACA105503235":[],"CACA105446890":["02966127","02966128","02966269","02967386","02966129"],"CACA105556924":["03020495","03020496","03063587","03063588","03044832","03064065","03051918","03051919","03044841","03064078","03045715","03064019","03064066","03064076","02945752","03020498","03045709","03044834","03044835","03064064","03051916","03064068","03064018","03064075","03064069","03044839","03044840","03064005","03055803","03064067","03044844","03045717"],"CACA105503670":["02918269","02918256"],"CACA105503565":["02913784","02976609","02977525","02983534","02941276","02983523","02960029","02948601","02977524","02973733","02947316","02983475","02973735","02969163","02975379","02964721","02976607","02982405","02982408","02913777","02969164","03021045","03021042","02983370","03037260","02913786","02984153","03021044","02983530","02946153","02948599","02941278","02948603","02981449","03006777","03004048","02981441","02946155","02986398","02975382","02976608","02982407"],"CACA105553448":[],"CACA105467014":["03029588","03027060","03031855","03039072","02956521","03032389","03031858","02956560","02956561","03031868","03026622","03030348","03029638","02968842","03031866","02956555","03025403","03035701","03030349","02956557","03031867","03034604","02959764","03032530","02959766","03032532","03030308","03032536","03032539","03064267","03064270","02982127","02966566","03033201","02958130","03035615","03056824","03067720","03067668","03064274","03029589","03064297","03031863","03032392","03032393","03067665","03067961","02958126","03025046","03041074","03030567","03030310","03030311","03030313","03030314","03035700","02956552","02942217","02968846","02968845","02942218","03029593","03032394","03064231","03032395","03031851","03032907","03034501","03034627","03068939","03042533","03027059","03032396","03032397","03032398","03032476","03032905","03032906","03033200","03039061","03033263","03064184","03033112","03033108","03033109","03029604","03033111","03032537","03031852","03031853","03068941","03034498","03033990","03064298","03037863","03055509","03033122","03033205","03040757","03068937","02956566","02967251","02956567","02968844","02961359","03033266","03033326","02964308","02964310","02955100","03031854","03064296","02940152","03064284","03048565","02940155","03035342","03054636","03039071","02961357","03040232","03034480","03040230","03037865","03034427","03040229","03043027","03049948","03032462"],"CACA105557481":["02938553","02981007","02981008","03016443","03049803","03053093","03054103","03053095","02938554","03018641","02953292","02932899","02983237","02937432","03034062","03035340","03016307","03017451","03022833","03018826","03022761","03030231","03042287","03049060","03016305","03060424","03026816","03032129","03032130","03032131","02946741","03039796","02952260","03039797","02947368","02952261","02947369","02948549","02979255","02948550","02948551","02981006","02981122","02985390","03016444","02943207","03031773","03016445","03016446","03016447","03031552","03032132","03042889","03005267","03042890","03042891","03042892","03042893","03018642","03029210","03018643","03018644","03018645","03025608","03019507","03019508","03004480","03034061","03032133","03051435","03039801","03042894","02950916","02952131","03037188","03005268","03037227","03037228","03051438","03037229","02951910","02952134","02952135","02952136","02979251","03035335","03051069","03035337","03035338","03036438","02979252","03035339","03035341","02979254","03055465","03027548","03036915","03049059","03034656","03034657","03017452","03018827","03018828","03020337","03024936","03039748","03016234","03016304","03016306","03042288","03045482","03050020","03052213","03062276","03062277","03062278","03060914","03052212","03060924","03060919","03060916","03062274","03062275"],"CACA105505346":[],"CACA105560509":["11102797","11102637","11121799","11102740","11102651","11100159","11102657","11102652","11102641","11102742","11100201","11102655","11120975","11121483","11102744","11121123","11121281","11122153","11122154","11100200","11120280"],"CACA105467703":["03100387","03100342"],"CACA105558776":["02944099","03036886","03036888","03038099"],"CACA105559460":["02917386","02917387","02917389","02917406","02917398","02917405","02917402"],"CACA105685756":["02989070","02937271","02937273","02937275","02937280","02937274","02902705"],"CACA105470504":["01905812","01905816","01905834","01905836","01905840","01905822","01905828","01905829"],"CACA105464382":[],"CACA105504938":["03100403","01905964","01905965","03100367","03100404"],"CACA105467160":["01905951","01905958","01905945"],"CACA105312769":["03037225","02918060","02918058","02918059","02918061","02918063"],"CACA105503261":["02908013","02968542","02972727","02914840","02950274","02914841","02972641","02973555","02914911","03031214","02914843","02950327","02914845","02950275","02968543","02914916","02942450","02914918","02950970","02952872","02952930","02952931","02954352","02954544","02956646","02956647","02956648","02956649","02956650","02956651","02969953","02957682","02914705","02973791","02958832","02973792","02958833","02958834","02958836","02961045","02961046","02961048","02967181","02966915","02967182","02967220","02966916","02961857","02966983","02967184","02961049","02967185","02967149","02967221","02966918","02961471","02961472","02961473","02961474","02961881","02964222","02964809","02966714","02966998","02966999","02968508","02973114","02952548","02967511","03029800","03035031","02914908","03030598","02914910","02914912","02914834","02950948","02914919","02952491","02914920","02914921","02914922","02914923","02954351","02954543","02914701","02956652","02957681","02958835","02964220","02964223","02966715","03052656","03055384","02966875","02967557","03029799","03060262","03056339"],"CACA105465580":[],"CACA105465081":["02912698","02959893","02912112","02972752","02912691","02912703","02912697","02974297","02977549","02955885","02912699","02912693","02912700","02959184","02962417","02912694","02966032","02912695","02966367","02912696","02968034","02959788","02970232","02970231"],"CACA105471510":["02908013","02968542","02972727","02914840","02950274","02914841","02972641","02973555","02914911","03031214","02914843","02950327","02914845","02950275","02968543","02914916","02942450","02914918","02950970","02952872","02952930","02952931","02954352","02954544","02956646","02956647","02956648","02956649","02956650","02956651","02969953","02957682","02914705","02973791","02958832","02973792","02958833","02958834","02958836","02961045","02961046","02961048","02967181","02966915","02967182","02967220","02966916","02961857","02966983","02967184","02961049","02967185","02967149","02967221","02966918","02961471","02961472","02961473","02961474","02961881","02964222","02964809","02966714","02966998","02966999","02968508","02973114","02952548","02967511","03029800","03035031","02914908","03030598","02914910","02914912","02914834","02950948","02914919","02952491","02914920","02914921","02914922","02914923","02954351","02954543","02914701","02956652","02957681","02958835","02964220","02964223","02966715","03052656","03055384","02966875","02967557","03029799","03060262","03056339"],"CACA105419695":["11105702","11121887","11121826","11102615","11102806","11102807","11102808","11102811","11102816","11120194","11121886","11102818","11102700","11102819","11102759","11102825","11102831","11102762","11102763","11102764","11121508","11121254","11121115","11122216","11120557","11120844"],"CACA105462894":["02958507"],"CACA105558154":["02935880","02935882","02901533","02935884","02935885","02935886"],"CACA105504972":["01904597","01904404","01904608","01904609","01904610","01904611","01904598","01904613","01904614","01904615","01904616","01900086","01923511","01904619","01904620","01921516","01921518","01904625","01900084","01904601","01904653","01904630","01904631","01921520","01904654","01904514","01904637","01904639","01904605","01904617","01922325","01904607","01922162","01904622","01922163","01904632"],"CACA105555756":["03057802","02912832","02912834","02972386","02970274","02912571","03017960","03013162","03017350","02957341","02967596","02980038","02968427","02960659","02912823","03053155","02912562","02912451","03054997","02912452","03058962","03013165","03021538","03013166","02912567","03029002","03029003","03013160","03014336","02971889","03026427","03013161","03026428","02912460","02912820","02960657","02957340","03017349","03017958","03016789","03021541","03016855","03021542","02950458","03021702","03021543","03021545","03021546","03021547","03016791","03017961","03021703","03016794","03021602","03021603","03021604","03021606","03021704","03021579","03021581","02912580","02960656","02912583","02912584","02959034","03021540","03013167","03021479","03021485","03016625","03021487","03017948","02912587","02957339","03021480","03021482","03021484","03016731","03016627","03016628","02950038","02960640","03021578","03021635","03021637","03016638","03017959","03016790","03017351","03021856","03016793","03021639","02912822","02912556","02961293","02912592","03017949","03016629","03016640","03016641","03007436","02912559","02912826","02912449"],"CACA105365176":["02912969","02912971","03017357","03016963","03016964","02988697","02959733","02979834","02912621","02955688","02982502","02981694","02970571","02982500","02981693","02970272","02970273","02959640","02978581","02978582","02912468","03013419","03001339","03018121","03013195","03029060","02957201","03062584","02912474","03050679","02912475","02959867","02912516","02912517","02912519","02954753","02912508","02912509","02912510","02912511","02912512","02912513","02912515","02966779","02914098","03050886","02914108","02912978","02914111","02912981","02912983","02977095","02959727","02959642","02955449","02955453","02912991","02912956","03030393","02912963","02985311","03029127","02912175","03022314","03013420","03029174","03013193","03029007","03029143","03022313","03016644","03029065","03022362","03016965","03013196","03018387","03029062","03029006","03047600","02947375","02947374","02947373"],"CACA105464147":[],"CACA105462429":["02914073","02914054","02987403","02966994","02985330","02985331","02914071","02914048","03002050","02914079","02914051","02987404","03000784","02914082"],"CACA105559736":["02923834","03006671","03008723","03008720","03017100","02967930","02967959","03041540","03010405","03027355","03016384","02989914","03000182","03002419","03003918","03002422","03007121","03007122","03007125","03009914","03014895","03062793","02974898","02952602","02974900","02919866","03010422","02971157","02975400","02989847","03006025","03027298","02964057","02939342","02967398","02967410","02967411","02967415","02968145","02970218","02974101","02975284","02975346","02985025","02989842","03007303","03007304","03026595","03026597","03029401","03027239","03007380","02977017","02980125","02977546","02987321","02984442","03025583","03033301","03051771","03001847","03002069","02981184","02981209","02981463","02980126","02982417","02977374","03005890","02982420","02983111","02983472","02989851","03000731","03000740","03000932","03001463","02974479","03002260","03002259","03002417","03029514","03002256","03002255","03001504","03002252","03002409","03002410","03004561","03029537","03004558","03001697","02939300","02967169","03068985","02967173","02974262","02974264","02975175","02975176","02975177","02984001","02984003","02986139","02986140","02987813","03002930","03003914","03006663","03006664","03006667","03006672","03008726","03008724","03008721","03008719","03017096","03017097","02901444","03027289","03029214","03054960","03054712","03054709","02967958","03007316","03007317","03007318","02943403","03010400","03015343","03027709","02989920","03016385","03064200","02903619","02903625","02982475","02982363","02982364","03006980","02981761","02981762","03006981","03006982","02982365","02983114","03007118","03007119","02983115","02983116","03007120","02983363","02983365","03014891","02937051","03014892","03014893","03014894","03015008","03036008","03062792","03064029","02923833","02939374","02923835","03069668","02939339","03013560","03036162","03054312","02975860","02977000","02978139","03029267","03041539","03050892","02964479","02967392","02967393","02967397","02967400","02967409","02967413","02967416","02968146","02968156","02974102","02974103","02989840","03007301","03026596","02968956","03054617","02937060","02975396","02980123","02975861","02975397","02975398","02939375","02980902","03002138","02980900","02982901","02987495","02987496","02982736","02987497","03007381","02984441","02987498","03002364","02975862","02980124","02977015","02980127","02975863","02977016","02977544","02975864","02977545","02972909","02972910","02972917","03020554","02979385","02987322","03019445","02975866","02977547","02972918","02985344","02983347","02972920","02976904","02976721","02972921","02982734","03025582","02972915","02976057","02981185","03008544","02981186","02980389","02981197","02976905","02981208","03015058","02976906","02977370","02977371","02981295","02977373","02980128","02982415","02978012","02982416","02978013","02980129","02982419","02982421","02983109","02983110","02982424","02983113","02983335","02983469","02983336","02983470","02983951","02983952","03054614","02987289","02903606","02974459","02987288","02983953","02983518","02983519","02983520","02986158","02986159","02987815","02987816","02989849","02903607","02974465","03054615","02974469","02986160","03004556","03005819","03002114","03002267","03002266","02937048","02974474","02974475","03002265","03002264","03002261","03036006","03029515","03002411","03027312","03029536","03004557","03001674","03001676","03001677","03027667","03027668","03039587","03048813","03068359","03069920"],"CACA105450903":["01905165","01905280","01905151","01905152","01905283","01905284","01905163","01905286","01905287","01905288","01905289","01905155","01905164","01905143","01905290","01905291","01905159","01905147","01905281","01905150"],"CACA105470234":["03701191","03701192","03701195","03701197","03701198","03701203","03701206","03701207","03701209","03701210","03701215","03701225","03701220","03701204","03701214","03701217","03717080"],"CACA105369048":["01901775","01902577","01902579","01901754","01901760","01901706","01901707","01901708","01901710","01923321","01923322","01906396","01901776","01901741","01906398","01923323","01923324","01923325","01902463","01925471","01925606","01901774","01922913","01906459","01923189","01902565","01902566","01923190","01923328","01902573","01923332","01902578","01902582","01921279","01926411","01926412","01925619","01926290","01902493","01902497","01902502","01926415","01926413","01925614","01925477","01925613","01925472","01925607","01925617","01925616","01925615","01925618","01922613","01902527","01923188","01924445"],"CACA105561603":[],"CACA105558072":["02932844","03040221","03034072","02982440","03034074","02978527","02978528","03005814","02978529","03017760","03017761","03017763","03020125","03017764","03017765","03021190","03021191","03021601","03021882","03024678","03024679","03024680","03026244","03026954","03043827","03040080","03043829","03044048","03043833","03028023","03016374","03022853","03022857","03030796","03022858","03022859","03030797","03022860","03030799","03030801","03030802","03030803","03030805","03030807","03022865","03025591","03057877","02917886","02903633","02941711","02945457","02951013","03036139","03066816","03038728","03016403","03036281","03016407","03040389","03040390","03019655","03019664","03011151","03019665","03019666","03021186","03021406","03021188","03026869","03026870","03019657","03043688","03019844","03019660","03019662","03011149","03003112","03036141","02982438","03005813","03039592","02982441","02975402","03032399","03021881","03042357","03009113","03039855","03032400","03009114","03031797","03023056","03062230","03022854","03035194","03062210","03023057","03023058","03031798","03066588","03030798","03032381","03007361","03023059","03023060","03030960","03007359","03024930","03035195","03058465","03058469","03052756","03052772","03037680","03039589","03036138","02917485","02917511","02917512","02941115","02941617","02945560","02941553","02941618","03026926","03022738","03016404","03022741","03016406","03016401","03030813","03053940","03028035","03011655","03019846","02939363","02938080","02982063","03030705","03048111","03028027","03024821","03030707","03029155","02913733","02923870","02959384","02941117","02960593","02960594","02953660","02960353","02905283","03004119","02966882","02923872","02969413","02932993","02923873","03009053","02971734","02943656","02905260","02946913","02905273","02905802","02905289","02905291","02902336","02905277","02905237","02960521","02941251","02905307","02941171","02946439","02905308","02905239","02905298","02905271","03014462","02923875","02923876","02938091","03000782","03014759","03013023","03062209","02923879","03022745","03028036","03019603","03019597","03058988","03019827","02968618","03007611","02972211","02946069","03065609","03050881","03019057","03037619","03065607","02947564","03065111","03037682","03037621","03041990","03065121","03023036","03028029","03065105","03045190","02946974","03065110","03037683","03065124","03037684","03065130","03065135","03040224","03065108","03065106","03065134","03065109","03069086","03048117","03024538","03060900","03060901","03037424","03037425","03037426","03034289","03034296","03034295","03062911","03062941","03062901","03062923","03062900","03062936","03067479","03067358","03067330","03067193","03067195","03036850","02923871","02946971","03034297","02972162","02945536","02960352","02976436","03020487","03054771","03063386","03022524","03068850","03062475","03059002","03037029","03037030","03038388","03028484","03037415","02950772","03037416","03068833","03037417","03037418","02939366","02947063","02959676","02905287","02959678","03037419","02946836","03068907","03069098","02939367","03001994","03010210","03008758","03003602","03003604","03069094","03069205","03069095","03003866","03014165","03064689","03058895","03069085","03064656","03064683","02960511","02939368","02969957","03034291","03022894","02939369","03025922","03034293","03050153","03063318","02946391","02943895","02945881","02943896","02945882","03048243","03019598","03019599","03030702","03019826","02968619","03067503","03070105","03070052","03070057","03070173","03069088","03068357","03005273"],"CACA105469785":["03711684","03711692","03721807","03722336","03711693","03711689","03722357","03711681"],"CACA105502541":["07900967","07901017","07900943","07900908","07900944","07900978","07901028","07900913","07900980","07900981","07900090","07900920","07900921","07900922","07901026","07900930","07900932","07901021","07900965","07900972","07900973","07900974","07900975","07900947","07900945","07900914","07901027","07900089","07900928","07900091","07901023"],"CACA105471751":["05321831","05321174","05321187","05320519","05321248","05321599","05321646","05321661","05300329","05321780","05321577","05321565","05321734","05321635","05321249","05320522","05320376","05320835","05320836","05300408","05320956","05300002","05321427","05321239","05321414","05322639","05321157","05321792","05320445","05321560","05321556","05320446","05300427","05320186","05321772","05320436","05300373","05320069","05321489","05321544","05321616","05300664","05321300","05300567","05320833","05320932","05320834","05321629","05321576","05321600","05321630","05321662","05321482","05321483","05322498","05300362","05300381","05300392","05300422","05320893","05320444","05320845","05320959","05320028","05320787","05321916","05322501","05322439","05322378","05322379","05322454","05320841","05321389","05300526","05300320","05321229","05320374","05321238","05321268","05320489","05320955","05300391","05321280","05320778","05320253","05321642","05321754","05321643","05321499","05320832","05300528","05321879","05320826","05300635","05322141","05321546","05320205","05300036","05300645","05321619","05321838","05320823","05320046","05322383","05321297","05322201","05321302","05322360","05321317","05321303","05321309","05321311","05322142","05321875","05321316","05321842","05321919"],"CACA105450907":["03700658","03700659","03700662","03700673","03700678","03700660","03700661"],"CACA105444057":["08303189","08303190","08321612","08303153","08303196","08300790","08303188","08303197","08303198","08301028","08322787","08303181","08303202","08303203","08303204","08303208","08303365","08303211","08300653","08303154","08303363","08303215","08303157","08300740","08303216","08303219","08303222","08300268","08303225","08301014","08303228","08303230","08303231","08300251","08303237","08303240","08303178","08303243","08303242","08300130","08300316","08303246","08303247","08300123","08303252","08322281","08303250","08303255","08303260","08303261","08303264","08300252","08303262","08303268","08303270","08303272","08303273","08303271","08303275","08303368","08322381","08300117","08300641","08303179","08303280","08300659","08303284","08303289","08300850","08303291","08300253","08303293","08303294","08303296","08303180","08303295","08303297","08303299","08303182","08300116","08303300","08300655","08301105","08300269","08303302","08300686","08303303","08303304","08303370","08303307","08303308","08300771","08303309","08303311","08300654","08303312","08303361","08303314","08303184","08303318","08303319","08303317","08303185","08303321","08303322","08303320","08300425","08303326","08303328","08303329","08303327","08300039","08300254","08303335","08301026","08303186","08303343","08300328","08303342","08303362","08303344","08303347","08303348","08303350","08303351","08303353","08303354","08303356","08303193","08301034","08303359","08300739","08303210","08303155","08303212","08303213","08303360","08303214","08322278","08303227","08303161","08303229","08300118","08303232","08303233","08303235","08303234","08303251","08303256","08322285","08303257","08303258","08303265","08303269","08300661","08303277","08303279","08300692","08303281","08303288","08303369","08303292","08303298","08303301","08300775","08300656","08303315","08303183","08303324","08303325","08303332","08303331","08301016","08303336","08303338","08303340","08303341","08300788","08300076","08300741","08303349","08303352","08303357","08303152"],"CACA105559505":["02920759","02910960","02920749","02920912","02920750","02904120","02920752","02957991","02920761","02955424","02920754","02920920","02920777","02920779","02920795","02920796","03042407","02920903","02920760","02985277","02920797","02920798","02920764","02920781","02900711","02920746","02920765","02920808","02920809","03045315","02920767","02920755","02920756","02920758","02920735","02920768","02920800","02920802","02920803","02920773","02920774","02920804","02908097","02920775","02920776","02920806","02942943","02920780","02920782","02920766","02900710","02920801","02920772","03042359"],"CACA105466106":["03100301","03100313","03100370","01905841","01905968","01905868","01905812","03100406","01905917","01905876","01905780","01905816","01905843","01905969","03100407","03100316","01905844","01905921","03100408","03100333","01905818","01905922","01905857","03100293","03100438","03100383","03100446","03100409","03100509","01905915","03120522","03100505","03100303","01905783","01905940","01905834","01905796","01905835","03100540","01905836","03100387","03100300","01905798","03100319","01905810","01905859","01905846","01905924","03100357","03100411","01905898","01905837","03100364","03100531","03100295","03100321","03100541","03100454","03100511","03100322","03100533","03100296","03100384","01905808","01905926","01905768","01905741","01905870","01905918","03100025","01905847","03100018","03100394","03100412","03100455","03100491","01905880","01905951","01905848","03100414","03120513","03100492","03100415","01905927","03100440","01905824","01905744","03100493","03100346","01905881","03100544","01905882","03100374","03100327","01905849","03100515","03100536","01905773","01905747","01905827","03100537","03100473","03100436","03100539","01905814","03100403","03100041","03100486","01905932","03100563","01905964","03100427","03100334","03100428","03100442","01905885","03100339","03100430","03100431","03100496","03100459","03100546","03100564","03100029","03100432","01905840","03100336","03100337","01905900","03100338","03100419","03100328","03100487","03100385","03100329","03100517","01905934","01905831","01905852","03100538","01905865","03100566","03100461","01905965","03100024","03100474","03100550","03100498","03100396","03100463","03100422","03100464","03100378","01905854","03100331","03100361","03100314","01905806","03100021","01905938","03100552","03100367","01905855","03100502","03100554","01925202","03100017","01905833","03100467","01905767","01905777","03100360","01905763","01905793","03100341","03100342","01905804","01905959","01905769","03100305","01905864","01905719","01905750","01905910","01905936","03100503","03100320","03100404","01905958","01905941","03100002","03100504","03100556","03100476","03100477","03100352","03100389","03100433","03100390","03100391","03100306","03100452","01905945","03100410","03100294","01905949","03100291","03100413","01905822","03100324","01905828","01905829","03100386","01905751","01905762","01905912","01905956","01905832","01905861","03100354","03100470","01905897","03120318","01905821","01905952","03100457","03120451","01905853","01905733","03100501","01905895","01905856","01925366","01905752","01905935"],"CACA105471699":["03100313","01905841","01905968","01905868","01905812","03100406","01905917","01905876","01905780","01905816","01905843","01905969","03100407","03100316","01905844","01905921","03100408","03100333","01905818","01905922","01905857","03100438","03100383","03100446","03100409","03100509","01905915","01905783","01905940","01905834","01905796","01905835","03100540","01905836","01905784","03100387","01905798","03100319","01905810","01905859","01905846","01905924","03100357","03100411","01905898","01905837","03100364","03100531","03100321","03100541","03100454","03100511","03100322","03100533","03100384","01905808","01905926","01905768","01905741","01905870","01905918","03100025","01905847","03100018","03100394","03100412","03100455","03100491","01905880","01905951","01905848","03100414","03120513","03100492","03100415","01905927","03100440","01905824","01905744","03100493","03100346","01905881","03100544","01905882","03100374","03100327","01905849","03100536","01905773","01905747","01905827","03100537","03100473","03100436","03100539","01905814","03100403","03100041","03100486","01905932","03100563","01905964","03100427","03100334","03100428","03100442","01905885","03100339","03100430","03100431","03100496","03100459","03100546","03100564","03100029","03100432","01905840","03100336","03100337","01905900","03100338","03100419","03100328","03100487","03100385","03100329","01905934","01905831","01905852","03100538","01905865","03100566","03100461","01905965","03100024","03100474","03100550","03100498","03100396","03100463","03100422","03100464","03100378","01905854","03100331","03100361","03100314","01905806","03100021","01905938","03100552","03100367","01905855","03100502","03100554","01925202","03100017","01905833","03100467","01905767","01905777","03100360","01905763","01905793","03100341","03100342","01905804","01905959","01905769","01905864","01905719","01905750","01905910","01905936","03100503","03100320","03100404","01905958","01905941","03100002","03100504","03100556","03100476","03100477","03100352","03100389","03100433","03100390","03100391","03100452","01905945","03100410","01905949","03100413","01905822","03100324","01905828","01905829","03100386","01905751","01905762","01905912","01905956","01905832","01905861","03100354","03100470","01905897","01905821","01905952","03100457","03120451","01905853","01905733","03100501","01905895","01905856","01925366","01905752","01905935"],"CACA105446105":["03031134","02900904","02904004","02904006","02904007","02900952","03024365","03028718","03031317","03022600","03020637","02904005","03031133"],"CACA105321798":["03062594","02916983","02918237","02918218","02918158","02918217","02918125","02918368","03046705","03055308","03054367","03009436","02918251","02916986","02916987","02918252","03040386","03054890","03042870","03042871","02918372","02918430","03036911","02918431","03037225","03048728","03051991","02918234","02918311","02918312","03053332","02918242","02918238","03030819","02918314","02916991","03032444","03046363","03044426","03038532","02918318","03053396","02918239","02918243","02918220","02918079","02918127","02918359","02916996","03040323","03043131","03043130","03050328","02918244","03032374","02918003","02918004","03040388","02918005","03026956","02918060","03032375","02918364","03050073","03040042","03043680","03043013","02918039","03057034","03040455","03044968","02946951","03031655","02947362","03033731","03042188","02918241","02918417","02918077","03044130","02953853","02979381","02979496","03012700","03036955","02918427","02918228","02918229","03014936","02916988","02918371","02918374","02918434","02918360","02916985","02918078","03043290","02916993","02918316","02916997","02916998","03027785","02918000","02918001","03050733","03040773","02918420","03038472","03009474","02918006","02918058","03053185","02918059","02918061","02918363","02918383","02918222","03026979","03029096","02918011","02918012","02918014","02918015","02918016","02918063","02918246","02918422","02918223","03009475","03025221","02918021","02918022","02918423","02918247","02918224","03030821","03010346","03057172","03026898","03029477","03048766","02918027","02918366","03043178","03045962","02918249","02918226","03010347","02918032","03019487","03025041","03022906","03029322","03039103","03017322","02918034","02918253","03036583","03037391","03038796","03045740","03039525","03054197","03039382","03039383","03040582","03040583","03040454","03041346","03041347","03041348","03041349","03040643","03040874","03040197","03040280","03040282","03040118","03040119","03040078","03039181","03038853","03042973","03042974","03042975","03038852","03039187","02918041","03035699","03040869","03009335","03009336","03009337","03022157","03041397","03063725"],"CACA105388977":["02902872","02911011","02911087","02902906","02902831","02989715","02903100","02909662","02911168","02911169","02903037","02903038","02902939","02911020","02911098","02911171","02909727","02956014","02911230","02911021","02903042","02902548","02911172","02902942","02951260","02977496","02911100","02945339","02911193","02911101","02902910","02976936","02911233","02902911","02911173","02902944","03024196","02941336","02902945","02964772","02902980","02902140","02911028","02911103","02911029","02911104","02945243","02951207","02959441","03034446","02909972","02911031","02902949","02953419","02966038","02902874","02902619","02913409","02911012","02902783","02911199","02902916","02903044","02902693","02911200","02911032","02902597","02902602","02902604","02903047","02902607","02902608","02902609","02902601","02903050","02901425","02941452","02902568","02901390","02911033","02911109","02902571","02901663","02902572","02902574","02902575","02945319","03029253","02902987","02911110","02902197","02902853","02945171","02945234","02945241","02902205","02902580","02911205","02911112","02902584","02902855","02902585","02902856","02903053","02902858","02911077","02956012","02911207","02911038","02902589","02902590","02911080","02956013","02959442","02986345","02903060","02911222","02902895","02962441","02903061","02902621","02902875","02902625","02903062","02902876","02901332","02941004","02911208","02911116","02911117","02902993","02909682","02909683","02909636","02986344","02911119","02941333","02909640","02958009","02909687","02947234","02911042","02911122","02958006","02902162","02909656","02909627","02971547","02902801","02945321","02902877","02902878","02902634","02971632","03045801","02972356","02903108","02902633","02911014","02902772","02941799","02902784","02902901","02902864","02902165","02911247","03037109","02902865","02911127","02950287","02902921","02911129","03034000","02902508","03037210","02902868","02911130","02945361","03005742","02969954","02911131","02911132","02968744","02966040","02902637","02902881","02902882","03036192","02902645","02971573","02903065","02903110","02902641","02972402","02911015","02901140","02902642","02902246","03033871","02911091","03033858","02902902","02913408","02913353","02913387","02913410","02913346","02913406","02913344","02913347","02913356","02913404","02913357","02902805","02911134","02902926","02983566","02987583","02913335","02913376","02913389","02913348","02913390","02913405","02913349","02913345","02911255","02911136","02913421","02913369","02913393","02913394","02913378","02913350","02913338","02913362","02913363","02913380","02913397","02913415","02913373","02913399","02913400","02913416","02913401","02913402","02984872","02911054","02911139","02913343","02913384","02913418","02913334","02913403","02911140","02965844","03033088","02911141","02911057","02902806","02911142","03034642","02902646","02966041","02902695","02902883","02968745","02902649","02902884","02968746","03034756","02911092","03043601","02911143","02911144","02902935","02911145","02986347","02941821","03047409","02911060","02968743","03005741","02943573","02959440","02902654","02902885","02903076","02902657","02902887","02909702","02902659","02968748","02902255","02902937","02902818","02911153","02911064","02902426","02911066","02902897","02971633","02903068","02941811","02902891","02902663","02902892","02902664","02902256","03055754","02902666","03055753","02902667","02902905","02902820","02911157","02911158","03037821","02902821","02902822","02911160","02911161","02911162","02903022","02911069","03034626","02902894","02943042","02902826","02903028","02902828","02901656","02902938","02945982","02911167","02911190","02909671","03007898","02965847","03034841","03051649","03034125","02902914","02913339","02913340","02902603","02911238","03055759","02911202","02902854","02972657","02903106","03018381","02965845","02945813","02909637","03017930","02945320","03034898","03055758","02909639","03017931","02986346","02909711","02909651","02909626","02909655","02956007","02911224","03056233","03035957","03038151","03036031","03035958","03036032","03052792","02972659","02971548","03037251","03036191","03036033","03035959","02969402","02913388","03045092","03029254","02913411","02913407","02913412","02913360","02913377","02913361","02913391","02913336","02913395","03017996","02913396","02913370","02969543","02913398","02913331","02913372","02913332","02913382","02913351","02978448","02913385","02969955","03018497","02902182","03047321","02953323","03024442","02902482","03036103","03033873","03033859","03017998","03029169","03032577","03037728","02902515","03044231","03041172","03055287","03032339","03028483","03029637","03044599","03034126","03054764","03032578","03029144","03028577","03043705","03042093","03046933","03054701","03055756","03056548","03032959","02968749","02966042","02941492","03033089","02964770","02964771","03054763"],"CACA105678819":["03044608","02902705"],"CACA105390177":["02909727","02901390","02903053","02911208","02902993","03034000","03005741","02909702","02901656","03018381","03017930","02909711"],"CACA105401453":["02915043","02901993","02915827","02915829","02952376","02915846","02901787","02909856","02915825","02949608","02901998","02915853","02915830","02915832","02915854","02915834","02901792","02915839","03036284","02902019","02915845","02902020","02902021","02902023","02915851","02915852","02915826","03005403","02901211","03037987","02915831","03035715","02915833","03033492","02915835","02915836","02915837","03036283","02915838","02915840","02915841","02915857","02915842","03035840","02915843","02915844","02915858","02915847","03036245","02915850","02909873","03000416","03005402","02909860","02943039","02982559","02982560","02982561","02982563","03053085","02965398","02905601","02954270","02954269","02956212","02913187","02982554","02982555","02982558","03053084","03022254","03022255","02939196","02913159","02982556","02982557","03040556","03040557","03020865"],"CACA105555565":["11121887","11102806","11102807","11102808","11102811","11102816","11120194","11121886","11102818","11102700","11102819","11102759","11102825","11102831","11102762","11102763","11102764","11121508","11121115","11122216","11120557","11120844"],"CACA105557615":[],"CACA105369348":[],"CACA105560865":[],"CACA105470088":["11102744","11122153","11122154"],"CACA105504936":[],"CACA105441947":[],"CACA105448743":["02120038","02120020"],"CACA105312573":["02120020"],"CACA105555240":["02120006","02120298","02120297","02120636","02120009"],"CACA105466758":[],"CACA105450982":["01905784"],"CACA105467287":[],"CACA105444490":[],"CACA105445589":[],"CACA105312604":[],"CACA105558476":["02120006","02120298","02120297","02120636","02120009"],"CACA105468855":[],"CACA105416497":["02100043","02120243"],"CACA105309202":["02100043","02120243"],"CACA105558629":[],"CACA105472858":["01904601","01904639"],"CACA105543164":["01904654"],"CACA105548724":["08322281","08322285"],"CACA105548726":["08322281","08322285"],"CACA105548727":["08322281","08322285"],"CACA105524576":["01904637"],"CACA105309949":["02918447","02918455","03054367","02918329","02976603","02918342","02918311","02918312","02918448","02918314","03046363","02918318","02918348","02918320","02918449","02918323","02918450","02918451","02918452","02942612","02918453","02918327","02918454","03040042","03042192","03042382","02918305","02918307","02918310","02918343","02918316","02918347","02918319","02918296","02918350","02918298","02918325","03041795"],"CACA105376664":["03012126","02964856","02921056","02921059","02921060","02921074","03004681","02965377","02963489","02989487","02971354","02976014","02975499","02976017","02976018","02976019","02976021","03008162","02978520","02967016","03011692","02985087","03003155","03009971","03009973","03013555","03013556","02943322","02943483","02945174","02965709","03013007","02955220","02961444","02947350","03001317","03012127","03002845","02976016","02974686","02965710","02982695","03005635","03007523","03007524","03008620","02982967","03000320","03011696","02982566","02985089","02985090","03000438","03001224","03003156","03009412","03009972","03009976","02979861","03012669","03013552","03013554","03013557","03013559","03001434","03000658","02913143","03008763","03008200","03008124"],"CACA105304017":["02901848","02901855","02951262","02945286","02943062","02901882","02901396","02901864","02901884","02901877","02901878","02901870","02901881","02909507","03007968","03062869","03006153","02901858","02958005","02909919","02901843","02901850","02956009","02901874","02909513","02909512","02901839","02901863","02901865","02901866","02901867","02901869","03042565","02901871","02901880","02909925","02901873","03029268","03037858","03062766"],"CACA105467535":["01921073","01922164","01922165","01922166","01922168","01922169","01921730","01921680","01921777","01921771","01923910","01921764","01921739","01924789","01925080","01921749","01921734","01923918","01924947","01924822","01923923","01921801","01924015","01924014","01924013","01924012","01924011","01924010","01924659","01921727","01924798","01921709","01922208","01922209","01923887","01924006","01924007","01924547","01925786","01904054","01904051","01923829","01923848","01922599","01922602","01923390","01924761","01925550","01923846","01923847","01925020","01921871","01923906","01921062","01921078","01924665","01921079","01922214","01923395","01921080","01921081","01921082","01921428","01921083","01921333","01925073","01925069","01924938","01924939","01921064","01922167","01922853","01922170","01922172","01922173","01922174","01923907","01923924","01921939","01923908","01924276","01923909","01925079","01921767","01923912","01923913","01921778","01924833","01921672","01924788","01924550","01924835","01921779","01925081","01924790","01921765","01924940","01924836","01924791","01924792","01924793","01924837","01924941","01921797","01924794","01924942","01921741","01925082","01925083","01921780","01925084","01924943","01921683","01921731","01923914","01923915","01921732","01921673","01921766","01925085","01924944","01921768","01925086","01925012","01921745","01921733","01924801","01923917","01924800","01921803","01921742","01921781","01924946","01921677","01924948","01921750","01925014","01921678","01924949","01925087","01925088","01921735","01924838","01921736","01921798","01924839","01922854","01921684","01924823","01921693","01924664","01924551","01921694","01921685","01921695","01924660","01921697","01924552","01921773","01921698","01924799","01924661","01924662","01924663","01924127","01921774","01924824","01924553","01924796","01924126","01921699","01921752","01921674","01924825","01924656","01924554","01924657","01921686","01921753","01924826","01924827","01924555","01924828","01921934","01924797","01921935","01925070","01925071","01924950","01924951","01921675","01922216","01921679","01922217","01921676","01925072","01925074","01922219","01924829","01921936","01925075","01925076","01924830","01924841","01924342","01921725","01924952","01925011","01923609","01923611","01923902","01922210","01922211","01921715","01923903","01923904","01924338","01925091","01925092","01924339","01924321","01924322","01924323","01924324","01925093","01924325","01924326","01924391","01925207","01924328","01925094","01924390","01924330","01924388","01924387","01925918","01925919","01925920","01924332","01925098","01925921","01925922","01925924","01924386","01924385","01925095","01925099","01924008","01924009","01924176","01924334","01924335","01924384","01924336","01924396","01925100","01923905","01925788","01925785","01904038","01904039","01904041","01904043","01904044","01904066","01904071","01904074","01904076","01904077","01920718","01920720","01922045","01925561","01923849","01923599","01924769","01923414","01923419","01922592","01924104","01922910","01922604","01923687","01923863","01923867","01923816","01923817","01923870","01923820","01923874","01923822","01924464","01925442","01922352","01925008","01925734","01924653","01924597","01904597","01904404","01904608","01904609","01904610","01904611","01904598","01904613","01904614","01904615","01904616","01900086","01923511","01904619","01904620","01921516","01921518","01904625","01900084","01904601","01904653","01904630","01904631","01921520","01904654","01904514","01904637","01904639","01904605","01904617","01922325","01904607","01922162","01904622","01922163","01904632","01923977","01923100","01905378","01905374","01905379","01905380"],"CACA105469671":["02919799","02989070","02902218","02915043","02901993","02902872","02902219","02901832","02911011","02941592","02941163","02911087","02901717","02902906","02902097","02902831","02989715","02903100","02909662","02902098","02911168","02901936","02911169","02901937","02902467","02903037","02901938","02903038","02902939","02901939","02911020","02911098","02902100","02902101","02902102","02901940","02911171","02901941","02902104","02909727","02901943","02956014","02911230","02902037","02911021","02903042","02902548","02911172","02902942","02937271","02951260","02917439","02977496","02911100","02945339","02919818","02911193","02902351","02902038","02911101","02902910","02967990","02976936","02911233","02901848","02901890","02902911","02911173","02902944","03024196","02941336","02902945","02964772","02902980","02902140","02911028","02911103","02902041","02911029","02911104","02945243","02951207","02959441","03034446","02902042","02909972","02911031","02902949","02945353","02975577","02953419","02952376","02902220","02966038","02902874","02901960","02902117","02902222","02902027","02902619","02902119","02902223","02902224","02913409","02915846","03035161","02911012","02902383","02901026","02902783","02902124","02911199","02902916","02943158","02903044","02902693","02911200","02909904","02937273","02911032","02902597","02902602","02902604","02901819","02901820","02901787","02901821","02903047","02901855","02902043","02902607","02902608","02902609","02951262","02902470","02902601","02903050","02901425","02945286","02941452","02902568","02901390","02901683","02901894","02937275","02911033","02911109","02941183","02902571","02902194","02901663","02902572","02902195","02902574","02901945","02902575","02945319","03029253","02901684","02902987","02902045","02911110","02902197","02902853","02902107","03056550","02901822","02945171","02945238","02945234","02945241","02902376","02902205","02902580","02902109","02911205","02911112","02902584","02902855","02902585","02902856","02903053","02902858","02901896","02902047","02902110","02911077","02956012","02911207","02902048","02911038","02902589","02902590","02911080","02956013","02901898","02959442","02986345","02919801","02903060","02902113","02902227","02911222","02902895","02962441","02903061","02902621","02902228","02902875","02902625","02902229","02902028","02969746","02903062","02902230","02902876","02969396","02943062","02901332","02941004","03035162","02902122","02911208","02917386","02902049","02909516","02909574","02909519","02909499","02917387","02909907","02937280","02902050","02911116","02911117","02909577","02909522","02943581","02902993","02902051","02909682","02909683","02909636","02909581","02909526","02986344","02901901","02911119","02941333","02909527","02909584","02909640","02901256","02909585","02909617","02909530","02958009","02901902","02902052","02909618","02909687","02909532","02909619","02909533","02909589","02947234","02909535","02909591","02909537","02909593","02909538","02909594","02901689","02949608","02911042","02911122","02909597","02909598","02958006","02901905","02902162","02909656","02909544","02909602","02909627","02971547","02902801","02945321","02937179","02902877","02901964","02902878","02902634","02902241","02971632","03048334","02901965","02902236","03045801","02972356","02968732","02903108","02902633","02911014","02902772","02941799","02902784","02902477","02902125","03037379","02902901","02901906","02902864","02909910","02902165","02911247","02901691","02917389","02909911","02901907","02959941","02902057","02901946","03037109","02902865","03006151","02901908","02901998","02902357","02937308","02902058","02911127","02950287","02902358","02902059","02902921","02909546","02902359","02902060","02911129","03034000","02902508","02902360","03037210","02902868","02911130","02945361","03005742","02969954","02902062","02911131","02902471","02901812","02911132","02902472","02968744","02966040","02902637","02902243","02902881","02901888","02902882","03036192","03034151","02902645","02971573","02901969","02903065","02903110","02902641","02972402","02911015","02901140","02902642","02902246","03033871","02972404","02911091","03033858","02902902","02913408","02913353","02913387","02913410","02913346","02913406","02913344","02913347","02913356","02913404","02913357","02902064","02902805","02911134","02902926","02915853","02901882","02901980","02915830","02937201","02901396","02915832","02901826","02901827","02983566","02987583","02901911","02902364","02913335","02915854","02901947","02913376","02913389","02915834","02901864","02901828","02913348","02913390","02913405","02913349","02901830","02913345","02901792","02911255","02902065","02911136","02913421","02901983","02901984","02913369","02913393","02937203","02913394","02915839","02913378","02901884","02913350","03036284","02909916","02901948","02901877","02901949","02937204","02902019","02913338","02937205","02913362","02913363","02901878","02913380","02913397","02915845","02913415","02901879","02937206","02902020","02913373","02913399","02901870","02902021","02902217","02913400","02913416","02913401","02913402","02984872","02902068","02911054","02911139","02913343","02902112","02902023","02913384","02913418","02915851","02901881","02913334","02915852","02913403","02901914","02911140","02965844","03033088","02911141","02909507","02902071","02911057","02902806","02911142","03034642","02972941","02902646","02966041","02902695","02902883","02968745","02902649","02902884","02968746","03034756","02911092","02902072","03043601","02911143","03007968","02917406","02911144","02902935","03062869","03006153","02901918","02911145","02986347","02941821","02901704","02901858","02941675","03047409","02901705","02911060","02901957","02968743","02902077","03005741","02943573","02959440","02902654","02902885","02903076","02902115","02902657","02902887","03005403","02909702","02902659","02901974","02968748","02901977","02902255","02958005","02909919","02902937","02901923","02902818","02902082","02911153","02901710","02902083","02911064","02902426","02911066","02902897","02971633","02902116","02903068","02941811","02902891","02902663","02902892","02902664","02902121","02901978","02902256","03055754","02902666","02987738","03055753","02902667","02902905","02901775","02902820","02911157","02911158","03037821","02909660","02902087","02902821","02902368","02902460","02902822","02911160","02911161","02901713","02976714","02911162","02903022","02911069","02901715","02901927","02902089","03034626","02901843","02902894","02943042","02919811","02901929","02901930","02902371","02902462","02902091","02902372","02902826","02903028","02901933","02902828","02902094","02902095","02901656","02902096","02902938","02945982","03016970","02917398","02917405","02984175","02919819","03052793","02968895","02919812","02911167","02902099","02919813","02911190","02902103","02919817","02909671","02937297","03007898","02965847","02919804","02902352","03034841","03051649","03034125","02902040","02901850","02902914","02985779","02902226","02909608","02913339","02913340","02969393","03035160","02972393","02951261","02953322","02902603","02911238","02937305","02937274","02902193","02956009","03055759","02911202","02902196","02902445","02937198","03037987","02902854","02972657","02901897","02909900","02903106","02901874","02972395","03035190","02972397","03018381","02965845","02909513","02909500","02945813","02901465","02909637","02909512","02909582","02909613","03017930","02945320","03034898","03055758","02902158","02909639","03017931","02986346","02909711","02909588","03006847","02909651","02909596","02909541","02909626","02909543","02909655","02909505","02956007","02911224","03056233","03035957","03063548","03038151","03036031","03035958","03036032","02902237","02969398","03034134","03034138","02969400","02902238","02968892","02969401","02972400","02902239","02972401","03052792","02902123","02969399","03056352","02937307","02972659","02902061","02971548","02909506","03037251","02902172","02919802","02988326","02901839","03036191","03036033","03034991","03044608","03036881","03035959","02969402","02972403","02901970","02913388","03045092","02901979","02902208","02901863","02915831","03035715","02915833","03029254","02902209","02913411","02902210","02913407","02913412","03033492","02915835","02901865","02913360","02913377","02915836","02902211","02913361","02913391","02915837","03036283","02913336","02915838","02901866","02902214","02901867","02915840","02902215","02913395","02915841","03017996","02913396","02915857","02913370","02969543","02915842","03035840","02915843","02901869","02915844","02913398","02913331","02915858","02913372","02902111","03042565","02915847","02901871","02913332","02913382","03036245","02901880","02913351","02909925","02901951","02978448","02901952","02915850","02901873","02901953","02913385","02969955","03018497","02917402","02902182","03047321","02902457","02953323","03024442","02902482","02902705","02901972","03035900","03036103","03033873","03033859","03017998","03029169","03032577","03037728","02902515","02984374","03044231","03041172","03055287","02902075","03032339","03063566","03028483","03029637","03044599","03034126","02901919","03054764","03032578","03044132","03029144","02901956","03029268","03028577","03043705","03037858","03042093","03046933","03054701","02919808","03048184","03055756","03056548","03032959","02909873","02902080","03000416","03005402","02919809","02968749","03052795","02902118","02902120","02966042","03052796","02941492","03033089","02901925","02964770","02943039","02902092","03018688","02902093","02964771","03041524","02901968","03053768","03054763","03062766","02907203","02905601","03022965","02916491","02920596","03003117","03003115"],"CACA105373103":["02920759","02910960","02920749","02920912","02920750","02904120","02920752","02957991","02920761","02955424","02920754","02920920","02920777","02920779","02920795","02920760","02985277","02920764","02920781","02920746","02920765","02920808","02920809","03045315","02920767","02920755","02920756","02920758","02920800","02920773","02920774","02920775","02942943","02920780","02920782","02900710","02920772","03042359"],"CACA105442680":["03100240","03100233","03100234","03120443","03100231","03120430","03120433","03120435","03120540","03120541"],"CACA105462514":["03100240","03100233","03100234","03120443","03100231","03120430","03120433","03120435","03120540","03120541"],"CACA105552615":[],"CACA105448883":["01905165","01905279","01905280","01905151","01905152","01905283","01905284","01905163","01905286","01905287","01905288","01905289","01905155","01905164","01905143","01905290","01905291","01905292","01905159","01905278","01905147","01905281","01905150"],"CACA105450618":["03701191","03701192","03701195","03701197","03701198","03701203","03701206","03701207","03701209","03701210","03701215","03701225","03701220","03701204","03701214","03701217","03717080"],"CACA105504785":["01904597","01904404","01904608","01904609","01904610","01904611","01904598","01904613","01904614","01904615","01904616","01900086","01923511","01904619","01904620","01921516","01921518","01904625","01900084","01904601","01904653","01904630","01904631","01921520","01904654","01904514","01904637","01904639","01904605","01904617","01922325","01904607","01922162","01904622","01922163","01904632"],"CACA105447892":[],"CACA105561679":["03100240","03100233","03100234","03120443","03100231","03120430","03120433","03120435","03120540","03120541"],"CACA105557076":["02932844","03040221","03034072","02982440","03034074","02978527","02978528","03005814","02978529","03017760","03017761","03017763","03020125","03017764","03017765","03021190","03021191","03021601","03021882","03024678","03024679","03024680","03026244","03026954","03043827","03040080","03043829","03044048","03043833","03028023","03016374","03022853","03022857","03030796","03022858","03022859","03030797","03022860","03030799","03030801","03030802","03030803","03030805","03030807","03022865","03025591","03057877","02917886","02903633","02941711","02945457","02951013","03036139","03066816","03038728","03016403","03036281","03016407","03040389","03040390","03019655","03019664","03011151","03019665","03019666","03021186","03021406","03021188","03026869","03026870","03019657","03043688","03019844","03019660","03019662","03011149","03003112","03036141","02982438","03005813","03039592","02982441","02975402","03032399","03021881","03042357","03009113","03039855","03032400","03009114","03031797","03023056","03062230","03022854","03035194","03062210","03023057","03023058","03031798","03066588","03030798","03032381","03007361","03023059","03023060","03030960","03007359","03024930","03035195","03058465","03058469","03052756","03052772","03037680","03039589","03036138","02917485","02917511","02917512","02941115","02941617","02945560","02941553","02941618","03026926","03022738","03016404","03022741","03016406","03016401","03030813","03053940","03028035","03011655","03019846","02939363","02938080","02982063","03030705","03048111","03028027","03024821","03030707","03029155","02913733","02923870","02959384","02941117","02960593","02960594","02953660","02960353","02905283","03004119","02966882","02923872","02969413","02932993","02923873","03009053","02971734","02943656","02905260","02946913","02905273","02905802","02905289","02905291","02902336","02905277","02905237","02960521","02941251","02905307","02941171","02946439","02905308","02905239","02905298","02905271","03014462","02923875","02923876","02938091","03000782","03014759","03013023","03062209","02923879","03022745","03028036","03019603","03019597","03058988","03019827","02968618","03007611","02972211","02946069","03065609","03050881","03019057","03037619","03065607","02947564","03065111","03037682","03037621","03041990","03065121","03023036","03028029","03065105","03045190","02946974","03065110","03037683","03065124","03037684","03065130","03065135","03040224","03065108","03065106","03065134","03065109","03069086","03048117","03024538","03060900","03060901","03037424","03037425","03037426","03034289","03034296","03034295","03062911","03062941","03062901","03062923","03062900","03062936","03067479","03067358","03067330","03067193","03067195","03036850","02923871","02946971","03034297","02972162","02945536","02960352","02976436","03020487","03054771","03063386","03022524","03068850","03062475","03059002","03037029","03037030","03038388","03028484","03037415","02950772","03037416","03068833","03037417","03037418","02939366","02947063","02959676","02905287","02959678","03037419","02946836","03068907","03069098","02939367","03001994","03010210","03008758","03003602","03003604","03069094","03069205","03069095","03003866","03014165","03064689","03058895","03069085","03064656","03064683","02960511","02939368","02969957","03034291","03022894","02939369","03025922","03034293","03050153","03063318","02946391","02943895","02945881","02943896","02945882","03048243","03019598","03019599","03030702","03019826","02968619","03067503","03070105","03070052","03070057","03070173","03069088","03068357","03005273"],"CACA105555761":["03711684","03711692","03721807","03722336","03711693","03711689","03722357","03711681"],"CACA105367253":["07900967","07901017","07900943","07900908","07900944","07901028","07900913","07900090","07900920","07900921","07900922","07901026","07900930","07900932","07900965","07900947","07900914","07901027","07900089","07900928","07900091","07901023"],"CACA105441989":["08303189","08303190","08321612","08303153","08303196","08300790","08303188","08303197","08303198","08301028","08322787","08303181","08303202","08303203","08303204","08303208","08303365","08303211","08300653","08303154","08303363","08303215","08303157","08300740","08303216","08303219","08303222","08300268","08303225","08301014","08303228","08303230","08303231","08300251","08303237","08303240","08303178","08303243","08303242","08300130","08300316","08303246","08303247","08300123","08303252","08322281","08303250","08303255","08303260","08303261","08303264","08300252","08303262","08303268","08303270","08303272","08303273","08303271","08303275","08303368","08322381","08300117","08300641","08303179","08303280","08300659","08303284","08303289","08300850","08303291","08300253","08303293","08303294","08303296","08303180","08303295","08303297","08303299","08303182","08300116","08303300","08300655","08301105","08300269","08303302","08300686","08303303","08303304","08303370","08303307","08303308","08300771","08303309","08303311","08300654","08303312","08303361","08303314","08303184","08303318","08303319","08303317","08303185","08303321","08303322","08303320","08300425","08303326","08303328","08303329","08303327","08300039","08300254","08303335","08301026","08303186","08303343","08300328","08303342","08303362","08303344","08303347","08303348","08303350","08303351","08303353","08303354","08303356","08303193","08301034","08303359","08300739","08303210","08303155","08303212","08303213","08303360","08303214","08322278","08303227","08303161","08303229","08300118","08303232","08303233","08303235","08303234","08303251","08303256","08322285","08303257","08303258","08303265","08303269","08300661","08303277","08303279","08300692","08303281","08303288","08303369","08303292","08303298","08303301","08300775","08300656","08303315","08303183","08303324","08303325","08303332","08303331","08301016","08303336","08303338","08303340","08303341","08300788","08300076","08300741","08303349","08303352","08303357","08303152"],"CACA105558503":[],"CACA105467814":["02920912","02920752","02920754","02920920","02920777","02920779","03042407","02920760","02920765","03045315","02920758","02920735","02920773","02920774","02920775","02920776","02942943","02920782","02900710","02920772","03042359"]};
const basis="This is the fixed Dec 31, 2026 screen. MLRS term ends precede ONRR dates. Estimates use 10 years for leases or 2 for CAs. No standard term applies to units or PAs. Only qualifying non-directional completions with reported oil or gas since August 2026 can supply direct credit. CAs, units and PAs require compatible formations. A PA must also satisfy its parent unit. ONRR commitments and spatial overlap are separate evidence. Participating leases receive primary-term protection from an effective authorized CA. Qualifying elimination extensions under 43 CFR 3107.40 apply automatically. CHECK · the pull supplies no verified elimination dates or register determinations. No listing establishes expiration. Visible idle wells and operators provide context only. CSV keeps the entire selected group in its original order.";
const footerText=()=>basis;
const isoMonth=n=>n?String(n).replace(/^(\d{4})(\d{2})$/,"$1-$2"):"";
function idleRow(w){
 const m=w.lastReportedProd,y=Math.floor(m/100),mo=m%100,now=new Date();
 const cutoff=Date.UTC(Math.floor(idleCutoff/100),idleCutoff%100,0);
 const days=w.idleClass?(w.lastInjectionDate?(cutoff-Date.parse(w.lastInjectionDate))/86400000:null):
  m?Math.floor((Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())-Date.UTC(y,mo,0))/86400000):null;
 return {api:w.id,kind:w.type,jurisdiction:w.jurisdiction,surface:w.surface,mineral:w.jurisdiction==="Federal"||/federal minerals/i.test(w.jurisdiction)?"Federal · screen":"CHECK · unresolved",
 idleClass:w.idleClass||"",lastInjection:w.lastInjectionDate||"",minimum:w.idleMonthsMinimum??"",evidence:w.injectionEvidence||"",
 name:w.name,operator:w.operator,status:w.status,county:w.county,last:isoMonth(m),months:idleMonths(w),days,bucket:w.status==="Idle"?"idle":"active",lat:w.y,lng:w.x};
}
function idleRanking(){
 const a=filtered.filter(w=>!w.local&&w.idle).map(idleRow).sort((a,b)=>b.months-a.months||a.api.localeCompare(b.api));
 a.forEach((r,i)=>r.rank=i+1);
 return a;
}
const n=fmt;
function pct(o){return (o.share*100).toFixed(2)+"%";}
function standingRows(){
 const records=new Map();let total=0;
 for(const w of filtered){
  if(w.local)continue;
  const id=w.code||w.operator||"";
  if(!records.has(id))records.set(id,{operator:w.operator||"CHECK · operator missing",ogrid:w.code,panelAgainst:0,wells:0,producing:0,ocdRows:[]});
  const o=records.get(id);o.wells++;o.ocdRows.push(w);
  if(w.idle&&idleMonths(w)>=14){o.panelAgainst++;total++;}
  if(w.lastReportedProd>=202608)o.producing++;
 }
 const ranked=[...records.values()].sort((a,b)=>b.panelAgainst-a.panelAgainst||a.operator.localeCompare(b.operator));
 ranked.forEach((r,i)=>Object.assign(r,{rank:i+1,share:total?r.panelAgainst/total:0,good:!r.panelAgainst}));
 return {summary:{ocdAvailable:!!ranked.length},good:ranked.filter(r=>r.good),bad:ranked.filter(r=>!r.good)};
}
function standingCsv(s){
 toCSV("operator-standing",s.bad.concat(s.good).map(o=>({snapshot:"2026-12-31",rank:o.rank,operator:o.operator,operator_code:o.ogrid,official_count:"CHECK · official standing unavailable",map_share:pct(o),group:o.good?"No wells in the map estimate":"In the map estimate · review",map_estimate_14_months:o.panelAgainst,difference:"CHECK",wells_operated:o.wells,reporting_oil_or_gas_since_august_2026:o.producing,shut_in:"CHECK"})));
}
function exportCases(c){
 const rows=[];
 for(const r of c.rows){
  const f=r.feature;
  const base={serial:f.id,name:f.name,disp:f.disposition,acres:f.acres,prdcng:f.mlrsProduction,result:f.status,term_decided_by:f.termSource||"none",effective_date:f.effective,term_end:f.end,ta_only:"CHECK · no TA field",operator_inactive_well_review:"CHECK · no official standing",note:[f.reason,f.note].filter(Boolean).join(" "),owner_decision_pending:"CHECK · no decision log",case_bucket:f.bucket,legacy:f.legacy,formation:f.formation,via:f.via.join("|"),geometry:f.geometryBasis,listed:f.listed};
  for(const w of r.idle.length?r.idle:[{}])rows.push({...base,idle_api:w.api||"",idle_well_kind:w.kind||"",idle_name:w.name||"",idle_status:w.status||"",last_producing_month:w.last||"",days_idle:w.days??"",
   ...(w.idleClass?{idle_class:w.idleClass,last_injection_date:w.lastInjection,months_idle:w.months,months_are_minimum:w.minimum}:{})});
 }
 toCSV("no-capable-well-"+c.category+"-"+c.bucket,rows);
}
function reviewRow(r){
 const operators=new Set(), attrs=[], idle=[];
 for(const id of inCase[r.id]||[]){
  if(!wells.has(id))continue;
  const w=apiMap.get(id);if(!w)continue;
  if(w.operator)operators.add(w.operator);
  attrs.push(w.name,w.id,"04"+w.id+"0000");
  if(w.idle)idle.push(idleRow(w));
 }
 idle.sort((a,b)=>b.months-a.months||a.api.localeCompare(b.api));
 const ops=[...operators].sort().join(", ");
 const term={status:r.term,estimated:r.termSource==="ESTIMATED",end:r.end,eff:r.effective};
 const refs=Array.from(new Set([...r.links,...r.via,...r.overlaps,...r.fallback,r.parent])).filter(id=>id&&active.has(caseMap.get(id)));
 return {feature:r,serial:r.id,name:r.name,disp:r.disposition,acres:r.acres,prdcng:r.mlrsProduction,result:r.status,term,bucket:r.bucket,
  idle,operators:ops,idleCount:idle.length,longestIdle:idle.reduce((n,w)=>w.days==null?n:Math.max(n||0,w.days),null),
  fields:[r.id,r.name,r.legacy,(r.legacy||"").replace(/[ -]/g,""),r.status,r.reason,r.note,r.formation,ops,...refs,...attrs]};
}
function caseViews(rows){
 const bucket=k=>rows.filter(r=>r.bucket===k);
 const ordered=k=>bucket(k).sort((a,b)=>Number(a.term.estimated)-Number(b.term.estimated)||a.serial.localeCompare(b.serial));
 const allocation=rows.filter(r=>r.feature.via.length);
 return {all:rows,listed:ordered("listed"),check:rows.filter(r=>r.result==="CHECK"),
  capability:bucket("review"),units:rows.filter(r=>r.feature.kind==="Lease"&&[...r.feature.links,...r.feature.overlaps,...r.feature.fallback].some(id=>caseMap.get(id)?.kind==="Unit")),
  timing:allocation,caTerm:rows.filter(r=>r.result==="HELD BY CA IN TERM"),unknown:ordered("unknown"),aside:bucket("aside"),pending:[],future:bucket("future"),allocations:allocation,srp:[],held:ordered("held")};
}
function addJump(parent,r,label){
 const b=el("button",{type:"button",class:"nocap-jump"},label||r.id);
 b.onclick=e=>{e.stopPropagation();if(r.layer==="well"?wells.has(r.id):active.has(r))select(r);};
 parent.appendChild(b);
}
function linksForCase(parent,label,ids){
 const enabled=(ids||[]).map(id=>caseMap.get(id)).filter(r=>r&&active.has(r));
 if(!enabled.length)return;
 const row=el("div",{class:"nocap-meta"},label+" · ");
 enabled.forEach((r,i)=>{if(i)row.append(" · ");addJump(row,r);});parent.append(row);
}
function caseCard(row,i,category){
 const r=row.feature;
 const li=el("li",{class:"nocap-case","data-nocap-serial":r.id});
 const top=el("div"),title=el("button",{class:"nocap-serial nocap-jump",type:"button"},r.id);
 top.append(title,document.createTextNode("  "+(r.name||"")));
 const tag=(s,bad=false)=>top.append(el("span",{class:"nocap-tag"+(bad?" nocap-bad":"")},s));
 tag(r.status);tag(termText(row));
 if(r.via.length){tag("Reviewed agreement");tag("Verify timing",true);}
 if(r.bucket==="review")tag("Capability review");
 if(!r.hasGeometry)tag("CHECK · no polygon",true);
 if(r.kind!=="Lease"&&!r.formation)tag("CHECK · unresolved formation",true);
 li.append(top);
 li.append(el("div",{class:"nocap-meta"},"Disposition: "+r.disposition+" · Effective: "+(r.effective||"—")+" · Acres: "+fmt(r.acres)+" · MLRS: "+(r.mlrsProduction||"—")+" · Idle wells: "+(isOn("well")&&r.hasGeometry?fmt(row.idleCount):"—")+(row.longestIdle==null?"":" · longest idle "+fmt(row.longestIdle)+" days")));
 if(row.operators)li.append(el("div",{class:"nocap-meta nocap-operators"},"Well operators: "+row.operators));
 if(r.formation)li.append(el("div",{class:"nocap-meta"},"Formation: "+r.formation));
 li.append(el("div",{class:"nocap-meta"},r.reason));
 if(r.note||r.listed)li.append(el("div",{class:"nocap-meta"},r.note||CHECK));
 linksForCase(li,"ONRR commitments",r.links);
 linksForCase(li,"Allocated through",r.via);
 linksForCase(li,"Overlap",r.overlaps);
 linksForCase(li,"Fallback",r.fallback);
 linksForCase(li,"CHECK · spatial parent candidate only, no verified unit link",[r.parent]);
 const links=el("div",{class:"nocap-meta"});
 addJump(links,r,"Open case");links.append(" · ");
 const external=el("a",{href:r.url,rel:"noopener noreferrer",target:"_blank"},"MLRS record ↗");
 external.onclick=e=>e.stopPropagation();links.append(external);
 const srpUrl=root.CARegister.url(r.id);
 if(srpUrl){
  const srp=el("a",{href:srpUrl,rel:"noopener noreferrer",target:"_blank"},"Open BLM SRP ↗");
  srp.onclick=e=>e.stopPropagation();links.append(" · ",srp);
 }
 li.append(links);
 const d=el("details");d.append(el("summary",null,"Idle wells ("+(isOn("well")&&r.hasGeometry?row.idleCount:"—")+")"));
 d.onclick=e=>e.stopPropagation();
 if(!r.hasGeometry||!isOn("well")||!row.idle.length)d.append(el("div",null,!r.hasGeometry?"CHECK · MLRS supplied no footprint.":!isOn("well")?"Turn on Wells to inspect visible idle records.":"No matching non-directional idle wells in the current filters."));
 else{
  d.append(el("div",{class:"nocap-meta"},"Visible non-directional points in the supplied footprint. CHECK · this is location context only."));
  const scroll=el("div",{class:"nocap-detail-scroll"}),t=el("table"),h=el("tr");
  for (const name of ["API","Well kind","Name","Status","Last producing month","Days idle"])h.append(el("th",null,name));
  t.append(h);
  for(const w of row.idle){
   const tr=el("tr"),a=el("td");addJump(a,apiMap.get(w.api));tr.append(a);
   const kind=w.idleClass?idleDescription(apiMap.get(w.api)):w.kind;
   for(const v of [kind,w.name,w.status,w.last||"CHECK",w.days??"—"])tr.append(el("td",null,v));
   t.append(tr);
  }
  scroll.append(t);d.append(scroll);
 }
 li.append(d);ncCase(li,top,category,row,i);
 li.onclick=()=>{
  if(!ncPrefs.enabled||!active.has(r))return;
  if(!r.g?.length){clearHighlight();select(r,false);return;}
  highlightFeature(r);if(state.highlight)ncPick({category,serial:r.id});
 };
 return li;
}
const emptyReasons={
  aside:"CHECK · No separate set-aside register in the California pull.",
  pending:"CHECK · No owner decision log in this public snapshot.",
  srp:"CHECK · No verified closed-agreement register or elimination events. No extension date was inferred.",
  caTerm:"No authorized CA was in term on the screening date.",
  capability:"No capability-only entries in this group. CHECK · WellSTAR has no separate TA/expiry field.",
  future:"No future effective date in this group."
};
function showCases(category,categoryRows,bucket){
 clearIdleChrome();
 const views=caseViews(categoryRows);
 const unit=category==="unitChecks",lease=category==="leases";
 const chips=CASE_CHIPS.filter(([k])=>unit?["check","held","all"].includes(k):lease||!["units","timing","caTerm","allocations","srp"].includes(k));
 if(!chips.some(([k])=>k===bucket))bucket=unit?"check":!views.listed.length&&views.unknown.length?"unknown":"listed";
 const rows=views[bucket], n=views.listed.length, estimated=views.listed.filter(r=>r.term.estimated).length;
 state.current={kind:"cases",category,bucket,rows,all:categoryRows,result:views};
 $("nocap-csv").disabled=!rows.length;
 const line=unit?"CHECK covers "+views.check.length+" of "+categoryRows.length+" authorized units. This review is separate from lease, CA and PA lists.":
   n+" of "+categoryRows.length+" "+({leases:"leases",cas:"CAs",pas:"PAs"})[category]+" listed ("+(n-estimated)+" recorded term ends, "+estimated+" computed). CHECK covers "+views.check.length+" cases, including "+n+" listed. Term unknown: "+views.unknown.length+". Set aside: "+views.aside.length+". Awaiting capability determination: "+views.capability.length+". Review tabs may overlap. Authorized cases only.";
 $("nocap-status").textContent=line+(lease?" CA term basis: "+views.caTerm.length+". Allocated production with timing to verify: "+views.timing.length+". Reviewed agreements: "+views.allocations.length+".":"")+(n?" Check production and the register for every listing.":"");
 if(!rows.length)$("nocap-status").append(el("div",{class:"nocap-ocd-warning"},emptyReasons[bucket]||"No entries in this group."));
 if(bucket==="units")$("nocap-status").append(el("div",{class:"nocap-ocd-warning"},"CHECK · unit links and mapped overlaps require review. A unit link alone does not establish allocation."));
 if(bucket==="timing"||bucket==="allocations")$("nocap-status").append(el("div",{class:"nocap-ocd-warning"},"CHECK · confirm each allocation schedule and timing."));
 for(const [key,name] of chips){
  const b=el("button",{type:"button",class:"nocap-chip"+(key===bucket?" nocap-chip-on":""),"data-nocap-bucket":key},name+" ("+fmt(views[key].length)+")");
  b.onclick=()=>{showCases(category,categoryRows,key);ncView();};$("nocap-chips").append(b);
 }
 const list=$("nocap-list"),bar=el("div",{class:"nocap-sort-fields",role:"group","aria-label":"Sort cases by field"});list.before(bar);
 const items=new Map();
 const order=ncListOrder(rows,r=>r.fields,["serial","name","operators","result",r=>r.term.end,"disp",r=>r.term.eff,"acres","prdcng","idleCount","longestIdle"],subset=>{
  list.replaceChildren(...subset.map(r=>{if(!items.has(r))items.set(r,caseCard(r,items.size,category));return items.get(r);}));
 });
 ["Serial","Name","Operator","Result","Term end","Disposition","Effective","Acres","MLRS","Idle wells","Days idle"].forEach((h,i)=>bar.append(order.button(h,i)));
 order.update();$("nocap-foot").textContent=basis;
}
function resetView(msg){
 clearIdleChrome();state.current=null;state.idleRank=null;
 $("nocap-list").replaceChildren();$("nocap-status").textContent=msg;
 $("nocap-csv").disabled=true;$("nocap-search").disabled=true;$("nocap-foot").textContent="";
}
function runCategory(category,bucket){
 if(!Object.hasOwn(gate,category))return;
 const k=gate[category];
 if(fed.includes(k))root.CAHolding.check();
 if(state.current&&(state.current.category||state.current.kind)!==category)clearHighlight();
 state.panel.querySelectorAll("[data-nocap-run]").forEach(b=>b.setAttribute("aria-pressed",String(category===b.dataset.nocapRun)));
 if(!isOn(k)||!visible(k).length){
  resetView("Enable "+namesFor[category]+" and its sublayers to view matching records. No matching records are enabled.");
  ncRestore={category,bucket};ncPrefs.save({view:ncRestore});return;
 }
 ncRestore=null;
 $("nocap-search").disabled=false;
 if(category==="idleRank"){state.idleRank=idleRanking();renderIdleRank({},bucket||"all",500);}
 else if(category==="standing"){renderStanding(standingRows(),{});}
 else showCases(category,visible(k).map(reviewRow).sort((a,b)=>a.serial.localeCompare(b.serial)),bucket);
 ncView();
 return state.current;
}
function ncResume(){
 if(!booted||!ncPrefs.enabled)return;
 if(ncRestore&&!state.current)runCategory(ncRestore.category,ncRestore.bucket);
 const p=ncPrefs.pick;
 if(!p||state.highlight||ncParked)return;
 const r=caseMap.get(p.serial);
 if(p.serial&&r&&active.has(r)&&r.g){highlightFeature(r,true);ncPick(p);}
 else if(p.api&&wells.has(p.api))highlightWell({api:p.api,lat:apiMap.get(p.api).y,lng:apiMap.get(p.api).x},true);
 else clearHighlight();
}
function refresh(){
 active=new Set(keys.flatMap(k=>visible(k)));
 wells=new Set(filtered.map(r=>r.id));
 booted=true;
 picker.refreshSearch();
 const p=ncPrefs.pick;
 if(p&&!(p.api?wells.has(p.api):active.has(caseMap.get(p.serial))))clearHighlight();
 if(state.current)runCategory(state.current.category||state.current.kind,state.current.bucket);
 else ncResume();
}
function invalidate(){
 if(!booted)return;
 active.clear();wells.clear();
 if(state.current)ncRestore={category:state.current.category||state.current.kind,bucket:state.current.bucket};
 if(state.highlight){map.removeLayer(state.highlight);state.highlight=null;}
 ncParked=null;
 resetView("Updating visible layers…");picker.refreshSearch();
}
mount();
root.NMNoCapableWell={mount,run:runCategory,state};
 // Load supporting facts in the background, never on the first-draw path.
 const checkFacts=()=>root.CAHolding.check();
 if(root.requestIdleCallback)root.requestIdleCallback(checkFacts,{timeout:3000});
 else setTimeout(checkFacts,250);
root.CAFederal={refresh,invalidate,clearHighlight:picker.clearHighlight,selectInBounds:picker.selectInBounds,allowed:picker.allowed,run:runCategory};
})(window);
