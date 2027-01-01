/* California adapters for the public mapping and decline tools. */
(()=>{
"use strict";
const CAAnalysisStore={
 read(k){try{return JSON.parse(localStorage.getItem("ca-analytics."+k))||{}}catch{return {}}},
 save(k,v){try{localStorage.setItem("ca-analytics."+k,JSON.stringify({...this.read(k),...v}))}catch{}}
};
const CAAnalysisStates={map2d:CAAnalysisStore};
const CAAnalysisData=(()=>{
 const files=new Map(),monthText=m=>(2020+Math.floor(m/12))+"-"+String(m%12+1).padStart(2,"0");
 const rawMonth=s=>(Number(s.slice(0,4))-2020)*12+Number(s.slice(5))-1;
 const days=m=>new Date(Date.UTC(2020,m+1,0)).getUTCDate();
 // The index joins to the original month and point identifiers. Do not retain county-wide data in a growing cache.
 async function get(k){
  if(files.has(k))return files.get(k);
  const name="analysis/"+k;
  const job=(async()=>{
    const s=document.createElement("script");s.src=name+".js";
    try{
     await new Promise((resolve,reject)=>{s.onload=resolve;s.onerror=()=>reject(Error("Missing local file "+name));document.head.append(s);});
     const data=await payloads[name];
     if(!data)throw Error("The packaged view is unavailable.");
     return data;
    }finally{s.remove();delete payloads[name]}
  })();
  files.set(k,job);
  try{
   const data=await job;
   const months=[...files.keys()].filter(k=>k.startsWith("months-"));
   while(months.length>3)files.delete(months.shift());
   return data;
  }catch(e){files.delete(k);throw e}
 }
 let basis=null,admitted=new Set();
 function visible(){if(!isOn('well'))return new Set();if(basis!==filtered){basis=filtered;admitted=new Set(filtered.map(r=>r.id));}return admitted;}
 function visibleIds(ids){const allowed=visible();return ids.filter(a=>allowed.has(a));}
 function caseIds(id){const r=caseMap.get(id);return r&&isOn(r.layer)&&window.CAAnalysisVisibleCase(r)?visibleIds(r.apis||[]):[];}
 const point=(api,suffix)=>"04"+api+String(suffix).padStart(2,"0");
 function identity(c,api,r){
  const [field,area,pool,label,operator]=c.ids[r[2]]||[];
  return {field,area,pool,label,operator,api:point(api,r[1])};
 }
 const issues=["","Multiple source rows in the first positive month.","The first positive row is estimated.","No valid reported producing-day denominator.","Annual reporting point did not reconcile."];
 let rankingJob;
 async function rankData(){
  if(rankingJob)return rankingJob;
  return rankingJob=(async()=>{
   await obtain("well");
   const [c,d]=await Promise.all([get("catalog"),get("startup")]);
   const rows={oil:[],gas:[]},withheld={};
   for(const ph of ["oil","gas"]){
    for(const [api,m,suf,idx,days,vol] of d.rows[ph]){
     const w=apiMap.get(api);if(!w)continue;
     const [field,area,code,pool,operator]=c.ids[idx];
     const month=monthText(m),source=c.sources.find(s=>s[0].startsWith(month.slice(0,4))&&s[0].includes("MonthlyProduction"));
     rows[ph].push({api,name:w.name,lat:w.y,lon:w.x,county:w.county,spud_date:w.spud,operator,pool,month,days,amount:vol,rate:vol/days,
       source_receipts:[source],evidence:{month,sourceAPI:point(api,suf),field,area,poolCode:code,pool,operator,days,volume:vol,flag:"Reported"}});
    }
    for(const [api,[why,m]] of Object.entries(d.issues[ph]))(withheld[api]||={})[ph]="CHECK · "+monthText(m)+" · "+issues[why];
   }
   window.NMStartupWithheld=withheld;
   window.NMStartupRanking={rows,method:"First observed positive phase month in WellSTAR since January 2020. One source row, reported volume and 1 to the calendar month's number of producing days. Multiple rows, estimates and invalid day counts are withheld. Operator and pool use the annual WellSTAR reporting point. The three-month calendar-day oil proxy in well details remains separate. Earlier production and true initial rates need CHECK.",coverage:{oil:rows.oil.length,gas:rows.gas.length,withheldOil:Object.keys(d.issues.oil).length,withheldGas:Object.keys(d.issues.gas).length}};
  })().catch(e=>{rankingJob=null;throw e;});
 }
 async function load(api){
  const w=apiMap.get(api);
  if(!w||!visible().has(api))throw Error("Well outside the current layers and filters.");
  const c=await get("catalog"),file=c.lookup[api];
  const rr=file!=null?(await get("months-"+file))[api]:[];
  const groups=new Map();
  for(const r of rr){if(!groups.has(r[0]))groups.set(r[0],[]);groups.get(r[0]).push(r);}
  if(!window.CA_HISTORY?.[api]&&(w.prodMonths||w.injMonths))await script("history/"+api.slice(-3)+".js");
  const d={api,sourceRows:window.CA_HISTORY?.[api]||[],cutoff:"2026-08",admitted:{oil:0,gas:0},oil:[],gas:[],notes:["WellSTAR public monthly production and annual reporting points since January 2020. August 2026 is the common screening month. CHECK · Earlier amounts and lifetime recovery are not established."]};
  if(!rr.length){d.notes.push("CHECK · No public production rows for this well. Injection data, where available, stay in the monthly table.");return d;}
  for(let m=rr[0][0];m<=Math.max(79,rr.at(-1)[0]);m++){
   const group=groups.get(m)||[],month=monthText(m);
   const raw=group.map(r=>{
    const i=identity(c,api,r),src=c.sources.find(s=>s[0].startsWith(month.slice(0,4))&&s[0].includes("MonthlyProduction"));
    return {sourceApi:i.api,month,rawPool:i.label,rawOperator:i.operator,field:i.field,area:i.area,poolCode:i.pool,rawOil:r[4],rawGas:r[5],rawDays:r[3],storedFlag:r[6]?"M":"E",sourceURL:src[1],sourceSHA256:src[2]};
   });
   const r=group.length===1?group[0]:null,i=r&&identity(c,api,r),valid=Boolean(i?.operator&&i?.label),id=valid?JSON.stringify([r[1],r[2]]):null;
   const reason=!group.length?"Missing report. No zero assumed.":!r?"Multiple reporting points. No single stream established.":m>79?"After August 2026 reporting cutoff.":!valid?"Unresolved annual operator or reporting pool.":!r[6]?"Estimated production.":r[3]!==days(m)?"Partial or unknown reported producing days.":null;
   for(const [ph,col,u] of [["oil",4,"bbl"],["gas",5,"Mcf"]]){
    const why=reason||(r[col]>0?null:"No positive phase volume.");
    d[ph].push({month,volume:why?null:r[col],producingDays:r?.[3],volumeUnit:u,intervalVerified:!reason,identityVerified:valid&&m<=79,usable:!why,reason:why,
     sourceRef:i?"WellSTAR · "+month+" · "+i.api+" · "+[i.field,i.area,i.pool].join("/"):"See source evidence.",pool:i?.label,operator:i?.operator,identity:id,raw});
    if(!why)d.admitted[ph]++;
   }
  }
  return d;
 }
 async function area(request,active){
  if(!isOn("well"))throw Error("CHECK · Turn on Wells for the fixed cohort and its linked APIs.");
  const c=await get("catalog"),{scope,phase,pool}=request,gas=phase==="gas",col=gas?5:4,unit=gas?"Mcf":"bbl";
  const m=NMAreaModel,axis=m.calendar(request.end,request.length),first=rawMonth(axis[0].month),last=rawMonth(axis.at(-1).month);
  const counts={indexed:0,outsideCounty:0,otherFormation:0,mixed:0,matched:0,any:0,complete:0,beforePool:0};
  const monthly=axis.map(x=>({...x,reporters:0,volume:null,rate:null})),rows=Array.from({length:80},(_,i)=>({month:monthText(i),days:days(i),volume:null,partialVolume:null,reporters:0,partialReporters:0}));
  const members=[],exclusions=[],excluded={},byFile=new Map(),historyPools=new Map(),fitPools=new Map();
  let reporting=0;
  function omit(api,code,month,reported=0){excluded[code]=(excluded[code]||0)+1;exclusions.push({api,code,month,reported});}
  const formation=scope.formation;
  for(const w of filtered){
   if(w.local||!belongs(scope.kind,scope.key,w))continue;
   counts.indexed++;
   if(scope.county&&scope.county!==w.county){counts.outsideCounty++;continue;}
   if(formation!=="All"&&!(w.points||[]).some(r=>r[4]===formation)){counts.otherFormation++;continue;}
   counts.matched++;
   const k=c.lookup[w.id];if(k==null){omit(w.id,"missing",axis[0].month);continue;}
   if(!byFile.has(k))byFile.set(k,[]);byFile.get(k).push(w);
  }
  for(const [file,wells] of byFile){
   if(!active())return;
   const rr=await get("months-"+file);if(!active())return;
   for(const w of wells){
    const bins=rr[w.id]||[],v=[],historic=new Set();let previous=null,ref=null,loss=null,any=false,operator,name,receipt,used=false;
    let x=0;
    for(let mo=0;mo<=79;mo++){
     const start=x;while(x<bins.length&&bins[x][0]===mo)x++;
     const r=x-start===1?bins[start]:null,id=r&&c.ids[r[2]],i=mo-first;
     const issue=!r?(x>start?"multiple":"missing"):!id?.[3]||!id[4]?"identity":!r[6]?"flag":r[3]<=0||r[3]>rows[mo].days?"days":!(r[col]>0)?"zero":formation!=="All"&&id[3]!==formation?"otherPool":null;
     if(!issue){
      historic.add(id[3]);
      if(!pool||pool===id[3]){
       const row=rows[mo];used=true;
       if(r[3]===row.days){row.reporters++;row.volume=(row.volume||0)+r[col];}
       else{row.partialReporters++;row.partialVolume=(row.partialVolume||0)+r[col];}
      }
     }
     if(mo<first||mo>last)continue;
     const bad=issue||(r[3]!==rows[mo].days?"days":null);
     if(bad){loss??=[bad,rows[mo].month];previous=null;continue;}
     any=true;monthly[i].reporters++;
     const here=r[1]+"/"+r[2];
     if(ref===null){ref=here;operator=id[4];name=id[3];receipt=point(w.id,r[1])+" · "+id.slice(0,3).join("/");}
     if(here!==ref)loss??=["changed",rows[mo].month];
     const rate=r[col]/rows[mo].days;
     if(previous!==null&&Math.max(rate/previous,previous/rate)>2)loss??=["jump",rows[mo].month];
     previous=rate;v.push(r[col]);
    }
    if(used)reporting++;if(any)counts.any++;
    for(const n of historic)historyPools.set(n,1+(historyPools.get(n)||0));
    if(loss){omit(w.id,...loss,v.length);continue;}
    counts.complete++;counts.beforePool++;
    fitPools.set(name,1+(fitPools.get(name)||0));
    if(pool&&pool!==name){omit(w.id,"otherPool",null,v.length);continue;}
    members.push({api:w.id,section:[w.town,w.section].join(" "),formations:[name],pool:name,operator,receipts:{WellSTAR:receipt},volumes:v});
   }
  }
  if(members.length)monthly.forEach((x,i)=>{x.volume=members.reduce((n,w)=>n+w.volumes[i],0);x.rate=x.volume/x.days;});
  const fit=members.length<2?{ok:false,reason:"At least two continuously reporting wells with unchanged reporting point and operator are needed. Review coverage or choose another window."}:request.fit?m.fitRates(monthly):{ok:false,disabled:true,reason:"Auto-fit is off."};
  const sourceHistory={rows,legacyRows:[],poolChoices:[...historyPools],counts:{reporting},scopeNote:"WellSTAR · reported positive volumes from January 2020 through August 2026. Partial months are kept separately. Missing, estimated and multiple-source bins cannot establish a continuous rate."};
  return {request,sourceHistory,poolChoices:[...fitPools],unit,rateUnit:unit+"/day",cutoff:"2026-08",files:c.sources,counts,monthly,members,excluded,exclusions,reason:m.reason,fit,scenarioBasis:{eligible:false,reason:"CHECK · Public monthly files start in 2020. Lifetime production before that date is unverified."}};
 }
 function belongs(kind,key,w){return kind==="county"?w.county===key:w.directional==="N"&&(kind==="sections"?w.town+" "+w.section:w.town)===key;}
 return {get,visible,visibleIds,caseIds,rankData,load,area,belongs};
})();
window.LeaEddyDcaHistory={load:CAAnalysisData.load};
window.NMReferenceVolume={attach(host,scope){
 if(scope.kind!=="sections")return;
 const d=document.createElement("details");d.className="nm-reference-volumes";
 d.innerHTML='<summary>Conditional oil volumes · geological scenarios</summary><p>CHECK · No California section has verified reservoir top and base, charged fraction or calibrated reservoir properties in this extract. Geological oil volumes are withheld.</p><fieldset disabled><legend>Assumptions and calculation</legend><label>Formation<select><option>CHECK · No model</option></select></label><label>Scenario<select><option>CHECK · No source cases</option></select></label>'+["Charged fraction","Net to gross","Effective porosity","Water saturation","Oil Bo (rb/STB)","Recovery factor"].map(t=>'<label>'+t+'<input type="number" placeholder="CHECK"></label>').join("")+'<button type="button">Restore source cases</button></fieldset>';
 host.append(d);
}};


(()=>{"use strict";
function mount(host){
 const panel=document.getElementById("startupRankPanel"),body=document.getElementById("startupRankBody");
 const layerOn=document.getElementById("lyStartupRank"),active=()=>layerOn.checked&&panel.open&&isOn("well");
 panel.hidden=!layerOn.checked;
 const {L,map}=host;
 const mk=(p,t,v)=>{const e=document.createElement(t);if(v!=null)e.textContent=String(v);p.append(e);return e;};
 const btn=(p,label,fn)=>{const e=mk(p,"button",label);e.type="button";e.onclick=fn;return e;};
 const opt=(p,v,t)=>{const e=mk(p,"option",t);e.value=v;};
 const input=(label,t,id)=>{const l=mk(body,"label",label),e=mk(l,t);if(id)e.id=id;return e;};
 const num=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:6});
 const norm=s=>String(s??"").toLowerCase();
 const api=s=>api8(s)||String(s).replaceAll("-","");
 const exact=s=>/^\d{8}$/.test(s);
 mk(body,"p","This first reported monthly rate is a startup proxy. It divides monthly volume by reported producing days. Actual initial production (IP) is unverified. A short reporting period can push a well up the list.");
 const fixture=mk(body,"p","CHECK · The first observed month can follow earlier production outside the 2020+ files. ");
 btn(fixture,"Show oil example (reset ranking filters)",()=>{
  metric.value="oil";metric.dispatchEvent(new Event("change",{bubbles:true}));
  op.value="";cnt.value="";days.value="1";minRate.value=maxRate.value="";thresholds.oil=["",""];
  q.value=refs.oil.find(r=>wellFilter?.test(host.wellRecord(r.api)))?.api||"";q.dispatchEvent(new Event("input",{bubbles:true}));
 });
 const metric=input("Product","select","startup-product");opt(metric,"oil","Oil (bbl / reported producing day)");opt(metric,"gas","Gas (Mcf / reported producing day)");
 const range=mk(body,"fieldset");range.className="startup-rate-range";
 const rateLabelText=mk(range,"legend"),boundFields=mk(range,"div");
 function boundInput(name,id){
  const e=mk(mk(boundFields,"label",name),"input");e.id=id;
  // Numeric inputs can silently turn a malformed paste into an empty, unrestricted bound.
  e.type="text";e.inputMode="decimal";e.autocomplete="off";e.placeholder="No "+name.toLowerCase();
  e.setAttribute("aria-describedby","startup-rate-hint startup-rate-error");return e;
 }
 const minRate=boundInput("Minimum","startup-min-rate"),maxRate=boundInput("Maximum","startup-max-rate");
 const rateHint=mk(range,"small","Both limits include the entered value. Leave either blank for no limit. Filters use unrounded rates and keep separate oil and gas ranges.");rateHint.id="startup-rate-hint";
 const rateError=mk(range,"small");rateError.id="startup-rate-error";rateError.setAttribute("role","alert");
 btn(range,"Clear range",()=>{minRate.value=maxRate.value="";minRate.dispatchEvent(new Event("input",{bubbles:true}));});
 const op=input("Operator on annual WellSTAR row","select","startup-operator"),cnt=input("County","select","startup-county");
 opt(cnt,"","All reporting areas");for(const k of Object.keys(M.county).sort())opt(cnt,k,k);
 const days=input("Minimum reported producing days","select","startup-days");
 for(const v of [1,7,15,28])opt(days,String(v),v+" days");
 const q=input("Filter by API, well name or pool","input","startup-search");q.type="search";q.placeholder="Exact API or text";
 const mapControl=mk(body,"label");mapControl.className="startup-map-control";const mapOn=mk(mapControl,"input");mapOn.type="checkbox";mapOn.id="startup-map-on";mk(mapControl,"span","Show all mapped matches");
 const method=mk(body,"details");mk(method,"summary","Method, source and gaps");const rules=mk(method,"p"),coverage=mk(method,"pre");
 const stat=mk(body,"p");stat.id="startup-results-status";stat.setAttribute("role","status");
 const counts=mk(body,"p");counts.id="startup-map-counts";counts.setAttribute("aria-live","polite");
 const addAll=btn(body,"Add all shown (0)",()=>{
  if(active()&&rows.length)host.addPicked(rows.map(r=>r.api));
 });
 addAll.id="startup-add-all";addAll.className="nm-pick";addAll.title="Add matches from every page to My wells";
 const list=mk(body,"ol");list.className="startup-list";
 const nav=mk(body,"div");nav.className="startup-nav";
 const prev=btn(nav,"Previous",()=>{if(page){page--;renderRows();}}),next=btn(nav,"Next",()=>{page++;renderRows();});
 const evidence=mk(body,"div");evidence.className="startup-evidence";evidence.setAttribute("aria-live","polite");
 const chooser=mk(evidence,"div");chooser.id="startup-marker-choices";const selected=mk(evidence,"div");selected.id="startup-selected-evidence";
 const pane=map.createPane("startupRankPoints");pane.style.zIndex="465";pane.style.pointerEvents="none";
 const chosen=L.layerGroup().addTo(map);
 let d=null,pending=null,page=0,generation=0,withheldPromise=null,searchGeneration=0,index=null,indexLoading=null,indexError=false;
 let phase="oil",thresholds={oil:["",""],gas:["",""]},refs={oil:[],gas:[]},rows=[],mapped=[],rankControls=null;
 let wellFilter=null,filterGeneration=0;
 const store=CAAnalysisStore,saved=store.read("startupRank");
 if(saved.product==="gas")metric.value=phase="gas";
 for(const product of ["oil","gas"]){
  const limits=saved.thresholds?.[product];
  if(Array.isArray(limits)&&limits.length===2)thresholds[product]=limits;
 }
 if(Object.hasOwn(M.county,saved.county))cnt.value=saved.county;
 if([...days.options].some(o=>o.value===saved.days))days.value=saved.days;
 if(typeof saved.search==="string")q.value=saved.search;
 if(typeof saved.operator==="string")opt(op,saved.operator,saved.operator);
 if(Number.isInteger(saved.page)&&saved.page>=0)page=saved.page;
 mapOn.checked=saved.mapOn===true;
 function remember(){
  store.save("startupRank",{product:phase,thresholds,operator:op.value,county:cnt.value,days:days.value,search:q.value,mapOn:mapOn.checked,page});
 }
 const unit=()=>metric.value==="oil"?"bbl":"Mcf", color=()=>metric.value==="oil"?"#65335f":"#146181";
 const mapRadius=4,hitRadius=mapRadius+1;
 const canvasLayer=new (L.Layer.extend({
  options:{pane:"startupRankPoints"},
  onAdd(map){this._map=map;this.cv=L.DomUtil.create("canvas","startup-match-canvas",this.getPane());this.cv.style.pointerEvents="none";this.cv.setAttribute("aria-hidden","true");this.refresh();},
  onRemove(){cancelAnimationFrame(this.frame);this.cv.remove();this.cv=null;this.bins=null;this.drawn=0;},
  getEvents(){return {moveend:this.refresh,zoomend:this.refresh,zoomstart:this.hide,resize:this.refresh};},
  set(items,paint){this.items=items;this.paint=paint;this.bins=null;this.drawn=0;if(this.cv)this.cv.hidden=true;if(this._map&&this.cv)this.refresh();},
  hide(){if(this.cv)this.cv.hidden=true;this.bins=null;},
  refresh(){cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(()=>this.draw());},
  draw(){
   if(!this.cv||!this._map)return;
   const size=this._map.getSize(),ratio=Math.max(1,devicePixelRatio||1),cv=this.cv;
   this.drawn=0;this.bins=new Map();
   if(!size.x||!size.y){cv.hidden=true;return;}
   cv.width=Math.ceil(size.x*ratio);cv.height=Math.ceil(size.y*ratio);cv.style.width=size.x+"px";cv.style.height=size.y+"px";
   L.DomUtil.setPosition(cv,this._map.containerPointToLayerPoint([0,0]));
   const ctx=cv.getContext("2d");ctx.scale(ratio,ratio);ctx.fillStyle=this.paint||"#65335f";ctx.globalAlpha=.82;ctx.beginPath();
   for(const item of this.items??[]){
    const p=this._map.latLngToContainerPoint(item.point),x=p.x,y=p.y;
    if(x+mapRadius<0||y+mapRadius<0||x-mapRadius>size.x||y-mapRadius>size.y)continue;
    ctx.moveTo(x+mapRadius,y);ctx.arc(x,y,mapRadius,0,2*Math.PI);
    const bin=Math.floor(x/12)+"/"+Math.floor(y/12);
    if(!this.bins.has(bin))this.bins.set(bin,[]);this.bins.get(bin).push({x,y,item});this.drawn++;
   }
   ctx.fill();cv.hidden=false;
  },
  at(layerPoint){
   if(!this.cv||this.cv.hidden||!this.bins||!map.hasLayer(this))return [];
   const p=this._map.layerPointToContainerPoint(layerPoint),x=p.x,y=p.y,inside=[],edge=[];
   for(let ix=Math.floor((x-hitRadius)/12);ix<=Math.floor((x+hitRadius)/12);ix++)for(let iy=Math.floor((y-hitRadius)/12);iy<=Math.floor((y+hitRadius)/12);iy++){
    for(const k of this.bins.get(ix+"/"+iy)||[]){
     const dt=(x-k.x)**2+(y-k.y)**2;
     if(dt<=hitRadius**2)(dt<=mapRadius**2?inside:edge).push({row:k.item.row,dt});
    }
   }
   // Allow one CSS pixel for scaled canvas edges and integer pointer positions.
   // A direct hit takes priority over neighboring dots in the margin.
   const found=inside.length?inside:edge;
   return found.sort((a,b)=>a.dt-b.dt||String(a.row.api).localeCompare(String(b.row.api))).map(x=>x.row);
  }
 }))();
 function clearPick(){generation++;chosen.clearLayers();chooser.replaceChildren();selected.replaceChildren();}
 function syncRate(){
  rateLabelText.textContent="Startup rate ("+unit()+" / reported producing day)";
  [minRate.value,maxRate.value]=thresholds[metric.value];
 }
 // Compare typed decimal limits as fractions. For example, 1/3 remains
 // greater than an upper limit of 0.3333333333333333, even in a JS browser.
 function bound(text){
  const s=text.trim();
  if(!s)return null;
  const parts=/^\+?(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(s);
  if(!parts||!Number.isFinite(Number(s)))return false;
  const digits=parts[1].replace(".","");
  if(!/[1-9]/.test(digits))return [0n,1n];
  if(Number(s)===0)return false;
  const scale=(parts[1].split(".")[1]?.length??0)-Number(parts[2]??0);
  return scale>0?[BigInt(digits),10n**BigInt(scale)]:[BigInt(digits)*10n**BigInt(-scale),1n];
 }
 function readRange(){
  const lo=bound(minRate.value),hi=bound(maxRate.value);
  const inverted=Boolean(lo&&hi&&lo[0]*hi[1]>hi[0]*lo[1]);
  const issue=lo===false||hi===false?"Enter a nonnegative decimal rate in each field, or leave it blank.":
   inverted?"Minimum rate cannot exceed maximum rate.":"";
  for(const [field,val] of [[minRate,lo],[maxRate,hi]]){
   const error=val===false||inverted;
   field.setCustomValidity(error?issue:"");field.setAttribute("aria-invalid",String(error));
  }
  rateError.textContent=issue;
  return issue?null:{lo,hi};
 }
 function inRange(row,{lo,hi}){
  if(!lo&&!hi)return true;
  const volume=row.amount??row.volume;
  const pair=Number.isSafeInteger(volume)&&Number.isSafeInteger(row.days)&&row.days>0?
   [BigInt(volume),BigInt(row.days)]:bound(String(row.rate));
  if(!pair)return false;
  const [n,d]=pair;
  return (!lo||n*lo[1]>=d*lo[0])&&(!hi||n*hi[1]<=d*hi[0]);
 }
 function opfill(){
  const old=op.value,a=[...new Set(refs[metric.value].map(r=>r.operator||""))].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  op.replaceChildren();opt(op,"","All operators");for(const s of a)opt(op,s,s);if(a.includes(old))op.value=old;
 }
 const compare=(a,b)=>b.rate-a.rate||String(a.api).localeCompare(String(b.api))||String(a.pool).localeCompare(String(b.pool));
 function pointFor(r){
  if(!index||!exact(String(r.api))||!Number.isFinite(r.lat)||!Number.isFinite(r.lon))return null;
  const p=index(String(r.api),r.county);
  return p&&p[0]===r.lat&&p[1]===r.lon?p:null;
 }
 function updateMap(){
  if(!wellFilter||!active())return;
  mapped=index?rows.flatMap(row=>{const point=pointFor(row);return point?[{row,point}]:[];}):[];
  canvasLayer.set(mapped,color());
  if(mapOn.checked&&index&&mapped.length){if(!map.hasLayer(canvasLayer))canvasLayer.addTo(map);}
  else if(map.hasLayer(canvasLayer))map.removeLayer(canvasLayer);
  if(rateError.textContent){counts.textContent="";return;}
  if(index)counts.textContent=num(rows.length)+" matched ranking rows; "+num(mapped.length)+" mapped with an admitted WellSTAR point; "+num(rows.length-mapped.length)+" without an admitted point. Map layer "+(mapOn.checked?"on.":"off.");
  else counts.textContent=num(rows.length)+" matched ranking rows. "+(indexError?"WellSTAR location inventory unavailable; no map markers loaded.":"WellSTAR location verification loading; mapped and without-point counts pending.");
 }
 function loadLocations(){
  if(index||indexLoading||indexError)return;
  indexLoading=host.locationIndex().then(fn=>{if(typeof fn!=="function")throw Error("invalid WellSTAR index");index=fn;updateMap();}).catch(()=>{indexError=true;updateMap();}).finally(()=>{indexLoading=null;});
 }
 async function selectRow(r){
  if(!active()||!rows.includes(r))return;
  clearPick();const here=generation,units=unit(),amount=r.amount??r.volume;
  host.selectStartup?.(String(r.api));
  if(!host.selectStartup)requestAnimationFrame(()=>{if(here===generation)selected.scrollIntoView({block:"nearest"});});
  const h=mk(selected,"h4",(r.name||"Well")+" | "+r.api);h.dataset.api=r.api;
  mk(selected,"p","First reported monthly proxy for "+r.month+" | "+num(amount)+" "+units+" / "+r.days+" reported producing day(s) in that month = "+num(r.rate)+" "+units+" / producing day. Actual IP is unverified.");
  mk(selected,"p","Operator on annual WellSTAR row: "+(r.operator||"not verified")+" | Pool: "+(r.pool??"see filing")+" | "+r.county);
  if(r.spud_date)mk(selected,"p","Independent source spud date: "+r.spud_date+" (a timing check, not a production date).");
  if(r.days<=7)mk(selected,"p","Short denominator: "+r.days+" reported producing day(s). The export does not identify which days, and a small denominator can make this figure unusually high.").className="startup-short-days";
  const x=mk(selected,"details");mk(x,"summary","Filing receipt and eligibility evidence");
  const keys=Array.isArray(r.source_receipt_ids)?r.source_receipt_ids:[r.source_receipt_ids];
  mk(x,"pre",JSON.stringify({source_receipts:r.source_receipts??keys.filter(v=>v!=null).map(k=>d.source_receipts?.[k]??k),evidence:r.evidence},null,2));
  const loc=mk(selected,"p","Checking exact WellSTAR well location.");
  if(!index&&indexLoading)await indexLoading;if(here!==generation)return;
  const p=pointFor(r);
  if(!p){loc.textContent="No unique verified WellSTAR inventory point admitted by the location screen; well remains ranked without a map marker.";return;}
  loc.textContent="WellSTAR inventory point "+p[0]+", "+p[1]+" (well point; not bottomhole).";
  const marker=L.circleMarker(p,{radius:8,color:"#111d29",fillColor:color(),fillOpacity:.9,weight:2,interactive:false}).addTo(chosen);
  map.setView(p,Math.max(map.getZoom(),12),{animate:false});
  btn(selected,"Open well detail",()=>host.showWell(String(r.api)));
 }
 function chooseMarkers(matches){
  clearPick();
  if(matches.length===1){selectRow(matches[0]);return;}
  const here=generation;
  requestAnimationFrame(()=>{if(here===generation)chooser.scrollIntoView({block:"nearest"});});
  mk(chooser,"strong",num(matches.length)+" matched well markers overlap. Choose an exact API; no well is selected yet.");
  const buttons=mk(chooser,"ul");
  for(const r of matches){const e=btn(mk(buttons,"li"),r.api+" | "+(r.name||"Well")+" | "+num(r.rate)+" "+unit()+"/day",()=>{if(generation===here)selectRow(r);});e.dataset.api=r.api;}
 }
 function syncPicks(){
  for(const pick of list.querySelectorAll(".nm-pick")){
   const picked=host.isPicked(pick.dataset.pickApi);
   pick.disabled=picked;pick.classList.toggle("is-picked",picked);
   pick.textContent=picked?"In My wells":"Add to My wells";
  }
 }
 function renderRows(){
  const token=++searchGeneration;list.replaceChildren();
  addAll.textContent="Add all shown ("+num(rows.length)+")";addAll.disabled=!rows.length;
  if(!wellFilter){prev.disabled=next.disabled=true;return;}
  if(page*20>=rows.length)page=0;
  const from=page*20,to=Math.min(rows.length,from+20),s=q.value.trim(),key=api(s),badID=/^[\d-]+$/.test(s)&&!exact(key);
  list.start=from+1;
  stat.textContent=rows.length?"Showing "+(from+1)+"-"+to+" of "+num(rows.length)+" qualified wells in this filter.":
   rateError.textContent|| (badID?"Use the eight-digit API or full California form.":"No qualified ranking rows for this filter. This does not establish zero production.");
  if(!rows.length&&exact(key)&&!rateError.textContent){
   const k=metric.value;
   if(refs[k].some(x=>String(x.api)===key&&wellFilter.test(host.wellRecord(x.api))))stat.textContent+=" This API has a qualified row outside the active filters.";
   else{
    withheldPromise??=host.loadScript("startup-data/withheld.js").then(()=>window.NMStartupWithheld).catch(()=>null);
    withheldPromise.then(w=>{
     if(token!==searchGeneration||!active())return;
     const item=wellFilter.test(host.wellRecord(key))?(w?.api??w)?.[key]?.[k]:null;
     if(item)stat.textContent+=" Archive screening for "+key+" ("+k+"): "+(typeof item==="string"?item:w.reason_labels?.[item.reason]??item.reason)+(item.first_positive_month?" First positive archived month: "+item.first_positive_month+".":".");
     else stat.textContent+=w?" "+key+" has no qualifying row among visible wells.":" The per-API coverage index is unavailable.";
    });
   }
  }
  for(const r of rows.slice(from,to)){
   const li=mk(list,"li"),b=btn(li,(r.name||"Well")+" | "+r.api,()=>selectRow(r));
   b.dataset.api=r.api;b.setAttribute("aria-label","Locate "+r.api+" and show ranking evidence");
   mk(li,"small",num(r.rate)+" "+unit()+"/producing day | "+r.month+" | "+(r.operator||"operator not verified"));
   const pick=btn(li,null,()=>{if(active()&&!pick.disabled&&rows.includes(r))host.addPicked([r.api]);});
   pick.className="nm-pick";pick.dataset.pickApi=r.api;
  }
  syncPicks();
  prev.disabled=page===0;next.disabled=to>=rows.length;
 }
 function render(){
  clearPick();const limits=readRange();if(!wellFilter||!active())return;
  const key=q.value.trim(),n=norm(key),a=api(key), k=metric.value;
  rows=limits?refs[k].filter(x=>{
   if(op.value&&x.operator!==op.value||cnt.value&&x.county!==cnt.value||x.days<Number(days.value)||!inRange(x,limits))return false;
   return /^[\d-]+$/.test(key)?exact(a)&&String(x.api)===a:!key||[x.name,x.pool,x.api].some(v=>norm(v).includes(n));
  }):[];
  // Filter the ranking's own results before pagination and the stricter map-location screen.
  rows=rows.filter(r=>{
   const point=host.wellRecord(r.api);
   return point?wellFilter.test(point):!wellFilter.active;
  });
  updateMap();renderRows();
 }
 async function refreshWellFilter(){
  // Invalidate old hits and list actions while a newly selected filter loads its data.
  const ticket=++filterGeneration;
  wellFilter=null;rows=[];mapped=[];clearPick();renderRows();
  counts.textContent="";
  if(map.hasLayer(canvasLayer))map.removeLayer(canvasLayer);
  window.NMClickPanelUI?.refresh?.();
  if(!active()||!d)return;
  stat.textContent="Applying well filters…";
  let snapshot;
  try{snapshot=await host.wellFilterSnapshot();}
  catch{
   if(ticket===filterGeneration&&active())stat.textContent="Well filters unavailable. Reopen the ranking to retry.";
   return;
  }
  if(ticket!==filterGeneration||!active())return;
  wellFilter=snapshot;render();
 }
 function unpack(){
  refs={oil:d.rows.oil.slice().sort(compare),gas:d.rows.gas.slice().sort(compare)};
  opfill();rules.textContent=(typeof d.method==="string"?d.method:Object.values(d.method??{}).filter(x=>typeof x==="string").join(" ")).replaceAll("\u2013","-").replaceAll("\u2265",">=").replaceAll("\u00d7","x");
  coverage.textContent=JSON.stringify(d.coverage??{},null,2);
 }
 async function load(){
  if(!active()){refreshWellFilter();stat.textContent=isOn("well")?"":"Turn on Wells to view the ranking.";return;}
  if(d){loadLocations();refreshWellFilter();return;}if(pending)return;
  stat.textContent="Loading verified ranking snapshot.";
  body.querySelector(".startup-retry")?.remove();
  pending=host.loadScript("startup-data/ranking.js");
  try{await pending;d=window.NMStartupRanking;if(!d||!Array.isArray(d.rows?.oil)||!Array.isArray(d.rows?.gas))throw Error("Invalid ranking snapshot");
   unpack();if(active()){loadLocations();refreshWellFilter();}
  }catch(e){d=null;stat.textContent="Startup-rate ranking unavailable: "+(e?.message||"local ranking file did not load");btn(body,"Retry ranking",load).className="startup-retry";}
  finally{pending=null;}
 }
 metric.addEventListener("change",()=>{thresholds[phase]=[minRate.value,maxRate.value];phase=metric.value;syncRate();page=0;if(d)opfill();render();});
 for(const control of [op,cnt,days])control.addEventListener("change",()=>{page=0;render();});
 for(const field of [minRate,maxRate])field.addEventListener("input",()=>{thresholds[phase]=[minRate.value,maxRate.value];page=0;render();});
 q.addEventListener("input",()=>{page=0;render();});
 mapOn.addEventListener("change",()=>{clearPick();updateMap();});
 for(const field of [metric,op,cnt,days,mapOn])field.addEventListener("change",remember);
 for(const field of [minRate,maxRate,q])field.addEventListener("input",remember);
 for(const b of [prev,next])b.addEventListener("click",remember);
 panel.addEventListener("toggle",load);syncRate();renderRows();
 layerOn.addEventListener("change",()=>{panel.hidden=!layerOn.checked;load();});
 host.watchWellFilter(()=>{if(active()&&d)refreshWellFilter();});
 host.watchPicked(syncPicks);
 if(layerOn.checked&&new URLSearchParams(location.search).get("startup")==="1"){panel.open=true;load();requestAnimationFrame(()=>{if(active())panel.scrollIntoView({block:"nearest"});});}
 rankControls={refresh:load,clearSelection:clearPick,pickAt(pt){
  if(!active()||!mapOn.checked)return null;
  const matches=canvasLayer.at(pt);if(!matches.length)return null;
  const snapshot=mapped;
  const available=()=>active()&&mapOn.checked&&snapshot===mapped&&map.hasLayer(canvasLayer);
  return {kind:"startup-rank",source:"WellSTAR startup ranking · "+metric.value+" · "+unit()+" per producing day",
   records:matches,available,
   api:matches.length===1?String(matches[0].api):null,count:matches.length,
   label:matches.length===1?"Startup rate | API "+matches[0].api:matches.length+" startup-rate markers overlap",
   preview:matches.length===1?[num(matches[0].rate)+" "+unit()+"/producing day",matches[0].month]:["Choose an exact API before inspecting evidence"],
   open:()=>{if(available())chooseMarkers(matches);}};
 },counts:()=>({total:rows.length,mapped:index?mapped.length:null,without:index?rows.length-mapped.length:null,layerFeatures:map.hasLayer(canvasLayer)?canvasLayer.items.length:0,drawn:map.hasLayer(canvasLayer)?canvasLayer.drawn||0:0,enabled:layerOn.checked&&mapOn.checked,product:metric.value,threshold:minRate.value,maximum:maxRate.value})};
 return rankControls;
}
window.NMStartupRank={mount};
})();


/* California DCA math only. No provider calls, no UI/storage, no inferred frac evidence. */
(function(global){
"use strict";
const YEAR_DAYS=365.2425,DAY_MS=86400000,YEAR_MS=YEAR_DAYS*DAY_MS;
const EPS=1e-9, ORDINARY="arps", MODIFIED="modified_arps";
const VERSION="1.1.4";
const RULES=Object.freeze({
 unitsByPhase:Object.freeze({oil:"bbl",gas:"Mcf"}),
 annualNominalTimeBasis:"365.2425 days per model year; one inverse model year",
 minTrainingMonths:12, maxTrainingMonths:360,minHoldoutMonths:3,maxHoldoutMonths:24,maxAdjacentRateFactor:2,
 ordinaryLimits:Object.freeze({minNominalDecline:1e-4,maxNominalDecline:8,minB:0,maxB:1}),
 modifiedLimits:Object.freeze({minTerminalDecline:0.005,maxTerminalDecline:1,maxNominalDecline:8,minB:0.025,maxB:2}),
 qualityLimits:Object.freeze({minimumTrainR2:0.50,maximumHoldoutMAPE:0.35,maximumHoldoutRMSEvsPersistence:1,minimumNetTrainMedianDecline:0.02}),
 maxForecastYears:50
});
function isNum(x){return typeof x==="number"&&Number.isFinite(x);}
function mIndex(s){const m=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(s??"");return m&&+m[1]>=1900&&+m[1]<=2200?+m[1]*12+(+m[2]-1):null;}
function monthText(n){return String(Math.floor(n/12))+"-"+String(n%12+1).padStart(2,"0");}
function monthMS(i){return Date.UTC(Math.floor(i/12),i%12,1);}
function monthDays(i){return (monthMS(i+1)-monthMS(i))/DAY_MS;}
function dateMS(s){const m=/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(s??"");if(!m||+m[1]<1900||+m[1]>2250)return null;const v=Date.UTC(+m[1],+m[2]-1,+m[3]);return new Date(v).getUTCDate()===+m[3]?v:null;}
function dateISO(ms){return new Date(ms).toISOString();}
function dateText(ms){return dateISO(ms).slice(0,10);}
function asFailure(code,message,extra={}){return {ok:false,status:"withheld",code,reason:message,...extra};}
function modelKnown(x){return x===ORDINARY||x===MODIFIED;}
function modelParams(p){
 if(!p||!modelKnown(p.model)||!isNum(p.qi)||p.qi<=0||!isNum(p.nominalDecline)||p.nominalDecline<=0||!isNum(p.b)||p.b<0)return false;
 if(p.model===ORDINARY)return p.b<=1+EPS&&(p.terminalDecline===null||p.terminalDecline===undefined);
 return p.b>0&&p.b<=2+EPS&&isNum(p.terminalDecline)&&p.terminalDecline>0&&p.nominalDecline>=p.terminalDecline;
}
function transitionYears(p){
 if(!modelParams(p))return NaN;
 if(p.model===ORDINARY)return Infinity;
 return Math.max(0,(1/p.terminalDecline-1/p.nominalDecline)/p.b);
}
function hyperRate(p,t){
 return p.b<1e-8?p.qi*Math.exp(-p.nominalDecline*t):p.qi*Math.exp(-Math.log1p(p.b*p.nominalDecline*t)/p.b);
}
// Integral in rate-model-years, multiplied by YEAR_DAYS by the public API.
// Antiderivative is analytic except numerically interchangeable b→0 and b→1 limits.
function hyperIntegral(p,t){
 if(t===0)return 0;
 const D=p.nominalDecline;
 if(p.b<1e-8)return -p.qi*Math.expm1(-D*t)/D;
 if(Math.abs(p.b-1)<1e-8)return p.qi*Math.log1p(D*t)/D;
 return p.qi*Math.expm1((1-1/p.b)*Math.log1p(p.b*D*t))/((p.b-1)*D);
}
function rawRate(p,t){
 if(p.model===ORDINARY)return hyperRate(p,t);
 const cross=(1/p.terminalDecline-1/p.nominalDecline)/p.b;
 return t<=cross?hyperRate(p,t):hyperRate(p,cross)*Math.exp(-p.terminalDecline*(t-cross));
}
function rawIntegral(p,t){
 if(p.model===ORDINARY)return hyperIntegral(p,t);
 const cross=(1/p.terminalDecline-1/p.nominalDecline)/p.b;
 return t<=cross?hyperIntegral(p,t):hyperIntegral(p,cross)-hyperRate(p,cross)*Math.expm1(-p.terminalDecline*(t-cross))/p.terminalDecline;
}
function rate(p,t){return modelParams(p)&&isNum(t)&&t>=0?rawRate(p,t):NaN;}
function cumulative(p,t){return modelParams(p)&&isNum(t)&&t>=0?rawIntegral(p,t)*YEAR_DAYS:NaN;}
function intervalVolume(p,a,b){
 if(!modelParams(p)||!isNum(a)||!isNum(b)||a<0||b<a)return NaN;
 if(a===b)return 0;
 // Shift initial conditions to a exact hyperbolic step; this avoids subtracting close large cumulative figures.
 if(p.model===ORDINARY)return YEAR_DAYS*hyperIntegral({qi:rawRate(p,a),nominalDecline:p.nominalDecline/(1+p.b*p.nominalDecline*a),b:p.b},b-a);
 const switchAt=transitionYears(p);
 if(a>=switchAt)return YEAR_DAYS*hyperIntegral({qi:rawRate(p,a),nominalDecline:p.terminalDecline,b:0},b-a);
 const mid=Math.min(b,switchAt);
 const pre=YEAR_DAYS*hyperIntegral({qi:rawRate(p,a),nominalDecline:p.nominalDecline/(1+p.b*p.nominalDecline*a),b:p.b},mid-a);
 return b===mid?pre:pre+YEAR_DAYS*hyperIntegral({qi:rawRate(p,mid),nominalDecline:p.terminalDecline,b:0},b-mid);
}
function nominalDeclineAt(p,t){
 if(!modelParams(p)||!isNum(t)||t<0)return NaN;
 if(p.model===MODIFIED&&t>=transitionYears(p))return p.terminalDecline;
 return p.nominalDecline/(1+p.b*p.nominalDecline*t);
}
function yearNominalFromEffective(x){return isNum(x)&&x>=0&&x<1?-Math.log1p(-x):NaN;}
function effectiveFromYearNominal(x){return isNum(x)&&x>=0?-Math.expm1(-x):NaN;}
const average=x=>x.reduce((s,v)=>s+v,0)/x.length;
const med3=x=>x.slice().sort((a,b)=>a-b)[1];
function diagnostics(observed,preds,baseline=null){
 const n=observed.length,mean=average(observed);let sse=0,sst=0,sa=0,sp=0,sb=0,sl=0,s0=0;
 for(let i=0;i<n;i++){
  const actual=observed[i],p=preds[i],e=p-actual;
  sse+=e*e;sst+=(actual-mean)**2;sa+=Math.abs(e);sp+=Math.abs(e)/actual;sb+=e;sl+=Math.log(p/actual)**2;
  if(baseline!==null)s0+=(baseline-actual)**2;
 }
 const rmse=Math.sqrt(sse/n), benchmark=baseline===null?null:Math.sqrt(s0/n);
 return {n,rmse,mae:sa/n,mape:sp/n,bias:sb/n,rmsle:Math.sqrt(sl/n),r2:sst>0?1-sse/sst:null,
  persistenceRate:baseline,persistenceRMSE:benchmark,rmseRatioToPersistence:benchmark>0?rmse/benchmark:null};
}
const poolCaution=p=>typeof p==="string"&&(!p.trim()||/^(?:none|unknown|n\/a|unassigned)$/i.test(p.trim())||/do\s+not\s+use|use\s+poolid/i.test(p));
const recordKey=p=>{
 const declared=p.identity??p.streamKey??p.sourceIdentity;
 if(typeof declared==="string"&&declared.trim())return declared;
 return typeof p.pool==="string"&&p.pool.trim()&&typeof p.operator==="string"&&p.operator.trim()?JSON.stringify([p.pool,p.operator]):null;
};
function readRecords(input,lo,hi,unit){
 const rows=input,dict=new Map();
 if(!Array.isArray(rows)||rows.length>1200)return asFailure("INVALID_RECORDS","Records must be an array with at most 1,200 monthly entries.");
 for(const r of rows){
  const k=mIndex(r?.month);if(k===null)return asFailure("INVALID_MONTH_LABEL","A supplied record has no exact YYYY-MM source month.");
  if(k<lo||k>hi)continue;
  if(dict.has(k))return asFailure("DUPLICATE_MONTH","More than one source record for selected month "+monthText(k)+". Do not sum or choose a duplicate automatically.",{month:monthText(k)});
  dict.set(k,r);
 }
 const origin=monthMS(lo), out=[]; let identity=undefined;
 for(let i=lo;i<=hi;i++){
  const month=monthText(i),r=dict.get(i),days=monthDays(i);
  if(!r)return asFailure("MISSING_MONTH","No source row for "+month+" inside the chosen continuous train/holdout. Do not fill gaps or splice regimes.",{month});
  if(r.usable===false||r.intervalVerified!==true||r.identityVerified!==true||typeof r.sourceRef!=="string"||!r.sourceRef.trim()||poolCaution(r.pool))
   return asFailure("UNVERIFIED_MONTH","Interval or stream not verified for "+month+". Preserve the raw row but select a supported interval.",{month});
  const id=recordKey(r);
  if(id===null)return asFailure("STREAM_IDENTITY_REQUIRED","A verified, exact pool/operator stream key is required for "+month+".",{month});
  if(identity===undefined)identity=id;
  if(identity!==id)return asFailure("STREAM_CHANGED","The selected window contains different source stream identities.",{month});
  if(r.volumeUnit!==unit)return asFailure("UNIT_MISMATCH","The selected phase requires "+unit+". Do not infer or convert source-native units.",{month});
  if(!Number.isSafeInteger(r.producingDays)||r.producingDays!==days)return asFailure("INCOMPLETE_PRODUCING_DAYS","Reported producing days in "+month+" do not cover its entire calendar month. No downtime placement or short-month rate substitution.",{month,expectedDays:days});
  if(!isNum(r.volume)||r.volume<=0||r.volume>1e12)return asFailure("INVALID_OR_NONPOSITIVE_VOLUME","The selected continuous phase window contains missing, zero or invalid volume in "+month+". No interpolation or fabricated zero.",{month});
  const startMS=monthMS(i),endMS=monthMS(i+1);
  const prev=out.at(-1),observedRate=r.volume/days;
  if(prev&&Math.max(prev.rate/observedRate,observedRate/prev.rate)>RULES.maxAdjacentRateFactor)
   return asFailure("ADJACENT_RATE_DISCONTINUITY","A greater-than-twofold adjacent-month phase rate jump/drop between "+prev.month+" and "+month+" needs investigation. Do not fit across a detected discontinuity or infer a physical flow regime.",{month,priorMonth:prev.month,observedRate,priorRate:prev.rate});
  out.push({month,date:dateText(startMS),startDate:dateText(startMS),endDateExclusive:dateText(endMS),volume:r.volume,producingDays:r.producingDays,volumeUnit:unit,
   rate:r.volume/days,sourceRef:r.sourceRef,streamKey:id,a:(startMS-origin)/YEAR_MS,z:(endMS-origin)/YEAR_MS,days});
 }
 return {ok:true,rows:out,identity};
}
function optimize(train,model,terminal){
 const limits=model===ORDINARY?RULES.ordinaryLimits:RULES.modifiedLimits, loD=model===ORDINARY?limits.minNominalDecline:terminal,hiD=limits.maxNominalDecline;
 const lo=Math.log(loD),hi=Math.log(hiD),loB=limits.minB,hiB=limits.maxB,evaluated=[],target=train.map(r=>Math.log(r.rate));let best=null;
 function trial(b,x){
  b=Math.max(loB,Math.min(hiB,b));x=Math.max(lo,Math.min(hi,x));const D=Math.max(loD,Math.exp(x)), p={model,qi:1,b,nominalDecline:D,terminalDecline:terminal};
  const basis=train.map(a=>intervalVolume(p,a.a,a.z)/a.days);
  if(basis.some(x=>!(x>0)||!isNum(x)))return {obj:Infinity};
  const rs=basis.map((q,j)=>target[j]-Math.log(q)),lnQi=average(rs),qi=Math.exp(lnQi);
  if(!isNum(qi)||!(qi>0)||qi>1e12)return {obj:Infinity};
  const obj=average(rs.map(r=>(r-lnQi)**2)), item={b,x,obj,params:{...p,qi}};
  evaluated.push(item);
  if(!best||obj<best.obj-1e-19||(Math.abs(obj-best.obj)<=1e-19&&b<best.b)){best=item;}
  return item;
 }
 function golden(left,right,fun,iters){
  const k=(Math.sqrt(5)-1)/2;
  let a=left,b=right,c=b-k*(b-a),d=a+k*(b-a),u=fun(c),v=fun(d),w=u.obj<v.obj?u:v;
  for(let n=0;n<iters;n++){
   if(u.obj<v.obj){b=d;d=c;v=u;c=b-k*(b-a);u=fun(c);}
   else{a=c;c=d;u=v;d=a+k*(b-a);v=fun(d);}
   if(u.obj<w.obj)w=u;if(v.obj<w.obj)w=v;
  }
  return w;
 }
 // Profile log decline at each b using a coarse global bracket followed by a bounded local refinement.
 function profile(B){
  const n=16,g=[];
  for(let i=0;i<=n;i++)g.push(trial(B,lo+(hi-lo)*i/n));
  let k=0;for(let i=1;i<=n;i++)if(g[i].obj<g[k].obj)k=i;
  const a=lo+(hi-lo)*Math.max(0,k-1)/n,z=lo+(hi-lo)*Math.min(n,k+1)/n;
  const q=golden(a,z,x=>trial(B,x),35);
  return q.obj<g[k].obj?q:g[k];
 }
 const n=20,g=[];
 for(let i=0;i<=n;i++)g.push(profile(loB+(hiB-loB)*i/n));
 let k=0;for(let i=1;i<=n;i++)if(g[i].obj<g[k].obj)k=i;
 golden(loB+(hiB-loB)*Math.max(0,k-1)/n,loB+(hiB-loB)*Math.min(n,k+1)/n,profile,32);
 if(!best)return null;
 const nearThreshold=Math.sqrt(best.obj)+Math.log1p(.01), near=evaluated.filter(a=>Math.sqrt(a.obj)<=nearThreshold);
 const transition=model===MODIFIED?near.map(a=>transitionYears(a.params)):null;
 return {params:best.params, objective:Math.sqrt(best.obj),candidates:evaluated.length,nearCount:near.length,
  bounds:{nominalDecline:[loD,hiD],b:[loB,hiB]},
  transitionSensitivityYears:transition&&[Math.min(...transition),Math.max(...transition)]};
}
function fit(options={}){
 const {phase,model=ORDINARY,records,fitStart,fitEnd,holdoutMonths=3,fracEvidence=null,terminalDecline=null,fitNotBefore=null}=options;
 const unit=phase==="oil"||phase==="gas"?RULES.unitsByPhase[phase]:null;
 if(!unit)return asFailure("UNSUPPORTED_PHASE","Select oil (bbl) or gas (Mcf).");
 if(!modelKnown(model))return asFailure("UNSUPPORTED_MODEL","Use ordinary Arps or documented-frac modified Arps.");
 if(model===MODIFIED&&(fracEvidence?.documented!==true||typeof fracEvidence?.sourceRef!=="string"||!fracEvidence.sourceRef.trim()))
  return asFailure("FRAC_EVIDENCE_REQUIRED","Modified Arps is unavailable without explicitly documented hydraulic-fracture treatment and a source locator. Orientation and well name are not evidence.");
 if(model===ORDINARY&&terminalDecline!==null&&terminalDecline!==undefined)return asFailure("TERMINAL_NOT_APPLICABLE","Ordinary Arps has no terminal-decline switch; remove the terminal threshold.");
 if(model===MODIFIED&&(!isNum(terminalDecline)||terminalDecline<RULES.modifiedLimits.minTerminalDecline||terminalDecline>RULES.modifiedLimits.maxTerminalDecline))
  return asFailure("INVALID_TERMINAL_NOMINAL_DECLINE","Enter an explicit annual nominal terminal decline from 0.005 to 1.00 (decimal per model year); no default is inferred.");
 const lo=mIndex(fitStart),last=mIndex(fitEnd);
 if(lo===null||last===null||last<lo)return asFailure("INVALID_FIT_WINDOW","Select explicit inclusive training start/end months.");
 if(fitNotBefore!==null){
  const evidenceDate=dateMS(fitNotBefore?.date);
  if(evidenceDate===null||typeof fitNotBefore?.sourceRef!=="string"||!fitNotBefore.sourceRef.trim())
   return asFailure("FIT_BOUND_EVIDENCE_REQUIRED","An optional independently supported fit bound needs a real date and an evidence locator. The model never auto-populates a physical transition.");
  if(monthMS(lo)<evidenceDate)return asFailure("FIT_PRECEDES_SUPPORTED_BOUND","The first whole training month begins before the specified independently supported fit bound.");
 }
 const count=last-lo+1;
 if(count<RULES.minTrainingMonths||count>RULES.maxTrainingMonths)return asFailure("TRAIN_WINDOW_LENGTH","Use 12 to 360 contiguous training months.");
 if(!Number.isSafeInteger(holdoutMonths)||holdoutMonths<RULES.minHoldoutMonths||holdoutMonths>RULES.maxHoldoutMonths)
  return asFailure("HOLDOUT_WINDOW_LENGTH","Use 3 to 24 contiguous months immediately after training as a holdout.");
 const end=last+holdoutMonths, data=readRecords(records,lo,end,unit);
 if(!data.ok)return data;
 const sample=data.rows, tr=sample.slice(0,count),ho=sample.slice(count), initial=med3(tr.slice(0,3).map(r=>r.rate)), endTrain=med3(tr.slice(-3).map(r=>r.rate));
 const fall=1-endTrain/initial;
 if(!(fall>=RULES.qualityLimits.minimumNetTrainMedianDecline))return asFailure("NO_DECLINING_SEGMENT","Median of the last three training rates is not at least 2% below the first three. This is not an admitted declining segment.",{observed:sample,diagnostics:{netTrainMedianDecline:fall}});
 const op=optimize(tr,model,model===ORDINARY?null:terminalDecline);
 if(!op)return asFailure("FIT_FAILED","No finite positive fit was found inside the declared physical bounds.",{observed:sample});
 const params=op.params;
 const points=sample.map((r,i)=>{const volume=intervalVolume(params,r.a,r.z);return {...r,fittedRate:volume/r.days,fittedVolume:volume,segment:i<count?"training":"holdout"};});
 const training=diagnostics(tr.map(r=>r.rate),points.slice(0,count).map(r=>r.fittedRate));
 const validation=diagnostics(ho.map(r=>r.rate),points.slice(count).map(r=>r.fittedRate),average(tr.slice(-3).map(r=>r.rate)));
 const quality=[];
 if(training.r2===null||training.r2<RULES.qualityLimits.minimumTrainR2)quality.push("Training R² below 0.50.");
 if(validation.mape>RULES.qualityLimits.maximumHoldoutMAPE)quality.push("Holdout MAPE above 35%.");
 if(validation.rmseRatioToPersistence===null?validation.rmse>EPS:validation.rmseRatioToPersistence>RULES.qualityLimits.maximumHoldoutRMSEvsPersistence)
  quality.push("Held-out RMSE worse than fixed training-last-three persistence.");
 const origin=monthMS(lo),histEnd=monthMS(end+1), ts=transitionYears(params);
 const tsDate=Number.isFinite(ts)?dateISO(origin+ts*YEAR_MS):null;
 const sensitivity=op.transitionSensitivityYears?.map(t=>dateISO(origin+t*YEAR_MS))??null;
 return {ok:true,status:quality.length?"descriptive_only":"accepted",code:quality.length?"FIT_QUALITY_NOT_ADMITTED":"FIT_ACCEPTED",
  reason:quality.length?quality.join(" "):"Training and the selected non-fitted holdout met the stated screening metrics. No reserve or physical validity is established.",
  qualityFailures:quality,phase,unit,rateUnit:unit+"/day",model,modelVersion:VERSION,
  fracEvidence:model===MODIFIED?{documented:true,sourceRef:fracEvidence.sourceRef.trim()}:null,params,
  fitStart,fitEnd,originDate:dateText(origin),historyEnd:dateText(histEnd),historyEndExclusive:true,historyLastIncludedUtcDate:dateText(histEnd-DAY_MS),holdoutStart:monthText(last+1),holdoutEnd:monthText(end),
  physicalFlowRegime:"Undetermined by monthly production volume; physical transient-to-boundary-dominated timing is not estimated.",
  independentlySupportedFitBound:fitNotBefore?{date:fitNotBefore.date,sourceRef:fitNotBefore.sourceRef.trim(),role:"user-declared independently sourced fit lower bound, not a model inference"}:null,
  observed:sample,fitted:points,training:{...training,netMedianDecline:fall},validation,
  optimization:{objective:"equal-month RMS log residual of calendar-average rates; full-month integrated model volumes",trainRMSLE:op.objective,evaluated:op.candidates,limits:op.bounds,nearFitCandidates:op.nearCount},
  terminalTransitionDate:tsDate,terminalTransitionYears:Number.isFinite(ts)?ts:null,terminalSwitchRate:tsDate?rate(params,ts):null,
  earlyTerminationDate:tsDate, earlyTerminationMeaning:"Continuous hyperbolic-to-terminal-exponential regime switch; not an economic cutoff or requested stop.",
  transitionSensitivity:sensitivity?{earliestDate:sensitivity[0],latestDate:sensitivity[1],method:"Bounded shape samples within log(1.01) added training RMSLE, fixed user terminal threshold; sensitivity diagnostic, not a confidence interval."}:null,
  uncertainty:"Heldout errors describe this historical split only. Parameter/transition sensitivity is conditional on selected data, fixed threshold and model. Neither is a probability range or a reserve estimate."
 };
}
function crossing(p,cut){
 if(cut<=0)return Infinity;
 if(cut>=p.qi)return 0;
 if(p.model===MODIFIED){const t=transitionYears(p), q=rawRate(p,t);if(cut<=q)return t+Math.log(q/cut)/p.terminalDecline;}
 return p.b<1e-8?Math.log(p.qi/cut)/p.nominalDecline:Math.expm1(p.b*Math.log(p.qi/cut))/(p.b*p.nominalDecline);
}
// Calendar labels are a view of the elapsed-time integration, not the integration limits.
// Near an exact UTC midnight, remove only representational noise in the header/labels.
function describeUtcStop(rawMs,tolMs){
 const midnight=Math.round(rawMs/DAY_MS)*DAY_MS;
 const snapped=Math.abs(rawMs-midnight)<=tolMs;
 const labelMs=snapped?midnight:rawMs;
 const endAtMidnight=snapped||labelMs%DAY_MS===0;
 const finalDay=endAtMidnight?(labelMs-DAY_MS):Math.floor(labelMs/DAY_MS)*DAY_MS;
 return {labelMs,snappedToMidnight:snapped&&labelMs!==rawMs,lastDate:dateText(finalDay),partial:!endAtMidnight};
}
function forecast(options={}){
 const {fitResult:f,economicRate,stopDate}=options;
 if(!f?.ok||f.status!=="accepted"||!modelParams(f.params))return asFailure("FORECAST_NOT_ADMITTED","Forecast withheld: this fitted decline did not pass the stated holdout/fit quality screen.");
 const origin=dateMS(f.originDate),start=dateMS(f.historyEnd),endInput=dateMS(stopDate);
 if(origin===null||start===null||start<=origin||endInput===null||endInput<start)
  return asFailure("INVALID_FORECAST_STOP","Enter a real inclusive UTC stop date on or after the first unobserved day.");
 if(!isNum(economicRate)||economicRate<0)return asFailure("INVALID_ECONOMIC_RATE","Enter the nonnegative phase-specific economic rate threshold explicitly. Zero means no finite cutoff.");
 const userEnd=endInput+DAY_MS,userT=(userEnd-origin)/YEAR_MS,startT=(start-origin)/YEAR_MS;
 if(userT-startT>RULES.maxForecastYears)return asFailure("FORECAST_HORIZON_LIMIT","The chosen end date is over the supported 50-model-year horizon. Choose a shorter explicit date.");
 const p=f.params,switchT=transitionYears(p),startRate=rate(p,startT);
 const already=economicRate>0&&economicRate>=startRate;
 // One elapsed-time axis for every future cutoff. Never subtract absolute
 // crossing years or choose an inverse based on the displayed precision.
 const horizon=(userEnd-start)/YEAR_MS;
 const D=nominalDeclineAt(p,startT),b=startT>=switchT||p.b<1e-8?0:p.b;
 const toSwitch=Math.max(0,switchT-startT);
 const logAtSwitch=b&&Number.isFinite(toSwitch)?Math.log1p(b*D*toSwitch)/b:Infinity;
 const qSwitch=startRate*Math.exp(-logAtSwitch);
 let cutoffSpan=Infinity;
 if(already)cutoffSpan=0;
 else if(economicRate>0){
  const logRatio=Math.log1p((startRate-economicRate)/economicRate);
  if(!b)cutoffSpan=logRatio/D;
  else if(logRatio>=logAtSwitch)cutoffSpan=toSwitch+(logRatio-logAtSwitch)/p.terminalDecline;
  else cutoffSpan=Math.min(toSwitch,Math.expm1(b*logRatio)/(b*D));
  if(!(cutoffSpan>0))return asFailure("CUTOFF_PRECISION_LIMIT","Cutoff below start cannot be resolved at model precision.");
 }
 const duration=Math.min(horizon,cutoffSpan),endT=startT+duration;
 const coincidentToleranceYears=8*Number.EPSILON*Math.max(1,Math.abs(userT),Math.abs(startT));
 const countAsBoth=!already&&Math.abs(cutoffSpan-horizon)<=coincidentToleranceYears;
 const reason=already?"already_below_economic_rate":countAsBoth?"both":cutoffSpan<horizon?"economic_rate_cutoff":"user_stop_date";
 const rawStopMs=duration===horizon?userEnd:start+duration*YEAR_MS;
 // The absolute inverse is only for the historical crossing label of an already-met cutoff.
 const crossingMs=already?origin+crossing(p,economicRate)*YEAR_MS:start+cutoffSpan*YEAR_MS;
 // Integrate each emitted segment directly, splitting only at the empirical
 // decline switch. Retain time since forecast start even when absolute dates coincide.
 function segment(a,z){
  if(z<=a)return 0;
  const mid=b?Math.min(z,toSwitch):z;
  let v=0;
  if(a<mid){
   const qi=hyperRate({qi:startRate,b,nominalDecline:D},a);
   v=hyperIntegral({qi,b,nominalDecline:D/(1+b*D*a)},mid-a);
  }
  if(z>mid){
   const t0=Math.max(a,toSwitch);
   const qi=qSwitch*Math.exp(-p.terminalDecline*(t0-toSwitch));
   v+=hyperIntegral({qi,b:0,nominalDecline:p.terminalDecline},z-t0);
  }
  return v*YEAR_DAYS;
 }
 const labelToleranceMs=coincidentToleranceYears*YEAR_MS+2*Number.EPSILON*Math.max(1,Math.abs(origin),Math.abs(rawStopMs));
 const boundary=describeUtcStop(rawStopMs,labelToleranceMs);
 const cumulativeVolume=segment(0,duration);
 const hasForecastInterval=duration>0&&cumulativeVolume>0;
 // Clock labels and exact floating integration limits are both supplied. The fractional-ms value and the
 // model-time limit are kept; UTC ISO strings have millisecond precision and calendar snaps stay label-only.
 const endpointIso=dateISO(boundary.labelMs);
 // A positive elapsed interval can disappear when converted to an epoch or ISO milliseconds.
 // Keep the integral and endpoint times intact. Its first day is still partially included.
 const belowClockResolution=hasForecastInterval&&duration*YEAR_MS<1;
 // Subtract the label's integer elapsed milliseconds before adding any large epoch.
 // For ordinary spans retain the existing epoch-based boundary convention.
 const elapsedMs=duration*YEAR_MS;
 const labelElapsedMs=Date.parse(endpointIso)-start;
 const relativeClock=elapsedMs<1000;
 const offsetMs=relativeClock?elapsedMs-labelElapsedMs:rawStopMs-Date.parse(endpointIso);
 const offsetText="Signed offset from ISO label "+(offsetMs>0?"+":"")+offsetMs+" ms.";
 const precisionNote=belowClockResolution?
  "Positive interval under 1 ms from start. Elapsed time "+(duration*YEAR_MS).toExponential(8)+" ms. "+offsetText:
  relativeClock&&offsetMs!==0?offsetText:
  boundary.snappedToMidnight?"UTC midnight label rounded within tolerance. Computed offset from label "+offsetMs+" ms.":
  offsetMs!==0?"ISO label truncated to milliseconds. Computed end is "+Math.abs(offsetMs)+" ms "+(offsetMs>0?"after":"before")+" the displayed UTC instant.":null;
 const rateLimit=economicRate>0&&Math.abs(startRate-economicRate)<=32*Number.EPSILON*startRate?
  "Comparison uses binary64 start and cutoff rates. Within rounding uncertainty, the true sign and duration are unresolved. Positive spans use the represented rate difference.":null;
 const lastIncluded=belowClockResolution?dateText(start):boundary.lastDate;
 const points=[];
 if(hasForecastInterval){
  const at=[{ms:start,dt:0,t:startT,role:"forecast_start",terminal:switchT===startT}];
  for(let v=new Date(start),y=v.getUTCFullYear(),m=v.getUTCMonth()+1,ms=Date.UTC(y,m,1);ms<rawStopMs;ms=Date.UTC(y,++m,1)){
   const t=(ms-origin)/YEAR_MS;
   const dt=(ms-start)/YEAR_MS;
   if(dt<duration&&ms<boundary.labelMs)at.push({ms,dt,t,role:"forecast_sample",terminal:false});
  }
  const switchMs=origin+switchT*YEAR_MS;
  const terminalAtStop=Number.isFinite(switchT)&&Math.abs(switchT-endT)<=coincidentToleranceYears;
  if(switchT>startT&&!terminalAtStop&&switchT<endT){
   const dup=at.find(q=>Math.abs(q.ms-switchMs)<=labelToleranceMs);
   if(dup)dup.terminal=true;else at.push({ms:switchMs,dt:toSwitch,t:switchT,role:"terminal_transition",terminal:true});
  }
  at.push({ms:boundary.labelMs,dt:duration,t:endT,role:"exclusive_stop_boundary",terminal:terminalAtStop});
  at.sort((a,b)=>a.dt-b.dt);
  let previousDt=0;
  for(const a of at){
   const {ms,t:x,role,terminal}=a;
   const excl=role==="exclusive_stop_boundary";
   const total=excl?cumulativeVolume:segment(0,a.dt);
   const increment=segment(previousDt,a.dt);
   previousDt=a.dt;
   points.push({date:dateText(ms),dateTime:dateISO(ms),rate:excl&&cutoffSpan<=horizon?economicRate:rate(p,x),volume_since_previous:increment,volume_since_history_end:total,
    ...(excl?{boundaryPrecisionNote:precisionNote,startRatePrecisionNote:rateLimit,offsetFromIsoMilliseconds:offsetMs,elapsedSinceStartDays:duration*YEAR_DAYS,elapsedSinceStartMilliseconds:elapsedMs}:{}),
    branch:p.model===MODIFIED&&x>=switchT-1e-12?"terminal_exponential":p.b<1e-8?"exponential":"hyperbolic",elapsedModelYears:x,
    markerRole:role,isExclusiveStopBoundary:excl,isProductionDate:!excl,isObservedProduction:false,isTerminalTransition:terminal,
    intervalRecordMeaning:excl?"Exclusive mathematical stop: cumulative value summarizes volume before this boundary, not a produced day.":"Model scenario sample within included time, not observed production."});
  }
 }
 const thermal=Number.isFinite(switchT)&&hasForecastInterval&&switchT>=startT&&switchT<endT&&Math.abs(switchT-endT)>coincidentToleranceYears;
 return {ok:true,status:"scenario_only",dateBoundarySchema:1,phase:f.phase,unit:f.unit,rateUnit:f.rateUnit,historyEnd:f.historyEnd,forecastStartDate:f.historyEnd,model:p.model,
   stopReason:reason,hasForecastInterval,
   firstIncludedUtcDate:hasForecastInterval?dateText(start):null,lastIncludedUtcDate:hasForecastInterval?lastIncluded:null,
   includesPartialFinalUtcDay:hasForecastInterval?(belowClockResolution||boundary.partial):null,
   exclusiveStopBoundaryUtc:endpointIso,exclusiveStopExactEpochMilliseconds:rawStopMs,startBoundaryInclusiveUtc:dateISO(start),
   intervalDurationDays:duration*YEAR_DAYS,intervalDurationMilliseconds:elapsedMs,startRatePrecisionNote:rateLimit,
   boundaryLabelResolution:{precisionNote,isoElapsedMilliseconds:labelElapsedMs,offsetBasis:relativeClock?"elapsed minus ISO elapsed":"epoch minus ISO epoch",offsetFromIsoMilliseconds:offsetMs,elapsedTimeBasis:"start-relative binary64",positiveSpanBelowClockResolution:belowClockResolution,isoPrecision:"millisecond",midnightLabelSnapped:boundary.snappedToMidnight,midnightLabelToleranceMs:labelToleranceMs,simultaneousReasonToleranceMs:coincidentToleranceYears*YEAR_MS,integrationUnaffected:true},
   zeroVolumeReason:hasForecastInterval?null:already?"Economic rate is at or above the modeled start rate; no modeled day included.":"No positive interval volume at representable precision; no modeled day shown.",
   stopDate:dateText(boundary.labelMs),stopDateTime:endpointIso,
   legacyStopFieldsMeaning:"stopDate/stopDateTime are technical aliases of the exclusive stop boundary, not included production dates.",
   userRequestedStopDate:stopDate,userStopExclusive:dateISO(userEnd),userStopConvention:"Inclusive calendar input; projection integrates through midnight UTC at end of that date unless economically truncated.",
   economicRate,economicRateCrossingDate:economicRate>0&&economicRate<=p.qi&&Math.abs(crossingMs)<=8.64e15?dateISO(describeUtcStop(crossingMs,labelToleranceMs).labelMs):null,startRate,
   terminalTransitionDate:f.terminalTransitionDate,earlyTerminationDate:f.terminalTransitionDate,terminalTransitionInForecast:thermal,
   terminalTransitionAtExclusiveStop:Number.isFinite(switchT)&&hasForecastInterval&&Math.abs(switchT-endT)<=coincidentToleranceYears,
   transitionSensitivity:f.transitionSensitivity,cumulativeVolume,points,
   physicalFlowRegime:f.physicalFlowRegime??"Undetermined by monthly production volume.",
   interpretation:"Model-only conditional volume on a half-open UTC interval from first unobserved day to earliest cutoff/date; stop-boundary point is not included production. Excludes history. Not reserves, EUR, prices or an economic finding."};
}
const API=Object.freeze({version:VERSION,rules:RULES,fit,forecast,rate,cumulative,intervalVolume,nominalDeclineAt,transitionYears,yearNominalFromEffective,effectiveFromYearNominal});
if(typeof module==="object"&&module.exports)module.exports=API;
global.NMDCAMath=API;
})(typeof window==="object"?window:globalThis);

/* Monthly source-volume arithmetic. Never infer an amount from a sampled rate. */
(function(root){
"use strict";
const month=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?12*Number(s.slice(0,4))+Number(s.slice(5))-1:null;
function cumulative(rows){
 const seen=new Set(),duplicates=new Set();
 for(const r of rows){if(seen.has(r.month))duplicates.add(r.month);seen.add(r.month);}
 let total=null,inc=0,from=null,to=null,last=null,gaps=0,breakNext=false,partials=0;
 const result=rows.map(r=>{
  const k=month(r.month);
  if(k!==null&&last!==null&&k<last)throw Error("Out-of-order volume history.");
  const between=k!==null&&last!==null?Math.max(0,k-last-1):0;
  gaps+=between;const gapBefore=breakNext||between>0;
  const allowed=k!==null&&!duplicates.has(r.month)&&Number.isFinite(r.volume)&&r.volume>0&&r.usable!==false&&r.rejected!==true;
  if(allowed){
   total=total===null?r.volume:total+r.volume;
   if(!Number.isFinite(total)||total>Number.MAX_SAFE_INTEGER)throw Error("Reported total outside supported range.");
   inc++;from??=r.month;to=r.month;if(r.partial)partials++;
  }else if(k===null||last!==k)gaps++;
  if(k!==null)last=k;
  breakNext=!allowed;
  return {month:r.month,cumulative:allowed?total:null,gapBefore,included:inc};
 });
 return {rows:result,total,from,to,included:inc,gaps,partials,duplicateMonths:[...duplicates]};
}
const unitFor=p=>p==="oil"?"bbl":p==="gas"?"Mcf":null;
const fmt=v=>Number.isFinite(v)?v.toLocaleString("en-US",{maximumFractionDigits:2}):"—";
function evidence({api,phase,summary,rows,cutoff,pools=[]}){
 const observed=cumulative(rows),unit=unitFor(phase);
 const valid=unit&&summary?.api===api&&/^\d{8}$/.test(api);
 const published=valid&&Number.isFinite(summary["cum_"+phase])&&summary["cum_"+phase]>=0?summary["cum_"+phase]:null;
 const first=valid?summary.first_ym:null,last=valid?summary.last_ym:null;
 const window=rows.filter(r=>r.month>=(first||observed.from||"")&&r.month<=cutoff);
 const span=cumulative(window);
 const expected=month(cutoff)!==null&&month(first)!==null?month(cutoff)-month(first)+1:null;
 const reasons=["CHECK · Earlier production before January 2020 is outside these files. Lifetime volume is unverified."];
 if(!valid||published===null)reasons.push("No matching WellSTAR well summary.");
 if(!observed.included)reasons.push("No screened positive monthly amounts.");
 if(published!==null&&published!==observed.total)reasons.push("Screened monthly subtotal differs from the source summary.");
 if(first<"2020-01"||last!==cutoff||observed.from!==first||observed.to!==cutoff||span.included!==expected||span.gaps||observed.duplicateMonths.length)reasons.push("Continuous positive reported amounts from the summary start through the archive cutoff are not established.");
 const sources=[...new Set(pools)];
 if(sources.length!==1||!sources[0]||sources[0]==="None")reasons.push("A single reporting pool over the supported history is not established.");
 return {api,phase,unit,source:"WellSTAR public files · one screened API amount per month",cutoff,observed,reportedSummary:published,summaryStart:first,summaryEnd:last,reportedPools:sources,
   eligible:!reasons.length,reason:reasons.join(" "),coverageMonths:expected,missingWithinScope:expected===null?null:Math.max(0,expected-span.included)};
}
function wellProjection(ev,fit,forecast){
 const start=month(ev.cutoff);
 const next=start===null?"":new Date(Date.UTC(Math.floor(start/12),start%12+1,1)).toISOString().slice(0,10);
 const deny=reason=>({eligible:false,reason});
 if(!fit?.ok||fit.api!==ev.api||fit.status!=="accepted"||fit.historyEnd!==next||fit.holdoutEnd!==ev.cutoff||fit.phase!==ev.phase||fit.unit!==ev.unit)return deny("An accepted fit and holdout through the archive cutoff are required.");
 if(!forecast?.ok||forecast.api!==ev.api||forecast.forecastStartDate!==next||!(forecast.intervalDurationDays>0)||!Number.isFinite(forecast.intervalDurationDays)||!Number.isFinite(Date.parse(forecast.userRequestedStopDate))||forecast.userRequestedStopDate<next||forecast.phase!==ev.phase||forecast.unit!==ev.unit||forecast.historyEnd!==next||!forecast.hasForecastInterval||!Number.isFinite(forecast.cumulativeVolume)||forecast.cumulativeVolume<=0||!forecast.userRequestedStopDate)return deny("A positive, finite forecast interval is required.");
 if(!ev.eligible)return deny(ev.reason);
 if(!Number.isFinite(ev.observed.total)||ev.observed.total<=0||ev.observed.total!==ev.reportedSummary)return deny("Reported volume does not reconcile.");
 return {eligible:true,api:ev.api,phase:ev.phase,unit:ev.unit,source:ev.source,asOf:ev.cutoff,from:ev.observed.from,reported:ev.observed.total,increment:forecast.cumulativeVolume,
   scenarioEUR:ev.observed.total+forecast.cumulativeVolume,uptime:1,forecastStart:next,exclusiveEnd:forecast.exclusiveStopBoundaryUtc,stopDate:forecast.userRequestedStopDate,rateCutoff:forecast.economicRate,
   scope:"One historical API. Conditional estimate to the selected horizon or earlier rate cutoff, at 100% model uptime. No reserves classification."};
}
function areaGate(data){
 const {members,request,monthly,fit,cutoff}=data;
 if(!fit?.ok)return "No eligible area fit.";
 if(request.end!==cutoff||monthly.at(-1)?.month!==cutoff)return "Historical window only. No scenario beyond the archive cutoff.";
 if(!unitFor(request.phase)||unitFor(request.phase)!==data.unit)return "Unsupported phase or unit.";
 if(members.length<2||new Set(members.map(r=>r.api)).size!==members.length)return "A unique fixed cohort is required.";
 if(monthly.length<15)return "A scenario requires at least 12 training months plus three check months. Select an 18-month or longer window.";
 if(!fit.check||fit.check.trained<12||!Number.isFinite(fit.r2)||fit.r2<.5||!Number.isFinite(fit.check.rmse)||!Number.isFinite(fit.check.baselineRMSE)||fit.check.rmse>fit.check.baselineRMSE)return "The curve must explain at least half of in-window variation and the separate final-three-month check must match or beat a flat baseline.";
 if(fit.check.predicted?.length!==3||fit.check.predicted.some(x=>!Number.isFinite(x)||x<=0)||fit.check.predicted.reduce((acc,x,i)=>acc+Math.abs(x/monthly.at(i-3).rate-1),0)/3>.35)return "Three-month check error exceeds 35% or cannot be computed.";
 if(!Number.isFinite(fit.di)||fit.di<=.000101||fit.di>=7.99)return "Initial decline is at a search bound.";
 if(monthly.some((x,i)=>members.some(m=>!(m.volumes?.[i]>0)||!Number.isFinite(m.volumes[i]))||month(x.month)!==month(monthly[0].month)+i||!(x.volume>0)||!(x.rate>0)||!Number.isFinite(x.rate)||x.volume!==members.reduce((total,r)=>total+r.volumes[i],0)))return "Missing, inconsistent or discontinuous fixed-member history.";
 return null;
}
function areaProjection(data,baseline,horizon,math){
 const blocked=areaGate(data);
 if(blocked)return {eligible:false,reason:blocked};
 if(![12,24,36,60].includes(horizon))return {eligible:false,reason:"Select a finite scenario horizon."};
 const {fit,monthly,request,unit}=data;
 const dt=s=>Date.parse(s+"-01T00:00:00Z");
 const origin=dt(monthly[0].month),k=month(request.end)+1;
 const start=Date.UTC(Math.floor(k/12),k%12,1),end=Date.UTC(Math.floor(k/12),k%12+horizon,1);
 const yr=365.2425*86400000;
 const params={model:"arps",qi:fit.qi,nominalDecline:fit.di,b:fit.b};
 const increment=math.intervalVolume(params,(start-origin)/yr,(end-origin)/yr);
 if(!(increment>0&&Number.isFinite(increment)))return {eligible:false,reason:"No finite, positive forecast increment."};
 const matched=baseline?.eligible&&baseline.cutoff===data.cutoff&&baseline.phase===request.phase&&baseline.apis?.length===data.members.length&&baseline.lines?.length===data.members.length&&baseline.apis.every((api,i)=>api===data.members[i].api)&&Number.isSafeInteger(baseline.total)&&baseline.total>0&&
  baseline.lines.every((x,i)=>x.api===baseline.apis[i]&&x.pool===data.members[i].pool&&!!x.pool&&x.pool!=="None"&&
    x.last===data.cutoff&&month(x.first)!==null&&x.first>="2020-01"&&x.first<=monthly[0].month&&x.months===month(x.last)-month(x.first)+1&&
    Number.isSafeInteger(x.amount)&&x.amount>=data.members[i].volumes.reduce((a,b)=>a+b,0))&&
  baseline.lines.reduce((a,x)=>a+x.amount,0)===baseline.total;
 return {eligible:!!matched,reason:matched?null:baseline?.reason||"Member histories do not support a lifetime baseline.",phase:request.phase,unit,horizonMonths:horizon,
  forecastStart:new Date(start).toISOString().slice(0,10),exclusiveEnd:new Date(end).toISOString().slice(0,10),
  increment,uptime:1,rateCutoff:null,reported:matched?baseline.total:null,scenarioEUR:matched?baseline.total+increment:null,
  scope:"Same fixed members. Calendar-time Arps integrated through the selected horizon with 100% uptime. No replacements or added wells. Conditional estimate only."};
}
function append(host,t,text,cls=""){
 const e=document.createElement(t);e.className=cls;if(text!=null)e.textContent=text;host.append(e);return e;
}
function restoreDisclosure(node,key){
 const store=CAAnalysisStore;
 node.open=store.read("volumePanels")[key]===true;
 node.addEventListener("toggle",()=>store.save("volumePanels",{[key]:node.open}));
}
function renderWell(host,ev){
 const x=ev.observed;host.replaceChildren();
 const basis=append(host,"details",null,"nm-cumulative-source");
 restoreDisclosure(basis,"well:"+ev.api+":"+ev.phase);
 append(basis,"summary",x.included?"Reported subtotal · "+fmt(x.total)+" "+ev.unit+" · "+x.included+" months":"Reported subtotal unavailable");
 append(basis,"p","WellSTAR · "+ev.api+" · "+ev.phase+" · "+(x.from?x.from+" – "+x.to:"no positive eligible months")+". "+x.partials+" partial months included at reported volume only. "+x.gaps+" missing or excluded bins across the modern archive axis, which may include time before first production.");
 append(basis,"p","Well summary · "+(ev.reportedSummary===null?"Unavailable":fmt(ev.reportedSummary)+" "+ev.unit+" · "+ev.summaryStart+" – "+ev.summaryEnd)+". This independent comparison is never added to the subtotal.");
 append(basis,"p",ev.eligible?"Screened monthly amounts reconcile from the reported start. Snapshot through "+ev.cutoff+".":"Incomplete or uncertain lifetime coverage. "+ev.reason);
 append(basis,"p","The cumulative curve sums admitted monthly volumes once, including qualifying partial-month amounts. It skips rejected bins and leaves gaps. Earlier production is outside this extract.");
}
function renderArea(host,data,baseline,math){
 const {request,members,monthly,unit}=data;
 const obs=cumulative(monthly);
 data.cumulative={scope:"Fixed cohort in selected window only",phase:request.phase,unit,source:"WellSTAR public files",memberCount:members.length,...obs};
 if(!members.length){append(host,"p","Cumulative and EUR unavailable without a continuous cohort. Changing monthly totals remain separate.","area-limit");return;}
 const card=append(host,"details",null,"nm-cumulative-source");
 restoreDisclosure(card,"area");
 append(card,"summary","Reported cumulative · "+fmt(obs.total)+" "+unit+" · "+members.length.toLocaleString("en-US")+" fixed wells");
 append(card,"p",request.scope.key+" · WellSTAR "+request.phase+" · "+obs.from+" – "+obs.to+" · "+obs.included+" full months. This is a window subtotal. It excludes other reporters and does not establish lifetime production.");
 const block=areaGate(data);
 if(block){append(card,"p","Scenario EUR withheld. "+block);data.eurWithheld=block;return;}
 data.scenarioBasis=baseline;
 const panel=append(host,"details",null,"nm-area-scenario");
 restoreDisclosure(panel,"scenario");
 append(panel,"summary","Fixed-cohort scenario · "+(baseline.eligible?"EUR estimate":"forecast increment only"));
 append(panel,"p","Snapshot through "+data.cutoff+". Arps decline continues in calendar time with 100% uptime, no replacements, no new wells and no economic cutoff. The final three months were checked on the same selected members. Estimates only. No reserves classification.");
 append(panel,"p",baseline.eligible?"All member histories reconcile to the summary from each reported start. The baseline includes the selected window once.":"EUR withheld. "+baseline.reason);
 const sel=append(append(panel,"label","Finite horizon from first unobserved month"),"select");sel.id="areaEurHorizon";
 for(const h of [12,24,36,60])sel.add(new Option(h+" months",String(h)));
 const run=append(panel,"button","Calculate scenario");run.type="button";run.id="areaEurRun";
 const result=append(panel,"div",null,"nm-estimate");result.id="areaEurResult";result.setAttribute("role","status");
 const store=CAAnalysisStore,settings=store.read("area");
 if([...sel.options].some(o=>o.value===settings.horizon))sel.value=settings.horizon;
 sel.onchange=()=>{store.save("area",{horizon:sel.value});result.replaceChildren();delete data.scenario;};
 run.onclick=()=>{
   sel.onchange();const v=areaProjection(data,baseline,+sel.value,math);data.scenario=v;
   if(!v.increment){append(result,"p",v.reason);return;}
   append(result,"p",request.scope.key+" · "+v.phase+" · "+members.length+" fixed wells · "+v.forecastStart+" to "+v.exclusiveEnd+" exclusive.");
   append(result,"strong","Forecast increment · "+fmt(v.increment)+" "+unit);
   if(v.eligible){
    append(result,"p","Member cumulative through "+data.cutoff+" · "+fmt(v.reported)+" "+unit);
    append(result,"strong","Scenario EUR estimate · "+fmt(v.scenarioEUR)+" "+unit);
   }else append(result,"p","EUR withheld. "+v.reason);
 };
}
root.NMVolume={cumulative,evidence,wellProjection,areaGate,areaProjection,renderWell,renderArea};
if(typeof module==="object")module.exports=root.NMVolume;
})(globalThis);

/* Shared history view. Charts receive observations and any fitted volumes by value.
   View actions never call an optimizer or a forecast.

   CC chart panel (2026-12-21). Everything below is view state: no volume, bin or fit is changed.
    - windowBar(): From / To year fields, slider with a hover readout, Full range, Fit window. One control for every DCA plot:
      this chart and the lease / agreement / section / township / county / well pane (autofit-eur-v2.js) both use it.
    - "Cumulative" switch: NMVolume.cumulative over exactly the months in the window, one running sum per monthly series shown.
    - Legacy bins (before 1993): a bin is not a month. Each is drawn flat across the span it covers and never sets the
      vertical scale while monthly data is in view. A bin taller than the scale is a shaded band carrying its value.
    - The panel floats when dragged by its header, above every other panel, and stays inside the window. */
(()=>{
"use strict";
const node=(p,t,cls,text)=>{
 const e=document.createElement(t);if(cls)e.className=cls;
 if(text!=null)e.textContent=text;p.append(e);return e;
};
const btn=(p,cls,t,fn)=>{const e=node(p,"button",cls,t);e.type="button";e.onclick=fn;return e;};
const num=x=>x.toLocaleString("en-US",{maximumFractionDigits:3});
const compact=v=>Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:2}).format(v);
const isPositive=v=>Number.isFinite(v)&&v>0;
const MONTHLY_FROM="2020-01"; // the archive has no verified monthly bins before this
const NAMES=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const monthName=m=>NAMES[Number(m.slice(5))-1]+" "+m.slice(0,4);
// Align by calendar month only. Keep independent source values and explicit
// nulls throughout, including months absent from every supplied series.
function areaAxis(fixed,history,legacy){
 const dates=new Map();
 for(const [key,source] of [["fixed",fixed],["history",history],["old",legacy]]){
   for(const r of source){
     if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month))continue;
     const t=Number(r.month.slice(0,4))*12+Number(r.month.slice(5))-1;
     let x=dates.get(t);
     if(!x){x={month:r.month};dates.set(t,x);}
     // A repeated source month has no unique value.
     x[key]=key in x?null:r;
   }
 }
 if(!dates.size)return [];
 const first=Math.min(...dates.keys()),last=Math.max(...dates.keys());
 return Array.from({length:last-first+1},(_,i)=>{
   const t=first+i,month=Math.floor(t/12)+"-"+String(t%12+1).padStart(2,"0");
   return dates.get(t)||{month};
 });
}

