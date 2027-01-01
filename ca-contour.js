/* California contour viewer. No interpreted source-state grid or subsurface geometry. */
(()=>{
"use strict";
const e=(parent,tag,value,cls)=>{const n=document.createElement(tag);if(value)n.textContent=value;if(cls)n.className=cls;parent.append(n);return n};
const root=e(document.body,"section");root.id="nm-contour";root.hidden=true;root.setAttribute("aria-label","2D formation contour workbench");
const head=e(root,"header",null,"ct-head"), names=e(head,"div");
e(names,"h1","Formation contours");e(names,"div","California · 2D geoscience workbench");
const b=(parent,label,fn)=>{const n=e(parent,"button",label);n.type="button";n.onclick=fn;return n};
b(head,"Return to main map",close);
const body=e(root,"div",null,"ct-body"),rail=e(body,"aside",null,"ct-rail"),view=e(body,"div",null,"ct-map");
const canvas=e(view,"canvas");canvas.setAttribute("aria-label","Contour map. Drag to pan and wheel to zoom. Search for a well to inspect it from the keyboard.");
const g=canvas.getContext("2d");
const msg=e(view,"div",null,"ct-msg"),legend=e(view,"div",null,"ct-legend"),hover=e(view,"div",null,"ct-hover");hover.hidden=true;msg.setAttribute("role","status");
const input=(title,tag)=>{const shell=e(rail,"label",title);const f=e(shell,tag);f.setAttribute("aria-label",title);return f};
const opts=(s,rows)=>s.replaceChildren(...rows.map(([v,label])=>{const q=document.createElement("option");q.value=v;q.textContent=label;return q}));
const source=input("Coordinate view","select");opts(source,[["geo","Geographic PLSS (2D map positions)"],["ref","Schematic feet (as modeled)"]]);
  const filter=input("Search formation (Enter to load)","input");filter.type="search";filter.placeholder="WellSTAR reporting pool";
const mapMatches=e(rail,"div",null,"nm-map-results");mapMatches.id="ctMapMatches";mapMatches.hidden=true;
const depthMin=input("Top-depth minimum (ft)","input"),depthMax=input("Top-depth maximum (ft)","input");
for(const n of [depthMin,depthMax]){n.type="number";n.min="0";n.placeholder="Any";}
const sort=input("List order","select");opts(sort,[["median","Shallowest modeled median"],["min","Shallowest modeled top"],["name","Alphabetical"]]);
const ctl=e(rail,"div",null,"ct-tools");
  b(ctl,"Search / load",loadSearch);b(ctl,"Clear depth range",()=>{depthMin.value="";depthMax.value="";relist();saveControls()});
b(ctl,"Show SALT top",()=>{kind.value="top";warn("SALT top has no verified California surface.");saveControls();});
const formation=input("Formation","select");
const onBox=e(rail,"div",null,"ct-on");onBox.id="ctFormationsOn";
const kind=input("Quantity","select");opts(kind,[["top","Top depth"],["base","Base picks (points only)"],["interval","Vertical thickness"]]);
const support=e(rail,"p",null,"ct-muted");support.id="ctThicknessSupport";kind.closest("label").after(support);
const gridLabels=input("Grid labels","select");opts(gridLabels,[["all","Township / range and sections where readable"],["town","Township / range only"],["off","Off (available in pick detail)"]]);
const township=input("Zoom to township / range","select");opts(township,[["","Choose township / range"]]);
b(rail,"Zoom to selected grid",zoomTown);
const transitions=input("Color transitions","select");opts(transitions,[["8","Pronounced — 8 value bands"],["0","Smooth gradient"]]);transitions.id="ctColorTransitions";
const step=input("Contour interval (ft)","select");opts(step,[[0,"Auto"],[25,"25 ft"],[50,"50 ft"],[100,"100 ft"],[250,"250 ft"],[500,"500 ft"],[1000,"1,000 ft"],[2000,"2,000 ft"]]);
const flags=e(rail,"fieldset",null,"ct-flags");e(flags,"legend","Visible layers");
const check=(label,checked)=>{const l=e(flags,"label");const n=e(l,"input");n.type="checkbox";n.checked=checked;e(l,"span",label);return n};
const fill=check("Pale value shading",true),smooth=check("Smooth color within support",true),lines=check("Contour lines",true),labelLines=check("Contour value labels (ft)",true),points=check("Formation points",false),overlay=check("Formation surface on PLSS sections (overlay)",false),trs=check("Township / range",true),secs=check("Section boundaries",true),slope=check("Apparent model slope and down-slope arrows (schematic top only)",false),
axis=check("Source candidate axes (unconfirmed)",false);
step.value="100";overlay.id="ctPlssOverlay";points.id="ctGeoPoints";
const overlayBox=e(flags,"div");overlayBox.id="ctPlssOverlayBox";overlayBox.hidden=true;overlay.closest("label").after(overlayBox);
const sizeRow=e(flags,"label"),sizeText=e(sizeRow,"span"),size=e(sizeRow,"input");size.type="range";size.id="ctPointSize";size.min=0.6;size.max=3.5;size.step="0.1";size.setAttribute("aria-label","Point size");
size.value="1";size.oninput=()=>{syncSize();saveControls();render()};
points.closest("label").after(sizeRow);
const nav=e(rail,"div",null,"ct-tools");
b(nav,"Full formation extent",()=>{fit(true);render()});b(nav,"+",()=>zoom(W/2,H/2,1.4));b(nav,"-",()=>zoom(W/2,H/2,1/1.4));b(nav,"Clear selection",clear);b(nav,"Retry source",retrySource);
const reset=b(nav,"Reset settings",()=>resetView());reset.id="ctResetSettings";reset.title="Return this contour view to its default settings and reload. Other views are not changed";
// On the map itself, where Long looks for them (Dec 28, 2026): zoom reset and settings reset.
const mapTools=e(view,"div",null,"ct-map-tools");
b(mapTools,"Reset zoom",()=>{fit();render()}).title="Return to the opening view of the whole map area";
const mapReset=b(mapTools,"Reset settings",()=>resetView());mapReset.id="ctMapResetSettings";mapReset.title="Return this contour view to its default settings and reload. Other views are not changed";
const query=input("Exact API / UWI","input");query.type="search";query.placeholder="04-030-42000";
b(rail,"Find source record",search);query.onkeydown=x=>{if(x.key==="Enter")search()};
query.oninput=()=>{clear();note.textContent="Query changed. Run Find source record to select this exact API / UWI."};const results=e(rail,"div"),choice=e(view,"div",null,"ct-choice");choice.hidden=true;choice.setAttribute("aria-label","Choose a source record");
const disclosure=e(rail,"p",null,"ct-muted");
const note=e(rail,"p","Click a pick or supported face to inspect it.");note.setAttribute("aria-live","polite");
const link=b(rail,"Locate on main map",()=>{if(chosen&&canSelect(chosen)){const w=chosen;close();select(w);}});link.hidden=true;
const sLink=b(rail,"Surface layers for this reference API",()=>{if(chosen&&canSelect(chosen)){const w=chosen;close();go(w);const hit=hits(map.latLngToContainerPoint([w.y,w.x]));select(w,false,hit);}});sLink.hidden=true;
b(rail,"Open geology workbench",()=>{close();if(window.NMGeoWorkbench?.open)window.NMGeoWorkbench.open();else(document.getElementById("ca-workbench")||document.getElementById("ca-3d"))?.click();});
const pointReport=e(rail,"section",null,"ct-point-report");
const raw=e(rail,"pre");raw.hidden=true;
const method=e(rail,"details");e(method,"summary","How to read this view");
e(method,"p","The schematic view is a separate local drawing in feet. It has no tie to geographic points. Switch to Geographic PLSS for the California survey grid and visible WellSTAR well locations. A reported pool is not evidence of a formation depth. CHECK means that the geological model, not the observed surface location, is missing.");
const wells=check("Wells (WellSTAR and manual)",false);wells.id="ctWells";
const launch=document.getElementById("ca-contour"),storage="california.contour.v1";
const controls=[source,filter,depthMin,depthMax,sort,kind,gridLabels,township,transitions,step,fill,smooth,lines,labelLines,points,size,overlay,trs,secs,slope,axis,wells,query];
source.value="ref";
const value=n=>n.type==="checkbox"?n.checked:n.value;
const defaults=controls.map(value),geo=()=>source.value==="geo",norm=x=>String(x||"").toLowerCase().trim(),catalog=Object.keys(M.pools).sort((a,b)=>a.localeCompare(b));
let W=0,H=0,camera=null,drag=null,chosen=null,previousFocus,generation=0,drawn=[],shapes=[],active=new Set(),didLoad=false;
const noModel="CHECK · No verified California tops, bases or depth surfaces. Only reported pool names are available.";
const ny=lat=>Math.asinh(Math.tan(lat*Math.PI/180))*180/Math.PI;
const project=(x,y)=>[W/2+(x-camera.x)*camera.s,H/2-(y-camera.y)*camera.s];
const unproject=(x,y)=>[camera.x+(x-W/2)/camera.s,camera.y-(y-H/2)/camera.s];
function restore(){
 let pref;try{pref=JSON.parse(localStorage.getItem(storage));}catch{}
 if(pref?.values)controls.forEach((n,i)=>{const v=pref.values[i];if(v!=null)n[n.type==="checkbox"?"checked":"value"]=v;});
 active=new Set((pref?.active||[]).filter(k=>catalog.includes(k)));
 camera=pref?.camera&&[pref.camera.x,pref.camera.y,pref.camera.s,pref.camera.base].every(Number.isFinite)?pref.camera:null;
 method.open=!!pref?.help;
}
function saveControls(){
 if(!didLoad)return;
 try{localStorage.setItem(storage,JSON.stringify({values:controls.map(value),camera,active:[...active],open:!root.hidden,help:method.open}));}catch{}
}
function syncSize(){sizeText.textContent="Point size "+Number(size.value).toFixed(1)+"×";}
function warn(t=""){msg.hidden=false;msg.textContent=t?"CHECK · "+t:noModel;}
function clear(){chosen=null;choice.hidden=link.hidden=sLink.hidden=raw.hidden=hover.hidden=true;results.replaceChildren();pointReport.replaceChildren();note.textContent="";render();}
function close(){root.hidden=true;generation++;clear();saveControls();previousFocus?.focus?.();}
function resetView(){
 controls.forEach((n,i)=>n[n.type==="checkbox"?"checked":"value"]=defaults[i]);
 active.clear();method.open=false;const arrows=root.querySelector("[data-cw-arrows]");if(arrows?.checked)arrows.click();
 clear();syncSize();relist();fit();saveControls();
}
function relist(){
 const candidates=catalog.filter(k=>norm(k).includes(norm(filter.value)));
 const depth=depthMin.value!==""||depthMax.value!=="";
 opts(formation,[["","Choose a formation explicitly"],...(depth?[]:candidates.map(k=>[k,k]))]);
 support.textContent=depth?"CHECK · No verified top depths for this range. Clear the range to search reported pool names.":noModel+" "+candidates.length+" matching pool names. "+(sort.value==="name"?"":"Depth order unavailable. Names are alphabetical.");
 mapMatches.replaceChildren();mapMatches.hidden=!filter.value||depth;
 if(!mapMatches.hidden)for(const k of candidates.slice(0,7))b(mapMatches,k,()=>choose(k)).className="ct-search-hit";
 onBox.replaceChildren();
 for(const k of active){const row=e(onBox,"div");e(row,"span",k+" · CHECK");b(row,"Off",()=>{active.delete(k);clear();relist();saveControls();});}
 warn();render();
}
function choose(k){if(!k)return;active.add(k);filter.value="";clear();relist();formation.value=k;saveControls();}
function loadSearch(){
 const list=[...formation.options].slice(1);
 const hit=list.find(v=>norm(v.value)===norm(filter.value))||(list.length===1&&list[0]);
 if(hit)choose(hit.value);else warn(list.length?"Choose an exact reporting pool from the matches.":"No verified matching depth or pool.");
}
function fitBounds([x,y,X,Y]){
 const s=Math.min(Math.max(90,W-70)/Math.max(.001,X-x),Math.max(90,H-84)/Math.max(.001,Y-y));
 camera={x:(X+x)/2,y:(Y+y)/2,s,base:s};render();saveControls();
}
function fit(full=false){
 fitBounds(geo()?[-124.6,ny(32.4),-114.1,ny(42.1)]:[-26400,-26400,26400,26400]);
 if(full)warn("No verified formation extent. Showing the entire working grid.");
}
function zoom(x,y,f){
 if(!camera)return;
 const [u,v]=unproject(x,y);camera.s=Math.max(camera.base*.3,Math.min(camera.base*4096,camera.s*f));
 camera.x=u-(x-W/2)/camera.s;camera.y=v+(y-H/2)/camera.s;render();saveControls();
}
function zoomTown(){
 const t=towns[township.value];
 if(!t?.box||!trs.checked)return warn("Choose a visible township first.");
 source.value="geo";clear();const [x,y,X,Y]=t.box;fitBounds([x,ny(y),X,ny(Y)]);
}
function allowed(w){return isOn("well")&&wells.checked&&geo()&&canSelect(w)&&(!active.size||w.points?.some(x=>active.has(x[4])));}
function showWell(w,locate=false){
 if(!allowed(w))return;
 clear();chosen=w;query.value=w.id;
 if(locate)fitBounds([w.x-.014,ny(w.y)-.014,w.x+.014,ny(w.y)+.014]);else render();
 link.hidden=sLink.hidden=false;note.textContent=w.id+" · "+w.name+" · "+(w.operator||"")+" · "+w.status;
 raw.hidden=false;raw.textContent=JSON.stringify({api:w.id,latitude:w.y,longitude:w.x,reportingPoints:w.points||[],geology:noModel},null,2);
 saveControls();
}
function search(){
 clear();const id=api8(query.value)||query.value.trim(),w=apiMap.get(id);
 if(!isOn("well")||!wells.checked||!geo())note.textContent="Select Geographic PLSS and enable Wells here and on the main map.";
 else if(!w||!allowed(w))note.textContent="No visible source record for that API and current pool selection.";
 else showWell(w,true);saveControls();
}
function retrySource(){warn();relist();render();}
function drawGrid(){
 const [west,north]=unproject(0,0),[east,south]=unproject(W,H);
 g.font="11px system-ui";g.textAlign="center";g.fillStyle="#345a61";
 if(!geo()){
  // A local sketch has no survey registration. Draw a neutral plotting grid in feet only.
  const span=80/camera.s,unit=10**Math.floor(Math.log10(span)),step=Math.ceil(span/unit)*unit;
  g.lineWidth=.8;g.strokeStyle="#cbdedc";g.beginPath();
  for(let x=Math.ceil(west/step)*step;x<east;x+=step){const u=project(x,0)[0];g.moveTo(u,0);g.lineTo(u,H);if(gridLabels.value!=="off")g.fillText(fmt(Math.round(x))+" ft",u,H-12);}
  for(let y=Math.ceil(south/step)*step;y<north;y+=step){const v=project(0,y)[1];g.moveTo(0,v);g.lineTo(W,v);if(gridLabels.value!=="off")g.fillText(fmt(Math.round(y))+" ft",40,v-3);}
  g.stroke();return;
 }
 for(const k of ["section","township"]){
  const town=k==="township";
  if(town?!trs.checked:!secs.checked||camera.s<290)continue;
  const labels=[];g.strokeStyle=town?"#436b74aa":"#62969885";g.lineWidth=town?.85:.6;
  for(const r of db[k]||[]){
   const [x,y,X,Y]=r.box||[];
   if(!r.box||x>east||X<west||ny(y)>north||ny(Y)<south)continue;
   const path=new Path2D();
   for(const ring of r.g){
    for(let i=0;i<ring.length;i++){const [u,v]=project(ring[i][0],ny(ring[i][1]));if(!i)path.moveTo(u,v);else path.lineTo(u,v);}
    path.closePath();
   }
   g.stroke(path);shapes.push([r,path]);
   if((town?gridLabels.value!=="off":gridLabels.value==="all")&&(X-x)*camera.s>(town?92:22))labels.push([town?r.name:r.name.split(" ").at(-1),...project((x+X)/2,ny((y+Y)/2))]);
  }
  for(const [label,x,y] of labels){g.fillStyle="#385d65";g.fillText(label,x,y);}
 }
}
function render(){
 if(root.hidden||!camera||!W)return;
 drawn=[];shapes=[];g.clearRect(0,0,W,H);drawGrid();
 if(geo()&&wells.checked&&isOn("well")){
  const r=Number(size.value)*(camera.s>2000?3.5:1.6);
  for(const w of filtered){
   if(!allowed(w))continue;
   const [x,y]=project(w.x,ny(w.y));if(x<0||x>W||y<0||y>H)continue;
   g.fillStyle=wc[w.status]||"#10574f";g.fillRect(x-r,y-r,r*2,r*2);drawn.push([x,y,w]);
  }
  if(chosen&&allowed(chosen)){g.beginPath();g.arc(...project(chosen.x,ny(chosen.y)),r+4,0,2*Math.PI);g.strokeStyle="#c73523";g.lineWidth=2;g.stroke();}
 }
 window.NMContourWellsDraw?.({g,project,W,H,mode:source.value,camera});
 legend.textContent=geo()?"California · BLM PLSS · "+fmt(drawn.length)+" visible surface points"+(wells.checked&&!isOn("well")?" · Turn on Wells in the main map.":""):"Local drawing in feet · No survey registration. Select Geographic PLSS for California.";
 canvas.dataset.points=drawn.length;canvas.dataset.grid=shapes.length;
 township.disabled=!trs.checked;
 overlayBox.hidden=!overlay.checked;overlayBox.textContent=noModel;
}
function point(ev){const r=canvas.getBoundingClientRect();return [ev.clientX-r.left,ev.clientY-r.top];}
function nearest(x,y){
 const d=Math.max(5,Number(size.value)*4);
 return drawn.filter(([a,b,w])=>Math.abs(a-x)<=d&&Math.abs(b-y)<=d&&allowed(w)).sort(([a,b],[c,d])=>(a-x)**2+(b-y)**2-(c-x)**2-(d-y)**2).map(q=>q[2]);
}
canvas.onwheel=ev=>{ev.preventDefault();zoom(...point(ev),ev.deltaY>0?.78:1/.78);};
canvas.onpointerdown=ev=>{drag={p:point(ev),camera:{...camera},moved:false};canvas.setPointerCapture(ev.pointerId);};
canvas.onpointermove=ev=>{
 const [x,y]=point(ev);
 if(drag){
  const dx=x-drag.p[0],dy=y-drag.p[1];if(Math.abs(dx)+Math.abs(dy)<4&&!drag.moved)return;
  drag.moved=true;camera.x=drag.camera.x-dx/camera.s;camera.y=drag.camera.y+dy/camera.s;render();return;
 }
 const w=nearest(x,y)[0];hover.hidden=!w;if(w)hover.textContent=w.id+" · "+w.name;
};
canvas.onpointerleave=()=>hover.hidden=true;
canvas.onpointercancel=()=>drag=null;
canvas.onpointerup=ev=>{
 const click=drag&&!drag.moved;drag=null;saveControls();if(!click)return;
 const p=point(ev),xy=unproject(...p);
 if(window.NMContourWellsClick?.({xy,screen:p,mode:source.value,toScreen:project}))return;
 const rows=nearest(...p);if(rows.length===1)return showWell(rows[0]);
 if(rows.length){choice.replaceChildren();choice.hidden=false;e(choice,"strong",fmt(rows.length)+" wells at this point");for(const w of rows)b(choice,w.id+" · "+w.name,()=>showWell(w));return;}
 const hits=shapes.filter(([r,q])=>g.isPointInPath(q,...p)).map(([r])=>r.name);
 clear();if(hits.length){hover.hidden=false;hover.textContent=hits.join(" · ");}
};
function resize(){if(root.hidden)return;W=canvas.width=view.clientWidth;H=canvas.height=view.clientHeight;if(!camera)fit();else render();}
new ResizeObserver(resize).observe(view);
filter.oninput=()=>{relist();saveControls();};filter.onkeydown=ev=>{if(ev.key==="Enter")loadSearch();};formation.onchange=()=>choose(formation.value);
for(const n of controls)if(n!==size&&n!==query)n.onchange=()=>{clear();if(n===source)fit();if([sort,depthMin,depthMax,filter].includes(n))relist();else warn();render();saveControls();};
method.ontoggle=saveControls;
async function open(mode){
 const version=++generation;previousFocus=document.activeElement;root.hidden=false;
 await Promise.all([obtain("township"),obtain("section")]);if(root.hidden||version!==generation)return;
 if(!didLoad){opts(township,[["","Choose township / range"],...Object.keys(towns).sort().map(k=>[k,k])]);restore();didLoad=true;}
 if(mode&&source.value!==mode){source.value=mode;camera=null;}
 clear();syncSize();resize();relist();saveControls();head.querySelector("button").focus();
}
window.NMContourWorkbench={open,close,render};
launch?.addEventListener("click",()=>open());
const request=new URLSearchParams(location.search);
let resume=false;
try{resume=JSON.parse(localStorage.getItem(storage))?.open===true;}catch{}
if(request.get("view")==="contour"||(!request.has("view")&&!request.has("workbench")&&resume)){
 const restoreView=()=>{if(typeof ready!=="undefined"&&ready)open();else setTimeout(restoreView,100);};
 restoreView();
}
document.addEventListener("keydown",e=>{if(!root.hidden&&e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();close();}},true);
document.addEventListener("change",ev=>{if(!root.hidden&&ev.target.closest("#side"))clear();});

})();
/* Schematic wells for the 2D formation contour workbench (contour-view).
 *
 * Wells placed here live ONLY in this workbench's schematic-feet frame
 * (the "Schematic feet (as modeled)" view). They are stored under their own
 * localStorage key, never in the main map's geographic manual-well store,
 * and they carry no geographic position: no latitude/longitude, state-plane
 * or PLSS values are computed or shown for them, and no registration between
 * the schematic frame and geographic coordinates is created or used.
 * Formation checks sample the merged geology surfaces with
 * NMReferenceFaces.valuesAtXY in schematic feet — the same machinery and
 * the same surfaces the workbench itself draws — so a check is internal
 * to the schematic frame.
 */
