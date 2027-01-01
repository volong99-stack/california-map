"use strict";
let nmAreaArmed=false;
map.createPane("nmClickPin").style.zIndex="651";
L.control.scale({metric:true,imperial:true}).addTo(map);
window.NMMap2DPanelsUI=NMMap2DPanels.mount({map,getState:()=>({layers:{}}),styleGrid:draw});
(()=>{
 const box=map.getContainer(),control=L.control({position:"topleft"}),button=document.createElement("button");
 button.type="button";button.id="nmAreaButton";button.textContent="Select area";button.setAttribute("aria-pressed","false");
 button.title="Drag a rectangle to add the wells, leases and cases of the layers that are on to your lists. Esc cancels";
 control.onAdd=()=>{const bar=L.DomUtil.create("div","leaflet-bar nm-area-tool");bar.append(button);L.DomEvent.disableClickPropagation(bar);return bar;};
 control.addTo(map);
 let start=null,rect=null,down=false; // down outlives an Esc, so the end of that drag is not taken for a map click
 const drop=()=>{start=null;if(rect){map.removeLayer(rect);rect=null;}};
 function arm(on){
  if(on===nmAreaArmed)return;
  nmAreaArmed=on;drop();stopHover();
  button.setAttribute("aria-pressed",String(on));
  for(const handler of [map.dragging,map.boxZoom])on?handler.disable():handler.enable();
  box.style.touchAction=on?"none":"";
 }
 // The pointer position, kept inside the map: nothing out of view is selected.
 const at=e=>{const p=map.mouseEventToContainerPoint(e),s=map.getSize();return map.containerPointToLatLng([Math.max(0,Math.min(s.x,p.x)),Math.max(0,Math.min(s.y,p.y))]);};
 button.onclick=()=>arm(!nmAreaArmed);
 document.addEventListener("keydown",e=>{if(e.key==="Escape")arm(false);});
 box.addEventListener("pointerdown",e=>{
  if(!nmAreaArmed||!e.isPrimary||e.button!==0||!(e.target===box||e.target.closest(".leaflet-map-pane")))return;
  down=true;start={x:e.clientX,y:e.clientY,latlng:at(e)};
  box.setPointerCapture(e.pointerId);
 });
 box.addEventListener("pointermove",e=>{
  if(!start||!e.isPrimary||(!rect&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<4))return;
  const bounds=L.latLngBounds(start.latlng,at(e));
  if(rect)rect.setBounds(bounds);
  else rect=L.rectangle(bounds,{pane:"nmClickPin",interactive:false,color:"#125565",weight:2,dashArray:"5 4",fillColor:"#197282",fillOpacity:.12}).addTo(map);
 });
 function finish(e){
  if(!down||!e.isPrimary)return;
  down=false;
  // Plain taps still reach the point tools while Select area is armed.
  if(start&&!rect&&e.type==="pointerup"&&(nmCoordinateClick||nmAngleClick)){drop();return;}
  // The browser sends a click after the drag. It must not open the click panel.
  const stop=x=>x.stopImmediatePropagation();
  box.addEventListener("click",stop,true);setTimeout(()=>box.removeEventListener("click",stop,true),0);
  const bounds=e.type==="pointerup"&&rect?.getBounds();
  drop();
  if(!bounds)return; // a plain click or a cancelled drag selects nothing
  arm(false);nmSelectArea(bounds);
 }
 box.addEventListener("pointerup",finish);box.addEventListener("pointercancel",finish);
})();