/* ---- window controls ----
   months: every month on the axis, in order. fit: {start,len} or null. info(start,len): readout lines about the window.
   onChange(start,len) runs for every change, whichever control made it; all controls are then set from that one window. */
function windowBar(host,{months,fit=null,start=0,len=months.length,info=()=>[],onChange}){
 const n=months.length,sizes=[3,6,12,24,36,60,120];
 if(fit&&!sizes.includes(fit.len))sizes.push(fit.len);
 const root=node(host,"div","hc-tools");
 const years=node(root,"div","hc-years");
 const year=(cls,text)=>{
   const l=node(years,"label","",text),x=node(l,"input",cls);
   x.type="number";x.step=1;x.min=months[0].slice(0,4);x.max=months[n-1].slice(0,4);x.inputMode="numeric";
   x.setAttribute("aria-label",text);return x;
 };
 const from=year("hc-from","From year"),to=year("hc-to","To year");
 const sl=node(years,"label","","Show"),span=node(sl,"select","hc-span");span.setAttribute("aria-label","Visible months");
 const msg=node(root,"div","hc-msg");msg.setAttribute("role","alert");msg.hidden=true;
 const nav=node(root,"div","hc-nav");
 const prev=btn(nav,"hc-prev","‹",()=>set(start-1,len));prev.setAttribute("aria-label","Earlier month");
 const track=node(nav,"div","hc-track"); // a disabled slider sends no pointer events; its track still does
 const slider=node(track,"input","hc-scroll");slider.type="range";slider.min=0;slider.step=1;
 slider.setAttribute("aria-label","Scroll through months");
 const tip=node(track,"div","hc-tip");tip.setAttribute("role","tooltip");tip.hidden=true;
 const next=btn(nav,"hc-next","›",()=>set(start+1,len));next.setAttribute("aria-label","Later month");
 const ranges=node(root,"div","hc-ranges");
 const reset=btn(ranges,"hc-reset","Full range",()=>set(0,n));
 const fitButton=fit?btn(ranges,"hc-fit","Fit window",()=>set(fit.start,fit.len)):null;
 if(fitButton)fitButton.title=months[fit.start]+" – "+months[fit.start+fit.len-1];
 const problem=t=>{msg.hidden=!t;msg.textContent=t||"";for(const x of [from,to])x.setAttribute("aria-invalid",String(!!t));};
 function readout(){
   const lines=[monthName(months[start])+" – "+monthName(months[start+len-1])+" · "+num(len)+(len===1?" month":" months"),...info(start,len)];
   tip.replaceChildren();for(const [i,t] of lines.entries())node(tip,i?"div":"strong","",t);
   const w=track.clientWidth,half=tip.offsetWidth/2; // centred on the slider position, never past the slider's own ends
   tip.style.left=Math.max(Math.min(half,w/2),Math.min(Math.max(w-half,w/2),n===len?w/2:w*start/(n-len)))+"px";
 }
 function sync(typing){
   if(typing!==from)from.value=months[start].slice(0,4);
   if(typing!==to)to.value=months[start+len-1].slice(0,4);
   const listed=[...sizes].sort((a,b)=>a-b).filter(x=>x<n);
   span.replaceChildren(new Option("Full range",String(n)),...listed.map(x=>new Option(x+" months",String(x))));
   if(len!==n&&!listed.includes(len))span.add(new Option(num(len)+" months (typed)",String(len)));
   span.value=String(len);
   slider.max=String(n-len);slider.value=String(start);slider.setAttribute("aria-valuetext",months[start]+" – "+months[start+len-1]);
   slider.disabled=n===len;prev.disabled=start===0;next.disabled=start+len>=n;reset.disabled=n===len;
   if(fitButton)fitButton.disabled=start===fit.start&&len===fit.len;
   if(!tip.hidden)readout();
 }
 function set(s,l,typing){
   len=Math.max(1,Math.min(n,l));start=Math.max(0,Math.min(n-len,s));
   problem("");sync(typing);onChange(start,len);
 }
 // The two years are the window: January of From through December of To, cut to the months that exist.
 function typed(field,commit){
   if(!/^\d{4}$/.test(from.value)||!/^\d{4}$/.test(to.value)){if(commit){problem("");sync();}return;}
   const a=from.value,b=to.value,lo=months[0].slice(0,4),hi=months[n-1].slice(0,4);
   if(a>b)return problem("From year is after To year. The window has not changed.");
   if(b<lo||a>hi)return problem("Data covers "+lo+"–"+hi+". The window has not changed.");
   const s=months.findIndex(m=>m>=a+"-01"),e=months.findLastIndex(m=>m<=b+"-12");
   set(s,e-s+1,commit?null:field);
 }
 for(const x of [from,to]){
   x.oninput=()=>typed(x,false);x.onchange=()=>typed(x,true);
   x.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();typed(x,true);}};
 }
 span.onchange=()=>{const l=Number(span.value);set(n===len?n-l:start,l);};
 slider.oninput=()=>{set(Number(slider.value),len);show();};
 let over=false,held=false;
 const show=()=>{tip.hidden=false;readout();},hide=()=>{if(!over&&!held)tip.hidden=true;};
 track.onpointerenter=()=>{over=true;show();};
 track.onpointerleave=()=>{over=false;hide();};
 track.onpointerdown=()=>{held=true;show();const up=()=>{held=false;hide();};
   window.addEventListener("pointerup",up,{once:true});window.addEventListener("pointercancel",up,{once:true});};
 slider.onfocus=()=>{if(slider.matches(":focus-visible"))show();};slider.onblur=hide;
 start=Math.max(0,Math.min(n-1,start));len=Math.max(1,Math.min(n-start,len));sync();
 return {root,ranges,set,get start(){return start;},get len(){return len;},months};
}
function cumulativeSwitch(host,on,fn){
 const l=node(host,"label","hc-cum"),x=node(l,"input","hc-cumulative");x.type="checkbox";x.checked=on;
 x.setAttribute("role","switch");node(l,"span","","Cumulative");x.onchange=()=>fn(x.checked);return x;
}