(() => {
"use strict";
const WELLS_KEY = "ca_contour_wb_wells_v1";
const SETTINGS_KEY = "ca_contour_wb_settings_v1";
const BASIS = "NMReferenceFaces.valuesAtXY over the merged geology surfaces (schematic feet)";
const PRESSURE_FOOTNOTE = "Pressure is a model estimate (assumption-derived), not a measurement.";
const NO_DATA = "No formation surface has data at this point within the point's depth. Blank means no data.";
const NO_COMPUTE = "CHECK · No matched California formation-depth surfaces are available.";
const DEPTH_NOTE = "CHECK · Depth is local to this sketch. No source formation tops are available.";
const fmt = n => Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 });

// ---------------- store ----------------
function cleanList(list, depthFt) {
  if (list === null || list === undefined) return null;
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const f of list) {
    if (!f || typeof f.key !== "string" || typeof f.name !== "string") continue;
    if (!Number.isFinite(f.topFt) || f.topFt > depthFt) continue;
    out.push({ key: f.key, name: f.name, topFt: f.topFt,
      psi: Number.isFinite(f.psi) ? f.psi : null,
      psiStatus: typeof f.psiStatus === "string" ? f.psiStatus : "missing",
      reported: !!f.reported, show: f.show !== false });
  }
  return out.sort((a, b) => a.topFt - b.topFt);
}
function cleanDepth(v) { return Number.isFinite(v) && v > 0 ? v : null; }
function cleanPoint(p, withDepth) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const q = { x: p.x, y: p.y };
  if (typeof p.name === "string" && p.name) q.name = p.name;
  if (withDepth) {
    const d = cleanDepth(p.depthFt);
    if (d !== null) { q.depthFt = d; q.formations = cleanList(p.formations, d); }
  }
  return q;
}
function cleanRecord(r) {
  if (!r || typeof r !== "object") return null;
  const surface = cleanPoint(r.surface, true);
  if (!surface) return null;
  const out = { id: typeof r.id === "string" && r.id ? r.id : "cw" + Math.random().toString(36).slice(2, 10),
    name: typeof r.name === "string" && r.name ? r.name : "Schematic well",
    surface, kop: cleanPoint(r.kop, true),
    pathPoints: Array.isArray(r.pathPoints) ? r.pathPoints.map(p => cleanPoint(p, true)).filter(Boolean) : [],
    bottom: cleanPoint(r.bottom, true) };
  const td = cleanDepth(r.totalDepthFt);
  if (td !== null) {
    out.totalDepthFt = td;
    out.formations = cleanList(r.formations, td);
    out.formationsBasis = BASIS;
  }
  if (surface.depthFt !== undefined || out.kop?.depthFt !== undefined ||
      out.pathPoints.some(p => p.depthFt !== undefined) || out.bottom?.depthFt !== undefined)
    out.pointFormationsBasis = BASIS;
  return out;
}
let records = [];
try { records = (JSON.parse(localStorage.getItem(WELLS_KEY) || "[]") || []).map(cleanRecord).filter(Boolean); }
catch { records = []; }
let settings = { arrows: false };
try { settings = { arrows: !!(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {}).arrows }; } catch {}
function persist() { try { localStorage.setItem(WELLS_KEY, JSON.stringify(records)); } catch {} }
function persistSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} }

