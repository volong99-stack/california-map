/* 2D map panel/layer controls (fresh code, UI only — no geology, no data changes).
 *  1. Production toggle: removes / restores the gridded production cells layer
 *     (state.layers[state.grid]) and re-applies its shading on restore.
 *  2. Side panel drag handle (220–640 px, double-click resets, map reflows live).
 */
(()=>{"use strict";
const MIN_W=220,MAX_W=640;
function css(){
 if(document.getElementById("m2p-style"))return;
 const s=document.createElement("style");s.id="m2p-style";s.textContent=
  "#m2p-side-handle{flex:0 0 7px;cursor:col-resize;background:linear-gradient(90deg,#e6e0d3,#cfc7b6 45%,#e6e0d3);border-left:1px solid #d8d2c4;border-right:1px solid #bdb4a2;touch-action:none;z-index:500}"+
  "#m2p-side-handle:hover,#m2p-side-handle.dragging{background:#a99f8a}"+
  "@media(max-width:620px){#m2p-side-handle{display:none}}";
 document.head.append(s);
}
function mount({map,getState,styleGrid}){
 css();
 const $=id=>document.getElementById(id);
 const store=window.NMMapStates.map2d,saved=store.read("layout");
 // 1. Production (gridded cells)
 const prod=$("lyProduction");
 const gridLayer=()=>{const s=getState();return s?.layers?.[s.grid]||null;};
 const isGrid=l=>{const s=getState();return !!l&&(l===s?.layers?.sections||l===s?.layers?.townships);};
 function syncProduction(){
  const l=gridLayer();if(!l)return;
  if(prod.checked){if(!map.hasLayer(l))l.addTo(map);styleGrid?.();}
  else if(map.hasLayer(l))map.removeLayer(l);
 }
 prod?.addEventListener("change",syncProduction);
 // Grid scope changes re-add the grid layer; keep it off while Production is off.
 map.on("layeradd",e=>{if(prod&&!prod.checked&&isGrid(e.layer))setTimeout(()=>{if(!prod.checked&&map.hasLayer(e.layer))map.removeLayer(e.layer);},0);});
 // 2. Side panel handle
 const side=$("side");
 if(side&&!$("m2p-side-handle")){
  const h=document.createElement("div");h.id="m2p-side-handle";h.setAttribute("role","separator");h.setAttribute("aria-orientation","vertical");
  h.setAttribute("aria-label","Resize side panel (drag; double-click resets)");h.title="Drag to resize the side panel; double-click resets";h.tabIndex=0;
  side.after(h);
  let st=null,raf=0;
  const setWidth=w=>{w=Math.round(Math.max(MIN_W,Math.min(MAX_W,w)));side.style.width=side.style.minWidth=side.style.maxWidth=w+"px";h.setAttribute("aria-valuenow",String(w));};
  const apply=w=>{setWidth(w);cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>map.invalidateSize({pan:false}));};
  // Boot sizes the map once the legend and other drawing dependencies are ready.
  if(Number.isFinite(saved.sideWidth))setWidth(saved.sideWidth);
  const rememberWidth=()=>store.save("layout",{sideWidth:parseInt(side.style.width,10)||null});
  h.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();st={id:e.pointerId,x:e.clientX,w:side.getBoundingClientRect().width};h.setPointerCapture(e.pointerId);h.classList.add("dragging");});
  h.addEventListener("pointermove",e=>{if(st&&st.id===e.pointerId)apply(st.w+e.clientX-st.x);});
  const end=e=>{if(st&&st.id===e.pointerId){st=null;h.classList.remove("dragging");rememberWidth();map.invalidateSize({pan:false});}};
  h.addEventListener("pointerup",end);h.addEventListener("pointercancel",end);
  h.addEventListener("dblclick",()=>{side.style.width=side.style.minWidth=side.style.maxWidth="";h.removeAttribute("aria-valuenow");rememberWidth();requestAnimationFrame(()=>map.invalidateSize({pan:false}));});
  h.addEventListener("keydown",e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();apply(side.getBoundingClientRect().width+(e.key==="ArrowRight"?20:-20));rememberWidth();}});
 }
 return {status:()=>({production:prod?.checked,gridOnMap:!!gridLayer()&&map.hasLayer(gridLayer()),sideWidth:side?.getBoundingClientRect().width})};
}
window.NMMap2DPanels={mount};
})();