/* ---- legacy bins across their span ----
   The chart's $bins = [{from,to,open,volume,month,reporters}] in visible positions; from<0 = runs off the left edge. */
const binPlugin={id:"hcLegacyBins",beforeDatasetsDraw(chart){
 const bins=chart.$bins||[],{ctx,chartArea:a,scales:{x,y}}=chart;chart.$binBoxes=[];
 if(!bins.length||!a)return;
 const count=chart.data.labels.length,half=count>1?(x.getPixelForValue(1)-x.getPixelForValue(0))/2:a.width/2;
 const clampX=v=>Math.max(a.left,Math.min(a.right,v));
 ctx.save();ctx.beginPath();ctx.rect(a.left,a.top,a.width,a.height);ctx.clip();
 const strong=bins.length<=40;
 for(const b of bins){
   const x0=b.from<=0?a.left:clampX(x.getPixelForValue(b.from)-half),x1=b.to>=count-1?a.right:clampX(x.getPixelForValue(b.to)+half);
   const clipped=b.volume>y.max,top=clipped?a.top:y.getPixelForValue(b.volume);
   chart.$binBoxes.push({...b,x0,x1,top,clipped});
   if(clipped){
     ctx.fillStyle="rgba(130,113,86,.10)";ctx.fillRect(x0,a.top,x1-x0,a.height);
     ctx.strokeStyle="rgba(130,113,86,.28)";ctx.lineWidth=1;ctx.beginPath();
     for(let d=x0-a.height;d<x1;d+=9){const s=Math.max(d,x0),e=Math.min(d+a.height,x1);if(e>s){ctx.moveTo(s,a.bottom-(s-d));ctx.lineTo(e,a.bottom-(e-d));}}
     ctx.stroke();
   }else{
     ctx.strokeStyle="rgba(110,92,64,"+(strong?.8:.32)+")";ctx.lineWidth=strong?1.4:1;
     ctx.beginPath();ctx.moveTo(x0,top);ctx.lineTo(x1,top);ctx.stroke();
   }
   ctx.strokeStyle="rgba(110,92,64,"+(strong||clipped?.8:.22)+")";ctx.beginPath();ctx.moveTo(x1,top);ctx.lineTo(x1,a.bottom);ctx.stroke();
 }
 // Name the off-scale bins, largest first, where the text fits.
 ctx.font="600 10px system-ui";ctx.textBaseline="top";let row=0;
 for(const b of [...chart.$binBoxes].filter(b=>b.clipped).sort((p,q)=>q.volume-p.volume).slice(0,2)){
   const lines=[compact(b.volume)+" "+chart.$binUnit+" in one bin",(b.open?"start not recorded":b.fromMonth)+" – "+b.month+" · off scale"];
   const w=Math.max(...lines.map(t=>ctx.measureText(t).width))+8,left=Math.max(a.left+2,Math.min(b.x0+4,a.right-w-2));
   for(const t of lines){ctx.fillStyle="rgba(255,255,255,.86)";ctx.fillRect(left,a.top+3+row*13,w,13);ctx.fillStyle="#5d4a2c";ctx.fillText(t,left+4,a.top+4+row*13);row++;}
 }
 ctx.restore();
}};