// Travel order: Surface -> KOP -> additional points -> Bottom hole.
function pathNodes(r) {
  const nodes = [{ key: "surface", label: "Surface", ...r.surface }];
  if (r.kop) nodes.push({ key: "kop", label: "KOP", ...r.kop });
  r.pathPoints.forEach((p, i) => nodes.push({ key: "point-" + i, label: p.name || "Point " + (i + 1), ...p }));
  if (r.bottom) nodes.push({ key: "bottom", label: "Bottom hole", ...r.bottom });
  return nodes;
}
function nodeOf(r, key) {
  if (key === "surface") return r.surface;
  if (key === "kop") return r.kop;
  if (key === "bottom") return r.bottom;
  const m = /^point-(\d+)$/.exec(key || "");
  return m ? r.pathPoints[Number(m[1])] || null : null;
}

// ---------------- sampling (schematic feet, valuesAtXY) ----------------
async function sampleAt(){return null;}

// ---------------- panel ----------------
const css = `
.cw-panel{border-top:2px solid #31565e;margin-top:10px;padding-top:8px}
.cw-panel h2{font-size:15px;margin:2px 0 4px}
.cw-note{font-size:11.5px;color:#44555c;line-height:1.45;margin:4px 0 8px}
.cw-panel button{font:inherit;font-size:12.5px;padding:3px 9px;border:1px solid #8aa3ab;border-radius:5px;background:#f4f8f7;cursor:pointer}
.cw-panel button:hover{background:#e6efec}
.cw-panel input[type=number],.cw-panel input[type=text]{font:inherit;font-size:12.5px;padding:3px 5px;border:1px solid #a9bcc1;border-radius:4px;width:100%;box-sizing:border-box}
.cw-list{display:flex;flex-direction:column;gap:4px;margin:6px 0}
.cw-well-row{display:flex;align-items:center;gap:6px;border:1px solid #c3d2d6;border-radius:6px;padding:4px 7px;background:#fff}
.cw-well-row.cw-selected{border-color:#cc521d;box-shadow:0 0 0 1px #cc521d inset}
.cw-well-row .cw-well-name{flex:1;font-size:12.5px;font-weight:600}
.cw-well-row .cw-well-sub{font-size:11px;color:#5a6d73;font-weight:400}
.cw-group{border:1px solid #c3d2d6;border-radius:6px;padding:6px 8px;margin:7px 0;background:#fbfdfc}
.cw-group-head{display:flex;align-items:center;gap:8px;font-size:12.5px;margin-bottom:4px}
.cw-row{display:flex;gap:6px;align-items:end;margin:4px 0}
.cw-row label{flex:1;font-size:11px;color:#44555c;display:flex;flex-direction:column;gap:2px}
.cw-row button{flex:0 0 auto}
.cw-basis{font-size:10.5px;color:#71858b;margin:2px 0 0}
.cw-detail{border:1px solid #c3d2d6;border-radius:6px;padding:7px 9px;margin-top:8px;background:#fff}
.cw-detail h3{font-size:13.5px;margin:0 0 4px}
.cw-node{border-top:1px solid #e2eaec;padding:5px 0}
.cw-node:first-of-type{border-top:none}
.cw-node-head{font-size:12.5px;font-weight:600}
.cw-readout{font-size:11.5px;color:#44555c}
.cw-formations{margin:5px 0 2px}
.cw-formation-list{max-height:300px;overflow:auto;border:1px solid #e2eaec;border-radius:5px;padding:4px 6px}
.cw-formation{padding:2.5px 0;border-bottom:1px solid #eef3f4}
.cw-formation:last-child{border-bottom:none}
.cw-formation label{display:flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer}
.cw-caveat{font-size:10.5px;color:#8a5a1d}
.cw-bulk{display:flex;gap:6px;margin:4px 0}
.cw-msg{font-size:12px;color:#7a2d12;min-height:1em}
.cw-actions{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
`;
let rail = null, listEl, editorEl, detailEl, msgEl, arrowsBox;
let selectedId = null, editingId = null, armedKey = null;
const openPoints = new Set(); // "<wellId>|<pointKey>" with formation list open

