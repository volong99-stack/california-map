const $ = id => document.getElementById(id);
// Each tab resolves lazy layers through its own immutable, verified edition.
const caLayerRoutes = Object.freeze(JSON.parse($("ca-version").textContent).routes);
// boot.js may request a saved overlay before the deferred checker runs.
// Only these overlays share a barrier. One resolution pins the entire tab.
const caPublished = (() => {
  const facilities = ["calgem-tanks", "calgem-pits", "calgem-settings"];
  const sources = {facilities};
  for (const name of ["claims","row","materials","nonenergy","acquisitions","lua","plans","notices"])
    sources[name] = ["mlrs-" + name];
  const layers = new Map(Object.keys(sources).map(k => ["data/" + k + ".js", k]));
  let finish, settled = false;
  const ready = new Promise(resolve => { finish = resolve; });
  function select(rows = new Map()) {
    if (settled) return false;
    settled = true;
    finish(rows);
    return true;
  }
  if (location.protocol !== "file:") {
    // Fail closed even when a deferred script is missing or never starts.
    const timer = setTimeout(() => select(), 47000);
    ready.then(() => clearTimeout(timer));
  }
  return {sources, layers, ready, select};
})();
function loadScript(src){
  if (location.protocol !== "file:" && caPublished.layers.has(src)) {
    return caPublished.ready.then(rows => {
      const name = caPublished.layers.get(src);
      if (!rows.has(name)) return loadInstalledScript(src);
      // Use the exact verified data. Never execute or refetch a proposed script.
      payloads[name] = Promise.resolve(rows.get(name));
      rows.delete(name);
    });
  }
  return loadInstalledScript(src);
}
function loadInstalledScript(src){
  return new Promise((res, rej)=>{
    const s=document.createElement("script"); s.src=caLayerRoutes[src] || src;
    s.onload=res; s.onerror=rej; document.body.appendChild(s); });
}

const map = L.map("map",{zoomSnap:0.25,preferCanvas:true,zoomAnimation:false}).fitBounds([[32.40,-124.55],[42.08,-114.1]],{padding:[18,18]});
const baseStreet = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
  {attribution:"\u00A9 Esri, HERE, Garmin, OpenStreetMap contributors", maxZoom:18}).addTo(map);
const baseSat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {attribution:"Imagery \u00A9 Esri, Maxar, Earthstar Geographics", maxZoom:18});
const nmNoBasemap=L.layerGroup();
if(!navigator.onLine && typeof baseStreet!=="undefined"){map.removeLayer(baseStreet);nmNoBasemap.addTo(map);}
const nmLayersControl=L.control.layers({"No basemap (offline)": nmNoBasemap, "Street map (Esri)": baseStreet, "Satellite (Esri)": baseSat}, null, {position:"topright"}).addTo(map);
function ramp(t){
  const stops=[[247,251,255],[198,219,239],[107,174,214],[33,113,181],[8,48,107]];
  t=Math.max(0,Math.min(1,t))*(stops.length-1);
  const i=Math.floor(t), f=t-i, a=stops[i], b=stops[Math.min(i+1,stops.length-1)];
  return `rgb(${a.map((c,k)=>Math.round(c+(b[k]-c)*f)).join(",")})`;
}
// Value bands of the 2D map. No colors live here: a position (0-1) on a layer's existing scale moves to the center of
// its band, one of 8 equal-width steps, and the layer's own ramp supplies the color there.
const NMMap2DBands=window.NMMap2DBands=Object.freeze({COUNT:8,
  on:()=>$('m2ColorTransitions').value==='8',
  index:t=>Math.max(0,Math.min(7,Math.floor(8*t))),
  center:i=>(i+.5)/8,
  gradient:colorAt=>"linear-gradient(90deg,"+Array.from({length:8},(_,i)=>colorAt((i+.5)/8)+" "+i*12.5+"% "+(i+1)*12.5+"%").join(",")+")"});
const gridColor=t=>ramp(NMMap2DBands.on()?NMMap2DBands.center(NMMap2DBands.index(t)):t);