/* ---- floating panel ---- */
// Positions belong to a chart slot. Time windows also identify the displayed series.
const TOP=10080; // above the point panel, the auto-fit pane, the contour view and the 3D workbench
function mountFloat(card,head,slot,{resize,blocked,store}){
 const saved=store.read("historyPanels")[slot];
 const place=saved?.floating&&[saved.x,saved.y,saved.w].every(Number.isFinite)?saved:{floating:false,x:null,y:null,w:null};
 const remember=()=>store.save("historyPanels",{[slot]:place});
 let mark=null,st=null;
 const D=()=>window.NMPaneDrag;
 function clamp(){
   if(!mark||blocked())return;
   const r=card.getBoundingClientRect();if(!r.width)return;
   const p=D().clampToViewport({x:place.x,y:place.y,w:r.width,h:r.height},{x:0,y:0,w:document.documentElement.clientWidth,h:window.innerHeight});
   place.x=p.x;place.y=p.y;card.style.left=p.x+"px";card.style.top=p.y+"px";
 }
 function style(on){
   card.classList.toggle("hc-floating",on);dock.hidden=!on;
   for(const k of ["left","top","width","zIndex"])card.style[k]="";
   if(on){card.style.width=place.w+"px";card.style.zIndex=String(TOP);clamp();}
 }
 function float(){
   if(mark)return;
   const r=card.getBoundingClientRect();
   place.w??=Math.min(Math.max(r.width,430),window.innerWidth-16);place.x??=r.left;place.y??=r.top;place.floating=true;
   mark=document.createElement("div");mark.className="hc-dock-slot";node(mark,"span","","Chart is floating. ");btn(mark,"","Dock it here",unfloat);
   const home=card.closest("dialog")||document.body; // inside a modal dialog only that dialog takes input
   card.replaceWith(mark);home.append(card);style(true);resize();
 }
 function unfloat(){
   if(!mark)return;place.floating=false;place.x=place.y=null;style(false);mark.replaceWith(card);mark=null;resize();remember();
 }
 const dock=btn(head,"hc-dock","Dock",unfloat);dock.title="Return this chart to the side panel";dock.hidden=true;
 head.title="Drag to move this panel";
 head.addEventListener("pointerdown",e=>{
   if(e.button!==0||blocked()||!D()?.eventStartsDrag(e.target,head))return;
   st={id:e.pointerId,x:e.clientX,y:e.clientY,on:false};head.setPointerCapture(e.pointerId);
 });
 head.addEventListener("pointermove",e=>{
   if(!st||st.id!==e.pointerId)return;
   if(!st.on){
     if(Math.hypot(e.clientX-st.x,e.clientY-st.y)<4)return;
     const r=card.getBoundingClientRect();st.dx=Math.min(st.x-r.left,380);st.dy=st.y-r.top;st.on=true;float();
     // Moving the card in the document releases the pointer; take it back.
     try{head.setPointerCapture(e.pointerId);}catch{}
   }
   e.preventDefault();place.x=e.clientX-st.dx;place.y=e.clientY-st.dy;clamp();
 });
 const end=e=>{if(st?.id===e.pointerId){if(st.on)remember();st=null;}};head.addEventListener("pointerup",end);head.addEventListener("pointercancel",end);
 window.addEventListener("resize",clamp);
 const watch=new ResizeObserver(()=>{
   if(mark&&!blocked()&&card.style.width&&card.offsetWidth){place.w=card.offsetWidth;clamp();if(!st)remember();}
 });watch.observe(card);
 return {start(){if(place.floating)float();},style:on=>style(on&&!!mark),get home(){return mark?(mark.closest("dialog")||document.body):null;},
   destroy(){window.removeEventListener("resize",clamp);watch.disconnect();mark?.remove();mark=null;}};
}

function mount(host,{title,phase,rows,area=false,historyRows=null,legacyRows=[],context="",legacy=false,canvas=null,preferred="day",slot=legacy?"legacy":area?"area":"well"}){
 const base=phase==="gas"?"Mcf":"bbl",color=phase==="gas"?"#1768a0":"#08786c";
 const card=node(host,"div","history-chart");
 const full=area&&Array.isArray(historyRows);
 if(full){rows=areaAxis(rows,historyRows,legacyRows||[]);card.classList.add("hc-area-history");}
 // The old-layout grid chart carries bins and later monthly sums in one list. Same rule: before 1993 it is a bin.
 const binOf=r=>full?(isPositive(r.old?.volume)?r.old:null):legacy&&r.month<MONTHLY_FROM&&isPositive(r.volume)?{volume:r.volume}:null;
 const n=rows.length,months=rows.map(r=>r.month),at=new Map(months.map((m,i)=>[m,i]));
 const bins=rows.flatMap((r,i)=>{
   const b=binOf(r);if(!b)return [];
   const open=!(b.openStarts===0&&b.spanFrom);
   return [{i,month:r.month,volume:b.volume,reporters:b.reporters,openStarts:b.openStarts,open,fromMonth:open?null:b.spanFrom,first:open?-1:at.get(b.spanFrom)??-1}];
 });
 const binAt=new Map(bins.map(b=>[b.i,b]));
 const hasOld=bins.length>0;
 const hasPartial=full&&rows.some(r=>isPositive(r.history?.partialVolume));
 const firstFit=full?rows.findIndex(r=>r.fixed):-1;
 const lastFit=full?rows.findLastIndex(r=>r.fixed):-1;
 const fitLength=firstFit<0?0:lastFit-firstFit+1;
 // The monthly series this chart plots, as volumes. Cumulative and the readout sum exactly these; fitted volumes never enter.
 const monthly=full?[
   {key:"history",label:"Monthly reporters",ink:"#527591",width:1.35,rows:v=>v.map(r=>({month:r.month,volume:r.history?.volume??null}))},
   {key:"partial",label:"Partial days",ink:"#9c6409",width:1.35,rows:v=>v.map(r=>({month:r.month,volume:r.history?.partialVolume??null}))},
   {key:"fixed",label:"Fixed cohort",ink:color,width:2.25,rows:v=>v.map(r=>({month:r.month,volume:r.fixed?.volume??null}))}
 ]:[{key:"observed",label:legacy?"Reported sums":area?"Fixed cohort":"Reported",ink:color,width:1.7,rows:v=>v.map(r=>legacy&&r.month<MONTHLY_FROM?{month:r.month,volume:null}:r)}];
 const sums=v=>window.NMVolume?monthly.map(s=>({...s,run:window.NMVolume.cumulative(s.rows(v))})):[];
 const available=sums(rows).some(s=>isPositive(s.run.total));
 const owner=host.closest("#mcp-panel")?.dataset.owner||"map2d";
 const store=CAAnalysisStore;
 const key=JSON.stringify([slot,title,months[0],months[n-1]]);
 const keep=store.read("historyWindows")[key];
 const remember=()=>store.save("historyWindows",{[key]:{start:bar.start,len:bar.len,cumulative:cum.checked,unit:unit.value,expanded:!!dlg}});

 const head=node(card,"div","hc-head");
 node(head,"strong","",title);
 const volumeOnly=legacy||!rows.some(r=>full?
   [r.history,r.fixed].some(x=>isPositive(x?.volume)&&isPositive(x.days)):isPositive(r.volume)&&!r.partial);
 const menu=node(card,"div","hc-menu");
 const unit=node(menu,"select","hc-unit");unit.setAttribute("aria-label","Production units");
 if(!legacy)unit.add(new Option("Rate · "+base+"/day","day"));
 unit.add(new Option(legacy?"Reported sums · bbl":"Volume · "+base+"/month","month"));
 unit.value=volumeOnly?"month":(["month","day"].includes(keep?.unit)?keep.unit:preferred==="cumulative"?"month":preferred);
 const cum=cumulativeSwitch(menu,available&&(keep?.cumulative??(preferred==="cumulative")),()=>{remember();draw();});
 cum.disabled=!available;cum.closest("label").title=available?"Running sum of the monthly volumes in this window. Switch off to return.":"No eligible monthly volume to sum.";
 const period=node(card,"div","hc-period");
 const summary=node(card,"div","hc-subtotal");summary.hidden=true;
 const coverage=full?node(card,"div","hc-coverage"):null;
 const frame=node(card,"div","hc-frame");
 const cv=canvas||document.createElement("canvas");frame.append(cv);cv.style.display="block";
 cv.setAttribute("role","img");
 let chart=null,dlg=null;
 const bar=windowBar(card,{months,fit:fitLength?{start:firstFit,len:fitLength}:null,start:Number.isInteger(keep?.start)?keep.start:0,len:Number.isInteger(keep?.len)?keep.len:n,onChange:()=>{remember();draw();},
   info(s,l){
     const v=rows.slice(s,s+l),out=[];
     for(const x of sums(v))if(isPositive(x.run.total))out.push(x.label+": "+num(x.run.total)+" "+base);
     const b=bins.filter(q=>q.i>=s&&q.i<s+l);
     if(b.length)out.push("Legacy bins, not monthly: "+num(b.reduce((t,q)=>t+q.volume,0))+" "+base+" in "+num(b.length));
     return out.length?out:["No reported volume in this window"];
   }});
 const note=node(card,"div","hc-note");
 if(context)node(card,"div","hc-context",context);

 function draw(){
   const {start,len}=bar,cumulative=available&&cum.checked;
   unit.disabled=legacy||cumulative;
   const visible=rows.slice(start,start+len);
   const daily=!cumulative&&unit.value==="day",u=cumulative?base:legacy?base:base+(daily?"/day":"/month");
   const convert=(v,r)=>isPositive(v)?(daily?v/r.days:v):null;
   const datasets=[];
   function series(label,ink,get,style={},includeEmpty=false,units=u){
     const data=visible.map(r=>get(r));
     if(!includeEmpty&&!data.some(isPositive))return;
     datasets.push({label:label+" · "+units,data,spanGaps:false,tension:0,
       borderColor:ink,backgroundColor:ink,borderWidth:1.7,pointRadius:len>100?1:2,
       pointHoverRadius:4,pointHitRadius:6,...style});
   }
   const obs=r=>full?r?.fixed:r;
   const live=cumulative?sums(visible):[],runs=new Map(live.map(s=>[s.label,new Map(s.run.rows.map(r=>[r.month,r]))]));
   let shownBins=[];
   summary.hidden=!cumulative;
   if(cumulative){
     summary.replaceChildren();
     for(const s of live){
       if(!isPositive(s.run.total))continue;
       const partial=c=>!full&&Boolean(visible[c.dataIndex]?.partial),run=runs.get(s.label);
       series("Cumulative · "+s.label.toLowerCase(),s.ink,r=>run.get(r.month)?.cumulative??null,{borderWidth:s.width,
         pointStyle:c=>partial(c)?"triangle":"circle",pointRadius:c=>partial(c)?3.5:len>100?1:2,
         pointBackgroundColor:c=>partial(c)?"#9c6409":s.ink,pointBorderColor:c=>partial(c)?"#9c6409":s.ink,
         segment:{borderColor:c=>{const a=visible[c.p0DataIndex],b=visible[c.p1DataIndex];
           return run.get(b.month)?.gapBefore||s.key!=="history"&&s.key!=="partial"&&obs(a)?.identity!==obs(b)?.identity?"transparent":s.ink;}}});
       node(summary,"strong","",s.label+" · "+num(s.run.total)+" "+base);
       node(summary,"span","",monthName(s.run.from)+" – "+monthName(s.run.to)+" · "+num(s.run.included)+" months summed"+(s.run.partials?" · "+num(s.run.partials)+" partial":""));
     }
     if(!live.some(s=>isPositive(s.run.total)))node(summary,"span","","No monthly volume to sum in this window.");
   }else if(full){
     const value=(x,v)=>isPositive(v)&&(!daily||isPositive(x?.days))?convert(v,x):null;
     series("Monthly reporters","#527591",r=>value(r.history,r.history?.volume),
       {borderWidth:1.35,order:3,pointRadius:len>120?1:2},true);
     if(!daily)series("Partial days","#9c6409",r=>value(r.history,r.history?.partialVolume),
         {showLine:false,pointStyle:"triangle",pointRadius:len>120?2.2:3,order:2});
     series("Fixed cohort",color,r=>value(r.fixed,r.fixed?.volume),
       {borderWidth:2.25,pointRadius:len>100?1.6:2.8,order:1});
     series("Arps fit","#93488a",r=>value(r.fixed,r.fixed?.fittedVolume),
       {borderDash:[5,3],pointRadius:1.1,borderWidth:2,order:0});
   }else{
     series(legacy?"Oil reported sums":"Observed",color,r=>r.partial||binOf(r)?null:convert(r.volume,r),
       {segment:{borderColor:c=>visible[c.p0DataIndex].identity===visible[c.p1DataIndex].identity?color:"transparent"}},true);
     if(!daily)series("Partial days","#9c6409",r=>r.partial?r.volume:null,{showLine:false,pointStyle:"triangle",pointRadius:3});
     series("Arps fit","#93488a",r=>r.holdout?null:convert(r.fittedVolume,r),{borderDash:[5,3],pointRadius:1.1,borderWidth:2});
     series("Holdout model","#c55c21",r=>r.holdout?convert(r.fittedVolume,r):null,{borderDash:[2,2],pointRadius:2});
   }
   if(coverage){
     const counts=visible.filter(r=>isPositive(r.history?.volume)).map(r=>r.history.reporters).filter(isPositive);
     const lo=Math.min(...counts),hi=Math.max(...counts);
     coverage.textContent=counts.length?
       (lo===hi?num(lo):num(lo)+"–"+num(hi))+" full-month reporters · "+counts.length+" of "+len+" months in view":
       "No full-month reporters in view";
   }
   const hasMonthly=datasets.some(d=>d.data.some(isPositive));
   let cap;
   if(!cumulative&&!daily){
     shownBins=bins.filter(b=>b.i>=start&&b.first<start+len);
     if(shownBins.length){
       // On its own hidden scale: the hover readout works, the visible scale stays with the monthly series.
       series("Legacy bins, over their span","#827156",r=>binOf(r)?.volume??null,
         {yAxisID:"bins",showLine:false,pointRadius:0,pointHoverRadius:0,borderDash:[2,3],order:4},true,base+"/bin");
       if(!hasMonthly){ // only bins in view: scale to them, leaving out any that dwarfs the rest tenfold
         const v=shownBins.map(b=>b.volume).sort((p,q)=>q-p);while(v.length>1&&v[0]>10*v[1])v.shift();cap=v[0]*1.05;
       }
     }
   }
   const dates=visible.map(r=>r.month),dateText=dates[0]+" – "+dates.at(-1);
   const axisUnit=cumulative?"Cumulative · "+base:shownBins.length&&!hasMonthly?base+"/bin":u;
   const missing=!hasMonthly&&!shownBins.length;
   period.textContent=dateText+" · "+len+" months"+(missing?" · No qualified points in view":"");
   cv.setAttribute("aria-label",title+" · "+axisUnit+" · "+dateText);
   const oldText=" Before 1993 the source holds bins, not months: each is drawn flat across the time it covers, at its total. An off-scale bin is a shaded band with its value. Most have no recorded start and carry in all earlier production.";
   const inWindow=bins.filter(b=>b.i>=start&&b.i<start+len);
   note.textContent=cumulative?
     "Running sum of the monthly volumes in this window, starting at its first month. "+
     (full?"Reporting wells can change each month. Lines overlap and must not be added. ":(rows.some(r=>r.partial)?"Triangles include reported partial-day amounts. ":"")+"Pool or operator changes break the line. ")+
     (inWindow.length?"Legacy bins ("+num(inWindow.reduce((t,b)=>t+b.volume,0))+" "+base+") are not monthly volumes and are not added. ":"")+
     "Gaps are unknown and add nothing. No fitted volumes or gap estimates.":
     full?
     "Reporting wells can change each month. The fixed cohort and any Arps curve cover only the selected fit window. Series overlap and must not be added. "+
     (daily?"Full-month volume ÷ calendar days."+(hasPartial||hasOld?" Switch to volume for "+[hasPartial?"partial days":"",hasOld?"legacy bins":""].filter(Boolean).join(" and ")+".":""):
       "Monthly volumes. Fitted amounts integrate over each month."+(hasPartial?" Triangles show partial-day totals only.":"")+(hasOld?oldText:""))+" Gaps are unknown.":
     legacy?"Reported sums. Reporting days are unknown."+(hasOld?oldText:"")+" See screened history above for rates.":
     (daily?"Rate = "+(area?"fixed-group volume":"monthly volume")+" ÷ calendar days in that month. Full reporting days required"+(area?" for every well.":"."):
       "Reported monthly volume. Fitted values, when shown, integrate the model over each calendar month.")+
     (rows.some(r=>r.partial)?(daily?" Switch to volume for partial-day reports.":" Triangles show partial producing days, excluded from fitting."):"")+
     " Gaps are unknown.";
   const boxes=shownBins.map(b=>({from:b.first-start,to:Math.min(len-1,b.i-start),open:b.open,fromMonth:b.fromMonth,month:b.month,volume:b.volume,reporters:b.reporters}));
   if(!chart){
     chart=new Chart(cv,{type:"line",data:{labels:dates,datasets},plugins:[binPlugin],options:{
       responsive:true,maintainAspectRatio:false,animation:false,normalized:true,
       interaction:{mode:"index",intersect:false},
       scales:{y:{beginAtZero:true,suggestedMax:cap,title:{display:true,text:axisUnit,color:"#274c55",font:{size:11}},
         ticks:{maxTicksLimit:5,font:{size:10},callback:compact}},
         bins:{type:"linear",axis:"y",display:false,beginAtZero:true},
         x:{ticks:{autoSkip:true,maxTicksLimit:4,maxRotation:0,font:{size:10}},grid:{display:false}}},
       plugins:{legend:{position:"bottom",onClick:()=>{},labels:{boxWidth:11,boxHeight:3,font:{size:10},padding:8}},
         tooltip:{callbacks:{
           label:c=>c.dataset.label+"  "+num(c.parsed.y),
           afterBody:items=>{
             const i=bar.start+items[0].dataIndex,r=rows[i],b=binAt.get(i);
             if(cum.checked&&available){
               const lines=[];
               for(const s of monthly){
                 const x=chart.$runs.get(s.label)?.get(r.month),v=s.rows([r])[0].volume;
                 if(!x||!isPositive(x.cumulative))continue;
                 lines.push(s.label+", month added: "+num(v)+" "+base+" · "+num(x.included)+" months");
                 if(x.gapBefore&&x.included>1)lines.push("Resumed after a reporting gap");
               }
               if(r.partial)lines.push(num(r.partial)+" reported producing days");
               return lines;
             }
             const lines=[];
             if(b&&unit.value==="month")lines.push("Legacy bin: "+(b.open?"start not recorded"+(b.openStarts&&b.reporters?" for "+num(b.openStarts)+" of "+num(b.reporters)+" wells":""):"from "+b.fromMonth)+" – "+b.month+". Not a month.",
               ...(isPositive(b.reporters)?[num(b.reporters)+" wells"]:[]));
             if(full){
               const h=r.history,f=r.fixed;
               if(isPositive(h?.volume)&&isPositive(h.reporters))lines.push("Full-month reporters: "+num(h.reporters)+" · "+h.days+" days");
               if(unit.value==="month"&&isPositive(h?.partialVolume)&&isPositive(h.partialReporters))lines.push("Partial-day reporters: "+num(h.partialReporters));
               if(isPositive(f?.volume)&&isPositive(f.members))lines.push("Fixed cohort: "+num(f.members)+" wells");
               return lines;
             }
             return b?lines:legacy?"Unverified reporting coverage":r.partial?r.partial+" reported producing days":
               r.days+" calendar days"+(area?" · "+r.members+" wells":"");
           }
         }}}
     }});
     chart.$bins=boxes;chart.$binUnit=base;chart.$runs=runs;if(boxes.length)chart.update("none");
   }else{
     chart.$bins=boxes;chart.$runs=runs;
     chart.data.labels=dates;chart.data.datasets=datasets;
     chart.options.scales.y.title.text=axisUnit;chart.options.scales.y.suggestedMax=cap;
     chart.setActiveElements([]);chart.tooltip?.setActiveElements([],{x:0,y:0});chart.update("none");
   }
 }
 unit.onchange=()=>{remember();draw();};
 function resize(){if(chart){const wide=card.clientWidth>700;
   chart.options.scales.x.ticks.maxTicksLimit=wide?10:card.clientWidth>420?6:4;
   chart.options.scales.x.ticks.font.size=chart.options.scales.y.ticks.font.size=wide?12:10;
   chart.options.plugins.legend.labels.font.size=wide?13:10;
   chart.resize();chart.update("none");}}
 const pane=mountFloat(card,head,slot,{resize,blocked:()=>!!dlg,store});
 let spot=null;
 function close(restore=true){
   if(!dlg)return;
   const old=dlg;dlg=null;
   if(pane.home)pane.home.append(card);else spot.replaceWith(card);
   spot.remove();pane.style(true);expand.textContent="Expand";old.close();old.remove();
   if(restore){remember();resize();expand.focus({preventScroll:true});}
 }
 const expand=btn(head,"hc-expand","Expand",()=>{
   if(dlg){close();return;}
   spot=document.createComment("chart");card.before(spot);
   dlg=node(document.body,"dialog","history-modal");
   dlg.setAttribute("aria-label",title+" expanded production chart");
   pane.style(false);dlg.append(card);expand.textContent="Close chart";
   dlg.oncancel=e=>{e.preventDefault();close();};
   dlg.showModal();remember();resize();expand.focus();
 });
 draw();pane.start();if(keep?.expanded&&card.isConnected)expand.click();
 return {get chart(){return chart;},get unit(){return available&&cum.checked?"cumulative":unit.value;},
   get window(){return {start:bar.start,months:bar.len,from:months[bar.start],to:months[bar.start+bar.len-1]};},setWindow:(s,l)=>bar.set(s,l),destroy(){
   close(false);pane.destroy();chart?.destroy();chart=null;if(canvas)host.append(canvas);card.remove();
 }};
}
function wellRows(records,fit,phase){
 const model=new Map((fit?.fitted||[]).map(x=>[x.month,x]));
 return records.filter(r=>r.month>="2020-01"&&r.month<="2026-08").map(r=>{
   const point=model.get(r.month),days=new Date(Date.UTC(+r.month.slice(0,4),+r.month.slice(5),0)).getUTCDate();
   const raw=r.raw?.length===1?r.raw[0]:null;
   // Additional context in the monthly view only. Never offer a rate on a partial month.
   const token=phase==="oil"?raw?.rawOil:raw?.rawGas;
   const partial=!r.usable&&r.identityVerified&&raw?.storedFlag==="M"&&!raw.malformed&&
     r.producingDays>0&&r.producingDays<days&&token!=null&&
     Number.isFinite(+token)&&+token>0?r.producingDays:null;
   return {month:r.month,days,identity:r.identity,partial,volume:r.usable?r.volume:partial?+token:null,
     fittedVolume:point?.fittedVolume??null,holdout:point?.segment==="holdout"};
 });
}
window.NMHistoryChart={mount,wellRows,windowBar,cumulativeSwitch,monthName};
})();