const e = (parent, tag, value, cls) => { const n = document.createElement(tag); if (value != null) n.textContent = value; if (cls) n.className = cls; parent.append(n); return n; };
const b = (parent, label, fn, cls) => { const n = e(parent, "button", label, cls); n.type = "button"; n.onclick = fn; return n; };
function setMsg(t) { if (msgEl) msgEl.textContent = t || ""; }
function repaint() { try { window.NMContourWorkbench?.render?.(); } catch {} }
function selected() { return records.find(r => r.id === selectedId) || null; }

function renderList() {
  listEl.replaceChildren();
  if (!records.length) { e(listEl, "p", "No schematic wells yet.", "cw-note"); return; }
  for (const r of records) {
    const row = e(listEl, "div", null, "cw-well-row" + (r.id === selectedId ? " cw-selected" : ""));
    const nm = e(row, "span", null, "cw-well-name");
    nm.append(document.createTextNode(r.name + " "));
    e(nm, "span", pathNodes(r).length + " points", "cw-well-sub");
    b(row, "Show", () => { selectedId = r.id; renderList(); renderDetail(); repaint(); });
    b(row, "Edit", () => openEditor(r));
    b(row, "Delete", () => {
      records = records.filter(q => q.id !== r.id);
      if (selectedId === r.id) selectedId = null;
      persist(); renderList(); renderDetail(); repaint(); setMsg("Deleted " + r.name + ".");
    });
  }
}