(function(root){
function css(){
 if(document.getElementById("mcp-style"))return;
 const s=document.createElement("style");s.id="mcp-style";s.textContent=
 "#map.leaflet-container,#map.leaflet-grab,#map .leaflet-pane,#map .leaflet-interactive,.leaflet-dragging #map.leaflet-grab,.leaflet-dragging #map .leaflet-grab,.leaflet-dragging #map .leaflet-interactive{cursor:crosshair!important}"+
 "#map .leaflet-control-container,#map .leaflet-control-container *{cursor:auto!important}"+
 "#map .leaflet-control a,#map .leaflet-control button,#map .leaflet-control label,#map .leaflet-control input,#map .leaflet-control select,#map .leaflet-control-layers-toggle{cursor:pointer!important}"+
 "#map .nm-geologic-tools,#map .nm-geologic-tools *{cursor:auto!important}#map .nm-geologic-tools button,#map .nm-geologic-tools select{cursor:pointer!important}"+
 ".wb-canvas,.nm-formation-3d{cursor:crosshair}"+
 "#mcp-panel td,#mcp-panel .mcp-item{overflow-wrap:anywhere}#mcp-panel table{table-layout:fixed}"+
 "#mcp-own-legend{margin:2px 0 6px 22px;font-size:11.5px;color:#444}#mcp-own-legend[hidden]{display:none}"+
 "#mcp-own-legend .sw{display:inline-block;width:11px;height:11px;border:1px solid #0003;border-radius:2px;margin-right:4px;vertical-align:-1px}"+
 "#mcp-own-legend .row{display:flex;align-items:center;gap:3px;margin:1px 0}#mcp-own-legend .row.absent{color:#8a8a8a}#mcp-own-legend label.row{cursor:pointer}"+
 "#mcp-own-legend .prov{margin-top:3px;color:#6b7280;font-size:10.5px;line-height:1.35}"+
 "#mcp-panel{position:fixed;z-index:1150;width:360px;max-width:calc(100vw - 20px);max-height:72vh;display:flex;flex-direction:column;background:#fff;border:1px solid #9fb3c2;border-radius:7px;box-shadow:0 4px 16px #17364a55;font:12.5px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1c2733;cursor:auto}"+
 "#mcp-panel[hidden]{display:none}"+
 "#mcp-panel .mcp-head{display:flex;align-items:center;gap:6px;padding:5px 8px;background:#1f4a5e;color:#fff;border-radius:6px 6px 0 0;cursor:grab;user-select:none;touch-action:none}#mcp-panel .mcp-head.is-dragging{cursor:grabbing}"+
 "#mcp-panel .mcp-head strong{font-size:12.5px}#mcp-panel .mcp-head small{opacity:.85;margin-left:auto;font-size:10.5px}"+
 "#mcp-panel .mcp-close{cursor:pointer;background:transparent;border:1px solid #ffffff80;color:#fff;border-radius:4px;font:600 13px system-ui;line-height:1;padding:2px 6px}"+
 "#mcp-panel .mcp-body{overflow:auto;padding:6px 9px 9px}"+
 "#mcp-panel section{border-bottom:1px solid #e5dfd0;padding:5px 0}#mcp-panel section:last-child{border-bottom:0}"+
 "#mcp-panel h4{margin:0 0 3px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#7a7261}"+
 "#mcp-panel table{border-collapse:collapse;width:100%}#mcp-panel td{padding:1px 4px 1px 0;vertical-align:top}#mcp-panel td:first-child{color:#6b7280;width:38%}"+
 "#mcp-panel .mcp-item{display:block;width:100%;text-align:left;margin:3px 0;padding:4px 6px;border:1px solid #ddd6c6;border-radius:5px;background:#fbfaf7;cursor:pointer;font:inherit;color:inherit}"+
 "#mcp-panel .mcp-item:hover{background:#eef4ee}#mcp-panel .mcp-item b{display:block}#mcp-panel .mcp-item:disabled{cursor:default;color:inherit;border:0;background:transparent;padding:0}"+
 "#mcp-panel .mcp-item[aria-expanded]::after{content:'Show record \\25BE';font-size:11px;color:#1f5f86}#mcp-panel .mcp-item[aria-expanded=true]::after{content:'Hide record \\25B4'}"+
 "#mcp-panel .mcp-row{margin:3px 0}#mcp-panel a{color:#1f5f86}#mcp-panel .mcp-srp{display:inline-block;margin:0 0 3px 7px;font-weight:600}"+
 "#mcp-panel .mcp-detail{margin:0 0 5px;padding:4px 7px;border-left:3px solid #1f4a5e;background:#f3f7f9;font-size:12px}#mcp-panel .mcp-detail[hidden]{display:none}#mcp-panel .mcp-detail input{max-width:130px}"+
 "#mcp-panel .mcp-none{color:#6b7280;font-style:italic}#mcp-panel .mcp-dca{margin:2px 0 3px;padding:3px 6px;background:#eef5fa;border-left:3px solid #276592;font-size:11.5px}"+
 "#mcp-panel .mcp-dca button{margin-top:3px}#mcp-panel .mcp-note{color:#6b7280;font-size:11px}#mcp-panel .sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;border:1px solid #0003}";
 document.head.append(s);}
css();
 const st=document.createElement("style");st.textContent=
  ".nm-plss-label{pointer-events:none!important;white-space:nowrap;font:600 11px/1.1 system-ui,sans-serif;color:#2b3440;text-shadow:0 0 2px #fff,0 0 2px #fff,0 0 3px #fff;text-align:center}"+
  ".nm-plss-label.twp{font-size:13px;color:#7a1f1f;letter-spacing:.02em}.nm-plss-label.full{font-size:10.5px}"+
  "#map.nm-own-basemap{background:#f4f1ea}"+
  "#nm-legend-card{position:absolute;right:58px;top:10px;z-index:1000;width:250px;max-height:60vh;overflow:auto;background:#fff;border:1px solid #9fb3c2;border-radius:7px;box-shadow:0 3px 12px #17364a40;font:11.5px/1.35 system-ui,sans-serif;color:#1c2733}"+
  "#nm-legend-card .lg-head{display:flex;align-items:center;gap:6px;padding:4px 8px;background:#1f4a5e;color:#fff;border-radius:6px 6px 0 0;cursor:move;user-select:none;touch-action:none;font-weight:600}"+
  "#nm-legend-card .lg-head button{margin-left:auto;font-size:10.5px;cursor:pointer}#nm-legend-card.collapsed .lg-body{display:none}"+
  "#nm-legend-card .lg-body{padding:5px 8px 7px}#nm-legend-card .lg-layer{margin:4px 0 6px}#nm-legend-card .lg-title{font-weight:650;color:#3a4a55;margin-bottom:2px}"+
  "#nm-legend-card .lg-row{display:flex;align-items:center;gap:5px;margin:1px 0}#nm-legend-card .sw{display:inline-block;width:12px;height:12px;border:1px solid #0004;border-radius:2px;flex:0 0 12px}"+
  "#nm-legend-card .sw.line{height:0;border:0;border-top:2px solid;border-radius:0}#nm-legend-card .sw.dot{border-radius:50%}#nm-legend-card .lg-note{color:#6b7280;font-size:10.5px}";
 document.head.append(st);
 const card=document.createElement("section");card.id="nm-legend-card";card.setAttribute("aria-label","Map legend");
 const head=document.createElement("div");head.className="lg-head";head.textContent="Legend";
 const tgl=document.createElement("button");tgl.type="button";tgl.textContent="Collapse";tgl.dataset.noDrag="";head.append(tgl);
 const body=document.createElement("div");body.className="lg-body";card.append(head,body);
 map.getContainer().append(card);
 L.DomEvent.disableClickPropagation(card);L.DomEvent.disableScrollPropagation(card);
 const prefs=root.NMMapStates.map2d;
 function collapse(on){card.classList.toggle("collapsed",on);tgl.textContent=on?"Expand":"Collapse";}
 collapse(prefs.read("legend").collapsed===true);
 tgl.onclick=()=>{const collapsed=!card.classList.contains("collapsed");collapse(collapsed);prefs.save("legend",{collapsed});};
 rememberPane(card,head,"legend");
 function renderLegend(){
  const m=model();body.replaceChildren();card.dataset.layers=m.map(x=>x.id).join(",");
  if(!m.length){const n=document.createElement("div");n.className="lg-note";n.textContent="No legend layers are on.";body.append(n);}
  for(const layer of m){
   const blk=document.createElement("div");blk.className="lg-layer";blk.dataset.layer=layer.id;if(layer.breaks)blk.dataset.breaks=JSON.stringify(layer.breaks);
   const t=document.createElement("div");t.className="lg-title";t.textContent=layer.title;blk.append(t);
   for(const e of layer.entries){const r=document.createElement("div");r.className="lg-row";const sw=document.createElement("span");
    sw.className="sw"+(e.kind==="line"?" line":e.kind==="dot"?" dot":"");
    if(e.kind==="line")sw.style.borderTopColor=e.color;else if(e.kind==="band"){sw.style.width="60px";sw.style.flex="0 0 60px";sw.style.backgroundImage=e.gradient;}else sw.style.background=e.color;
    if(e.ring){sw.style.border="2px solid #111";}
    const lab=document.createElement("span");lab.textContent=e.label;r.append(sw,lab);blk.append(r);}
   body.append(blk);
  }
 }

 const model=()=>legendModel();
 window.NMMapExtras={renderLegend,legendModel:model};
})(window);