(()=>{
"use strict";
const el=(p,t,text,props={})=>{const n=document.createElement(t);Object.assign(n,props);if(text!=null)n.textContent=text;p.append(n);return n;};
const svgNS="http://www.w3.org/2000/svg";
const number=val=>typeof val==="number"&&Number.isFinite(val);
const strfmt=(v,max=3)=>number(v)?new Intl.NumberFormat("en-US",{maximumFractionDigits:max}).format(v):"-";
const monthnum=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5))-1:null;
const nodename=p=>p==="gas"?"Mcf":"bbl";
const empty=Object.freeze({});
const declineModels={arps:"Arps (conventional)",modified_arps:"Modified Arps (documented fractured-well basis)"};
const api10=/^\d{8}$/;
function formatModel(x){return declineModels[x]||x||"-";}
function svgplot(host,records,fit,forecast,phase){
 host.replaceChildren();
 const solid=records.filter(x=>x.usable&&number(x.volume)&&x.producingDays>0).map(x=>({date:x.month,rate:x.volume/x.producingDays}));
 const dayMS=86400000;
 const dateNum=v=>{
   const q=String(v);
   const z=Date.parse(q.length===7?q+"-01T00:00:00Z":q.length===10?q+"T00:00:00Z":q);
   return Number.isFinite(z)?z/dayMS:null;
 };
 const more=(con)=>Array.isArray(con)?con.map(x=>({
   date:x.dateTime??x.date??x.month,rate:x.fittedRate??x.predictedRate??x.rate??x.q,
   markerRole:x.markerRole,isExclusiveStopBoundary:x.isExclusiveStopBoundary===true
 })).filter(x=>number(x.rate)&&dateNum(x.date)!=null):[];
 const paths=[{label:"Admitted monthly average",ink:"#126769",dots:true,rows:solid},{label:"Fitted monthly average",ink:"#805193",dash:"4 3",rows:more(fit?.fitted)},{label:"Scenario instantaneous rate",ink:"#b25523",dash:"5 3",rows:more(forecast?.points)}];
 const finite=paths.flatMap(p=>p.rows).filter(x=>monthnum(String(x.date).slice(0,7))!=null);
 if(!finite.length){el(host,"p","No admitted monthly rates to plot; inspect the archive records below.");return;}

 const dates=finite.map(x=>dateNum(x.date)), min=Math.min(...dates), max=Math.max(min+1,...dates),cap=Math.max(1,...finite.map(x=>x.rate));
 const root=document.createElementNS(svgNS,"svg");root.setAttribute("viewBox","0 0 280 142");root.setAttribute("role","img");root.setAttribute("aria-label","Observed, modeled and scenario rates in "+nodename(phase)+" per calendar day");host.append(root);
 const x=d=>43+(dateNum(d)-min)*225/(max-min), y=q=>113-q*87/cap;
 let endpointMessage=null;
 function mark(tag,attrs,text){const a=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,String(v));if(text!=null)a.textContent=text;root.append(a);return a;}
 for(const f of [0,.5,1]){
  mark("line",{x1:43,y1:y(cap*f),x2:268,y2:y(cap*f),stroke:"#d7e2e5"});
  mark("text",{x:40,y:y(cap*f)+3,"text-anchor":"end",fill:"#3c5866","font-size":8},strfmt(cap*f,0));
 }
 mark("text",{x:43,y:13,fill:"#183c4a","font-size":9},nodename(phase)+"/calendar day");
 for(const v of [min,max]){
  const ym=new Date(Math.floor(v)*dayMS).toISOString().slice(0,7);
  mark("text",{x:v===min?43:268,y:127,"text-anchor":v===min?"start":"end",fill:"#3c5866","font-size":8},ym);
 }
 for(const p of paths){
  let prev=null;for(const q of p.rows){if(dateNum(q.date)==null)continue;
   if(prev&&(!p.dots||monthnum(String(q.date).slice(0,7))-monthnum(String(prev.date).slice(0,7))===1)){const attrs={x1:x(prev.date),y1:y(prev.rate),x2:x(q.date),y2:y(q.rate),stroke:p.ink,"stroke-width":1.5}; if(p.dash)attrs["stroke-dasharray"]=p.dash;mark("line",attrs);}
   if(p.dots){const a=mark("circle",{cx:x(q.date),cy:y(q.rate),r:1.8,fill:p.ink});const ti=document.createElementNS(svgNS,"title");ti.textContent=q.date+" - "+strfmt(q.rate)+" "+nodename(phase)+"/d";a.append(ti);}
   if(q.isExclusiveStopBoundary&&forecast?.hasForecastInterval===true){
    const kind=forecast.stopReason==="economic_rate_cutoff"?"Economic rate cutoff":forecast.stopReason==="both"?"Rate cutoff and user stop":"User stop";
    const boundary=forecast.exclusiveStopBoundaryUtc+
     [forecast.boundaryLabelResolution?.precisionNote,forecast.startRatePrecisionNote].filter(Boolean).map(s=>" ("+s+")").join("");
    const msg=kind+" - exclusive integration end: "+boundary+"; last included UTC date: "+forecast.lastIncludedUtcDate+
      (forecast.includesPartialFinalUtcDay?" (partial UTC day)":"")+
      "; instantaneous model rate "+strfmt(q.rate)+" "+nodename(phase)+"/day; no volume counted at or after this boundary.";
    const a=mark("circle",{cx:x(q.date),cy:y(q.rate),r:5,fill:"#fff",stroke:p.ink,"stroke-width":2,tabindex:0,role:"img","aria-label":msg,"data-dca-endpoint":""});
    const ti=document.createElementNS(svgNS,"title");ti.textContent=msg;a.append(ti);
    endpointMessage={a,msg};
   }
   prev=q;
  }
 }
 const k=el(host,"div",null,{className:"dca-legend"});
 for(const p of paths.filter(x=>x.rows.length)){const s=el(k,"span",p.label);s.style.color=p.ink;}
 if(forecast?.hasForecastInterval===true){
  const guidance="Open circle = exclusive end instant, not a production day. Focus or hover for the last included UTC date.";
  const hint=el(host,"small",guidance);hint.dataset.dcaEndpointReadout="";
  if(endpointMessage){
   const {a,msg}=endpointMessage;
   let hover=false,focused=false;const sync=()=>{hint.textContent=hover||focused?msg:guidance;};
   a.addEventListener("pointerenter",()=>{hover=true;sync()});
   a.addEventListener("pointerleave",()=>{hover=false;sync()});
   a.addEventListener("focus",()=>{focused=true;sync()});
   a.addEventListener("blur",()=>{focused=false;sync()});
  }
 }
 else if(forecast?.hasForecastInterval===false)el(host,"small","No forecast interval or endpoint is plotted.");
}
function attach(host){
 let seq=0, active=null;
 const clear=()=>{host.historyPlot?.destroy();host.historyPlot=null;seq++;active=null;host.replaceChildren();host.hidden=true;};
 function select({api,summary=null,ambiguous=false,initialPhase=null}={}){
  clear();if(!api10.test(api??""))return;
  const t=seq;active=api;host.hidden=false;
  const title=el(host,"h3","Decline analysis · "+api);
  const status=el(host,"p","Loading packaged archive rows…",{className:"dca-status"});status.setAttribute("role","status");
  if(ambiguous){status.textContent="Exact API has multiple WellSTAR points. Review its source identity before attempting a forecast.";return;}
  const provider=window.LeaEddyDcaHistory;
  if(!provider?.load){status.textContent="Pinned archive input unavailable. No fit or forecast.";return;}
  Promise.resolve().then(()=>provider.load(api)).then(result=>{
   if(t!==seq||api!==active)return;
   if(!result||result.api!==api){status.textContent="Archive did not return the selected API. No fit or forecast.";return;}
   viewer(result,status,host,initialPhase,summary);
  }).catch(err=>{if(t===seq&&active===api){status.textContent="Packaged archive unavailable; no fit or forecast. "+String(err?.message??err);}});
 }
 function grid(){clear();host.hidden=false;el(host,"h3","Grid production history");el(host,"p","Historical map totals are legacy reported-bin sums; consistent reporting and a fixed member cohort are not established. Only the separately screened area panel supports an exploratory historical fit. Select an exact well to review qualified archive inputs.");}
 return Object.freeze({select,clear,grid});
}
function viewer(d,status,host,initialPhase,summary){
 const engine=window.NMDCAMath;
 const store=CAAnalysisStore,wellKey="decline:"+d.api;
 const saved=store.read(wellKey);
 if(!initialPhase&&["oil","gas"].includes(saved.phase))initialPhase=saved.phase;
 const fmt=el(host,"div",null,{className:"dca-form"});
 const field=(p,label,tag,props)=>el(el(p,"label",label),tag,null,props);
 const opt=(p,value,title)=>el(p,"option",title,{value});
 const phase=field(fmt,"Phase","select");opt(phase,"oil","Oil");opt(phase,"gas","Gas");
 const model=field(fmt,"Decline model","select");opt(model,"arps",formatModel("arps"));const mod=opt(model,"modified_arps",formatModel("modified_arps"));
 const autoBtn=el(fmt,"button","Auto-fit this well · Arps",{id:"wellAutoFit",className:"dca-wide",type:"button"});
 autoBtn.title="Use the latest continuous 12 training months with a separate 3-month check. No automated forecast.";
 const resultBox=el(fmt,"div",null,{id:"wellAutoResult",className:"dca-wide",hidden:true});
 resultBox.setAttribute("role","status");
 const history=el(fmt,"div",null,{className:"dca-plot dca-wide"});
 phase.value=initialPhase==="gas"||(!initialPhase&&!d.admitted?.oil&&d.admitted?.gas)?"gas":"oil";
 const subtotal=el(fmt,"div",null,{id:"wellCumulative",className:"dca-wide"});
 let volumeEvidence=null;
 const filed=window.LeaEddyDcaTreatment?.[d.api]?.record;
 const filedEvidence=filed?.api===d.api&&filed?.source?.url&&filed?.treatmentStatus==="documented_hydraulic_fracture"?
  {documented:true,sourceRef:filed.source.url+"#page="+(filed.source.page??1),stageCount:filed.stageCount}:null;
 const frac=filedEvidence??d.fracEvidence, documented=frac?.documented===true&&typeof frac.sourceRef==="string"&&frac.sourceRef.trim()!=="";
 mod.disabled=!documented;
 const fracLine=el(fmt,"small",documented?"Documented treatment"+(filed?.stageCount?": "+filed.stageCount+" stages.":"."):"CHECK · Treatment unknown. Modified Arps withheld without reviewed treatment evidence; no assumption from horizontal status.",{className:"dca-wide"});
 if(documented){
  el(fracLine,"a","WellSTAR filing / evidence",{href:frac.sourceRef,target:"_blank",rel:"noopener"});
  if(filed?.dateCaution||filed?.notes)el(fracLine,"span"," "+(filed.dateCaution??filed.notes));
 }
 el(fmt,"p","Auto-fit uses conventional Arps and the most recent continuous 12 + 3 months. Manual evaluation uses the fields below. Monthly observations cannot diagnose a physical flow regime.",{className:"dca-wide"});
 const start=field(fmt,"Fit start (month)","input",{type:"month"}), end=field(fmt,"Fit end (month)","input",{type:"month"});
 const support=el(fmt,"details",null,{className:"dca-wide"});
 el(support,"summary","Optional independently sourced boundary-dominated fit constraint");
 el(support,"p","Only enter an independently interpreted lower-bound date and evidence locator. No physical transition is inferred here.");
 const fitNotBefore=field(support,"Do not fit before (UTC date)","input",{type:"date"});
 const fitEvidence=field(support,"Source or evidence locator","input",{type:"text",placeholder:"e.g. pressure diagnostic report and page"});
 const holdout=field(fmt,"Holdout months","input",{type:"number",min:"3",step:"1",value:"3"});
 const terminal=field(fmt,"Terminal decline (%/yr nominal)","input",{type:"number",min:"0",step:"any",placeholder:"Modified only"});terminal.disabled=true;
 const fitBtn=el(fmt,"button","Evaluate historical fit",{type:"button",className:"dca-wide"});
 const out=el(host,"div",null,{className:"dca-result","hidden":true});
 const forecastForm=el(host,"div",null,{className:"dca-form","hidden":true});
 const cutoff=field(forecastForm,"Rate cutoff","input",{type:"number",min:"0",step:"any",value:"0"});
 const stop=field(forecastForm,"User stop date (inclusive UTC calendar day)","input",{type:"date"});
 el(forecastForm,"small","A user horizon is required. A zero rate cutoff means no rate cutoff; forecasts never stop only because the model changes branch.",{className:"dca-wide"});
 el(forecastForm,"small","Scenario assumes 100% uptime and continuing calendar-time decline, with no restarts or changes. The increment begins after the observed holdout. A finite scenario EUR estimate also requires reconciled history from first report.",{className:"dca-wide"});
 const forecastBtn=el(forecastForm,"button","Run forecast scenario",{type:"button",className:"dca-wide"});
 const projection=el(host,"div",null,{className:"dca-result","hidden":true});
 const chart=el(host,"div",null,{className:"scenario-plot"});
 function drawHistory(){
  const old=host.historyPlot,preferred=old?.unit;
  old?.destroy();host.historyPlot=null;history.replaceChildren();
  const rows=NMHistoryChart.wellRows(records,fit,phase.value);
  const byMonth=new Map(records.map(r=>[r.month,r]));
  volumeEvidence=NMVolume.evidence({api:d.api,phase:phase.value,summary,rows,cutoff:d.cutoff,
    pools:rows.filter(r=>r.volume>0).map(r=>byMonth.get(r.month)?.pool)});
  NMVolume.renderWell(subtotal,volumeEvidence);
  const extra=window.NMUnassigned?.rows.filter(r=>r.api===d.api)||[];
  for(const r of extra)el(subtotal,"p","Separate unassigned WellSTAR amount · "+r.month+" · "+r[phase.value]+" "+nodename(phase.value)+" · "+r.days+" reported days · "+r.receipt+". Outside the curve and fit.");
  if(!rows.some(r=>r.volume>0)){
    el(history,"p","No positive, unambiguous monthly "+phase.value+" volumes to plot through "+d.cutoff+". Inspect the archive records below or switch phase.");
    return;
  }
  host.historyPlot=NMHistoryChart.mount(history,{title:d.api+" · "+(phase.value==="gas"?"Gas":"Oil"),phase:phase.value,rows,preferred,
    context:(fit?"Fit "+fit.fitStart+" – "+fit.fitEnd+" · Holdout through "+fit.holdoutEnd+". ":"")+
      "Archive observations by API. Lines break at missing months and stream changes. "+(fit?.status==="descriptive_only"?"Descriptive fit only. ":"")+"Monthly data cannot identify a flow regime."});
 }
 const refs=el(host,"details"),refTitle=el(refs,"summary","Inspect archive records");
 const nav=el(refs,"div",null,{className:"dca-nav"}),prev=el(nav,"button","Back",{type:"button"}),pageNote=el(nav,"span"),next=el(nav,"button","Next",{type:"button"});
 const rowsBox=el(refs,"ul",null,{className:"dca-rows"});
 const exportBtn=el(refs,"button","Export selected phase evidence (JSON)",{type:"button"});
 const methodology=el(host,"details");
 el(methodology,"summary","Scope and limits");
 el(methodology,"p","Only admitted, fully reported producing-calendar-month observations are eligible. Archive gaps and rejected inputs are not zero production. Historical point rates are month volumes divided by producing/calendar days; the model is fit to full-month integrated volumes. Forecast points show instantaneous model rates, and scenario volumes are integrated. A fit is a scenario based on the stated history, not reserves or proven future performance.");
 for(const note of (Array.isArray(d.notes)?d.notes:d.notes?[d.notes]:[]))el(methodology,"p",typeof note==="string"?note:JSON.stringify(note));
 let records=[],fit=null,projectionValue=null,page=0,spans=[],automatic=null;
 function hideAutomatic(){
  automatic=null;resultBox.hidden=true;resultBox.replaceChildren();
  delete resultBox.dataset.state;delete resultBox.dataset.api;delete resultBox.dataset.phase;
 }
 function showAutomatic(message,trial=null){
  const state=trial?.ok?trial.status:"withheld",unit=nodename(phase.value)+"/day";
  const candidate=[...spans].reverse().find(x=>x.length>=15);
  const applicable=records.filter(r=>r.month>="2020-01"&&r.month<=d.cutoff);
  const partial=applicable.filter(r=>!r.usable&&r.reason?.startsWith("Partial")).length;
  const missing=applicable.filter(r=>!r.raw?.length).length;
  const rejected=applicable.filter(r=>!r.usable).length;
  const n=Math.max(0,...spans.map(x=>x.length));
  automatic={api:d.api,phase:phase.value,status:state,method:"F7 conventional Arps. Latest 12 full months plus 3 held out. No search for better scores.",longestRun:n,
   coverage:{from:applicable[0]?.month,through:d.cutoff,bins:applicable.length,rejected,partial,missing},
   range:candidate?{start:start.value,end:end.value,holdoutStart:candidate.at(-3).month,holdoutEnd:candidate.at(-1).month}:null,
   reason:message,code:trial?.code||null};
  resultBox.hidden=false;resultBox.dataset.api=d.api;resultBox.dataset.phase=phase.value;resultBox.dataset.state=state;
  el(resultBox,"strong",d.api+" · "+phase.value+" · Arps · "+unit);
  if(candidate){
   el(resultBox,"p","Training "+start.value+" – "+end.value+" · Holdout "+candidate.at(-3).month+" – "+candidate.at(-1).month+".");
   if(candidate.at(-1).month<d.cutoff)el(resultBox,"p","Historical only. Later bins through "+d.cutoff+" did not provide a newer continuous window.");
  }
  if(trial?.ok){
   const t=trial.training,v=trial.validation;
   el(resultBox,"p",(state==="accepted"?"Passed historical screens":"Descriptive only")+" · Training R² "+strfmt(t.r2)+" · Holdout RMSE "+strfmt(v.rmse)+" "+unit+" · MAPE "+strfmt(100*v.mape,1)+"%.");
   if(state!=="accepted")el(resultBox,"p",message);
  }else el(resultBox,"p","CHECK · Fit withheld. "+message);
  el(resultBox,"small","Latest continuous 12 + 3 months · Longest run "+n+" months. "+(applicable.length?
   applicable[0].month+" – "+applicable.at(-1).month+" · "+rejected+" gaps or excluded bins ("+partial+" partial, "+missing+" missing, "+(rejected-partial-missing)+" other). ":"No modern archive bins. ")+
   "Break at a rejected month, a pool or operator change, or a rate change above 2×. No gap filling.");
  const details=el(resultBox,"details");el(details,"summary","Method and gaps");
  el(details,"p","Positive monthly volumes in "+nodename(phase.value)+" divided by all calendar days. Fit integrated volumes with equal weight on monthly log-rate errors. Only the latest uninterrupted window is tested. The last three months are held out. No forecast is run.");
  const gaps=el(details,"div",null,{className:"auto-gaps"});
  for(const r of applicable)if(!r.usable)el(gaps,"div",r.month+" · "+(r.reason||"Not eligible"));
  if(!rejected)gaps.textContent="No rejected bins in this span.";
 }
 const fields={model,start,end,holdout,terminal,fitNotBefore,fitEvidence,cutoff,stop};
 function remember(){
  const values=Object.fromEntries(Object.entries(fields).map(([k,x])=>[k,x.value]));
  store.save(wellKey,{phase:phase.value,[phase.value]:{...values,page,support:support.open,refs:refs.open,methodology:methodology.open}});
 }
 const showPage=()=>{
  const n=16,count=Math.ceil(records.length/n);prev.disabled=page<=0;next.disabled=page+1>=count;
  pageNote.textContent=count?"Page "+(page+1)+" / "+count:"No records";
  rowsBox.replaceChildren();
  for(const r of records.slice(page*n,(page+1)*n)){
   const l=el(rowsBox,"li");el(l,"strong",r.month+" · "+(r.usable?"Admitted":"Not used"));
   el(l,"span",(r.volume==null?"No qualified volume":strfmt(r.volume)+" "+(r.volumeUnit||nodename(phase.value)))+(r.producingDays==null?"":" · "+r.producingDays+" producing days"));
   for(const v of [r.pool,r.sourceRef,r.reason])if(v)el(l,"small",v);
   const raw=Object.entries(r).filter(([k,v])=>k.startsWith("raw")&&v!=null);
   if(raw.length){const details=el(l,"details");el(details,"summary","Raw evidence");el(details,"pre",JSON.stringify(Object.fromEntries(raw),null,2));}
  }
 };
 prev.onclick=()=>{page=Math.max(0,page-1);showPage();remember()};next.onclick=()=>{page++;showPage();remember()};
 function clearProjection(){projectionValue=null;projection.hidden=true;projection.replaceChildren();chart.replaceChildren();}
 function clearFit(){hideAutomatic();fit=null;out.hidden=true;out.replaceChildren();forecastForm.hidden=true;clearProjection();drawHistory();}
 function syncPhase(){
  const product=phase.value;
  records=(Array.isArray(d[product])?d[product]:[]).slice().sort((a,b)=>String(a.month).localeCompare(String(b.month)));
  const n=records.filter(x=>x.usable).length;
  status.textContent=records.length?n+" admitted "+product+" months / "+records.length+" archive bins. Other bins are not assumed zero.":"No archive record for the selected phase. No fit or forecast.";
  if(!engine?.fit)status.textContent+=" Verified DCA engine not loaded.";
  const valid=records.filter(x=>x.usable&&monthnum(x.month)!=null);
  spans=[];let run=[];
  for(const r of valid){
   const prior=run.at(-1),rate=r.volume/r.producingDays,pRate=prior?prior.volume/prior.producingDays:null;
   if(prior&&(monthnum(r.month)!==monthnum(prior.month)+1||
      (r.identity??r.streamKey??r.pool)!==(prior.identity??prior.streamKey??prior.pool)||
      rate>2*pRate||pRate>2*rate)){spans.push(run);run=[];}
   run.push(r);
  }
  if(run.length)spans.push(run);
  const candidate=[...spans].reverse().find(x=>x.length>=15);
  start.value=candidate?.[candidate.length-15]?.month??"";end.value=candidate?.[candidate.length-4]?.month??"";
  autoBtn.textContent="Auto-fit this well · "+(product==="oil"?"Oil":"Gas")+" Arps";
  fitBtn.disabled=!candidate||!engine?.fit; if(!candidate&&records.length)status.textContent+=" No contiguous 12-month training plus 3-month holdout window.";
  cutoff.value="0";stop.value="";cutoff.parentElement.firstChild.textContent="Rate cutoff ("+nodename(product)+"/calendar day)";
  const prior=store.read(wellKey)[product]||{};
  for(const [k,x] of Object.entries(fields))if(typeof prior[k]==="string"&&k!=="model")x.value=prior[k];
  if(prior.model==="arps"||prior.model==="modified_arps"&&documented)model.value=prior.model;
  terminal.disabled=model.value==="arps";
  for(const [k,x] of Object.entries({support,refs,methodology}))if(typeof prior[k]==="boolean")x.open=prior[k];
  page=Number.isInteger(prior.page)&&prior.page>=0&&prior.page*16<records.length?prior.page:0;
  refTitle.textContent="Inspect "+records.length+" source bins and provenance";exportBtn.disabled=!records.length;showPage();clearFit();
 }
 phase.onchange=()=>{syncPhase();remember();};
 model.onchange=()=>{terminal.disabled=model.value==="arps";terminal.value="";clearFit()};
 for(const e of [start,end,holdout,terminal,fitNotBefore,fitEvidence])e.oninput=clearFit;
 for(const e of [cutoff,stop])e.oninput=clearProjection;
 exportBtn.onclick=()=>{
  const a=document.createElement("a"),u=URL.createObjectURL(new Blob([JSON.stringify({api:d.api,phase:phase.value,records,fit,automatic,reportedCumulative:volumeEvidence,scenario:projectionValue},null,2)+"\n"],{type:"application/json"}));a.href=u;a.download="california-dca-"+d.api+"-"+phase.value+".json";host.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);
 };
 function displayGroup(div,title,items){el(div,"h4",title);const table=el(div,"dl");for(const [k,v] of items){el(table,"dt",k);el(table,"dd",v??"-");}}
 autoBtn.onclick=()=>{
  if(!autoBtn.isConnected)return;
  const candidate=[...spans].reverse().find(x=>x.length>=15);
  if(!candidate||!engine?.fit){
   clearFit();
   showAutomatic(!engine?.fit?"Decline engine unavailable.":!records.length?"No archive rows for this exact API.":"Insufficient continuity. Require 12 consecutive training months and 3 more for a holdout on the same stream.");
   return;
  }
  model.value="arps";terminal.disabled=true;terminal.value="";holdout.value="3";
  start.value=candidate.at(-15).month;end.value=candidate.at(-4).month;
  stop.value="";cutoff.value="0";
  remember();evaluate(true);
 };
 fitBtn.onclick=()=>evaluate(false);
 function evaluate(auto){
  clearFit();out.hidden=false;
  const terminalDecline=terminal.disabled||terminal.value===""?null:Number(terminal.value)/100;
  try{
   const result=engine.fit({phase:phase.value,model:model.value,fracEvidence:documented?frac:undefined,terminalDecline,records:records.filter(x=>x.usable),fitStart:start.value,fitEnd:end.value,holdoutMonths:Number(holdout.value),fitNotBefore:fitNotBefore.value||fitEvidence.value?{date:fitNotBefore.value,sourceRef:fitEvidence.value}:undefined});
   if(auto)showAutomatic(result?.reason||"The selected window could not be evaluated.",result);
   if(result?.ok!==true){if(auto){out.hidden=true;return;}el(out,"p","Fit withheld: "+(result?.reason||result?.status||"support not established"));return;}
   fit={...result,api:d.api};
   const p=fit.params||empty, v=fit.validation||empty;
   const decline=p.di??p.Di??p.DiAnnual??p.diAnnual??p.nominalDecline??p.nominalAnnualDecline;
   displayGroup(out,"Historical fit and validation",[
    ["Model",formatModel(model.value)],["Training",fit.fitStart+" through "+fit.fitEnd],["Last included history date (UTC)",fit.historyLastIncludedUtcDate],["History end (exclusive UTC)",fit.historyEnd+"T00:00:00.000Z"],
    ["Initial fitted instantaneous rate",strfmt(p.qi??p.q0)+" "+nodename(phase.value)+"/calendar day"],["Initial nominal decline",number(decline)?strfmt(100*decline)+"%/yr":"-"],["b",strfmt(p.b)],
    ["Holdout RMSE",strfmt(v.rmse)+" "+nodename(phase.value)+"/calendar day"],
    ["Holdout R²",strfmt(v.r2)],
    ["Holdout MAPE",number(v.mape)?strfmt(100*v.mape)+"%":"-"],
    ["Holdout RMSE / persistence",strfmt(v.rmseRatioToPersistence)],
    ...(number(v.mae)?[["Holdout MAE",strfmt(v.mae)+" "+nodename(phase.value)+"/calendar day"]]:[]),
    ["Modeled terminal switch",fit.terminalTransitionDate??"Not applicable to ordinary Arps / no distinct switch"],
    ...(fit.transitionSensitivity?[["Conditional switch sensitivity",fit.transitionSensitivity.earliestDate+" to "+fit.transitionSensitivity.latestDate+" (not a confidence interval)"]]:[]),
    ["Physical transient to boundary-dominated timing","Not determined from monthly production."],
    ["Validation scope",fit.status==="descriptive_only"?"Descriptive only; forecast withheld.":"Historical holdout; not proof of future accuracy."]]);
   // Reaching the verified published horizon is different from qualifying a historical fit.
   // The frozen WellSTAR snapshot has broad coverage through August 2026 only.
   const verifiedEnd=d.cutoff??d.qualifiedThroughMonth??d.completeThrough??"2026-08";
   const stopCoverage=new Date(Date.UTC(Number(verifiedEnd.slice(0,4)),Number(verifiedEnd.slice(5,7)),1)).toISOString().slice(0,10);
   const historical=fit.historyEnd!==stopCoverage;
   if(historical)el(out,"p","Forecast withheld. The fit and holdout do not reach the last supported archive month ("+verifiedEnd+"). A historical fit is not a current forecast.");
   forecastForm.hidden=fit.status!=="accepted"||historical;drawHistory();
   if(forecastForm.hidden)el(out,"p","Scenario EUR withheld. A current accepted fit through "+verifiedEnd+" is required.");
   else if(!volumeEvidence.eligible)el(out,"p","Scenario EUR withheld. "+volumeEvidence.reason+" An independent forecast increment is still available.");
  }catch(err){
    if(auto){clearFit();showAutomatic(String(err?.message??err));return;}
    el(out,"p","Fit withheld: "+String(err?.message??err));
  }
 };
 forecastBtn.onclick=()=>{
  if(forecastForm.hidden)return;
  clearProjection();projection.hidden=false;if(!fit)return;
  if(!stop.value||cutoff.value===""){el(projection,"p","Supply a user stop date and a phase rate cutoff (zero means none).");return;}
  try{
   const r={...engine.forecast({fitResult:fit,economicRate:cutoff.value!==""?Number(cutoff.value):undefined,stopDate:stop.value||undefined}),api:fit.api};
   if(r?.ok!==true){el(projection,"p","Forecast withheld: "+(r?.reason||r?.status||"support not established"));return;}
   if(typeof r.exclusiveStopBoundaryUtc!=="string"||typeof r.hasForecastInterval!=="boolean"||(r.hasForecastInterval&&typeof r.lastIncludedUtcDate!=="string")){
    el(projection,"p","Forecast withheld: exact UTC integration boundaries were not returned by the engine.");return;
   }
   const estimate=NMVolume.wellProjection(volumeEvidence,fit,r);
   projectionValue={...r,uptime:1,estimate};
   const totalCard=el(projection,"div",null,{id:"wellEurResult",className:"nm-estimate"});
   el(totalCard,"strong","Forecast increment · "+strfmt(r.cumulativeVolume)+" "+r.unit);
   el(totalCard,"p",d.api+" · "+phase.value+" · "+r.forecastStartDate+" to "+r.exclusiveStopBoundaryUtc+" exclusive · 100% uptime.");
   if(estimate.eligible){
    el(totalCard,"p","WellSTAR cumulative "+estimate.from+" – "+estimate.asOf+" · "+strfmt(estimate.reported)+" "+r.unit);
    el(totalCard,"strong","Scenario EUR estimate · "+strfmt(estimate.scenarioEUR)+" "+r.unit);
    el(totalCard,"p","Reported cumulative plus the separate increment through the selected stop. Conditional estimate only. No reserves classification.");
   }else el(totalCard,"p","EUR withheld. "+estimate.reason);
   displayGroup(projection,"Forecast scenario - not reserves",[
    ["Modeled terminal-decline transition (not forecast stop)",r.terminalTransitionDate?(r.terminalTransitionDate+(r.terminalTransitionDate.slice(0,10)<fit.historyEnd?" (already in terminal at forecast start)":!r.terminalTransitionInForecast?" (not reached in the scenario)":" (occurs within scenario)")):"Not applicable to ordinary Arps / no distinct switch"],
    ["Rate cutoff (user)",Number(cutoff.value)>0?cutoff.value+" "+nodename(phase.value)+"/calendar day":"None (zero)"],
    ["User stop date (inclusive UTC)",stop.value||"Not specified"],
    ["User date converted to exclusive UTC",r.userStopExclusive],
    ["Scenario stop reason",r.stopReason??r.status],
    ["Integration start (UTC)",r.startBoundaryInclusiveUtc],
    ["Last included UTC calendar date",r.hasForecastInterval?r.lastIncludedUtcDate+(r.includesPartialFinalUtcDay?" (partial UTC day)":""):"None - zero projected interval"],
    ["Integration end (exclusive UTC)",r.exclusiveStopBoundaryUtc],
    ...(r.boundaryLabelResolution?.precisionNote?[["Boundary label precision",r.boundaryLabelResolution.precisionNote]]:[]),
    ...(r.startRatePrecisionNote?[["Start rate precision",r.startRatePrecisionNote]]:[]),
    ["Scenario volume after observed history",(r.cumulativeVolume>0&&r.cumulativeVolume<0.0005?r.cumulativeVolume.toExponential(6):strfmt(r.cumulativeVolume))+" "+nodename(phase.value)]]);
   if(r.hasForecastInterval)el(projection,"p","The last included date can be partial. The integration end is an exclusive instant; it contributes no production at or after that time.");
   else el(projection,"p","The rate cutoff was already met at the forecast start. No calendar day, time span or volume was projected.");
   svgplot(chart,records,fit,r,phase.value);
   const caption=el(chart,"strong","Separate scenario · Instantaneous "+nodename(phase.value)+"/day and historical daily averages");
   chart.prepend(caption);
  }catch(err){el(projection,"p","Forecast withheld: "+String(err?.message??err));}
 };
 for(const field of Object.values(fields)){
  field.addEventListener("input",remember);
  field.addEventListener("change",remember);
 }
 for(const d of [support,refs,methodology])d.addEventListener("toggle",remember);
 syncPhase();
}
window.LeaEddyDcaUX=Object.freeze({attach});
})();

/* Exploratory history only. Never calls a well forecast or consumes a grid fit. */
(function(global){
"use strict";
const math=typeof module==="object"?require("./dca-math.js"):global.NMDCAMath;
const cutoff="2026-08";
const reason={
 interval:"Annual reporting pool is outside this Recovery interval",
 otherPool:"Different WellSTAR reporting pool",
 missing:"No annual archive row", multiple:"Multiple annual rows", malformed:"Malformed record",
 county:"County or API conflict", identity:"Unresolved pool or operator", changed:"Pool or operator changed",
 flag:"Unqualified month flag", days:"Incomplete producing days", zero:"Stored phase zero",
 invalid:"Invalid phase volume", cutoff:"Past reporting cutoff", jump:"Adjacent rates differ by more than 2×",
 duplicate:"Duplicate well index", shape:"Unrecognized source record"
};
function calendar(end,length){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(end)||end>cutoff||![12,18,24,36,48,60,120].includes(length))
   throw Error("Choose 12, 18, 24, 36, 48, 60 or 120 months ending by August 2026.");
 const first=Number(end.slice(0,4))*12+Number(end.slice(5))-length;
 if(first<2020*12)throw Error("CHECK · This window starts before the WellSTAR extract begins in January 2020. Choose a shorter window.");
 let t=0;
 return Array.from({length},(_,i)=>{
   const k=first+i,year=Math.floor(k/12),m=k%12,month=year+"-"+String(m+1).padStart(2,"0");
   const days=new Date(Date.UTC(year,m+1,0)).getUTCDate(),a=t/365.2425;
   t+=days;return {year,m,month,days,a,z:t/365.2425};
 });
}
const mean=xs=>xs.reduce((s,v)=>s+v,0)/xs.length;
const med=xs=>xs.slice().sort((a,b)=>a-b)[1];
const rms=xs=>Math.sqrt(mean(xs.map(x=>x*x)));
// Conditional on shape, the mean log difference is the least-squares log qi.
// Profile D for each b. Keep both edges in contention during bounded refinement.
function minimize(f,lo,hi,n){
 let best=null,pos=0;
 for(let i=0;i<=n;i++){
   const x=lo+(hi-lo)*i/n,p=f(x);
   if(!best||p.cost<best.cost){best=p;pos=i;}
 }
 let l=lo+(hi-lo)*Math.max(0,pos-1)/n,r=lo+(hi-lo)*Math.min(n,pos+1)/n;
 for(let i=0;i<34;i++){
   const u=(2*l+r)/3,v=(l+2*r)/3,a=f(u),b=f(v);
   if(a.cost<best.cost)best=a;
   if(b.cost<best.cost)best=b;
   if(a.cost<b.cost)r=v;else l=u;
 }
 return best;
}
function averages(points,di,b){
 const p={model:"arps",qi:1,nominalDecline:di,b};
 return points.map(x=>math.intervalVolume(p,x.a,x.z)/x.days);
}
function solve(points){
 function profile(b){
   return minimize(logD=>{
     const di=Math.exp(logD),v=averages(points,di,b);
     const delta=v.map((y,i)=>Math.log(points[i].rate/y)),logQ=mean(delta);
     return {di,b,qi:Math.exp(logQ),cost:rms(delta.map(z=>z-logQ))};
   },Math.log(.0001),Math.log(8),20);
 }
 return minimize(profile,0,1,12);
}
function fitRates(points){
 const hold=reason=>({ok:false,reason});
 if(points.length<12||points.some(x=>!Number.isFinite(x.rate)||x.rate<=0))
   return hold("At least 12 consecutive full, positive months are required.");
 const y=points.map(x=>x.rate),fall=1-med(y.slice(-3))/med(y.slice(0,3));
 if(fall<.02)return hold("The last three months’ median rate fell less than 2% from the first three, or increased. No clear decline in this window.");
 if(!math?.intervalVolume)throw Error("Calendar integration module unavailable.");
 const {di,b,qi,cost}=solve(points),pred=averages(points,di,b).map(v=>v*qi);
 if(![di,b,qi,cost,...pred].every(Number.isFinite))return hold("No finite model within the stated limits.");
 const residuals=y.map((v,i)=>pred[i]-v),rmse=rms(residuals),mu=mean(y);
 const r2=1-rmse**2/mean(y.map(v=>(v-mu)**2));
 if(!(r2>0))return hold("The constrained curve explains no more variation than a constant mean rate.");
 // Separate retrospective check. Membership still requires full reporting in all months.
 const earlier=solve(points.slice(0,-3));
 const checkPred=averages(points.slice(-3),earlier.di,earlier.b).map(v=>v*earlier.qi);
 const persistence=mean(y.slice(-6,-3)),last=y.slice(-3);
 const check={trained:points.length-3,rmse:rms(last.map((v,i)=>checkPred[i]-v)),
   baselineRMSE:rms(last.map(v=>persistence-v)),predicted:checkPred};
 const warnings=[];
 if(r2<.5)warnings.push("Weak in-window fit (R² below 0.50).");
 if(check.rmse>check.baselineRMSE)warnings.push("The separate three-month check was worse than a flat baseline.");
 if(b<.001||b>.999)warnings.push("The exponent is at or near a search bound.");
 if(di<.000101||di>7.99)warnings.push("Initial decline is near a search bound.");
 return {ok:true,qi,di,b,r2,rmse,logRMSE:cost,fall,predicted:pred,check,warnings,
   mape:mean(residuals.map((v,i)=>Math.abs(v/y[i])))};
}
global.NMAreaModel={calendar,cutoff,fitRates,reason};
})(globalThis);