// ---------------- formation list UI (Part 6/7 pattern) ----------------
function formationListUI(parent, r, pointKey, list) {
  const wrap = e(parent, "div", null, "cw-formations");
  if (!list?.length) {
    e(wrap, "p", list === null ? NO_COMPUTE : NO_DATA, "cw-readout");
    return wrap;
  }
  const bulk = e(wrap, "div", null, "cw-bulk");
  const setAll = show => {
    for (const f of list) f.show = show;
    persist(); renderDetail(); repaint();
  };
  b(bulk, "Check all", () => setAll(true));
  b(bulk, "Uncheck all", () => setAll(false));
  const box = e(wrap, "div", null, "cw-formation-list");
  const caveat = window.NM_GEOLOGY_DATA_BINDING?.reportedCaveat ||
    window.NMReferenceFaces?.binding?.().reportedCaveat;
  for (const f of list) {
    const row = e(box, "div", null, "cw-formation");
    const label = e(row, "label");
    const toggle = e(label, "input"); toggle.type = "checkbox"; toggle.checked = f.show;
    toggle.dataset.cwWell = r.id; toggle.dataset.cwPoint = pointKey; toggle.value = f.key;
    if (window.NMFormationColors) label.append(window.NMFormationColors.chip(f.key));
    e(label, "span", f.name);
    const estimate = f.psiStatus === "source_estimate" && Number.isFinite(f.psi);
    e(row, "div", "Top " + fmt(f.topFt) + " ft · " + (estimate ? "Pressure (est.) " + fmt(f.psi) + " psi" : "Pressure — no estimate"), "cw-readout");
    if (f.reported && caveat) e(row, "div", caveat, "cw-caveat");
    toggle.onchange = ev => { ev.stopPropagation(); f.show = toggle.checked; persist(); renderDetail(); repaint(); };
  }
  e(wrap, "p", PRESSURE_FOOTNOTE, "cw-basis");
  return wrap;
}

