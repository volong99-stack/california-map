/* Public, local-file reconciliation. Raw rows and session overlays never enter map data. */
(()=>{"use strict";
const PREFIX="le-update", MAX=20000, BYTES=20*1024*1024, sess=[], sources={PUBLIC:"Public agency export",}, required=["record_id","api","kind","unit","basis"], fields=[...required,"value","lat","lon","crs","context","period"], unit={formation_top:["ft","m"],formation_base:["ft","m"],paired_interval:["ft","m"],pressure_estimate:["psi","kpa"],mud_weight:["ppg"],oil_monthly:["bbl"],gas_monthly:["mcf"],well_location:["none"]};
const val=(v)=>typeof v==="string"?v.trim():typeof v==="number"&&Number.isFinite(v)?String(v):"";
const api=v=>{
 if(typeof v!=="string")return "";
 const raw=v.trim().replace(/[.\s-]/g,"");
 if(!/^\d+$/.test(raw))return "";
 if(raw.length===8)return raw;
 if(/^04\d{8}(?:00|0000)?$/.test(raw))return raw.slice(2,10);
 if(/^\d{8}0000$/.test(raw)&&!raw.startsWith("04"))return raw.slice(0,8);
 if(/^04\d{8}(?:\d{2}|\d{4})$/.test(raw))return raw;
 return "";
};
const num=v=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(val(v))&&Number.isFinite(Number(v));
const cmpKey=r=>JSON.stringify([r.api,r.kind,r.basis,r.context,r.period,r.unit]);
const digest=async buf=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",buf))].map(x=>x.toString(16).padStart(2,"0")).join("");
function csv(t){
 let data=[],row=[],v="",q=false,end=false;
 function field(){row.push(v);v="";end=false;} function line(){if(row.some(x=>x!==""))data.push(row);row=[];if(data.length>MAX+1)throw Error("20,000 data rows maximum per preview.");}
 for(let i=0;i<t.length;i++){let c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){v+='"';i++;}else{q=false;end=true;}}else v+=c;continue;}
 if(c==='"'&&!v&&!end){q=true;continue;}
 if(c===","||c==="\r"||c==="\n"){field();if(c!==","){if(c==="\r"&&t[i+1]==="\n")i++;line();}continue;}
 if(c==='"'||end)throw Error("Malformed CSV quoting.");v+=c;}
 if(q)throw Error("Unterminated CSV quote.");if(v||row.length||end){field();line();}
 let h=(data.shift()||[]).map(x=>x.trim().toLowerCase());if(h.some(x=>!x)||new Set(h).size!==h.length||required.some(x=>!h.includes(x)))throw Error("Missing or duplicate required CSV headers.");
 return data.map((r,i)=>{if(r.length!==h.length)throw Error("CSV column count differs on record "+(i+1));return Object.fromEntries(h.map((k,j)=>[k,r[j]]));});
}
function parse(t,name){
 t=t.replace(/^\uFEFF/,"");if(/\.csv$/i.test(name))return csv(t);
 if(!/\.json$/i.test(name))throw Error("Choose CSV or california-update-v1 JSON.");
 let j=JSON.parse(t);if(j?.schema!=="california-update-v1"||!Array.isArray(j.records))throw Error("JSON needs schema california-update-v1 and a records array.");
 return j.records;
}
// Resolve only enabled public records, never local entries or filtered-out wells.
function wells(){
 if(!isOn("well")||!db.well)return null;
 return {get(id){
  const w=apiMap.get(id);
  if(!w||w.local||!canSelect(w))return [];
  return [{lon:w.x,lat:w.y,api:w.id,name:w.name,county:w.county,plss:[w.town,w.section].filter(Boolean).join(" ")}];
 }};
}
const hav=(p,q)=>111195*Math.hypot((p.lon-q.lon)*Math.cos((p.lat+q.lat)*Math.PI/360),p.lat-q.lat);
function assess(all, base, well=wells()){
 if(!Array.isArray(all)||!all.length||all.length>MAX)throw Error("Choose a file with 1 to 20,000 records.");
 const recs=[],ids=new Map(),keys=new Map();
 for(const raw of all){
  const row={raw,errors:[],comp:"",loc:""};
  const errors=row.errors;
  if(!raw||typeof raw!=="object"||Array.isArray(raw)){errors.push("Not a record object");recs.push(row);continue;}
  const r=row.normalized={record_id:typeof raw.record_id==="string"?val(raw.record_id):"",api:api(raw.api),kind:val(raw.kind).toLowerCase(),unit:val(raw.unit).toLowerCase(),basis:val(raw.basis),context:val(raw.context),period:val(raw.period),crs:(val(raw.crs)||"NONE").toUpperCase(),value:num(raw.value)?Number(raw.value):null,lat:num(raw.lat)?Number(raw.lat):null,lon:num(raw.lon)?Number(raw.lon):null};
  if(!r.record_id)errors.push("record_id must be nonempty text");else ids.set(r.record_id,(ids.get(r.record_id)||0)+1);
  if(!r.api)errors.push("Use a California API as text, 8 digits or 04 plus 8 digits and any completion suffix.");
  if(!Object.hasOwn(unit,r.kind)||!unit[r.kind].includes(r.unit))errors.push("Unrecognized type/unit pairing");
  if(!r.basis)errors.push("basis is required (no datum or meaning is inferred)");
  if(r.kind==="well_location"){if(r.crs!=="EPSG:4326")errors.push("Locations require declared EPSG:4326");}
  else if(r.value===null||r.value<0||(r.value===0&&!["oil_monthly","gas_monthly"].includes(r.kind)))errors.push("Invalid value or zero placeholder");
  if(["formation_top","formation_base","paired_interval","pressure_estimate","mud_weight"].includes(r.kind)&&!r.context)errors.push("Context required: formation, station or other stable measurement ID");
  if(["oil_monthly","gas_monthly"].includes(r.kind)&&!(/^\d{4}-(0[1-9]|1[0-2])$/.test(r.period)&&r.context))errors.push("Monthly quantities require YYYY-MM and a stream scope/context");
  if(!["EPSG:4326","NONE"].includes(r.crs))errors.push("Unsupported CRS. No coordinate conversion attempted.");
  if(r.crs==="EPSG:4326"&&(r.lat===null||r.lon===null||r.lat<32||r.lat>43||r.lon< -126||r.lon> -113))errors.push("Coordinate pair missing, malformed or outside regional envelope");
  if(r.crs==="NONE"&&(val(raw.lat)||val(raw.lon)))errors.push("Coordinates supplied without a supported CRS");
  if(r.api&&r.basis){const k=cmpKey(r);keys.set(k,(keys.get(k)||0)+1);}
  recs.push(row);
 }
 for(const row of recs){
  const r=row.normalized;if(!r)continue;
  if(ids.get(r.record_id)>1)row.errors.push("Duplicate record ID in upload");
  if(keys.get(cmpKey(r))>1)row.errors.push("Ambiguous duplicate observation key in upload");
  if(row.errors.length)continue;
  const pt=well?.get(r.api.length===8?r.api:r.api.slice(2,10));
  if(!well)row.loc="CHECK · Wells off or loading. No location comparison.";
  else if(!pt?.length)row.loc="CHECK · No enabled WellSTAR API8 match.";
  else if(pt.length!==1)row.loc="Ambiguous API8 in bundled WellSTAR; unplotted";
  else if(r.crs==="EPSG:4326"&&hav(r,pt[0])>25){row.loc="Location differs from WellSTAR point by "+Math.round(hav(r,pt[0]))+" m; unplotted";}
  else if(r.api.length!==8)row.loc="API8 location lead only; full UWI unresolved; unplotted";
  else {
   row.locationLead=pt[0];
   row.loc=r.crs==="EPSG:4326"?"Coordinate near unique WellSTAR point; location type still unverified":"Unique approximate WellSTAR point; not a verified observation location";
  }
  if(r.kind==="well_location"){
   if(!well)row.comp="CHECK · No bundled comparison available";
   else if(r.api.length!==8)row.comp="Full UWI cannot be compared to an API8 well point";
   else if(pt?.length!==1)row.comp="CHECK · No unique visible API8 geometry to compare";
   else row.comp="Spatial cross-check only: "+hav(r,pt[0]).toFixed(1)+" m to approximate WellSTAR point; reference/coordinate type not assumed equal";
  }else if(!(base instanceof Map)||!base.size)row.comp="CHECK · No same-basis baseline supplied.";
  else {
   const b=base.get(cmpKey(r));
   if(!Array.isArray(b)||!b.length)row.comp="No exact ID, context, period and unit match";
   else if(b.length!==1||!Number.isFinite(b[0].value))row.comp="Ambiguous/unusable exact baseline";
   else {row.baseline={value:b[0].value,source:String(b[0].source??"")};const d=r.value-b[0].value;row.comp=d===0?"Exact comparison: same value":"Conflicting value: difference "+d+" "+r.unit+"; original retained";}
  }
 }
 return recs;
}
let els=null, preview=null, seq=0, base=null;
const el=(id)=>document.getElementById(PREFIX+"-"+id);
const msg=(m)=>el("status").textContent=m;
function shaName(s){return s.replace(/[^A-Za-z0-9_.-]/g,"_").slice(0,70);}
function download(t,name,mime){ const url=URL.createObjectURL(new Blob([t],{type:mime}));const a=document.createElement("a"); a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function render(){
 const body=el("rows"), p=preview;body.replaceChildren();const start=p?p.page*50:0;
 if(p) for(const o of p.recs.slice(start,start+50)){
  const tr=document.createElement("tr");
  for(const s of [o.normalized?.record_id??"Invalid",o.normalized?.api??"",o.normalized?.kind??"",o.normalized?([o.normalized.value??"",o.normalized.unit,o.normalized.context,o.normalized.period,o.normalized.lat===null?"":("lat "+o.normalized.lat+", lon "+o.normalized.lon),o.normalized.crs,o.normalized.basis].filter(x=>x!=="").join(" · ")):"",o.errors.join(" · ")||o.comp,o.loc]){
   const td=document.createElement("td");td.textContent=s;tr.append(td);
  }body.append(tr);
 }
 el("page").textContent=p?"Rows "+(start+1)+"–"+Math.min(start+50,p.recs.length)+" of "+p.recs.length:"No file preview";
 el("prev").disabled=!p||p.page===0;el("next").disabled=!p||(p.page+1)*50>=p.recs.length;
 el("add").disabled=!p||!p.recs.some(o=>!o.errors.length)||sess.some(s=>s.sha256===p.sha256);
 el("backup").disabled=!p;
 el("layers").replaceChildren();
 for(const s of sess){
  const li=document.createElement("li");li.textContent=s.file_name+" · "+sources[s.source_type]+" · "+s.valid_count+" previewed rows, "+s.locations+" known API8 location leads · session only";
  const b=document.createElement("button");b.textContent="Save version";b.onclick=()=>save(s);li.append(" ",b);el("layers").append(li);
 }
}
function save(p){
 const out={schema:"california-update-v1",receipt:{source_type:p.source_type,source_name:p.source_name,snapshot_date:p.snapshot_date,file_name:p.file_name,sha256:p.sha256,previewed_at:p.previewed_at,valid_count:p.valid_count,record_count:p.recs.length,committed_at:p.committed_at??null,state:p.committed_at?"session overlay":"preview only"},validation:p.recs.map(({normalized,errors,comp,loc,baseline,locationLead})=>({normalized,errors,comparison:comp,location:loc,baseline,locationLead})),records:p.recs.map(o=>o.raw)};
 download(JSON.stringify(out,null,2),"reconciliation-"+shaName(p.file_name)+".json","application/json");
}
async function load(){
 const token=++seq;preview=null;render();
 const f=el("file").files[0],type=el("source").value, name=el("label").value.trim(), date=el("date").value;
 try{
  if(!f||!Object.hasOwn(sources,type)||!name||!date)throw Error("Choose source, add a dataset label and snapshot date, then select a local file.");
  if(f.size>BYTES)throw Error("20 MiB maximum. Split larger exports into smaller files.");
  msg("Reading local file. The map snapshot will not change.");
  const b=await f.arrayBuffer();const raw=new TextDecoder("utf-8",{fatal:true}).decode(b);
  const recs=assess(parse(raw,f.name),base), sha256=await digest(b);
  if(token!==seq)return;
  const valid_count=recs.filter(o=>!o.errors.length).length;
  const locations=recs.filter(o=>o.locationLead).length;
  preview={recs,sha256,valid_count,locations,page:0,source_type:type,source_name:name,snapshot_date:date,file_name:f.name,previewed_at:new Date().toISOString()};
  msg(valid_count+" reviewable · "+(recs.length-valid_count)+" rejected · "+locations+" unique WellSTAR location leads (not surveyed). "+(sess.some(s=>s.sha256===sha256)?"These exact file bytes were already added. ":"")+"Base snapshot unchanged.");
  render();
 }catch(e){if(token===seq)msg("Preview failed: "+e.message+" Base and previously added session files are unchanged.");}
}
function add(){
 const p=preview;if(!p||sess.some(x=>x.sha256===p.sha256)||!p.valid_count)return;
 if(!confirm("Add these "+p.valid_count+" reviewable rows as a separate session data overlay? Conflicts stay labeled and nothing in the existing map is replaced."))return;
 const s={...p,committed_at:new Date().toISOString()};sess.push(s);
 document.dispatchEvent(new CustomEvent("california:update-overlay",{detail:{mode:"append_session_only",source_type:s.source_type,source_name:s.source_name,snapshot_date:s.snapshot_date,sha256:s.sha256,records:s.recs.filter(o=>!o.errors.length)}}));
 msg("Separate session dataset added. Save its JSON receipt to retain it across reloads. No snapshot edits or network transfer. Only form settings persist.");render();
}
function close(){if(!els)return;els.close();++seq;preview=null;}
function create(){
 const d=document.createElement("dialog");d.id=PREFIX;d.setAttribute("aria-labelledby",PREFIX+"-title");
 d.innerHTML=
 '<header><h2 id="le-update-title">Data update & reconciliation</h2><button type="button" id="le-update-close">Return to map</button></header>'+
 '<p class="mark">Preview a public agency export locally. The installed snapshot and screening decisions stay unchanged. CHECK · licensed and private exports are outside this public map. Turn on Wells for location checks against visible WellSTAR APIs.</p>'+
 '<div data-strip><label>Source <select id="le-update-source"><option value="">Choose…</option><option value="PUBLIC">Public agency export</option><option value="licensed" disabled>Licensed export · CHECK · unavailable in the public map</option></select></label><label>Dataset <input id="le-update-label" maxlength="160" placeholder="Agency and dataset"></label><label>Snapshot <input id="le-update-date" type="date"></label></div>'+
 '<div data-strip><label>Local export <input id="le-update-file" type="file" accept=".csv,.json"></label><button id="le-update-preview">Preview only</button><button id="le-update-template">CSV template</button></div>'+
 '<p id="le-update-status" role="status">Select a local CSV or california-update-v1 JSON file.</p>'+
 '<div class="rowbox"><table><thead><tr><th>Record</th><th>Exact API/UWI</th><th>Kind</th><th>Proposed value / basis</th><th>Validation or comparison</th><th>Location limits</th></tr></thead><tbody id="le-update-rows"></tbody></table></div>'+
 '<div data-strip><button id="le-update-prev">Previous</button><span id="le-update-page"></span><button id="le-update-next">Next</button><button id="le-update-backup">Save JSON receipt</button><button id="le-update-add">Add separate session dataset</button></div>'+
 '<h3>Session overlays</h3><ul id="le-update-layers"></ul><small>Accepted values are not automatically plotted or treated as verified geology. No across-source conversion, blending, automatic refresh, or overwrite.</small>';
 document.body.append(d);els=d;
 d.addEventListener("close",()=>{++seq;preview=null;el("rows").replaceChildren();});
 const store=window.NMMapStates.map2d,settings=store.read("updatePreview");
 for(const key of ["source","label","date"]){
  const field=el(key);
  if(typeof settings[key]==="string")field.value=settings[key];
  const remember=()=>store.save("updatePreview",{[key]:field.value});
  field.addEventListener("input",remember);field.addEventListener("change",remember);
 }
 el("close").onclick=close;d.addEventListener("cancel",()=>{++seq;preview=null;});
 el("preview").onclick=load;el("prev").onclick=()=>{preview.page--;render();};el("next").onclick=()=>{preview.page++;render();};el("add").onclick=add;el("backup").onclick=()=>save(preview);
 el("template").onclick=()=>download(fields.join(",")+"\n","california-update-template.csv","text/csv");
 for(const key of ["source","file","label","date"])el(key).addEventListener("change",()=>{++seq;preview=null;render();msg("Input changed. Preview the current file before adding it.");});
}
window.CaliforniaUpdates={open(o={}){if(!els)create();base=o.baseIndex instanceof Map?o.baseIndex:null;if(!els.open){preview=null;render();msg("Select a local CSV or california-update-v1 JSON file.");els.showModal();}},comparisonKey:cmpKey,_test:{parse,assess}};
const launch=document.getElementById("ca-update");
if(launch)launch.onclick=()=>window.CaliforniaUpdates.open();
})();