(()=>{
"use strict";
const by=id=>document.getElementById(id),M=window.NMAreaModel;
// Display only: consolidated operator name, plus the recorded name when it differs (operator-links.js).
const opName=name=>window.NMOperatorLinks?.consolidate?.(name)??name;
const opText=r=>{const rec=r.operatorRecorded??r.operator,cons=opName(rec);return rec&&rec!==cons?cons+" (recorded as "+rec+")":cons;};
const f=(x,max=2)=>Number.isFinite(x)?x.toLocaleString("en-US",{maximumFractionDigits:max}):"—";
function el(p,tag,t,cls){
 const x=document.createElement(tag);if(cls)x.className=cls;
 if(t!=null)x.textContent=t;p.append(x);return x;
}
function group(p,title){
 const g=el(p,"details");el(g,"summary",title);
 const key=title.startsWith("Inspect ")?"members":title;
 const store=CAAnalysisStore;
 if(store.read("areaPanels")[key]===true)g.open=true;
 g.addEventListener("toggle",()=>store.save("areaPanels",{[key]:g.open}));
 return g;
}
function metric(parent,heading,value){el(parent,"dt",heading);el(parent,"dd",value);}
function download(data){
 const {scope,phase,end}=data.request;
 const a=document.createElement("a");
 a.download=["area",scope.key,scope.formation,phase,end].join("-").replace(/[ :]/g,"-")+".json";
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
 a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function mount({summary,goWell,reveal}){
 const panel=by("areaPanel"),top=by("areaAuto"),mapFormation=by("formation");
 panel.innerHTML='<div class="area-title"><span id="areaKind"></span><b id="areaKey"></b></div>'+
   '<div class="area-fields"><label>Phase<select id="areaPhase"><option value="oil">Oil</option><option value="gas">Gas</option></select></label>'+
   '<label>Formation<select id="areaFormation"></select></label>'+
   '<label>Fit window<select id="areaLength"><option value="12">12 months</option><option value="18">18 months</option><option value="24">24 months</option><option value="36">36 months</option><option value="48">48 months</option><option value="60">60 months</option><option value="120">120 months</option></select></label>'+
   '<label>Through<input id="areaEnd" type="month" min="2020-12" max="2026-08" value="2026-08"></label></div>'+
   '<label class="pool-label">WellSTAR pool · historical APIs / fit-eligible<select id="areaPool"><option value="">All eligible pools</option></select></label>'+
   '<div class="area-switch"><label><input type="checkbox" id="areaEnabled"> Auto-fit Arps</label><button type="button" id="areaLatest">Latest 12 months</button></div>'+
   '<div id="areaStatus" role="status"></div><div id="areaResults"></div>';
 const phase=by("areaPhase"),len=by("areaLength"),end=by("areaEnd"),formation=by("areaFormation");
 for(const o of mapFormation.children)formation.append(o.cloneNode(true));
 const status=by("areaStatus"),box=by("areaResults"),enabled=by("areaEnabled");
 const pool=by("areaPool");let lastKey=null,historyRequest=null,historyPromise=null;
 let token=0,selection=null,view=null,index=null;
 function empty(){
   token++;
   view?.destroy();view=null;box.replaceChildren();status.replaceChildren();
   delete box.dataset.state;
 }
 function clear(){
   lastKey=null;empty();selection=null;panel.hidden=true;
   by("areaKey").textContent="";by("areaKind").textContent="";
 }
 const store=CAAnalysisStore;
 const areaSettings=store.read("area");
 if(["oil","gas"].includes(areaSettings.phase))phase.value=areaSettings.phase;
 if([...len.options].some(o=>o.value===areaSettings.length))len.value=areaSettings.length;
 if(typeof areaSettings.end==="string")end.value=areaSettings.end;
 let pendingPool="";
 function select(kind,key,settings){
   pendingPool=null;
   if(settings){
     if(["oil","gas"].includes(settings.phase))phase.value=settings.phase;
     if([...len.options].some(o=>o.value===settings.length))len.value=settings.length;
     if(typeof settings.end==="string")end.value=settings.end;
     if(typeof settings.fit==="boolean")top.checked=settings.fit;
     if(typeof settings.pool==="string")pendingPool=settings.pool;
   }
   selection={kind,key};panel.hidden=false;
   by("areaKey").textContent=key+(kind==="county"?" County":"");
   by("areaKind").textContent=({county:"County",sections:"Section",townships:"Township / range"})[kind]+" · Exploratory";
   refresh();
 }
 async function refresh(){
   if(!selection)return;
   const preferred=view?.unit;
   empty();const current=token;
   enabled.checked=top.checked;
   // County selection and the in-panel switch also change the top checkbox directly.
   store.save("map",{areaAuto:top.checked});
   formation.value=mapFormation.value;
   const scope={...selection,county:by("fCounty").value,formation:formation.value||"All"};
   if(scope.formation.startsWith("interval:")){
     scope.referenceInterval=mapFormation.selectedOptions[0]?.textContent;
     scope.assignment="Recovery catalog label matched to WellSTAR API-10, county and exact annual pool. Reporting context only.";
   }
   const request={scope,phase:phase.value,end:end.value,length:+len.value,fit:enabled.checked};
   const k=JSON.stringify([scope,request.phase]);
   if(k!==lastKey){
     pool.replaceChildren(new Option("All eligible pools",""));lastKey=k;
     if(pendingPool===null)pendingPool=store.read("areaPools")[k]||"";
   }
   if(pendingPool){
     pool.add(new Option(pendingPool+" · checking coverage",pendingPool));
     pool.value=pendingPool;
   }
   pendingPool=null;
   request.pool=pool.value;pool.disabled=true;
   status.textContent="Checking monthly coverage…";box.dataset.state="loading";
   try{
     M.calendar(request.end,request.length);
     const data=await CAAnalysisData.area(request,()=>token===current);
     if(token!==current||!data)return;
     draw(data,preferred||"month");
   }catch(e){
     if(current!==token)return;pool.disabled=false;
     empty();box.dataset.state="error";status.textContent="Area history unavailable. "+e.message;
   }
 }
 function draw(data,preferred){
   const {fit,request,monthly,members,counts,rateUnit,unit,excluded}=data;
   const {scope}=request;
   const h=data.sourceHistory;
   const fitByPool=new Map(data.poolChoices);
   const reporting=new Map(h.poolChoices);
   const options=[...new Set([...reporting.keys(),...fitByPool.keys()])].sort((a,b)=>(fitByPool.get(b)||0)-(fitByPool.get(a)||0)||a.localeCompare(b));
   const fragment=document.createDocumentFragment();
   fragment.append(new Option("All reporting pools · "+f(h.counts.reporting)+" / "+f(counts.beforePool),""));
   for(const name of options)fragment.append(new Option(name+" · "+f(reporting.get(name)||0)+" / "+f(fitByPool.get(name)||0),name));
   if(request.pool&&!options.includes(request.pool))fragment.append(new Option(request.pool+" · 0 / 0",request.pool));
   pool.replaceChildren(fragment);pool.value=request.pool;pool.disabled=!options.length&&!request.pool;
   const dates=monthly[0].month+" – "+monthly.at(-1).month;
   const n=members.length,reporters=monthly.map(x=>x.reporters);
   const pct=counts.matched?f(100*n/counts.matched,1)+"%":"—";
   const title=scope.key+" · "+(request.phase==="oil"?"Oil":"Gas");
   const label=scope.formation==="All"?"All formations":scope.referenceInterval||("WellSTAR · "+scope.formation);
   const area=scope.kind!=="county"&&scope.county?" · "+scope.county+" only":"";
   status.textContent="Fit window · "+dates+" · "+label+area+(request.pool?" · "+request.pool:"");
   const band=el(box,"div",null,"area-count");
   el(band,"b",f(n)+" of "+f(counts.matched)+" wells · "+pct);
   const observed=[...h.legacyRows,...h.rows].filter(x=>x.volume>0||x.partialVolume>0);
   const first=observed[0]?.month,last=observed.at(-1)?.month;
   const shown=h.rows.filter(r=>first&&r.month>=first&&r.month<=last);
   const old=h.legacyRows.filter(r=>first&&r.month>=first&&r.month<=last);
   const activeHistory=h.rows.filter(r=>r.month>=monthly[0].month&&r.month<=monthly.at(-1).month);
   const fullCounts=activeHistory.map(r=>r.reporters);
   const empty=activeHistory.filter(r=>!r.reporters).map(r=>r.month);
   el(band,"span","Fixed group for the fit · "+f(n)+" wells. In the window, "+f(Math.min(...fullCounts))+"–"+f(Math.max(...fullCounts))+" APIs reported full months before continuity screening.");
   if(!n&&empty.length)el(band,"span","No full-month reporters in "+empty.slice(0,4).join(", ")+(empty.length>4?" and "+(empty.length-4)+" more months.":".")+" Partial amounts can still appear.");
   if(scope.referenceInterval)el(band,"span","Annual pool matched by exact API and county. Summary groups may differ. No producing completion or branch inferred.");
   if(first)el(band,"span","Available history · "+first+" – "+last+" · "+f(h.counts.reporting)+" distinct reporting APIs over time.");
   if(n>0||first){
     const host=el(box,"div");
     view=NMHistoryChart.mount(host,{title,phase:request.phase,area:true,preferred,historyRows:shown,legacyRows:old,
       rows:monthly.map((r,i)=>({month:r.month,days:r.days,volume:r.volume,members:n,
         fittedVolume:fit.ok?fit.predicted[i]*r.days:null})),
       context:label+area+" · "+f(n)+" fixed wells · "+dates+". Historical subset only. "+(fit.ok?"Arps over all "+monthly.length+" months. R² "+f(fit.r2,3)+".":fit.reason)});
   }
   NMVolume.renderArea(box,data,data.scenarioBasis,window.NMDCAMath);
   if(scope.formation==="All"&&!request.pool){
     const all=group(box,"All formations · reporting scope");
     el(all,"p","All includes every admitted WellSTAR reporting pool. Each API is counted once. Mixed or ambiguous reporting records cannot establish the continuity required for the fit.");
     el(all,"p","WellSTAR · "+f(counts.matched)+" indexed APIs in scope. "+f(h.counts.reporting)+" have a screened positive "+request.phase+" bin in the source history, including eligible older bins. The fixed group uses the narrower full-window screen.");
     if(h.unassigned?.length){
       el(all,"p","Additional unassigned amounts · "+f(h.unassigned.reduce((a,r)=>a+r[request.phase],0))+" "+unit+" across "+h.unassigned.length+" API-months. WellSTAR recorded a unique row without a pool. Kept separately from named series, cumulative curves and fits.");
       for(const r of h.unassigned)el(all,"p",r.api+" · "+r.month+" · "+f(r[request.phase])+" "+unit+" · "+r.days+" reported days · "+opText(r)+" · "+r.receipt);
     }
   }
   if(fit.ok){
     el(box,"h4","Arps · Historical fit");
     const stats=el(box,"dl",null,"area-stats");
     metric(stats,"Initial rate qᵢ",f(fit.qi)+" "+rateUnit);
     metric(stats,"Nominal Dᵢ",f(fit.di*100,2)+"%/yr");
     metric(stats,"Exponent b",f(fit.b,4));
     metric(stats,"Rate R²",f(fit.r2,3));
     metric(stats,"Rate RMSE",f(fit.rmse)+" "+rateUnit);
     metric(stats,"MAPE",f(100*fit.mape,1)+"%");
     for(const warning of fit.warnings)el(box,"p",warning,"area-warn");
     const check=group(box,"Three-month check");
     el(check,"p","A separate curve uses the first "+fit.check.trained+" months. Over the final three, its RMSE was "+f(fit.check.rmse)+" "+rateUnit+" versus "+f(fit.check.baselineRMSE)+" "+rateUnit+" for the preceding three-month average. Membership uses all months, so this is a retrospective comparison.");
   }else if(!fit.disabled)el(box,"p","CHECK · Fit unavailable. "+fit.reason,"area-warn");
   else el(box,"p","Turn on Auto-fit Arps to fit this fixed group.");
   if(first){
     const monthlyHistory=group(box,"Monthly source coverage · all available years");
     el(monthlyHistory,"p",h.scopeNote);
     el(monthlyHistory,"p","The two counts below are full-month and partial-day APIs. The WellSTAR extract begins in 2020. A dash indicates no admitted amount.");
     const wrap=el(monthlyHistory,"div");wrap.style.cssText="max-height:285px;overflow:auto";
     monthlyHistory.addEventListener("toggle",()=>{
       if(!monthlyHistory.open||wrap.firstChild)return;
       const table=el(wrap,"table"),head=el(table,"tr");
       for(const t of ["Month","APIs","Full "+unit,"Partial "+unit,"Bin "+unit])el(head,"th",t);
       for(const x of [...old,...shown].reverse()){
         const row=el(table,"tr");
         for(const v of [x.month,x.legacy?f(x.reporters):f(x.reporters)+" / "+f(x.partialReporters),x.legacy?"—":f(x.volume),x.legacy?"—":f(x.partialVolume),x.legacy?f(x.volume):"—"])el(row,"td",v);
       }
     });
   }else el(box,"p","No admissible positive source bins for these filters. No missing value was set to zero.");
   const pools=new Set(members.map(x=>x.pool)),ops=new Set(members.map(x=>opName(x.operator)));
   const formations=new Map();
   for(const r of members){
     const label=r.formations.length===1?r.formations[0]:"Multiple / unknown";
     formations.set(label,(formations.get(label)||0)+1);
   }
   if(n)el(box,"p","WellSTAR summary tags · "+[...formations.entries()].sort((a,b)=>b[1]-a[1]).map(([label,total])=>label+" "+f(total)).join(" · "));
   if(n)el(box,"p","Selected wells span "+f(pools.size)+" pool label"+(pools.size===1?"":"s")+" and "+f(ops.size)+" operator"+(ops.size===1?"":"s")+". Continuous reporting favors steady producers. Different vintages can contribute. Results apply only to this group.");
   if(counts.mixed)el(box,"p",f(counts.mixed)+" mixed-formation histories excluded.");
   el(box,"p","Exploratory history. Any selected scenario is conditional. No reserves or physical flow diagnosis.","area-limit");
   const coverage=group(box,"Coverage and exclusions");
   const stats=el(coverage,"dl",null,"area-stats");
   for(const [key,value] of [["Indexed in area",counts.indexed],["Outside county",counts.outsideCounty],["Other formations",counts.otherFormation],["Mixed tags excluded",counts.mixed],["After filters",counts.matched],["Any qualified month",counts.any],["Stable full history",counts.complete],["In group",n]])metric(stats,key,f(value));
   if(Object.keys(excluded).length){
     el(coverage,"p","One exclusion per well, taking the first invalid month before identity and rate checks.");
     const lost=el(coverage,"dl",null,"area-stats");
     for(const [k,v] of Object.entries(excluded))metric(lost,data.reason[k],f(v));
   }
   const table=el(coverage,"table"),head=el(table,"tr");
   for(const t of ["Month","Reporters",unit+"/mo",unit+"/day"])el(head,"th",t);
   for(const r of monthly){
     const row=el(table,"tr");
     for(const v of [r.month,f(r.reporters),f(r.volume),f(r.rate)])el(row,"td",v);
   }
   el(coverage,"p","Reporter counts precede the fixed group and exact pool screen. Volumes and rates use only the fixed group, with "+f(n)+" wells in every month. A dash means no qualified total.");
   if(n){
     const roster=group(box,"Inspect "+f(n)+" member"+(n===1?"":"s"));
     const labels=el(roster,"select");labels.setAttribute("aria-label","Member API");
     for(const r of members)labels.add(new Option(r.api+" · "+r.section,r.api));
     const meta=el(roster,"p");
     function identify(){
       const r=members[labels.selectedIndex];
       meta.textContent=r.pool+" · "+opText(r)+" · "+Object.values(r.receipts).join(", ");
     }
     const savedMember=store.read("areaMembers")[lastKey];
     if(members.some(r=>r.api===savedMember))labels.value=savedMember;
     labels.onchange=()=>{store.save("areaMembers",{[lastKey]:labels.value});identify();};identify();
     const open=el(roster,"button","Open exact well");open.type="button";open.onclick=()=>goWell(labels.value,request.phase);
   }
   window.NMReferenceVolume?.attach(box,scope);
   const about=group(box,"Method and limits");
   el(about,"p","WellSTAR monthly and annual files from January 2020. August 2026 is the screening cutoff. Section and township membership requires a non-directional well with the matching reported survey key. A named pool requires an exact annual reporting-point match. Changing the pool narrows chart observations independently of grid shading. Only visible wells are eligible for member review.");
   el(about,"p","Each API needs a single, unchanged reporting point and annual operator during the window. Each selected phase needs a positive verified volume and every calendar day reported in every month. Missing, partial, ambiguous and zero entries exclude that well. A rate change greater than 2× between months also excludes it. No interpolation.");
   el(about,"p","At least two wells. Sum their monthly volumes and divide once by calendar days. Fit q(t) = qᵢ(1 + bDᵢt)^(−1/b), with the exponential limit at b = 0. Minimize equal-month log errors using integrated monthly averages over the chosen fit window. qᵢ is instantaneous at the window start. Dᵢ ranges from 0.0001 to 8 per 365.2425-day year and b from 0 to 1. Require a 2% drop between first and last three-month medians and positive rate R².");
   el(about,"p","Short histories can leave the exponent poorly determined. R², RMSE and MAPE describe in-window daily averages. Changing a window or phase reselects the cohort. Chart navigation only changes the view.");
   const save=el(box,"button","Export group and evidence · JSON","area-export");
   save.type="button";save.onclick=()=>download(data);
   box.dataset.state=fit.ok?"fit":fit.disabled?"history":"withheld";
 }
 top.addEventListener("change",()=>{refresh();if(selection)reveal();});
 enabled.onchange=()=>{top.checked=enabled.checked;refresh();};
 pool.onchange=phase.onchange=len.onchange=refresh;
 let priorEnd;
 end.oninput=()=>{priorEnd=end.value;refresh();};
 end.onchange=()=>{if(priorEnd!==end.value)refresh();priorEnd=null;};
 formation.onchange=()=>{mapFormation.value=formation.value;mapFormation.dispatchEvent(new Event("change"));refresh();};
 by("areaLatest").onclick=()=>{len.value="12";end.value=M.cutoff;refresh();};
 const remember=()=>{
   store.save("area",{phase:phase.value,length:len.value,end:end.value});
   if(lastKey)store.save("areaPools",{[lastKey]:pool.value});
 };
 for(const field of [phase,len,end,pool])field.addEventListener("change",remember);
 end.addEventListener("input",remember);
 by("areaLatest").addEventListener("click",remember);
 return {clear,select,refresh,isGrid:()=>!!selection&&selection.kind!=="county",isCounty:()=>selection?.kind==="county"};
}
window.NMAreaUI={mount};
})();


(function(root){
"use strict";
const WINDOW=36,NMIN=30,R2MIN=0.5,DEMIN=0.05,DEMAX=0.80,HORIZONS=[10,20,30];
const DMIN=-Math.log(1-0.05);
const BITS=[[1,"No archive rows for this API in the packaged county archive."],[2,"No positive production reported through the anchor month."],
 [4,"No positive production in the 36-month screening window."],[8,"Too few positive-production months: fewer than three in the window."],
 [16,"Too few positive-production months: fewer than 30 of the 36 months in the screening window."],[32,"Anchor month has no positive production (shut in, or not yet reported)."],
 [64,"No declining segment: the fitted trend is flat or rising."],[128,"Fit quality below the screen: R² under 0.50."],
 [256,"Decline steeper than the 80%/yr screen limit."],[512,"Decline shallower than the 5%/yr screen limit."]];
const BF_FAIL={1:"fewer than 12 positive months in the screened segment",2:"hyperbolic fit did not converge (initial decline at the search bound)",3:"fitted b above 1.5",4:"R² gain over exponential below 0.02"};
const CAVEAT="CHECK · WellSTAR starts in January 2020. Earlier production is outside these totals. P50 and P90 identify screening cases only. Estimated EUR (estimated ultimate recovery) is a horizon-limited screening proxy: reported cumulative production plus the selected 10-, 20- or 30-year DCA forecast for the same supported streams. It is not a full-life or economic-limit EUR, and not verified reserves. Unsupported wells are not estimated: their recovery is unknown, not zero, and they are excluded from totals. The estimated EUR is the as-fit (P50) case; the exponential case is the proven minimum (P90).";
const missingVol="CHECK · No verified California formation top/base pairs, thickness percentiles or reservoir assumptions are available in the public extract. No volumetric estimate.";
 const CASES=[["min","Minimum · Proven P90 (DCA, exponential)"],["asfit","As-fit (b-factor where eligible)"],["vol","Volumetric (assumed parameters)"],["p50","Volumetric P50 (SPE)"],["p10","Volumetric P10 (SPE)"]];
const NOGROUP="Mixed or unassigned pool";
const INT=/^\s*\+?\d+\s*$/;
const integer=v=>typeof v==="string"&&INT.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
const mk=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5))-1:null;
const ym=k=>String(Math.floor(k/12)).padStart(4,"0")+"-"+String(k%12+1).padStart(2,"0");
const days=k=>new Date(Date.UTC(Math.floor(k/12),k%12+1,0)).getUTCDate();
const unit=p=>p==="gas"?"Mcf":"bbl";

/* ---------------- exponential (unchanged Recovery method) ---------------- */
function seriesFromHistory(d) {
  return new Map(d.sourceRows.map(r=>[Math.floor(r[0]/100)*12+r[0]%100-1,{oil:r[1],gas:r[2]}]));
}
function fitPhase(series,phase,anchorKey){
 let cum=0,anyPositive=false;
 for(const [k,v] of series){const x=v[phase];if(k<=anchorKey&&x!==null){cum+=x;if(x>0)anyPositive=true;}}
 const pts=[];
 for(let k=anchorKey-WINDOW+1;k<=anchorKey;k++){const v=series.get(k);const x=v?v[phase]:null;if(x!==null&&x>0)pts.push([k,x]);}
 const n=pts.length;
 const res={phase,unit:unit(phase),cum,n,mask:0,q:null,b:null,r2:null,rmse:null,windowStart:ym(anchorKey-WINDOW+1),windowEnd:ym(anchorKey),
  firstPositive:n?ym(pts[0][0]):null,lastPositive:n?ym(pts[n-1][0]):null,anchor:ym(anchorKey),forecastStart:ym(anchorKey+1)+"-01",pts};
 if(!series.size){res.mask=1|2|4|8|16|32;return finish(res);}
 let mask=0;
 if(!anyPositive)mask|=2;if(n===0)mask|=4;if(n<3)mask|=8;if(n<NMIN)mask|=16;
 const av=series.get(anchorKey);if(!(av&&av[phase]!==null&&av[phase]>0))mask|=32;
 if(n>=3){
  const xs=pts.map(([k])=>(k+0.5-(anchorKey+1))/12),ys=pts.map(([k,v])=>Math.log(v/days(k)));
  let mx=0,my=0;for(let i=0;i<n;i++){mx+=xs[i];my+=ys[i];}mx/=n;my/=n;
  let sxx=0,sxy=0;for(let i=0;i<n;i++){sxx+=(xs[i]-mx)**2;sxy+=(xs[i]-mx)*(ys[i]-my);}
  const b=sxy/sxx,a=my-b*mx;
  let ssr=0,sst=0;for(let i=0;i<n;i++){ssr+=(ys[i]-a-b*xs[i])**2;sst+=(ys[i]-my)**2;}
  const r2=sst>0?1-ssr/sst:null;
  Object.assign(res,{q:Math.exp(a),b,r2,rmse:Math.sqrt(ssr/n)});
  const de=-Math.expm1(b);
  if(!(b<0))mask|=64;if(r2===null||r2<R2MIN)mask|=128;if(b<0&&de>DEMAX)mask|=256;if(b<0&&de<DEMIN)mask|=512;
 }
 res.mask=mask;return finish(res);
}
function remaining(q,b,h){const d=-b;return q*365.25/d*(-Math.expm1(-d*h));}
function finish(res){
 res.supported=res.mask===0;
 res.reasons=BITS.filter(([bit])=>res.mask&bit).map(([,t])=>t);
 if(res.b!==null){res.annualEffectiveDecline=-Math.expm1(res.b);res.monthlyNominalDecline=-res.b/12;res.monthlyEffectiveDecline=-Math.expm1(res.b/12);}
 res.horizons={};
 for(const h of HORIZONS){
  if(res.supported){const rem=remaining(res.q,res.b,h);res.horizons[h]={remaining:rem,eur:res.cum+rem};}
  else res.horizons[h]={remaining:null,eur:null};
 }
 return res;
}
/* ---------------- b-factor (same algorithm as CC-Build-QA/autofit_ext_build.py) ---------------- */
function hypEval(ts,ys,b,di){
 const n=ts.length,g=new Array(n);let s=0;
 for(let i=0;i<n;i++){g[i]=Math.log1p(b*di*ts[i])/b;s+=ys[i]+g[i];}
 const lq=s/n;let ssr=0;for(let i=0;i<n;i++){const r=ys[i]-(lq-g[i]);ssr+=r*r;}
 return [ssr,lq];
}
function scan(ts,ys,grid,lo0,hi0,best){
 const gr=(Math.sqrt(5)-1)/2;
 for(const b of grid){
  let a=lo0,c=hi0,x1=c-gr*(c-a),x2=a+gr*(c-a),f1=hypEval(ts,ys,b,Math.exp(x1))[0],f2=hypEval(ts,ys,b,Math.exp(x2))[0];
  for(let it=0;it<60;it++){
   if(f1<f2){c=x2;x2=x1;f2=f1;x1=c-gr*(c-a);f1=hypEval(ts,ys,b,Math.exp(x1))[0];}
   else{a=x1;x1=x2;f1=f2;x2=a+gr*(c-a);f2=hypEval(ts,ys,b,Math.exp(x2))[0];}
  }
  const u=(a+c)/2,di=Math.exp(u),[ssr,lq]=hypEval(ts,ys,b,di);
  if(!best||ssr<best[0]*(1-1e-12)-1e-15)best=[ssr,b,di,lq,u];
 }
 return best;
}
const r2round=x=>Math.round(x*100)/100;
function hypFit(ts,ys){
 const lo0=Math.log(1e-3),hi0=Math.log(100);
 let best=scan(ts,ys,Array.from({length:60},(_,i)=>r2round(0.05*(i+1))),lo0,hi0,null);
 const fine=[];for(let j=-4;j<=4;j++){const v=best[1]+0.01*j;if(v>0.005&&v<3.0001)fine.push(r2round(v));}
 best=scan(ts,ys,fine,lo0,hi0,best);
 const [ssr,b,di,lq,u]=best;let my=0;for(const y of ys)my+=y;my/=ys.length;let sst=0;for(const y of ys)sst+=(y-my)**2;
 return {b,di,qi:Math.exp(lq),r2:sst>0?1-ssr/sst:null,atBound:(u-lo0)<1e-4||(hi0-u)<1e-4};
}
function hypCum(qi,b,di,t){
 const ts=di>DMIN?(di/DMIN-1)/(b*di):0;
 const G=x=>Math.abs(b-1)<1e-12?qi/di*Math.log1p(di*x):qi/(di*(1-b))*(1-Math.pow(1+b*di*x,1-1/b));
 if(t<=ts)return G(t);
 const qs=qi/Math.pow(1+b*di*ts,1/b);return G(ts)+qs/DMIN*(-Math.expm1(-DMIN*(t-ts)));
}
function hypRate(qi,b,di,t){
 const ts=di>DMIN?(di/DMIN-1)/(b*di):0;
 if(t<=ts)return qi/Math.pow(1+b*di*t,1/b);
 return qi/Math.pow(1+b*di*ts,1/b)*Math.exp(-DMIN*(t-ts));
}
const hypRemaining=(qi,b,di,ta,h)=>365.25*(hypCum(qi,b,di,ta+h)-hypCum(qi,b,di,ta));
/* exp fit result f (from fitPhase, supported) -> [eligible, code, b, qi, di, r2exp, r2hyp, ta] — same layout as the ext file */
function bfactorTest(f,anchorKey){
 const pts=f.pts,n=pts.length,k0=pts[0][0];
 const ts=pts.map(([k])=>(k+0.5-k0)/12),ys=pts.map(([k,v])=>Math.log(v/days(k))),ta=(anchorKey+1-k0)/12;
 if(n<12)return [0,1,null,null,null,f.r2,null,ta];
 const h=hypFit(ts,ys);let code=0;
 if(h.atBound||!(h.di>0))code=2;else if(!(h.b>0&&h.b<=1.5))code=3;else if(h.r2===null||h.r2-f.r2<0.02)code=4;
 return [code===0?1:0,code,h.b,h.qi,h.di,f.r2,h.r2,ta];
}
function fitWell(d){
 const anchorKey=mk(d?.cutoff);if(anchorKey===null)throw Error("Anchor month unavailable.");
 const s=d.sourceRows?seriesFromHistory(d):new Map();
 const out={api:d.api,anchor:ym(anchorKey),anchorKey,series:s,oil:fitPhase(s,"oil",anchorKey),gas:fitPhase(s,"gas",anchorKey)};
 for(const ph of ["oil","gas"]){const f=out[ph];f.bf=f.supported?bfactorTest(f,anchorKey):null;
  if(f.bf&&f.bf[0]){f.asfit={};for(const h of HORIZONS){const rem=hypRemaining(f.bf[3],f.bf[2],f.bf[4],f.bf[7],h);f.asfit[h]={remaining:rem,eur:f.cum+rem};}}}
 return out;
}
/* ---------------- volumetric ---------------- */
function volumetric(v,params){
 if(!Array.isArray(v))return {ok:false,code:v};
 const [group,acres,h]=v,P=params?.formations?.[group];
 if(!P)return {ok:false,code:"params",text:"no parameter entry for "+group+" in volumetrics-params.js"};
 const val=k=>Number(P[k]?.value);
 const ntg=Number.isFinite(val("netToGross"))?val("netToGross"):1;
 const base=acres*h*ntg*val("porosity")*(1-val("waterSaturation"));
 const oil=7758*base/val("formationVolumeFactorOil")*val("recoveryFactorOil");
 const gas=43560*base/val("formationVolumeFactorGas")*val("recoveryFactorGas")/1000;
 return {ok:Number.isFinite(oil)&&Number.isFinite(gas),group,acres,h,ntg,oil,gas};
}
/* P50/P10 (SPE): every archive well of the pull (same wells as the DCA rows). Per-well record from volumetric-pct-wells.js:
   [group index (-1 none), drainage acres, wells of the group in the section] (same drainage rule as the volumetric case).
   h = sum over the group's mapped reference formations of the formation-wide percentile thickness (P50 median, P10 90th pct).
   A formation without thickness data -> the well is excluded and that formation named (never estimated, never zero-filled). */
const pctTable=tp=>tp===undefined?root.NM_VOL_THICKNESS_PCT:tp;
const pctWells=pw=>pw===undefined?root.NM_VOL_PCT_WELLS:pw;
const groupOf=(api,pw)=>{pw=pctWells(pw);const r=pw?.wells?.[api];if(!r)return null;return r[0]<0?NOGROUP:pw.groups[r[0]];};
function volumetricPct(api,params,which,tp,pw,hExisting){
 tp=pctTable(tp);pw=pctWells(pw);
 if(!tp?.formations||!tp?.groups)return {ok:false,code:"nopct",text:"thickness percentile file not loaded"};
 if(!pw?.wells)return {ok:false,code:"nopw",text:"per-well formation/drainage file not loaded"};
 const r=pw.wells[api];if(!r)return {ok:false,code:"noarchive",text:"not in the packaged archive"};
 if(r[0]<0)return {ok:false,code:"nothick",group:NOGROUP,missing:[NOGROUP],text:"no thickness data: "+NOGROUP.toLowerCase()};
 const group=pw.groups[r[0]],G=tp.groups[group];
 if(!G)return {ok:false,code:"nothick",group,missing:[group+" (WellSTAR group with no mapped reference formation)"],text:"no thickness data: WellSTAR group "+group+" has no mapped reference formation"};
 const missing=[],used=[];let h=0;
 for(const k of G.refs){const f=tp.formations[k];const t=f&&f.n>0?f[which]:null;
  if(!Number.isFinite(t)){missing.push(f?.name||k);continue;}h+=t;used.push([k,t]);}
 if(!used.length||missing.length)return {ok:false,code:"nothick",group,missing,text:"no thickness data for "+missing.join(", ")};
 if(!Number.isFinite(r[1]))return {ok:false,code:"noarea",group,text:"no section geometry for the summary location (drainage area unknown)"};
 const out=volumetric([group,r[1],h],params);return Object.assign(out,{which,parts:used,hExisting:Number.isFinite(hExisting)?hExisting:null,nSec:r[2]});
}
const pctGroupLabel=(group,tp)=>{tp=pctTable(tp);const G=tp?.groups?.[group];return G?group+" ("+G.refs.map(k=>tp.formations[k]?.name||k).join(" + ")+")":group;};
/* ---------------- roll-up ---------------- */
/* base rows: [cumO,cumG,maskO,maskG,qO,bO,qG,bG]; ext rec: {bo,bg,wo,wg,op,sec,l,a,v} */
function rollup(apis,wells){ // kept for operator-rank.js compatibility (exponential only)
 const out={};
 for(const [ph,ci,mi,qi,bi] of [["oil",0,2,4,5],["gas",1,3,6,7]]){
  const r={phase:ph,unit:unit(ph),wells:apis.length,inArchive:0,supported:0,cumSupported:0,remaining:{},eur:{}};
  for(const h of HORIZONS){r.remaining[h]=0;r.eur[h]=0;}
  for(const api of apis){const w=wells[api];if(!w)continue;r.inArchive++;if(w[mi]!==0)continue;
   r.supported++;r.cumSupported+=w[ci];for(const h of HORIZONS){const rem=remaining(w[qi],w[bi],h);r.remaining[h]+=rem;r.eur[h]+=w[ci]+rem;}}
  out[ph]=r;
 }
 return out;
}
function wellCases(api,base,ext,params,tp,pw){
 const w=base[api],e=ext?.[api];if(!w)return null;
 const out={api};
 const vol=e?volumetric(e.v,params):{ok:false,code:"noext"};
 const hx=Array.isArray(e?.v)?e.v[2]:null;
 const p50=volumetricPct(api,params,"p50",tp,pw,hx),p10=volumetricPct(api,params,"p10",tp,pw,hx);
 for(const [ph,ci,mi,qi,bi,bk] of [["oil",0,2,4,5,"bo"],["gas",1,3,6,7,"bg"]]){
  const r={cum:w[ci],mask:w[mi],supported:w[mi]===0,min:{},asfit:{},bf:e?.[bk]||null,method:null,vol:vol.ok?vol[ph]:null,p50:p50.ok?p50[ph]:null,p10:p10.ok?p10[ph]:null};
  if(r.supported){
   const elig=r.bf&&r.bf[0]===1;r.method=elig?"b":"exp";
   for(const h of HORIZONS){r.min[h]=w[ci]+remaining(w[qi],w[bi],h);r.asfit[h]=elig?w[ci]+hypRemaining(r.bf[3],r.bf[2],r.bf[4],r.bf[7],h):r.min[h];}
  }
  out[ph]=r;
 }
 out.volInfo=vol;out.p50Info=p50;out.p10Info=p10;return out;
}
function rollupFull(apis,base,ext,params,tp,pw){
 const out={wells:apis.length,dataWells:0,volOk:0,volFail:{},pct:{p50Ok:0,p10Ok:0,formations:{},groups:{},noThick:{},other:{},available:!!pctTable(tp)?.formations&&!!pctWells(pw)?.wells}};
 for(const ph of ["oil","gas"])out[ph]={phase:ph,unit:unit(ph),wells:apis.length,inArchive:0,supported:0,nB:0,nE:0,cumSupported:0,min:{},asfit:{},vol:0,volN:0,p50:0,p50N:0,p10:0,p10N:0,failBits:{}};
 for(const ph of ["oil","gas"])for(const h of HORIZONS){out[ph].min[h]=0;out[ph].asfit[h]=0;}
 for(const api of apis){
  const c=wellCases(api,base,ext,params,tp,pw);if(!c)continue;out.dataWells++;
  if(c.volInfo.ok)out.volOk++;else{const k=String(c.volInfo.code);out.volFail[k]=(out.volFail[k]||0)+1;}
  const P=out.pct;
  if(c.p50Info.ok)P.p50Ok++;if(c.p10Info.ok)P.p10Ok++;
  if(c.p50Info.ok){const g=c.p50Info.group,n=pctGroupLabel(g,tp);P.formations[n]=(P.formations[n]||0)+1;
   const G=P.groups[g]||(P.groups[g]={wells:0,h50:c.p50Info.h,h10:c.p10Info.ok?c.p10Info.h:null,oil50:0,oil10:0,gas50:0,gas10:0});
   G.wells++;G.oil50+=c.p50Info.oil;G.gas50+=c.p50Info.gas;if(c.p10Info.ok){G.oil10+=c.p10Info.oil;G.gas10+=c.p10Info.gas;}}
  else{const i=c.p50Info,code=String(i.code);
   if(code==="nothick")for(const n of i.missing)P.noThick[n]=(P.noThick[n]||0)+1;
   else P.other[code]=(P.other[code]||0)+1;}
  for(const ph of ["oil","gas"]){
   const r=out[ph],x=c[ph];r.inArchive++;
   if(x.vol!=null){r.vol+=x.vol;r.volN++;}
   if(x.p50!=null){r.p50+=x.p50;r.p50N++;}
   if(x.p10!=null){r.p10+=x.p10;r.p10N++;}
   if(!x.supported){for(const [bit] of BITS)if(x.mask&bit)r.failBits[bit]=(r.failBits[bit]||0)+1;continue;}
   r.supported++;r.cumSupported+=x.cum;if(x.method==="b")r.nB++;else r.nE++;
   for(const h of HORIZONS){r.min[h]+=x.min[h];r.asfit[h]+=x.asfit[h];}
  }
 }
 return out;
}
/* Monthly plot series for a group: observed = summed 36-month window of supported wells; curves monthly to horizon. */
function groupPlot(apis,base,ext,phase,horizon,anchorKey){
 const ci=phase==="oil"?0:1,mi=ci+2,qi=phase==="oil"?4:6,bi=qi+1,bk=phase==="oil"?"bo":"bg",wk=phase==="oil"?"wo":"wg";
 const nF=horizon*12,K0=anchorKey-WINDOW+1,len=WINDOW+nF;
 const obs=new Array(WINDOW).fill(null),exp=new Array(len).fill(0),asf=new Array(len).fill(0);let n=0,nb=0;
 for(const api of apis){
  const w=base[api];if(!w||w[mi]!==0)continue;const e=ext?.[api];n++;
  const win=e?.[wk];if(win)win.forEach((v,i)=>{if(v>=0)obs[i]=(obs[i]||0)+v;});
  const bf=e?.[bk],elig=bf&&bf[0]===1;if(elig)nb++;
  for(let i=0;i<len;i++){const k=K0+i,xm=(k+0.5-(anchorKey+1))/12,d=days(k);
   const qe=w[qi]*Math.exp(w[bi]*xm)*d;exp[i]+=qe;
   asf[i]+=elig?hypRate(bf[3],bf[2],bf[4],xm+bf[7])*d:qe;}
 }
 return {n,nb,K0,anchorIndex:WINDOW-1,months:Array.from({length:len},(_,i)=>ym(K0+i)),obs,exp,asf};
}

/* ---------------- floating, draggable pane helper (Part 11) ---------------- */
const floating=new WeakMap();
function makeFloating(el,handle,{dock=true,view="map2d",key=el.id}={}){
 // drag from the header only; interactive controls inside never start a drag; stays inside the viewport; position kept on refresh.
 const prior=floating.get(el);
 if(prior?.handle===handle)return prior;
 prior?.detach();el.dataset.floatReady="1";
 let st=null,store=CAAnalysisStates?.[view];
 const save=position=>{if(key)store?.save("floating",{[key]:position});};
 handle.style.cursor="move";handle.style.touchAction="none";handle.style.userSelect="none";
 handle.addEventListener("pointerdown",e=>{
  if(e.button!==0||e.target.closest("button,input,select,textarea,a,label,[data-no-drag]"))return;
  st={id:e.pointerId,x0:e.clientX,y0:e.clientY,armed:false};handle.setPointerCapture?.(e.pointerId);
 });
 // a plain click (e.g. on a <summary>) never floats the pane; floating starts once the pointer has moved 4 px
 function float(r){
  if(getComputedStyle(el).position!=="fixed"){
   el.dataset.docked="0";el.style.width=r.width+"px";el.style.position="fixed";el.style.zIndex="1180";el.style.margin="0";
   el.style.left=r.left+"px";el.style.top=r.top+"px";el.style.maxHeight="80vh";el.style.overflow="auto";el.classList.add("nm-floating");
  }
  if(dock&&!handle.querySelector(".nm-dock-btn")){const b=document.createElement("button");b.type="button";b.className="nm-dock-btn";b.textContent="Dock";b.title="Return this pane to the side panel";
    b.onclick=()=>{for(const k of ["position","left","top","width","zIndex","maxHeight","overflow","margin"])el.style[k]="";el.classList.remove("nm-floating");el.dataset.docked="1";b.remove();save(null);};handle.append(b);}
 }
 const arm=()=>{
  const r=el.getBoundingClientRect();float(r);
  st.dx=st.x0-r.left;st.dy=st.y0-r.top;st.armed=true;
 };
 handle.addEventListener("pointermove",e=>{if(!st||st.id!==e.pointerId)return;
  if(!st.armed){if(Math.hypot(e.clientX-st.x0,e.clientY-st.y0)<4)return;arm(e);}
  e.preventDefault();const r=el.getBoundingClientRect();
  put(e.clientX-st.dx,e.clientY-st.dy,r);});
 // The whole pane stays on screen, also after the window is resized or the content grows.
 const put=(x,y,r)=>{el.style.left=Math.max(0,Math.min(innerWidth-Math.min(r.width,innerWidth),x))+"px";el.style.top=Math.max(0,Math.min(innerHeight-Math.min(r.height,innerHeight),y))+"px";};
 const keep=()=>{if(st||!el.style.left||getComputedStyle(el).position!=="fixed")return;const r=el.getBoundingClientRect();if(r.width)put(r.left,r.top,r);};
 const watch=new ResizeObserver(keep);watch.observe(el);addEventListener("resize",keep);
 const end=e=>{
  if(!st||st.id!==e.pointerId)return;
  if(st.armed)save({left:parseFloat(el.style.left),top:parseFloat(el.style.top),width:parseFloat(el.style.width)||el.getBoundingClientRect().width});
  st=null;
 };
 handle.addEventListener("pointerup",end);handle.addEventListener("pointercancel",end);
 function restore(owner){
  store=CAAnalysisStates?.[owner];
  const pos=key&&store?.read("floating")[key];
  if(pos&&[pos.left,pos.top,pos.width].every(Number.isFinite)){
   float(pos);el.style.left=pos.left+"px";el.style.top=pos.top+"px";keep();
  }else if(!dock){el.style.left=el.style.top="";}
 }
 const binding={handle,restore,detach(){watch.disconnect();removeEventListener("resize",keep);}};
 floating.set(el,binding);restore(view);return binding;
}

/* ---------------- UI ---------------- */
const nf=(v,max=0)=>Number.isFinite(v)?new Intl.NumberFormat("en-US",{maximumFractionDigits:max}).format(v):"—";
const sig=v=>Number.isFinite(v)?(Math.abs(v)>=100?nf(v,1):Math.abs(v)>=1?nf(v,3):Number(v.toPrecision(4)).toString()):"—";
const pct=v=>Number.isFinite(v)?nf(100*v,2)+"%":"—";
function el(p,t,text,props={}){const n=document.createElement(t);Object.assign(n,props);if(text!=null)n.textContent=text;if(p)p.append(n);return n;}
function css(){
 if(document.getElementById("af2-style"))return;
 const s=el(document.head,"style");s.id="af2-style";s.textContent=
 "#autofit-pane{position:fixed;z-index:1210;right:16px;top:70px;width:min(640px,calc(100vw - 40px));max-height:84vh;display:flex;flex-direction:column;background:#fff;border:1px solid #8fa9b6;border-radius:8px;box-shadow:0 6px 22px #16384a55;font:12.5px/1.4 system-ui,sans-serif;color:#1c2733}"+
 "#autofit-pane[hidden]{display:none}#autofit-pane .af-head{display:flex;gap:6px;align-items:center;padding:6px 9px;background:#16465a;color:#fff;border-radius:7px 7px 0 0;cursor:move;user-select:none;touch-action:none}"+
 "#autofit-pane .af-head strong{font-size:13px;flex:1}#autofit-pane .af-head button{background:transparent;color:#fff;border:1px solid #ffffff90;border-radius:4px;cursor:pointer}"+
 "#autofit-pane .af-body{overflow:auto;padding:7px 10px 10px}.af-plots{display:grid;grid-template-columns:1fr;gap:6px}.af-plot{position:relative;height:210px;border:1px solid #d7e2e7;border-radius:5px}"+
 ".af-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}.af-filter{background:#fff4d6;border:1px solid #e2c56b;border-radius:5px;padding:3px 7px;margin:4px 0}"+
 ".autofit-cases{border-collapse:collapse;width:100%;font-size:11.5px;margin:5px 0}.autofit-cases th,.autofit-cases td{border:1px solid #d5dee3;padding:2px 4px;text-align:right;vertical-align:top}.autofit-cases th:first-child,.autofit-cases td:first-child{text-align:left}"+
 ".autofit-cases th{background:#eef4f7}.autofit-cases td.sel{background:#fff7dd}.af-reasons{margin:3px 0 3px 16px;padding:0}.af-none{background:#fbeeee;border-left:3px solid #b54848;padding:4px 7px;margin:5px 0}"+
 ".af-oprank{max-height:330px;overflow:auto}.af-oprank table{border-collapse:collapse;width:100%;font-size:11px}.af-oprank td,.af-oprank th{border-bottom:1px solid #e3e8ea;padding:2px 3px;text-align:right}.af-oprank td:first-child,.af-oprank th:first-child{text-align:left}"+
 ".af-oprank tr.on{background:#fff1c2;font-weight:600}.af-oprank tr[data-op]{cursor:pointer}.af-oprank tr[data-op]:hover{background:#eef6ee}"+
 ".nm-dock-btn{margin-left:auto;font-size:11px}.nm-floating{box-shadow:0 6px 20px #16384a55;background:#fff}.af-drag-head{cursor:move;user-select:none}"+
 "#autofit-box .af-drag-head,#autofitCountyDetails>summary,#autofitOperatorDetails>summary{cursor:move}";
}
function mount({after,loadScript,wellsIn,summary,operatorOf}){
 css();
 const box=el(null,"section",null,{id:"autofit-box",hidden:true});box.setAttribute("aria-label","Auto-fit EUR (Recovery Explorer method)");
 const countyHost=el(null,"section",null,{id:"autofit-county"});countyHost.setAttribute("aria-label","County auto-fit EUR roll-up");
 after.after(box);box.after(countyHost);
 const store=CAAnalysisStates.map2d,saved=store.read("autofit");
 let horizon=HORIZONS.includes(saved.horizon)?saved.horizon:20,rankCase=CASES.some(([k])=>k===saved.rankCase)?saved.rankCase:"asfit";
 let seq=0,opFilter=typeof saved.operator==="string"?saved.operator:null,data=null,ext=null,params=null,loading=null,current=null;
 if(opFilter)document.body.dataset.autofitOperator=opFilter;
 const loadData=()=>loading??=(async()=>{
  const calc=await CAAnalysisData.get("fits");
  data=calc;ext={wells:calc.ext};params=null;
  return data;
 })().catch(e=>{loading=null;throw e;});
 const anchorKey=()=>mk(data.meta.anchor);
 const opName=api=>apiMap.get(api)?.operator||"Operator not recorded";
 const FM_CHOICES=[...Object.keys(M.pools).sort(),NOGROUP];
 let fmFilter=null,ivFilter=null;
 const fmOf=api=>{const names=new Set((apiMap.get(api)?.points||[]).map(p=>p[4]));return names.size===1?[...names][0]:NOGROUP;};
 // A plot launched from the point panel belongs to that panel's view.
 function preferences(owner="map2d"){
  if(owner==="map2d")return {owner,horizon,opFilter,fmFilter,ivFilter};
  const saved=CAAnalysisStates[owner].read("autofit");
  const selected=(Array.isArray(saved.formations)?saved.formations:[]).filter(k=>FM_CHOICES.includes(k));
  return {owner,horizon:HORIZONS.includes(saved.horizon)?saved.horizon:20,opFilter:null,fmFilter:selected.length?new Set(selected):null,ivFilter:null};
 }
 function updateGroup(owner,patch){
  CAAnalysisStates[owner].save("autofit",patch);
  if(group?.owner===owner)renderGroup();
 }
 const applyFm=(apis,{fmFilter,ivFilter}=preferences())=>{apis=CAAnalysisData.visibleIds(apis);if(!fmFilter&&!ivFilter)return apis;return apis.filter(a=>(fmFilter&&fmFilter.has(fmOf(a)))||(ivFilter&&[...ivFilter].some(iv=>root.NMIntervals?.has(iv,a))));};
 const applyFilter=(apis,prefs=preferences())=>applyFm(prefs.opFilter?apis.filter(a=>opName(a)===prefs.opFilter):apis,prefs);
 const ivLabel=v=>{const c=root.NMIntervals?.choices?.find(([k])=>k===v);return c?"Recovery · "+c[1]:v;};
 const fmLabel=({fmFilter,ivFilter}=preferences())=>{const parts=[...(fmFilter||[]),...[...(ivFilter||[])].map(ivLabel)];return parts.length?parts.join(" + "):"All formations";};
 const listeners=new Set();const changed=()=>{
  store.save("autofit",{horizon,rankCase,operator:opFilter,formations:[...(fmFilter||[]),...(ivFilter||[])]});
  for(const f of listeners)try{f();}catch{}
 };
 function horizonSelect(p,id,owner="map2d"){
  const lab=el(p,"label","Horizon ");const s=el(lab,"select",null,{id});
  for(const h of HORIZONS)s.add(new Option(h+" years",String(h)));s.value=String(preferences(owner).horizon);
  if(owner!=="map2d"){s.onchange=()=>updateGroup(owner,{horizon:Number(s.value)});return s;}
  s.onchange=()=>{horizon=Number(s.value);changed();};listeners.add(()=>{s.value=String(horizon);});return s;
 }
 function caseSelect(p,id){
  const lab=el(p,"label","Case ");const s=el(lab,"select",null,{id});
  for(const [k,t] of CASES)s.add(new Option(t,k));s.value=rankCase;
  s.onchange=()=>{rankCase=s.value;changed();};listeners.add(()=>{s.value=rankCase;});return s;
 }
 const caveat=p=>el(p,"p",CAVEAT,{className:"autofit-caveat"});
 function filterNote(p,prefs=preferences()){
  const {opFilter,fmFilter,ivFilter,owner}=prefs;
  if(opFilter){const d=el(p,"div",null,{className:"af-filter"});d.dataset.filter=opFilter;
   el(d,"span","Operator filter: "+opFilter+" ");const b=el(d,"button","Remove filter (all operators)",{type:"button"});b.onclick=()=>setFilter(null);}
  if(fmFilter||ivFilter){const d=el(p,"div",null,{className:"af-filter"});d.dataset.fmFilter=fmLabel(prefs);
   el(d,"span","Formation filter: "+fmLabel(prefs)+" — DCA rows use only these formations' wells ");
   const b=el(d,"button","Remove formation filter (all formations)",{type:"button"});b.dataset.fmClear="1";b.onclick=()=>owner==="map2d"?setFm(null):updateGroup(owner,{formations:[]});}
 }
 function formationControl(p,prefs=preferences()){
  const {fmFilter,owner}=prefs;
  const box=el(p,"details",null,{className:"af-fm"});el(box,"summary","Formation · "+fmLabel(prefs));box.dataset.fm=fmFilter?[...fmFilter].join("|"):"";
  el(box,"span","Formation: ",{className:"autofit-note"});
  for(const g of FM_CHOICES){const lab=el(box,"label");lab.style.marginRight="6px";lab.style.display="block";
   const cb=el(lab,"input",null,{type:"checkbox",value:g,checked:!!fmFilter?.has(g)});cb.dataset.fmChoice=g;lab.append(" "+g);
   cb.onchange=()=>{const s=new Set(fmFilter||[]);if(cb.checked)s.add(g);else s.delete(g);if(owner==="map2d")setFm(s.size?[...s]:null);else updateGroup(owner,{formations:[...s]});};}
  el(box,"span"," (none ticked = all formations)",{className:"autofit-note"});
  return box;
 }
 /* ---- cases table ---- */
 function casesTable(p,res,prefs=preferences()){
  const {horizon,opFilter,fmFilter}=prefs;
  const tb=el(p,"table",null,{className:"autofit-cases"});tb.dataset.values=JSON.stringify({oil:res.oil,gas:res.gas,dataWells:res.dataWells,wells:res.wells,fmFilter:fmFilter?[...fmFilter]:null,opFilter});
  tb.dataset.fmFilter=fmFilter?[...fmFilter].join("|"):"";
  const hr=el(el(tb,"thead"),"tr");for(const h of ["Stream · case","Supported / wells","Cumulative (supported)","EUR-10","EUR-20","EUR-30"])el(hr,"th",h);
  const body=el(tb,"tbody");
  for(const ph of ["oil","gas"]){
   const r=res[ph];
   const rows=[["min","Minimum · Proven P90 (DCA, exponential)",r.min,"supported "+nf(r.supported)+" of "+nf(r.wells)+" wells"],
    ["asfit","As-fit · b-factor where eligible",r.asfit,"supported "+nf(r.supported)+" of "+nf(r.wells)+" (b-factor "+nf(r.nB)+" · exponential "+nf(r.nE)+")"]];
   for(const [k,t,v,cnt] of rows){
    const tr=el(body,"tr");tr.dataset.phase=ph;tr.dataset.case=k;
    const a=el(tr,"td");el(a,"strong",(ph==="oil"?"Oil":"Gas")+" · ");a.append(t);
    el(tr,"td",cnt);
    el(tr,"td",nf(r.cumSupported)+" "+r.unit);
    for(const h of HORIZONS){const td=el(tr,"td",r.supported?nf(v[h])+" "+r.unit:"unknown");if(h===horizon)td.className="sel";}
   }
  }
  for(const ph of ["oil","gas"])for(const [k,name] of CASES.slice(2)){
   const tr=el(body,"tr");tr.dataset.phase=ph;tr.dataset.case=k;
   el(tr,"td",(ph==="oil"?"Oil":"Gas")+" · "+name);const missing=el(tr,"td",missingVol);missing.colSpan=5;
  }
  el(p,"p","Unknown = no supported wells: never zero. The estimated EUR is the as-fit (P50) case; the exponential case is the proven minimum (P90).",{className:"autofit-note"});
  return tb;
 }
 function noneBlock(p,res){
  for(const ph of ["oil","gas"]){const r=res[ph];if(r.supported)continue;
   const d=el(p,"div",null,{className:"af-none"});d.dataset.phase=ph;
   el(d,"strong","no DCA ("+ph+") — "+nf(r.wells)+" wells, 0 supported");
   const top=Object.entries(r.failBits).sort((a,b)=>b[1]-a[1]).slice(0,3);
   if(top.length){el(d,"div","Dominant screen-failure reasons:");const ul=el(d,"ul",null,{className:"af-reasons"});
    for(const [bit,n] of top)el(ul,"li",(BITS.find(x=>x[0]===Number(bit))||[0,"bit "+bit])[1]+" — "+nf(n)+" wells");}
   else el(d,"div","No well of this group has a packaged monthly archive row.");
  }
 }
 /* ---- plots ---- */
 const charts=new WeakMap();
 const dispose=node=>{if(!node.querySelectorAll)return;for(const cv of [...(node.matches("canvas")?[node]:[]),...node.querySelectorAll("canvas")])if(!cv.isConnected)root.Chart?.getChart(cv)?.destroy();};
 new MutationObserver(ms=>{for(const m of ms)for(const node of m.removedNodes)dispose(node);}).observe(document.body,{childList:true,subtree:true});

 /* Window and Cumulative: the shared controls of production-chart.js. View state only, kept while this group's plot is redrawn. */

 function plotTools(wrap,pl,phase,title,ch,normal){
  const H=root.NMHistoryChart;if(!H?.windowBar)return;
  const box=el(null,"div",null,{className:"af-plot-tools"});box.dataset.phase=phase;wrap.after(box);
  const key=title+"|"+pl.months.length;
  const owner=CAAnalysisStates[wrap.closest("#autofit-pane")?.dataset.owner||"map2d"];
  const savedWindow=owner.read("autofitWindows")[key];
  const view={start:0,len:pl.months.length,cum:savedWindow?.cum===true};
  if(Number.isInteger(savedWindow?.start)&&savedWindow.start>=0&&Number.isInteger(savedWindow.len)&&savedWindow.len>0&&savedWindow.start+savedWindow.len<=pl.months.length){
   view.start=savedWindow.start;view.len=savedWindow.len;
  }
  const remember=()=>owner.save("autofitWindows",{[key]:view});
  const unit=phase==="oil"?"bbl":"Mcf",obs=pl.months.map((month,i)=>({month,volume:pl.obs[i]>0?pl.obs[i]:null}));
  const sum=(s,l)=>root.NMVolume.cumulative(obs.slice(s,s+l));
  const note=el(null,"p",null,{className:"autofit-note"});
  function show(){
   const {start:s,len:l}=view,x=ch.options.scales.x,y=ch.options.scales.y,end=s+l-1;
   x.min=s;x.max=Math.max(end,s+.5);
   if(view.cum){
    const run=sum(s,l),pts=run.rows.map((r,i)=>r.cumulative===null?null:{x:s+i,y:r.cumulative}).filter(Boolean);
    ch.data.datasets=[{label:"Cumulative observed "+phase+" (supported wells, summed)",data:pts,showLine:true,pointRadius:2.2,borderColor:"#1f2937",backgroundColor:"#1f2937",borderWidth:1.8,
     segment:{borderColor:c=>c.p1.parsed.x-c.p0.parsed.x>1?"transparent":"#1f2937"}}];
    y.type="linear";y.min=0;y.max=undefined;y.title.text="Cumulative "+unit;
    note.textContent=run.total===null?"No observed month in this window. Forecast volumes are not summed.":"Running sum of the observed months in this window: "+nf(run.total)+" "+unit+" over "+run.included+" months. Forecast volumes are not summed; see the EUR table.";
   }else{
    const inside=normal.slice(0,-1).flatMap(d=>d.data).filter(p=>p.x>=s&&p.x<=end).map(p=>p.y);
    const lo=inside.length?Math.max(1e-3,Math.min(...inside)*.7):1,hi=inside.length?Math.max(...inside)*1.4:10;
    const anchor=normal.at(-1);ch.data.datasets=[...normal.slice(0,-1),{...anchor,data:anchor.data.map((p,i)=>({x:p.x,y:i?hi:lo}))}];
    y.type="logarithmic";y.min=lo;y.max=hi;y.title.text=unit+" per month";note.textContent="";
   }
   note.hidden=!note.textContent;
   wrap.dataset.window=JSON.stringify({from:pl.months[s],to:pl.months[end],months:l,cumulative:view.cum});ch.update("none");
  }
  const top=el(box,"div",null,{className:"hc-menu"});
  H.cumulativeSwitch(top,view.cum,on=>{view.cum=on;remember();show();});
  H.windowBar(box,{months:pl.months,fit:{start:0,len:pl.anchorIndex+1},start:view.start,len:view.len,
   info:(s,l)=>{const t=sum(s,l).total;return [t===null?"No observed volume in this window (forecast only)":"Observed: "+nf(t)+" "+unit];},
   onChange:(s,l)=>{view.start=s;view.len=l;remember();show();}});
  box.append(note);show();
 }
 function plot(host,pl,phase,title,{showAsfit=true}={}){
  const wrap=el(host,"div",null,{className:"af-plot"});wrap.dataset.phase=phase;wrap.dataset.title=title;
  const cv=el(wrap,"canvas");
  if(!pl.n){wrap.replaceChildren(el(null,"p","No supported "+phase+" stream: no DCA curve is drawn (never a flat or invented curve).",{className:"autofit-note"}));wrap.style.height="auto";return;}
  if(!root.Chart){el(wrap,"p","Chart library unavailable.");return;}
  const pts=a=>a.map((v,i)=>v>0?{x:i,y:v}:null).filter(Boolean);
  const ds=[{label:"Observed monthly "+phase+" (supported wells, summed)",data:pts(pl.obs),showLine:false,pointRadius:2.4,borderColor:"#1f2937",backgroundColor:"#1f2937"},
   {label:"Exponential fit + forecast (minimum, P90)",data:pts(pl.exp),showLine:true,pointRadius:0,borderColor:"#1565c0",borderWidth:2}];
  if(showAsfit&&pl.nb)ds.push({label:"As-fit (b-factor where eligible: "+pl.nb+" of "+pl.n+")",data:pts(pl.asf),showLine:true,pointRadius:0,borderColor:"#c2410c",borderWidth:2,borderDash:[6,3]});
  const ys=ds.flatMap(d=>d.data.map(p=>p.y)),lo=Math.max(1e-3,Math.min(...ys)*0.7),hi=Math.max(...ys)*1.4;
  ds.push({label:"Anchor "+pl.months[pl.anchorIndex]+" (forecast starts after)",data:[{x:pl.anchorIndex+0.5,y:lo},{x:pl.anchorIndex+0.5,y:hi}],showLine:true,pointRadius:0,borderColor:"#9333ea",borderWidth:1.5,borderDash:[3,3]});
  const ch=new root.Chart(cv,{type:"scatter",data:{datasets:ds},options:{animation:false,responsive:true,maintainAspectRatio:false,
   plugins:{legend:{labels:{boxWidth:10,font:{size:10}}},title:{display:true,text:title,font:{size:11}}},
   scales:{x:{type:"linear",min:0,max:pl.months.length-1,ticks:{callback:v=>pl.months[Math.round(v)]||"",maxTicksLimit:8,font:{size:9}},title:{display:true,text:"Month (horizon "+(pl.months.length-36)/12+" yr)",font:{size:10}}},
    y:{type:"logarithmic",min:lo,max:hi,title:{display:true,text:(phase==="oil"?"bbl":"Mcf")+" per month",font:{size:10}},ticks:{font:{size:9}}}}}});
  charts.set(wrap,ch);plotTools(wrap,pl,phase,title,ch,ds);wrap.dataset.ready="1";wrap.dataset.series=JSON.stringify({n:pl.n,nb:pl.nb,anchor:pl.months[pl.anchorIndex],len:pl.months.length,obsSum:pl.obs.reduce((a,b)=>a+(b||0),0)});
 }
 /* ---- floating group pane (graph first, numbers with it) ---- */
 const pane=el(document.body,"section",null,{id:"autofit-pane",hidden:true});pane.setAttribute("aria-label","Auto-fit DCA and EUR");
 const phead=el(pane,"div",null,{className:"af-head"});const ptitle=el(phead,"strong","Auto-fit DCA");
 const pclose=el(phead,"button","×",{type:"button",title:"Close"});pclose.setAttribute("aria-label","Close auto-fit pane");pclose.onclick=()=>{pane.hidden=true;group=null;};
 const pbody=el(pane,"div",null,{className:"af-body"});
 const panePosition=makeFloating(pane,phead,{dock:false});
 let group=null;
 async function openGroup(kind,id,label,apisFn,owner="map2d"){
  pane.dataset.owner=owner;panePosition.restore(owner);
  const t=++seq;group={kind,id,label,apisFn,owner};pane.hidden=false;pane.dataset.kind=kind;pane.dataset.id=id;delete pane.dataset.state;
  ptitle.textContent="Auto-fit DCA · "+label;pbody.replaceChildren(el(null,"p","Loading auto-fit results…"));
  try{await loadData();const all=await apisFn();if(t!==seq||group?.id!==id||!isOn("well"))return;group.all=all;renderGroup();}
  catch(e){if(t===seq){pbody.replaceChildren(el(null,"p","Auto-fit unavailable: "+String(e?.message??e)));pane.dataset.state="error";}}
 }
 function renderGroup(){
  if(!group?.all||pane.hidden)return;
  const prefs=preferences(group.owner),{horizon,opFilter,fmFilter}=prefs;
  const apis=applyFilter(group.all,prefs),res=rollupFull(apis,data.wells,ext.wells,params);
  pbody.replaceChildren();filterNote(pbody,prefs);
  const ctl=el(pbody,"div",null,{className:"af-controls"});horizonSelect(ctl,"afPaneHorizon",group.owner);
  el(ctl,"span","Anchor: end of "+data.meta.anchor+" · window "+data.meta.window.join(" – "),{className:"autofit-note"});
  formationControl(pbody,prefs);
  const plots=el(pbody,"div",null,{className:"af-plots"});
  for(const ph of ["oil","gas"])plot(plots,groupPlot(apis,data.wells,ext.wells,ph,horizon,anchorKey()),ph,group.label+" · "+(ph==="oil"?"Oil":"Gas")+" · summed supported wells");
  noneBlock(pbody,res);
  casesTable(pbody,res,prefs);
  el(pbody,"p",group.label+": "+nf(res.wells)+" wells in this group"+(opFilter?" for operator "+opFilter:"")+(fmFilter?" in formation "+fmLabel(prefs)+" (of "+nf(group.all.length)+" before the formation/operator filter)":"")+" · "+nf(res.dataWells)+" with a packaged archive history. "+
   (group.kind==="lease"||group.kind==="agreement"?"Only supporting APIs already credited in the California screen are included. CHECK · This is a subset, not an inventory of all operated or allocated wells. ":"")+
   (group.kind==="sections"||group.kind==="townships"?"Non-directional WellSTAR wells with the exact survey key. ":""),{className:"autofit-note"});
  caveat(pbody);pane.dataset.state="done";pane.dataset.values=JSON.stringify({wells:res.wells,oil:res.oil,gas:res.gas});
 }
 listeners.add(renderGroup);
 /* ---- per-well card (sidebar; header drags it out as a floating pane) ---- */
 function clear(){seq++;current=null;box.result=null;box.replaceChildren();box.hidden=true;delete box.dataset.state;delete box.dataset.api;delete box.dataset.cell;}
 function selectWell(api,ambiguous){
  clear();if(!/^\d{8}$/.test(api??""))return;
  current={kind:"well",api};box.hidden=false;box.dataset.api=api;box.dataset.state="ready";
  const head=el(box,"h3","Auto-fit EUR · Recovery Explorer method · "+api,{className:"af-drag-head"});makeFloating(box,head);
  el(box,"p","Exponential decline fitted automatically to this well's monthly history (Recovery Explorer method, preselected — the minimum, Proven P90 case). Where the well meets the b-factor eligibility rule, the Arps hyperbolic as-fit result is shown beside it. Oil and gas separately; no BOE.",{className:"autofit-lead"});
  if(ambiguous)el(box,"p","Note: more than one WellSTAR point uses this API. The packaged archive is keyed by API.",{className:"autofit-note"});
  const ctl=el(box,"div",null,{className:"autofit-controls"});
  horizonSelect(ctl,"autofitHorizon");
  const meth=el(el(ctl,"label","Method "),"select",null,{id:"autofitMethod"});meth.add(new Option("Exponential (default, minimum)","exp"));meth.add(new Option("B-factor where eligible (as-fit)","b"));
  const run=el(ctl,"button","Run auto-fit",{id:"autofitRun",type:"button"});
  const out=el(box,"div",null,{id:"autofitResult"});out.setAttribute("role","status");
  caveat(box);
  const t=seq;
  run.onclick=()=>{
   out.replaceChildren(el(null,"p","Loading this well's packaged monthly history…"));box.dataset.state="running";
   Promise.all([Promise.resolve().then(()=>root.LeaEddyDcaHistory.load(api)),loadData().catch(()=>null)]).then(([d])=>{
    if(t!==seq)return;if(!d||d.api!==api)throw Error("Archive did not return the selected API.");
    box.result=fitWell(d);render();
   }).catch(e=>{if(t!==seq)return;box.dataset.state="error";out.replaceChildren(el(null,"p","Auto-fit unavailable: "+String(e?.message??e)));});
  };
  const render=()=>{
   const r=box.result;if(!r||current?.api!==api)return;out.replaceChildren();box.dataset.state="done";
   if(opFilter&&opName(api)!==opFilter)el(out,"div","This well's operator ("+opName(api)+") is outside the active operator filter ("+opFilter+"); it is excluded from filtered roll-ups.",{className:"af-filter"});
   if(fmFilter&&!fmFilter.has(fmOf(api)))el(out,"div","This well's formation ("+fmOf(api)+") is outside the active formation filter ("+fmLabel()+"); it is excluded from filtered roll-ups.",{className:"af-filter"});
   const sum=el(out,"p",null,{className:"autofit-summary",id:"autofitSummary"});
   const est=f=>f.supported?nf(f.asfit?f.asfit[horizon].eur:f.horizons[horizon].eur)+" "+f.unit:"unknown (not analyzable)";
   sum.textContent="EUR-"+horizon+" (P50 · as-fit) · oil: "+est(r.oil)+" · gas: "+est(r.gas)+" · anchor "+r.anchor+". The proven minimum (P90, exponential) is in the table below.";
   for(const f of [r.oil,r.gas])phaseCard(out,f,r,meth.value);
   const vc=el(out,"div",null,{className:"autofit-card no"});el(vc,"h4","Volumetric comparison (assumed parameters)");el(vc,"p",missingVol);
  };
  if(store.read("autofit").method==="b")meth.value="b";
  listeners.add(render);meth.onchange=()=>{store.save("autofit",{method:meth.value});render();};
 }
 function phaseCard(p,f,r,method){
  const c=el(p,"div",null,{className:"autofit-card "+(f.supported?"ok":"no")});
  c.dataset.phase=f.phase;c.dataset.state=f.supported?"supported":"not-analyzable";
  c.dataset.values=JSON.stringify({cum:f.cum,q:f.q,b:f.b,r2:f.r2,rmse:f.rmse,n:f.n,mask:f.mask,eur10:f.horizons[10].eur,eur20:f.horizons[20].eur,eur30:f.horizons[30].eur,
   rem10:f.horizons[10].remaining,rem20:f.horizons[20].remaining,rem30:f.horizons[30].remaining,bf:f.bf,asfit:f.asfit||null});
  el(c,"h4",(f.phase==="oil"?"Oil":"Gas")+" · "+(f.supported?"Supported — exponential fit accepted":"Not analyzable"));
  if(!f.supported){
   const ul=el(c,"ul",null,{className:"autofit-reasons"});for(const t of f.reasons)el(ul,"li",t);
   el(c,"p","Reported cumulative through "+f.anchor+": "+nf(f.cum)+" "+f.unit+". Remaining and EUR are unknown — not zero — and this well is excluded from roll-up totals. No DCA plot is drawn for an unsupported stream.");
  }
  const dl=el(c,"dl");const row=(k,v)=>{el(dl,"dt",k);el(dl,"dd",v);};
  row("Anchor month","End of "+f.anchor+" (screening cutoff); forecast starts "+f.forecastStart);
  row("Screened window",f.windowStart+" – "+f.windowEnd+" · "+f.n+" of 36 months with positive production"+(f.n?" ("+f.firstPositive+" – "+f.lastPositive+")":""));
  if(f.b!==null){
   const tag=f.supported?"":" (diagnostic only, not used)";
   row("qi — fitted rate at anchor"+tag,sig(f.q)+" "+f.unit+"/calendar day");
   row("Decline"+tag,pct(f.monthlyNominalDecline)+"/month nominal · "+pct(f.monthlyEffectiveDecline)+"/month effective · "+pct(f.annualEffectiveDecline)+"/yr effective");
   row("Fit quality"+tag,"R² "+(f.r2===null?"—":f.r2.toFixed(3))+" · RMSE "+f.rmse.toFixed(3)+" (ln rate)");
  }
  if(f.supported){
   const bf=f.bf;
   if(bf&&bf[0])row("B-factor (as-fit)","ELIGIBLE · b = "+bf[2].toFixed(2)+" · qi "+sig(bf[3])+" "+f.unit+"/day at segment start · initial decline "+nf(100*bf[4],1)+"%/yr nominal · R² "+bf[6].toFixed(3)+" vs exponential "+bf[5].toFixed(3)+" · modified-Arps exponential tail at 5%/yr minimum decline");
   else if(bf)row("B-factor (as-fit)","not eligible — "+BF_FAIL[bf[1]]+(bf[2]!=null?" (b = "+bf[2].toFixed(2)+", R² "+(bf[6]??NaN).toFixed(3)+" vs "+bf[5].toFixed(3)+")":"")+"; this well uses exponential in the as-fit case.");
  }
  const tb=el(c,"table",null,{className:"autofit-table"});
  const hr=el(el(tb,"thead"),"tr");for(const h of ["Horizon","Cumulative","Remaining at horizon","Minimum EUR · Proven P90 (DCA)","As-fit EUR","Volumetric","Volumetric P50 (SPE)","Volumetric P10 (SPE)"])el(hr,"th",h);
  const body=el(tb,"tbody");
  for(const h of HORIZONS){
   const tr=el(body,"tr");if(h===horizon)tr.className="sel";tr.dataset.h=String(h);
   el(tr,"td",h+" years"+(h===horizon?" (selected)":""));el(tr,"td",nf(f.cum)+" "+f.unit);
   el(tr,"td",f.supported?nf(f.horizons[h].remaining)+" "+f.unit:"unknown");el(tr,"td",f.supported?nf(f.horizons[h].eur)+" "+f.unit:"unknown");
   el(tr,"td",f.supported?(f.asfit?nf(f.asfit[h].eur)+" "+f.unit+" (b)":nf(f.horizons[h].eur)+" "+f.unit+" (exp)"):"unknown");
  }
  for(const tr of body.rows)for(let i=0;i<3;i++)el(tr,"td","CHECK").title=missingVol;
  if(f.supported){ // per-well DCA plot: observed, exponential, and b-factor when eligible
   const ak=r.anchorKey,K0=ak-WINDOW+1,len=WINDOW+horizon*12,obs=[],exp=[],asf=[];
   for(let i=0;i<len;i++){const k=K0+i,xm=(k+0.5-(ak+1))/12,d=days(k);
    if(i<WINDOW){const v=r.series.get(k)?.[f.phase];obs.push(v>0?v:null);}
    exp.push(f.q*Math.exp(f.b*xm)*d);asf.push(f.bf&&f.bf[0]?hypRate(f.bf[3],f.bf[2],f.bf[4],xm+f.bf[7])*d:null);}
   const pl={n:1,nb:f.bf&&f.bf[0]?1:0,K0,anchorIndex:WINDOW-1,months:Array.from({length:len},(_,i)=>ym(K0+i)),obs,exp,asf:asf.map(v=>v??0)};
   const btn=el(c,"button","Show DCA plot ("+f.phase+")",{type:"button",className:"af-plot-btn"});btn.dataset.phase=f.phase;
   const host=el(c,"div");btn.onclick=()=>{host.replaceChildren();plot(host,pl,f.phase,r.api+" · "+(f.phase==="oil"?"Oil":"Gas")+" · observed + fitted decline",{showAsfit:true});};
   if(method==="b"&&f.bf&&f.bf[0])btn.click();
  }
 }
 /* ---- section / township / lease / agreement roll-ups: graph first ---- */
 function selectCell(grid,key,owner){
  if(grid!=="sections"&&grid!=="townships")return;
  return openGroup(grid,key,(grid==="sections"?"Section ":"Township ")+key,()=>wellsIn(grid,key),owner);
 }
 const extApis=()=>[];
 function selectLease(id,owner){return openGroup("lease",id,"Lease "+id,()=>CAAnalysisData.caseIds(id),owner);}
 function selectAgreement(id,owner){return openGroup("agreement",id,"Agreement "+id,()=>CAAnalysisData.caseIds(id),owner);}
 // One well in the same pane as the group plots (click panel "Open well DCA plot"), so it is visible in every view.
 function openWellPlot(api,owner){return openGroup("well",api,"Well API "+api,async()=>[api],owner);}
 function selectCounty(which){return openGroup("county",which,which==="both"?"All reporting areas":which,async()=>{await loadData();return Object.keys(data.wells).filter(a=>which==="both"||apiMap.get(a)?.county===which);});}
 function selectOperator(name){return openGroup("operator",name,"Operator "+name,async()=>{await loadData();return Object.keys(data.wells).filter(a=>opName(a)===name);});}
 function leaseLabel(id){const L=ext?.leases?.[id];if(!L)return "Lease "+id;return (L.kind==="state"?"State lease (SLO) ":"BLM lease ")+L.nr+(L.lessee?" — "+L.lessee+(L.lesseeRecorded&&L.lesseeRecorded!==L.lessee?" (recorded as "+L.lesseeRecorded+")":""):"");}
 /* synchronous summary for the click panel (after loadData) */
 async function summaryFor(kind,id,owner){
  await loadData();
  let apis;
  if(kind==="sections"||kind==="townships")apis=await wellsIn(kind,id);
  else if(kind==="lease"||kind==="agreement")apis=CAAnalysisData.caseIds(id);else return null;
  const prefs=preferences(owner),{horizon,opFilter,fmFilter}=prefs;
  apis=applyFilter(apis,prefs);const res=rollupFull(apis,data.wells,ext.wells,params);
  return {res,horizon,filter:opFilter,fmFilter:fmFilter?fmLabel(prefs):null,label:kind==="lease"?leaseLabel(id):kind==="agreement"?"Agreement "+id:(kind==="sections"?"Section ":"Township ")+id};
 }
 /* ---- county panel: California / both toggle ---- */
 const det=el(countyHost,"details",null,{id:"autofitCountyDetails"});
 const dsum=el(det,"summary","County auto-fit EUR roll-up · California · Recovery Explorer method");makeFloating(det,dsum);
 const cctl=el(det,"div",null,{className:"autofit-controls af-controls"});
 const ctog=el(el(cctl,"label","County "),"select",null,{id:"autofitCountyToggle"});
 for(const [v,t] of [["both","All reporting areas"],...Object.keys(M.county).sort().map(k=>[k,k])])ctog.add(new Option(t,v));
 horizonSelect(cctl,"autofitCountyHorizon");
 const crun=el(cctl,"button","Compute county totals",{id:"autofitCountyRun",type:"button"});
 const cplot=el(cctl,"button","Open county DCA plot",{id:"autofitCountyPlot",type:"button"});
 const cout=el(det,"div",null,{id:"autofitCountyResult"});cout.setAttribute("role","status");
 if(Object.hasOwn(M.county,saved.county))ctog.value=saved.county;
 caveat(det);let countyOn=false;
 function renderCounty(){
  if(!countyOn||!data)return;cout.replaceChildren();filterNote(cout);formationControl(cout);
  const which=ctog.value,list=[which];
  for(const c of list){
   const apis=applyFilter(Object.keys(data.wells).filter(a=>c==="both"||apiMap.get(a)?.county===c));
   const res=rollupFull(apis,data.wells,ext.wells,params);
   const h=el(cout,"h4",c==="both"?"All reporting areas":c);h.dataset.county=c;
   const tb=casesTable(cout,res);tb.dataset.county=c;
  }
  countyHost.dataset.state="done";countyHost.dataset.county=which;
  el(cout,"p","Anchor: end of "+data.meta.anchor+"; screening window "+data.meta.window.join(" – ")+". Wells = visible APIs with WellSTAR monthly histories. Totals include supported wells only.",{className:"autofit-note"});
 }
 crun.onclick=()=>{cout.replaceChildren(el(null,"p","Loading per-well auto-fit results for every packaged well…"));loadData().then(()=>{countyOn=true;renderCounty();}).catch(e=>cout.replaceChildren(el(null,"p","Roll-up unavailable: "+String(e?.message??e))));};
 ctog.onchange=()=>{store.save("autofit",{county:ctog.value});renderCounty();if(group?.kind==="county")selectCounty(ctog.value);};
 cplot.onclick=()=>selectCounty(ctog.value);
 listeners.add(renderCounty);
 const thickness=el(countyHost,"details",null,{id:"autofitThickness"});el(thickness,"summary","Volumetric P50 / P10 (SPE) — formation thickness percentiles and method");el(thickness,"p",missingVol);
 /* ---- operator ranking + filter (Amendment 5) ---- */
 const odet=el(countyHost,"details",null,{id:"autofitOperatorDetails"});
 const osum=el(odet,"summary","Operator EUR ranking & filter — highest to lowest");makeFloating(odet,osum);
 const octl=el(odet,"div",null,{className:"af-controls"});
 caseSelect(octl,"autofitRankCase");horizonSelect(octl,"autofitRankHorizon");
 const ostream=el(el(octl,"label","Rank by "),"select",null,{id:"autofitRankStream"});ostream.add(new Option("Oil","oil"));ostream.add(new Option("Gas","gas"));
 const orun=el(octl,"button","Rank operators",{id:"autofitRankRun",type:"button"});
 const ostat=el(odet,"div");const olist=el(odet,"div",null,{className:"af-oprank",id:"autofitOperatorList"});
 let opRows=null,rankOn=false,opRowsFm=null;
 function computeOps(){
  const groups=new Map();opRowsFm=fmLabel();
  for(const api of applyFm(Object.keys(data.wells))){const n=opName(api);if(!groups.has(n))groups.set(n,[]);groups.get(n).push(api);}
  opRows=[...groups].map(([name,apis])=>({name,apis,res:rollupFull(apis,data.wells,ext.wells,params)}));
 }
 const caseVal=(res,ph)=>{const r=res[ph];return r.supported?r[rankCase][horizon]:-1;};
 function renderOps(){
  if(!rankOn||!opRows)return;
  if(opRowsFm!==fmLabel())computeOps();
  const ph=ostream.value;
  if(["vol","p50","p10"].includes(rankCase)){olist.replaceChildren();ostat.textContent=missingVol;return;}
  const rows=[...opRows].sort((a,b)=>(caseVal(b.res,ph)-caseVal(a.res,ph))||a.name.localeCompare(b.name));
  olist.replaceChildren();ostat.replaceChildren();filterNote(ostat);formationControl(ostat);
  el(ostat,"p","Ranked by "+CASES.find(c=>c[0]===rankCase)[1]+" · "+(ph==="oil"?"oil":"gas")+" · "+"EUR-"+horizon+(fmFilter?" · formation filter "+fmLabel():"")+". Click an operator to filter every auto-fit view to its wells; click again or Remove filter to clear. "+nf(rows.length)+" operator groups (incl. “Operator not recorded” when present).",{className:"autofit-note"});
  const tb=el(olist,"table");const hr=el(el(tb,"thead"),"tr");
  for(const h of ["#","Operator","Supported / wells ("+ph+")","Minimum P90","As-fit","Volumetric","Vol P50 (SPE)","Vol P10 (SPE)","DCA"])el(hr,"th",h);
  const body=el(tb,"tbody");
  rows.forEach((o,i)=>{const r=o.res[ph],tr=el(body,"tr");tr.dataset.op=o.name;tr.dataset.rank=String(i+1);if(o.name===opFilter)tr.className="on";
   tr.dataset.values=JSON.stringify({min:r.supported?r.min[horizon]:null,asfit:r.supported?r.asfit[horizon]:null,supported:r.supported,wells:r.wells,nB:r.nB});
   el(tr,"td",String(i+1));el(tr,"td",o.name);el(tr,"td",nf(r.supported)+" / "+nf(r.wells));
   el(tr,"td",r.supported?nf(r.min[horizon]):"unknown");el(tr,"td",r.supported?nf(r.asfit[horizon]):"unknown");
   for(let j=0;j<3;j++)el(tr,"td","CHECK").title=missingVol;const graph=el(el(tr,"td"),"button","Plot",{type:"button"});graph.onclick=e=>{e.stopPropagation();selectOperator(o.name);};tr.onclick=()=>setFilter(o.name===opFilter?null:o.name);});
  odet.dataset.state="done";
 }
 orun.onclick=()=>{ostat.replaceChildren(el(null,"p","Ranking every packaged well by operator…"));
  loadData().then(()=>{computeOps();rankOn=true;renderOps();}).catch(e=>ostat.replaceChildren(el(null,"p","Ranking unavailable: "+String(e?.message??e))));};
 if(saved.stream==="gas")ostream.value="gas";
 ostream.onchange=()=>{store.save("autofit",{stream:ostream.value});renderOps();};listeners.add(renderOps);
 function setFilter(name){opFilter=name||null;document.body.dataset.autofitOperator=opFilter||"";changed();}
 function setFm(list){const arr=list||[];const s=arr.filter(g=>FM_CHOICES.includes(g));const ivs=arr.filter(g=>typeof g==="string"&&g.startsWith("interval:"));fmFilter=s.length?new Set(s):null;ivFilter=ivs.length?new Set(ivs):null;const all=[...(fmFilter||[]),...(ivFilter||[])];document.body.dataset.autofitFormation=all.join("|");changed();}
 // follow the map's Formation selection (single or multi-select WellSTAR groups and/or Recovery intervals).
 const mapFm=document.getElementById("formation");
 const fromMap=()=>{const sel=root.NMFormationSelection?.get?.();if(Array.isArray(sel)){setFm(sel.length?sel:null);return;}const v=mapFm?.value;if(!v||v==="All")setFm(null);else if(FM_CHOICES.includes(v)||String(v).startsWith("interval:"))setFm([v]);};
 if(mapFm){mapFm.addEventListener("change",fromMap);mapFm.addEventListener("gridformation",fromMap);}
 if(Array.isArray(saved.formations))setFm(saved.formations);
 else if(mapFm)fromMap();
 return Object.freeze({closePane(){pclose.click();},invalidate(){pclose.click();opRows=null;rankOn=countyOn=false;olist.replaceChildren();ostat.replaceChildren();cout.replaceChildren();},selectWell,openWellPlot,selectCell,selectLease,selectAgreement,selectCounty,selectOperator,clear,loadData,summaryFor,setFilter,setFormationFilter:setFm,
  filter:()=>opFilter,formationFilter:()=>fmFilter?[...fmFilter]:null,horizon:owner=>preferences(owner).horizon,setHorizon:h=>{horizon=h;changed();},leaseLabel,
  state:()=>({pane:!pane.hidden,group:group&&{kind:group.kind,id:group.id,label:group.label},filter:opFilter,formationFilter:fmFilter?[...fmFilter]:null,horizon,rankCase}),
  _internals:{rollupFull,wellCases,groupPlot,opName,fmOf,volumetric,volumetricPct,data:()=>data,ext:()=>ext,params:()=>params,opRows:()=>opRows}});
}
root.NMAutofitEUR=Object.freeze({seriesFromHistory,fitPhase,fitWell,remaining,rollup,rollupFull,wellCases,groupPlot,hypFit,hypCum,hypRemaining,hypRate,bfactorTest,volumetric,volumetricPct,groupOf,makeFloating,mount,
 constants:Object.freeze({WINDOW,NMIN,R2MIN,DEMIN,DEMAX,HORIZONS,DMIN}),CAVEAT,BF_FAIL});
})(globalThis);