function renderDetail() {
  detailEl.replaceChildren();
  const r = selected();
  detailEl.hidden = !r;
  if (!r) return;
  const head = e(detailEl, "div", null, "cw-actions");
  e(detailEl, "h3", r.name).after(head);
  b(head, "Edit", () => openEditor(r));
  b(head, "Close", () => { selectedId = null; renderList(); renderDetail(); repaint(); });
  e(detailEl, "p", "Schematic feet — no geographic position.", "cw-note");
  if (r.totalDepthFt != null) {
    e(detailEl, "div", "Total depth · " + fmt(r.totalDepthFt) + " ft", "cw-readout");
    e(detailEl, "strong", "Formations at this well");
    formationListUI(detailEl, r, "well", r.formations);
  }
  const nodes = pathNodes(r);
  nodes.forEach((n, i) => {
    const sec = e(detailEl, "div", null, "cw-node");
    e(sec, "div", n.label, "cw-node-head");
    e(sec, "div", "Schematic X " + fmt(n.x) + " ft · Y " + fmt(n.y) + " ft", "cw-readout");
    if (i > 0) {
      const p = nodes[i - 1], dx = n.x - p.x, dy = n.y - p.y;
      const az = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
      e(sec, "div", "From " + p.label + " · Schematic azimuth " + az.toFixed(2) + "° · " + fmt(Math.hypot(dx, dy)) + " ft", "cw-readout");
    }
    if (n.depthFt == null) return;
    e(sec, "div", "Depth · " + fmt(n.depthFt) + " ft", "cw-readout");
    const list = n.formations;
    if (list?.length) {
      const deepest = list[list.length - 1];
      e(sec, "div", "Deepest · " + deepest.name + " · Top " + fmt(deepest.topFt) + " ft", "cw-readout");
    }
    const openKey = r.id + "|" + n.key, isOpen = openPoints.has(openKey);
    const btn = b(sec, "Formations" + (list?.length ? " · " + list.length : ""), () => {
      isOpen ? openPoints.delete(openKey) : openPoints.add(openKey); renderDetail();
    });
    btn.dataset.cwPointBtn = n.key;
    if (isOpen) formationListUI(sec, r, n.key, list);
  });
}

