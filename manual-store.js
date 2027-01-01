/* Manual source for the existing Wells inventory. Keys never participate in API joins. */
(function (global) {
  "use strict";
  const key = "ca_manual_wells_v2";
  const idPattern = /^(?:mw[0-9a-f]{32}|LOCAL-\d+)$/;
  const validPoint = p => Number.isFinite(p?.lat) && Math.abs(p.lat) <= 90 &&
    Number.isFinite(p?.lng) && Math.abs(p.lng) <= 180;
  // Do not fill in missing fields on v1 pairs. Both the map and the detail
  // panel walk the saved order, even when the path doubles back on itself.
  function pathNodes(r) {
    const nodes = [{kind:"surface", pointKey:"surface", label:"Surface", point:r,
      depthFt:r.surfaceDepthFt, formations:r.surfaceFormations}];
    function add(kind, label, point, pointKey=kind) {
      nodes.push({kind, pointKey, label, point, depthFt:point.depthFt, formations:point.formations});
    }
    if (r.kop) add("kop", "KOP", r.kop);
    (r.pathPoints || []).forEach((point,i) => {
      const label = "Point " + (i+1) + (point.label ? " · " + point.label : "");
      add("point", label, point, "point-" + i);
    });
    if (r.bottom) add("bottom", "Bottom hole", r.bottom);
    return nodes;
  }
  // Only normalize the parsed copy. An unreadable optional sample must not
  // disable the inventory or turn into an empty (successfully sampled) list.
  function checkDepth(point, depthKey="depthFt", listKey="formations") {
    const depth = point[depthKey], list = point[listKey];
    if (!Number.isFinite(depth) || depth <= 0) {
      delete point[depthKey];
      delete point[listKey];
      return false;
    }
    const keys = new Set();
    if (!Array.isArray(list) || !list.every(f => {
      if (!f || typeof f.key !== "string" || !f.key || keys.has(f.key)) return false;
      keys.add(f.key);
      return typeof f.name === "string" && f.name &&
        Number.isFinite(f.topFt) && f.topFt > 0 && f.topFt <= depth &&
        (f.psi === null || Number.isFinite(f.psi)) && typeof f.psiStatus === "string" &&
        typeof f.reported === "boolean" && typeof f.show === "boolean";
    })) point[listKey] = null;
    return true;
  }
  function checkSamples(r) {
    if (!checkDepth(r, "totalDepthFt") || typeof r.formationsBasis !== "string") delete r.formationsBasis;
    let hasDepth = checkDepth(r, "surfaceDepthFt", "surfaceFormations");
    for (const point of [r.kop, ...(r.pathPoints || []), r.bottom]) {
      if (point && checkDepth(point)) hasDepth = true;
    }
    if (!hasDepth || typeof r.pointFormationsBasis !== "string") delete r.pointFormationsBasis;
  }
  // Keep Round 1 local annotations. Retain their identifiers for saved lists.
  const oldRows=manual.filter(r=>r.local&&!r.manual).map(r=>{
    const oldPoint=([lat,lng])=>({lat,lng,fields:{lat,lng},method:"WGS 84",sectionKey:"",county:""});
    const pts=(r.path||[]).map(oldPoint);
    return {id:r.id,source:"MANUAL",lat:r.y,lng:r.x,surface:{lat:r.y,lng:r.x},method:"WGS 84",
      name:r.name,operator:r.operator||"",number:"",status:"Local",api:"",apd:"",notes:"",
      sectionKey:"",county:"",pathType:"multi-point",bottom:pts.pop()||null,pathPoints:pts};
  });
  function read() {
    const records = JSON.parse(localStorage.getItem(key) ?? JSON.stringify(oldRows));
    const seen = new Set();
    if (!Array.isArray(records) || records.some(r => {
      if (!validPoint(r) || !idPattern.test(r.id) || seen.has(r.id) || r.source !== "MANUAL" ||
          !["name","operator","number","status","api","apd","notes","sectionKey","county"]
            .every(k => typeof r[k] === "string") || (r.bottom && !validPoint(r.bottom)) ||
          (r.kop != null && !validPoint(r.kop)) ||
          (r.pathPoints != null && (!Array.isArray(r.pathPoints) ||
            !r.pathPoints.every(p => validPoint(p) && (p.label == null || typeof p.label === "string"))))) return true;
      checkSamples(r);
      seen.add(r.id);
      return false;
    })) throw Error("Manual records could not be read. Existing storage has been preserved.");
    return records;
  }
  function setStatus(p) {
    const r=p.manual, api=api8(r.api||"");
    const row=api&&apiMap.get(api);
    p.official=row&&!row.local?{status:row.status,api}:null;
    p.status=p.official?.status|| (r.status==="APD / permitted"?"New":r.status)||"Local";
  }
  const shownStatus=p=>p.official?.status||p.manual.status;
  function asPoint(r) {
    const parts=r.sectionKey.split(" ");
    const p={id:r.id,layer:"well",local:true,source:"MANUAL",x:r.lng,y:r.lat,
      name:[r.name,r.number].filter(Boolean).join(" "),operator:r.operator,county:r.county,
      town:parts.length===4?parts.slice(0,3).join(" "):"",section:parts[3]||"",
      spud:r.spudDate||null,permit:r.apdApprovalDate||null,type:"Local",directional:null,
      path:pathNodes(r).slice(1).map(({point})=>[point.lat,point.lng]),manual:r};
    setStatus(p);
    return p;
  }
  let points = [], loadError = "";
  try { points = read().map(asPoint); }
  catch (err) { loadError = err.message; }
  if(!loadError) {
    manual=points.slice();
    // Preserve Round 1 local entries independently of map preference resets.
    try {
      if(oldRows.length && localStorage.getItem(key)===null)
        localStorage.setItem(key,JSON.stringify(points.map(p=>p.manual)));
    } catch { loadError="Unable to migrate existing records. Check available browser storage."; }
  }
  function commit(previous, value) {
    if (loadError) throw Error(loadError);
    const rows = read();
    if (JSON.stringify(rows) !== JSON.stringify(points.map(p => p.manual)))
      throw Error("Records changed in another view. Reload before saving.");
    const index = previous ? rows.findIndex(r => r.id === previous.id) : -1;
    if (previous && (index < 0 || points[index].manual !== previous))
      throw Error("This record has changed. Reopen the well.");
    if (!previous && !value) throw Error("Choose a manual record first.");
    const id = previous?.id || "mw" + Array.from(crypto.getRandomValues(new Uint8Array(16)),
      b => b.toString(16).padStart(2, "0")).join("");
    const point = value ? asPoint({...value, id, source:"MANUAL"}) : null;
    const next = points.slice();
    if (!point) next.splice(index, 1);
    else if (previous) next[index] = point;
    else next.push(point);
    // Do not change the in-memory inventory when the browser rejects a write.
    try { localStorage.setItem(key, JSON.stringify(next.map(p => p.manual))); }
    catch { throw Error("Unable to save locally. Check browser storage and available space."); }
    points = next;
    return point;
  }
  // A null target selects the whole well. An unknown point key resolves to
  // undefined and must never fall back to the well's independent list.
  function updateShown(r, target, show, matches=()=>true) {
    const index = points.findIndex(p => p.manual === r), point = points[index];
    const list = target === null ? r?.formations : target?.formations;
    if (!point || typeof show !== "boolean" || !list?.some(matches))
      throw Error("This record has changed. Reopen the well.");
    const formations = list.map(f => matches(f) ? {...f, show} : f);
    const next = {...r};
    if (target === null) next.formations = formations;
    else if (target.kind === "surface") next.surfaceFormations = formations;
    else if (target.kind === "point") {
      next.pathPoints = r.pathPoints.map(p => p === target.point ? {...p, formations} : p);
    } else next[target.kind] = {...target.point, formations};
    commit(r, next);
    // Only visibility changed. Keep the live references used by the map and
    // both detail panels, and update them only after storage has accepted it.
    list.forEach((f,i) => {f.show = formations[i].show;});
    points[index] = point;
    return point;
  }
  function setFormationShown(r, formationKey, show) {
    return updateShown(r, null, show, f => f.key === formationKey);
  }
  function setFormationsShown(r, show) {
    return updateShown(r, null, show);
  }
  function setPointFormationShown(r, pointKey, formationKey, show) {
    return updateShown(r, pathNodes(r).find(n => n.pointKey === pointKey), show, f => f.key === formationKey);
  }
  function setPointFormationsShown(r, pointKey, show) {
    return updateShown(r, pathNodes(r).find(n => n.pointKey === pointKey), show);
  }
  global.NMManualWells = {key, points:() => points.slice(), commit, shownStatus, refreshStatus:() => points.forEach(setStatus), setFormationShown, setFormationsShown,
    setPointFormationShown, setPointFormationsShown, loadError, pathNodes,
    label:r => ["MANUAL", r.apd && "APD " + r.apd, r.api && "API " + r.api].filter(Boolean).join(" · ")};
})(window);