const A=CAAnalysisData;
window.CAAnalysisVisibleCase=r=>visible(r.layer).includes(r);
const dca=$("dca-box"),decline=document.createElement("section");
decline.id="ca-decline";decline.hidden=true;dca.before(decline);
const legacy=window.renderDCA;
window.renderDCA=(target,...args)=>{target.hidden=false;return legacy(target,...args);};
const arps=window.LeaEddyDcaUX.attach(decline);
const auto=window.NMAutofitUI=window.NMAutofitEUR.mount({after:dca,loadScript:script,
 wellsIn:async(kind,key)=>filtered.filter(w=>!w.local&&A.belongs(kind,key,w)).map(w=>w.id),
 operatorOf:id=>apiMap.get(id)?.operator});
for(const id of ["startupRankPanel","areaPanel","dca-box","ca-decline","autofit-county","autofit-box"]){
 for(const ev of ["change","input"])$(id).addEventListener(ev,e=>e.stopPropagation());
}
let rank,fromRank=false,phase=null;
function showWell(api,product=null,viaRank=false){
 const r=apiMap.get(api);if(!r||!A.visible().has(api))return;
 fromRank=viaRank;phase=product;const pending=select(r);fromRank=false;return pending;
}
const area=window.NMAreaUI.mount({summary:async()=>filtered,goWell:showWell,reveal:()=>$("areaPanel").scrollIntoView({block:"nearest"})});
function mergePicks(ids){
 const allowed=A.visible();if(!$("lyStartupRank").checked||!isOn("well"))return;
 for(const id of ids)if(allowed.has(id))picked.add(id);
 filters();draw();save();if(typeof showList==="function")showList();
}
rank=window.NMStartupRankLayer=window.NMStartupRank.mount({map,L,
 loadScript:()=>A.rankData(),wellRecord:id=>apiMap.get(id),
 wellFilterSnapshot:async()=>{const v=A.visible();return {active:true,test:w=>!!w&&v.has(w.id)};},
 watchWellFilter(){},isPicked:id=>picked.has(id),watchPicked(){},addPicked:mergePicks,
 locationIndex:async()=>((id,county)=>{const w=apiMap.get(id);return w&&w.county===county?[w.y,w.x]:null;}),
 showWell:id=>showWell(id,$("startup-product").value,true),
 selectStartup:id=>showWell(id,$("startup-product").value,true)});