// ---------------- editor ----------------
let pointSeq = 0;
function pointGroup(kind, label) {
  // kind: "surface" | "kop" | "bottom" | "point"
  const gEl = e(editorEl, "div", null, "cw-group");
  gEl.dataset.cwGroup = kind === "point" ? "point-" + (pointSeq++) : kind;
  const head = e(gEl, "div", null, "cw-group-head");
  let include = null;
  if (kind === "kop" || kind === "bottom") {
    include = e(head, "input"); include.type = "checkbox"; include.dataset.cwInclude = "";
    e(head, "strong", "Add " + label);
  } else e(head, "strong", label);
  if (kind === "point") {
    b(head, "Remove", () => { gEl.remove(); });
    b(head, "↑", () => { const p = gEl.previousElementSibling; if (p?.dataset.cwGroup) gEl.parentElement.insertBefore(gEl, p); });
    b(head, "↓", () => { const n = gEl.nextElementSibling; if (n?.dataset.cwGroup) gEl.parentElement.insertBefore(n, gEl); });
  }
  const bodyEl = e(gEl, "div");
  if (kind === "point") {
    const row = e(bodyEl, "div", null, "cw-row"), lab = e(row, "label", "Point name (optional)");
    const nm = e(lab, "input"); nm.type = "text"; nm.dataset.cwName = ""; nm.placeholder = "e.g. First Take Point";
  }
  const row = e(bodyEl, "div", null, "cw-row");
  const lx = e(row, "label", "Schematic X (ft)"), x = e(lx, "input"); x.type = "number"; x.step = "any"; x.dataset.cwX = "";
  const ly = e(row, "label", "Schematic Y (ft)"), y = e(ly, "input"); y.type = "number"; y.step = "any"; y.dataset.cwY = "";
  const place = b(row, "Place by click", () => armPlace(gEl.dataset.cwGroup, place));
  place.dataset.cwPlace = "";
  const row2 = e(bodyEl, "div", null, "cw-row");
  const ld = e(row2, "label", "Depth (ft) — optional"), dep = e(ld, "input"); dep.type = "number"; dep.step = "any"; dep.dataset.cwDepth = "";
  e(bodyEl, "p", DEPTH_NOTE, "cw-basis");
  if (include) {
    bodyEl.hidden = true;
    include.onchange = () => { bodyEl.hidden = !include.checked; };
    gEl._cwInclude = include; gEl._cwBody = bodyEl;
  }
  return gEl;
}
function armPlace(groupKey, btn) {
  armedKey = armedKey === groupKey ? null : groupKey;
  editorEl.querySelectorAll("[data-cw-place]").forEach(n => n.textContent = "Place by click");
  if (armedKey) { btn.textContent = "Click the map…"; setMsg("Click in the workbench view to place this point (Schematic feet view)."); }
  else setMsg("");
}
function fillGroup(gEl, p) {
  if (!p) return;
  if (gEl._cwInclude) { gEl._cwInclude.checked = true; gEl._cwBody.hidden = false; }
  gEl.querySelector("[data-cw-x]").value = p.x;
  gEl.querySelector("[data-cw-y]").value = p.y;
  const nm = gEl.querySelector("[data-cw-name]"); if (nm && p.name) nm.value = p.name;
  const dep = gEl.querySelector("[data-cw-depth]"); if (dep && p.depthFt != null) dep.value = p.depthFt;
}
let editorParts = null; // {name,totalDepth,surface,pointsBox,addPointBtn...}
function openEditor(r) {
  editingId = r?.id || null; armedKey = null;
  editorEl.replaceChildren(); editorEl.hidden = false;
  e(editorEl, "h3", r ? "Edit schematic well" : "Add schematic well");
  const row = e(editorEl, "div", null, "cw-row");
  const ln = e(row, "label", "Well name"), name = e(ln, "input");
  name.type = "text"; name.dataset.cwWellName = ""; name.value = r?.name || "";
  const row2 = e(editorEl, "div", null, "cw-row");
  const lt = e(row2, "label", "Total depth (ft) — optional, sampled at the surface point"),
    total = e(lt, "input");
  total.type = "number"; total.step = "any"; total.dataset.cwTotalDepth = "";
  if (r?.totalDepthFt != null) total.value = r.totalDepthFt;
  e(editorEl, "p", DEPTH_NOTE, "cw-basis");
  const surface = pointGroup("surface", "Surface");
  const kop = pointGroup("kop", "KOP");
  const pointsBox = e(editorEl, "div");
  const addBtn = b(editorEl, "Add path point", () => pointGroupInto(pointsBox, null));
  addBtn.dataset.cwAddPoint = "";
  const bottom = pointGroup("bottom", "Bottom hole");
  // Order in the form: surface, KOP, points, add-point, bottom hole.
  editorEl.insertBefore(surface, addBtn); editorEl.insertBefore(kop, addBtn);
  editorEl.insertBefore(pointsBox, addBtn); editorEl.append(bottom);
  function pointGroupInto(box, p) { const gEl = pointGroup("point", "Path point"); box.append(gEl); fillGroup(gEl, p); return gEl; }
  editorParts = { name, total, surface, kop, pointsBox, bottom, pointGroupInto };
  if (r) {
    fillGroup(surface, r.surface);
    fillGroup(kop, r.kop);
    for (const p of r.pathPoints) pointGroupInto(pointsBox, p);
    fillGroup(bottom, r.bottom);
  }
  const actions = e(editorEl, "div", null, "cw-actions");
  b(actions, "Save well", saveEditor);
  b(actions, "Cancel", closeEditor);
  editorEl.scrollIntoView({ block: "nearest" });
}
function closeEditor() { editorEl.hidden = true; editorEl.replaceChildren(); editingId = null; armedKey = null; editorParts = null; }
function readNum(input) { const v = String(input.value ?? "").replace(/,/g, "").trim(); return v === "" ? null : Number(v); }
function readDepth(input, label) {
  const v = readNum(input);
  if (v === null) return null;
  if (!Number.isFinite(v) || v <= 0) throw Error(label + " · Enter a depth greater than zero in feet, or leave it blank.");
  return v;
}
function readGroup(gEl, label, required) {
  if (gEl._cwInclude && !gEl._cwInclude.checked) return null;
  const x = readNum(gEl.querySelector("[data-cw-x]")), y = readNum(gEl.querySelector("[data-cw-y]"));
  if (x === null && y === null && !required) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error(label + " · Enter schematic X and Y in feet.");
  const p = { x, y };
  const nm = gEl.querySelector("[data-cw-name]")?.value.trim();
  if (nm) p.name = nm;
  const d = readDepth(gEl.querySelector("[data-cw-depth]"), label);
  if (d !== null) p.depthFt = d;
  return p;
}
async function saveEditor() {
  try {
    setMsg("");
    const name = editorParts.name.value.trim();
    if (!name) throw Error("Enter a well name.");
    const totalDepthFt = readDepth(editorParts.total, "Total depth");
    const surface = readGroup(editorParts.surface, "Surface", true);
    const kop = readGroup(editorParts.kop, "KOP", false);
    const pts = [...editorParts.pointsBox.querySelectorAll("[data-cw-group]")]
      .map((gEl, i) => readGroup(gEl, "Point " + (i + 1), true)).filter(Boolean);
    const bottom = readGroup(editorParts.bottom, "Bottom hole", false);
    const old = editingId ? records.find(r => r.id === editingId) : null;
    const rec = { id: old?.id || "cw" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, surface, kop, pathPoints: pts, bottom };
    setMsg("Sampling formations…");
    // Whole-well list (Part 6 pattern): sampled at the surface point.
    if (totalDepthFt !== null) {
      rec.totalDepthFt = totalDepthFt;
      rec.formations = old && old.totalDepthFt === totalDepthFt &&
        old.surface.x === surface.x && old.surface.y === surface.y && old.formations !== undefined
        ? old.formations : await sampleAt(surface.x, surface.y, totalDepthFt);
      rec.formationsBasis = BASIS;
    }
    // Per-point lists (Part 7 pattern): correspondence by point key / travel-order index.
    const oldNodes = old ? pathNodes(old) : [];
    for (const n of pathNodes(rec)) {
      if (n.depthFt == null) continue;
      const o = oldNodes.find(q => q.key === n.key);
      const target = nodeOf(rec, n.key);
      target.formations = o && o.depthFt === n.depthFt && o.x === n.x && o.y === n.y && o.formations !== undefined
        ? o.formations : await sampleAt(n.x, n.y, n.depthFt);
    }
    if (pathNodes(rec).some(n => n.depthFt != null)) rec.pointFormationsBasis = BASIS;
    const cleaned = cleanRecord(rec);
    if (!cleaned) throw Error("The well could not be saved.");
    if (old) records = records.map(r => r.id === old.id ? cleaned : r); else records.push(cleaned);
    selectedId = cleaned.id;
    persist(); closeEditor(); renderList(); renderDetail(); repaint();
    setMsg("Saved " + cleaned.name + ".");
  } catch (err) { setMsg(err.message || String(err)); }
}

// ---------------- canvas hooks (called from contour.js) ----------------
function hueOf(key) { try { return window.NMFormationColors.get(key).hex; } catch { return "#12565f"; } }
window.NMContourWellsClick = ({ xy, screen, mode, toScreen }) => {
  if (mode !== "ref") {
    if (armedKey) setMsg("Schematic wells are placed in the Schematic feet view. Switch Coordinate view to “Schematic feet (as modeled)” to place this point.");
    return false;
  }
  if (armedKey && !editorEl.hidden) {
    const gEl = editorEl.querySelector('[data-cw-group="' + armedKey + '"]');
    if (gEl) {
      gEl.querySelector("[data-cw-x]").value = Math.round(xy[0] * 100) / 100;
      gEl.querySelector("[data-cw-y]").value = Math.round(xy[1] * 100) / 100;
      gEl.querySelector("[data-cw-place]").textContent = "Place by click";
      armedKey = null; setMsg("Point placed at schematic X " + fmt(xy[0]) + " ft · Y " + fmt(xy[1]) + " ft.");
      return true;
    }
    armedKey = null;
  }
  if (screen && toScreen) {
    for (const r of records) for (const n of pathNodes(r)) {
      const p = toScreen(n.x, n.y);
      if (Math.hypot(p[0] - screen[0], p[1] - screen[1]) <= 11) {
        selectedId = r.id; renderList(); renderDetail(); repaint();
        detailEl.scrollIntoView({ block: "nearest" });
        return true;
      }
    }
  }
  return false;
};
window.NMContourWellsDraw = ({ g, project, W, H, mode, camera }) => {
  if (mode !== "ref" || !camera) return;
  const labelsOn = camera.s >= camera.base * 2;
  const vis = (p, pad = 60) => p[0] >= -pad && p[0] <= W + pad && p[1] >= -pad && p[1] <= H + pad;
  const label = (x, y, text, hex, align = "left") => {
    g.font = "11px system-ui"; g.textAlign = align; g.lineWidth = 3; g.strokeStyle = "#fbfdfa";
    g.strokeText(text, x, y); g.fillStyle = "#1c2f3d"; g.fillText(text, x, y);
    g.beginPath(); g.arc(align === "left" ? x - 7 : x + 7, y - 3.5, 3.4, 0, 2 * Math.PI); g.fillStyle = hex; g.fill();
    g.lineWidth = 1; g.strokeStyle = "#fff"; g.stroke();
  };
  for (const r of records) {
    const nodes = pathNodes(r), pts = nodes.map(n => project(n.x, n.y));
    const isSel = r.id === selectedId;
    if (nodes.length > 1) {
      g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p));
      g.strokeStyle = isSel ? "#cc521d" : "#12565f"; g.lineWidth = isSel ? 2.6 : 2; g.stroke();
      if (settings.arrows) for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
        if (L < 14) continue; const ux = dx / L, uy = dy / L, s = 8;
        g.beginPath(); g.moveTo(mx, my);
        g.lineTo(mx - s * ux - s * 0.45 * uy, my - s * uy + s * 0.45 * ux);
        g.moveTo(mx, my);
        g.lineTo(mx - s * ux + s * 0.45 * uy, my - s * uy - s * 0.45 * ux);
        g.strokeStyle = isSel ? "#cc521d" : "#12565f"; g.lineWidth = 2; g.stroke();
      }
    }
    nodes.forEach((n, i) => {
      const p = pts[i]; if (!vis(p)) return;
      g.lineWidth = 2; g.strokeStyle = "#fff";
      if (n.key === "kop") { g.beginPath(); g.rect(p[0] - 5.5, p[1] - 5.5, 11, 11); g.fillStyle = "#7a4a12"; g.fill(); g.stroke(); }
      else if (n.key === "bottom") {
        g.beginPath(); g.moveTo(p[0], p[1] - 7); g.lineTo(p[0] + 7, p[1]); g.lineTo(p[0], p[1] + 7); g.lineTo(p[0] - 7, p[1]); g.closePath();
        g.fillStyle = "#122c50"; g.fill(); g.stroke();
      } else if (n.key === "surface") {
        g.beginPath(); g.arc(p[0], p[1], 6, 0, 2 * Math.PI); g.fillStyle = "#12565f"; g.fill(); g.stroke();
      } else {
        g.beginPath(); g.arc(p[0], p[1], 5, 0, 2 * Math.PI); g.fillStyle = "#fff"; g.fill();
        g.lineWidth = 2; g.strokeStyle = "#12565f"; g.stroke();
      }
      if (isSel) { g.beginPath(); g.arc(p[0], p[1], 11, 0, 2 * Math.PI); g.strokeStyle = "#cc521d"; g.lineWidth = 1.6; g.stroke(); }
      if (labelsOn && n.name) label(p[0] + 16, p[1] - 8, n.name, "#12565f");
      // Per-point shown formations (Part 10 fix): EVERY checked formation
      // is labeled at its point, stacked downward shallow-to-deep,
      // mirroring the whole-well labeled stack below — so each checkbox
      // has an independent, visible effect at its point. (The Part 7
      // pattern labeled only the deepest shown formation here, which
      // left non-deepest checkboxes with no visible effect.)
      if (labelsOn && n.depthFt != null && n.formations?.length) {
        const shown = n.formations.filter(f => f.show);
        shown.forEach((f, i) => label(p[0] + 16, p[1] + 16 + i * 18, f.name + " · " + fmt(f.topFt) + " ft", hueOf(f.key)));
      }
    });
    // Whole-well formation display at the surface (Part 6 pattern).
    if (r.totalDepthFt != null && r.formations?.length) {
      const shown = r.formations.filter(f => f.show), sp = pts[0];
      if (shown.length && vis(sp)) {
        if (!labelsOn) shown.forEach((f, i) => {
          const a = 2 * Math.PI * i / shown.length;
          g.beginPath(); g.arc(sp[0] + 11 * Math.cos(a), sp[1] + 11 * Math.sin(a), 3, 0, 2 * Math.PI);
          g.fillStyle = hueOf(f.key); g.fill(); g.lineWidth = 1; g.strokeStyle = "#fff"; g.stroke();
        });
        else {
          let dir = 1;
          if (nodes.length > 1) { const q = pts[1]; if (q && q[0] > sp[0]) dir = -1; }
          shown.forEach((f, i) => label(sp[0] + dir * 16, sp[1] - 10 - i * 18, f.name + " · " + fmt(f.topFt) + " ft", hueOf(f.key), dir > 0 ? "left" : "right"));
        }
      }
    }
  }
};

// ---------------- init ----------------
function init() {
  const root = document.getElementById("nm-contour");
  const railEl = root?.querySelector(".ct-rail");
  if (!railEl) return false;
  rail = railEl;
  const style = document.createElement("style"); style.textContent = css; document.head.append(style);
  const panel = e(rail, "section", null, "cw-panel"); panel.id = "cwPanel";
  e(panel, "h2", "Schematic wells");
  e(panel, "p", "Wells placed in this workbench use schematic feet (the modeled frame) and show only in the Schematic feet view. They have no geographic position: no latitude/longitude, state-plane or PLSS values are shown for them, and they are stored separately from the main map's wells.", "cw-note");
  listEl = e(panel, "div", null, "cw-list");
  const addBtn = b(panel, "Add well", () => openEditor(null)); addBtn.dataset.cwAdd = "";
  const aRow = e(panel, "label", null, "cw-row");
  arrowsBox = e(aRow, "input"); arrowsBox.type = "checkbox"; arrowsBox.checked = settings.arrows;
  arrowsBox.dataset.cwArrows = "";
  e(aRow, "span", "Direction arrows (schematic wells)");
  arrowsBox.onchange = () => { settings.arrows = arrowsBox.checked; persistSettings(); repaint(); };
  editorEl = e(panel, "div", null, "cw-editor"); editorEl.hidden = true;
  detailEl = e(panel, "div", null, "cw-detail"); detailEl.hidden = true;
  msgEl = e(panel, "p", "", "cw-msg"); msgEl.setAttribute("role", "status");
  renderList(); renderDetail();
  return true;
}
if (!init()) {
  const obs = new MutationObserver(() => { if (init()) obs.disconnect(); });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => obs.disconnect(), 30000);
}
})();