const areaNames={section:"sections",township:"townships",county:"county"};
const ranks=$("startupRankPanel"),rankBox=$("startupRankBody");
const scopeMessage=document.createElement("p");scopeMessage.className="muted";scopeMessage.textContent="Turn on Wells to inspect startup rates.";rankBox.before(scopeMessage);
const gate=document.createElement("p");gate.className="muted";gate.textContent="Turn on Wells for county and operator EUR."; $("autofit-county").prepend(gate);
function sync(){
 const on=isOn("well"),layer=$("lyStartupRank").checked;
 ranks.hidden=!layer;rankBox.hidden=!on;scopeMessage.hidden=on;gate.hidden=on;
 for(const id of ["autofitCountyRun","autofitCountyPlot","autofitRankRun"])$(id).disabled=!on;
 rank.refresh();auto.invalidate();
 if(!on){area.clear();arps.clear();auto.clear();dca.hidden=true;}
}
function clear(){
 arps.clear();area.clear();auto.clear();auto.closePane();if(!fromRank)rank.clearSelection();
 dca.hidden=true;$("ca-analysis-buttons")?.remove();
}
function casePlot(r){if(!isOn("well")||!window.CAAnalysisVisibleCase(r))return;
 return r.layer==="Lease"?auto.selectLease(r.id):auto.selectAgreement(r.id);}
function operator(name){if(isOn("well")&&filtered.some(w=>w.operator===name))return auto.selectOperator(name);}
function addButtons(r){
 const box=document.createElement("div");box.id="ca-analysis-buttons";
 const button=(label,fn)=>{const b=document.createElement("button");b.textContent=label;b.type="button";b.onclick=fn;b.className="nm-pick";box.append(b);};
 if(r.layer==="well"&&!r.local){
  button("Open well DCA plot",()=>{if(A.visible().has(r.id))auto.openWellPlot(r.id);});
  if(r.operator)button("Operator DCA",()=>operator(r.operator));
  button("Decline analysis",()=>decline.scrollIntoView({block:"start"}));
 }else if(areaNames[r.layer]&&!r.surveyNote){
  button("Area decline",()=>{$("areaAuto").checked=true;area.select(areaNames[r.layer],r.name);$("areaPanel").scrollIntoView({block:"start"});});
  button("Open DCA plot",()=>r.layer==="county"?auto.selectCounty(r.name):auto.selectCell(areaNames[r.layer],r.name));
 }else if(["Lease","Unit","CA","PA"].includes(r.layer)){
  button("Open DCA plot",()=>casePlot(r));
  if(!A.caseIds(r.id).length)box.append("CHECK · No supporting API in the current visible screen. A surface intersection gives no production credit.");
 }
 if(!isOn("well")){for(const b of box.querySelectorAll("button"))b.disabled=true;if(box.childNodes.length)box.prepend("Turn on Wells for linked DCA. ");}
 if(box.childNodes.length)$("pointBody").prepend(box);
}
function onSelect(r){
 if(!r||selected!==r)return;
 addButtons(r);
 if(r.layer==="well"&&!r.local&&A.visible().has(r.id)){
  arps.select({api:r.id,initialPhase:phase,summary:{api:r.id,county:r.county,cum_oil:r.oil,cum_gas:r.gas,first_ym:r.firstProd?monthText(r.firstProd):null,last_ym:r.lastProd?monthText(r.lastProd):null}});
  phase=null;auto.selectWell(r.id,false);
 }else if(areaNames[r.layer]&&!r.surveyNote){
  area.select(areaNames[r.layer],r.name);
  if(r.layer!=="county"&&isOn("well"))auto.selectCell(areaNames[r.layer],r.name);
 }
}
async function county(){
 const name=$("fCounty").value;
 if(!name)return;
 clearCard();$("areaAuto").checked=true;save();
 const w=visible("county").find(r=>r.name===name);
 if(w)await select(w);
 else {
  area.select("county",name);
  const key="county:"+name,shard=areas[key]?.[4];
  if(shard!=null){
   const token=cardToken;
   await script("areas/"+shard+".js");
   if(token!==cardToken||$("fCounty").value!==name)return;
   window.renderDCA(dca,CA_AREAS[key],name,true);
  }
 }
 if($("fCounty").value===name)$("areaPanel").scrollIntoView({block:"start"});
}
function rankClick(e){
 if(!isOn("well")||!$("lyStartupRank").checked||!ranks.open)return false;
 const hit=rank.pickAt(e.layerPoint||map.containerPointToLayerPoint(e.containerPoint));if(!hit?.available())return false;
 hit.open();return true;
}
window.CAAnalytics={sync,clear,select:onSelect,county,operator,casePlot,rankClick};
$("nmResetSettings").addEventListener("click",()=>{
 try{for(const k of Object.keys(localStorage))if(k.startsWith("ca-analytics.")||k==="california-map.dca.v1")localStorage.removeItem(k);}catch{}
},true);
sync();

})();
