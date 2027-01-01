/* The editor owns one temporary handle. Saved wells use the native point canvas,
   filters, marker picker, click panel, bottom-hole renderer and export pipeline. */
(function () {
  "use strict";
  const store = window.NMManualWells, geo = window.NMManualPLSS;
  const editor = document.createElement("section");
  editor.id = "mw-editor";
  editor.hidden = true;
  editor.setAttribute("aria-labelledby","mw-title");
  const field = (key, label, hint="", extra="") =>
    `<label>${label}<input type="text" name="${key}" maxlength="140" placeholder="${hint}" ${extra}></label>`;
  const call = (prefix, axis, a, b) => `
    <div class="mw-call">
      ${field(prefix+axis+"Feet", "Feet from the "+(axis==="ns"?"North/South":"East/West")+" line", "ft", 'inputmode="decimal"')}
      <select aria-label="${prefix} ${a} or ${b} line" name="${prefix+axis}">
        <option>${a}</option><option>${b}</option>
      </select>
    </div>`;
  const block = prefix => `
    <label class="mw-county">Principal meridian<select name="${prefix}meridian">
      <option value="">Choose for PLSS calls</option><option value="MD">Mount Diablo</option><option value="SB">San Bernardino</option>
      <option value="H">Humboldt</option><option value="GSR">Gila and Salt River</option></select></label>
    <div class="mw-four">
      ${field(prefix+"ul","UL or lot no.","A–P / lot")}
      ${field(prefix+"section","Section","18")}
      ${field(prefix+"township","Township","26S")}
      ${field(prefix+"range","Range","21E")}
    </div>
    ${call(prefix,"ns","NORTH","SOUTH")}
    ${call(prefix,"ew","EAST","WEST")}
    <label class="mw-county">County<select name="${prefix}county"><option value="">From map</option><option>Alameda</option><option>Alpine</option><option>Amador</option><option>Butte</option><option>Calaveras</option><option>Colusa</option><option>Contra Costa</option><option>Del Norte</option><option>El Dorado</option><option>Fresno</option><option>Glenn</option><option>Humboldt</option><option>Imperial</option><option>Inyo</option><option>Kern</option><option>Kings</option><option>Lake</option><option>Lassen</option><option>Los Angeles</option><option>Madera</option><option>Marin</option><option>Mariposa</option><option>Mendocino</option><option>Merced</option><option>Modoc</option><option>Mono</option><option>Monterey</option><option>Napa</option><option>Nevada</option><option>Orange</option><option>Placer</option><option>Plumas</option><option>Riverside</option><option>Sacramento</option><option>San Benito</option><option>San Bernardino</option><option>San Diego</option><option>San Francisco</option><option>San Joaquin</option><option>San Luis Obispo</option><option>San Mateo</option><option>Santa Barbara</option><option>Santa Clara</option><option>Santa Cruz</option><option>Shasta</option><option>Sierra</option><option>Siskiyou</option><option>Solano</option><option>Sonoma</option><option>Stanislaus</option><option>Sutter</option><option>Tehama</option><option>Trinity</option><option>Tulare</option><option>Tuolumne</option><option>Ventura</option><option>Yolo</option><option>Yuba</option></select></label>
    <div class="mw-two">
      ${field(prefix+"lat","Latitude · WGS 84","35.030000")}
      ${field(prefix+"lng","Longitude · WGS 84","-119.930000")}
    </div>`;
  const EDITOR_NOTE = "CHECK · No formation-top surfaces or pressure estimates in this California release. Entered depths keep their stated basis.";
  const basisOptions = `
      <option value="unstated" selected>Basis not stated</option>
      <option value="MD">Measured depth (MD)</option>
      <option value="TVD">True vertical depth (TVD)</option>`;
  const pointDepth = prefix => `
    <div class="mw-point-depth">
      <div class="mw-two">
        ${field(prefix+"depth","Depth (ft)","Optional",`inputmode="decimal" aria-describedby="mw-basis-${prefix}"`)}
        <label>Depth basis<select name="${prefix}depthbasis">${basisOptions}</select></label>
      </div>
      <label class="mw-depthref" hidden>TVD reference (e.g. KB, ground level)<input type="text" name="${prefix}depthref" maxlength="80" placeholder="Optional"></label>
      <p id="mw-basis-${prefix}">${EDITOR_NOTE}</p>
    </div>`;
  const pathBlock = prefix => `
    <div class="mw-method" role="group" aria-label="Location method">
      <label><input type="radio" name="${prefix}mode" value="absolute" checked> PLSS / WGS 84</label>
      <label><input type="radio" name="${prefix}mode" value="relative"> Azimuth + distance</label>
    </div>
    <div class="mw-absolute">${block(prefix)}</div>
    <div class="mw-relative">
      <p class="mw-origin"></p>
      <div class="mw-two">
        ${field(prefix+"azimuth","Azimuth (°)","0–360",'inputmode="decimal"')}
        ${field(prefix+"distanceFeet","Distance (ft)","ft",'inputmode="decimal"')}
      </div>
      <output class="mw-result" aria-live="polite"></output>
    </div>
    ${pointDepth(prefix)}`;
  editor.innerHTML = `
    <header><div><small>CALIFORNIA &nbsp; / &nbsp; MANUAL</small><h2 id="mw-title">Add well by location</h2></div>
      <button type="button" id="mw-close" aria-label="Close without saving">×</button></header>
    <form autocomplete="off">
      <div class="mw-scroll">
        <fieldset><legend>Well information</legend>
          <div class="mw-two">
            ${field("operator","Operator Name")}
            ${field("name","Property (well) Name","","required")}
            ${field("number","Well Number")}
            ${field("elevation","Elevation (ft)","", 'inputmode="decimal"')}
            ${field("pool","Pool Name","Optional")}
            ${field("api","API Number","Optional")}
            ${field("apd","APD number","Optional")}
            <label>Status<select name="status"><option>APD / permitted</option>${[...new Set([...Object.keys(M.status),"Local"])].map(s=>"<option>"+s+"</option>").join("")}</select></label>
            <label>Spud Date (optional)<input type="date" name="spudDate"></label>
            <label>APD Approval Date (optional)<input type="date" name="apdApprovalDate"></label>
            ${field("totalDepth","Total Depth (ft)","Optional",'inputmode="decimal" aria-describedby="mw-depth-basis"')}
            <label>Depth basis<select name="totalDepthBasis">${basisOptions}</select></label>
            <p id="mw-depth-basis">${EDITOR_NOTE}</p>
            <label class="mw-depthref" hidden>TVD reference (e.g. KB, ground level)<input type="text" name="totalDepthRef" maxlength="80" placeholder="Optional"></label>
          </div>
        </fieldset>
        <fieldset id="mw-surface"><legend>10 &nbsp; Surface Location</legend>
          <p>Use footage calls or decimal coordinates. If you enter both, the map checks them within 150 ft.</p>
          ${block("surface")}
          ${pointDepth("surface")}
        </fieldset>
        <details id="mw-kop"><summary>KOP · Kickoff point &nbsp;·&nbsp; optional</summary>
          ${pathBlock("kop")}
          <button type="button" id="mw-clear-kop">Remove KOP</button>
        </details>
        <fieldset id="mw-path"><legend>Additional path points</legend>
          <p>Add points in travel order. Each azimuth starts at the previous point, even after reordering.</p>
          <datalist id="mw-plat-names">
            <option value="Penetration Point"></option>
            <option value="First Take Point"></option>
            <option value="Last Take Point"></option>
          </datalist>
          <div id="mw-points"></div>
          <button type="button" id="mw-add-point">+ Add path point</button>
        </fieldset>
        <details id="mw-bottom"><summary>11 &nbsp; Bottom Hole Location &nbsp;·&nbsp; optional</summary>
          ${pathBlock("bottom")}
          <button type="button" id="mw-clear-bottom">Remove bottom hole</button>
        </details>
        <label>Notes<textarea name="notes" maxlength="4000" rows="2"></textarea></label>
        <p>Stored in this browser only. Excluded from WellSTAR and federal determinations. Footage positions are estimates from mapped section lines. WellSTAR provides surface points only. Straight lines join user-entered positions. CHECK · No survey or proposed/actual status has been verified.</p>
      </div>
      <footer>
        <div id="mw-feedback" role="status"></div>
        <div class="mw-buttons">
          <button type="button" id="mw-cancel">Cancel</button>
          <button type="button" id="mw-place">Place on map</button>
          <button type="submit" id="mw-save" disabled>Save well</button>
        </div>
      </footer>
    </form>`;
  document.body.append(editor);
  // The header drags the panel. NMPaneDrag skips the header's buttons and
  // fields, clamps the panel to the viewport, and leaves left/top on the
  // editor element, so the position holds while the editor is hidden/shown.
  const editorHeader = editor.querySelector("header");
  if (window.NMPaneDrag && editorHeader) {
    editorHeader.title = "Drag to move this panel";
    editorHeader.style.cursor = "grab";
    editorHeader.style.touchAction = "none";
    window.NMPaneDrag.attachDrag(editor, editorHeader);
  }
  const form = editor.querySelector("form"), add = $("mw-add"), feedback = $("mw-feedback");
  const fieldOf = key => form.elements.namedItem(key);
  const get = key => fieldOf(key).value.trim();
  const surfaceFields = ["meridian","ul","section","township","range","nsFeet","ns","ewFeet","ew","county","lat","lng"];
  const headerFields = ["operator","name","number","elevation","totalDepth","pool","api","apd","status","spudDate","apdApprovalDate","notes"];
  const fmtPoint = p => p.lat.toFixed(7)+", "+p.lng.toFixed(7);
  const pointList = $("mw-points");
  let pointSerial = 0;
  let previous = null, draft = null, handle = null, adjustment = null;
  let reconciledNote = "";
  function status(message, error=false) {
    feedback.textContent = message;
    feedback.classList.toggle("mw-error",error);
  }
  function invalid(message) { throw new Error(message); }
  const numeric = v => /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v) && Number.isFinite(+v);
  // The location fields a saved record was loaded with, per location group.
  // Used on edit to tell which location method the user actually changed.
  function priorFor(prefix, group) {
    if (!previous) return null;
    if (prefix === "surface") return previous.surface || null;
    if (prefix === "kop") return previous.kop?.fields || null;
    if (prefix === "bottom") return previous.bottom?.fields || null;
    const row = group?.closest?.(".mw-point");
    const i = row ? [...pointList.children].indexOf(row) : -1;
    return i >= 0 ? previous.pathPoints?.[i]?.fields || null : null;
  }
  function pointFor(prefix, prior=null) {
    const a = Object.fromEntries(surfaceFields.map(k=>[k,get(prefix+k)]));
    const hasCalls = [a.section,a.township,a.range,a.nsFeet,a.ewFeet].some(Boolean);
    const hasCoords = !!(a.lat || a.lng);
    if (!hasCalls && !hasCoords) {
      if ((prefix === "bottom" || prefix === "kop") && !a.ul && !a.county) return null;
      invalid("Enter a section and both footage calls, or latitude and longitude.");
    }
    const legal = hasCalls ? geo.locate(a) : null;
    if (hasCoords && (!numeric(a.lat) || !numeric(a.lng) || +a.lat<32 || +a.lat>43 || +a.lng< -126 || +a.lng> -113))
      invalid("Enter coordinates in the California map area. California longitudes are negative.");
    let survey = hasCoords ? {lat:+a.lat,lng:+a.lng} : null;
    let legalAt = legal, fields = a;
    const distance = legal && survey ? geo.distanceFeet(legal,survey) : null;
    if (distance > 150) {
      // On edit, a well saved with both methods must still be movable: the
      // method the user changed is the new location, and the stale values of
      // the other method are dropped instead of vetoing the save. On add, and
      // when both methods changed, the cross-check still guards the entry.
      const callKeys = ["meridian","ul","section","township","range","nsFeet","ns","ewFeet","ew","county"];
      const callsChanged = !!prior && callKeys.some(k=>String(a[k]??"")!==String(prior[k]??""));
      const coordsChanged = !!prior && ["lat","lng"].some(k=>String(a[k]??"")!==String(prior[k]??""));
      if (callsChanged && !coordsChanged) {
        survey = null;
        fields = {...a, lat:"", lng:""};
        reconciledNote = "Location taken from the footage calls — the coordinates previously entered were dropped.";
      } else if (coordsChanged && !callsChanged) {
        legalAt = null;
        fields = {...a, meridian:"", ul:"", section:"", township:"", range:"", nsFeet:"", ns:"NORTH", ewFeet:"", ew:"EAST"};
        reconciledNote = "Location taken from the coordinates — the footage calls previously entered were dropped.";
      } else {
        invalid("WGS 84 and footage differ by "+Math.round(distance).toLocaleString("en-US")+" ft (limit 150 ft). Correct the entries or clear one location method.");
      }
    }
    const {lat,lng} = survey || legalAt;
    const actualKey = geo.sectionName({lat,lng});
    const key = actualKey || legalAt?.key || "";
    const county = geo.countyAt({lat,lng}) || legalAt?.county || "";

    if (fields.county && county && fields.county!==county) invalid("The location maps to "+county+" County. Check the county or location.");
    return {lat,lng,sectionKey:key,county:county||fields.county,fields,method:survey?"WGS 84":"PLSS",distance:(survey&&legalAt)?distance:null};
  }
  function relativePoint(prefix,from) {
    if (!from) invalid("Complete the previous location first.");
    const angle=get(prefix+"azimuth"), length=get(prefix+"distanceFeet");
    const feet=/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(length) ? length.replaceAll(",","") : length;
    if (!numeric(angle) || +angle<0 || +angle>360) invalid("Enter an azimuth from 0° to 360°.");
    if (!numeric(feet) || +feet<=0) invalid("Enter a distance greater than zero in feet.");
    const p=geo.destination(from,+angle,+feet);
    if (!Number.isFinite(p.lat+p.lng) || p.lat<32 || p.lat>43 || p.lng< -126 || p.lng> -113)
      invalid("The path leaves the California map area.");
    const sectionKey=geo.sectionName(p) || "";
    const fields=geo.callsAt(p,sectionKey);
    const county=fields?.county || geo.countyAt(p) || "";
    return {...p,sectionKey,county,fields,method:"Azimuth",azimuth:+angle,distanceFeet:+feet};
  }
  function mappedCalls(p) {
    const f=p.fields;
    if (!f) return p.sectionKey ? p.sectionKey+" · CHECK · Footage unavailable" : "CHECK · No visible PLSS section at this point";
    return f.meridian+" · "+f.ul+" · Sec "+f.section+" · T"+f.township+" · R"+f.range+" · "+f.county+
      "\n"+Math.round(f.nsFeet)+" ft F"+f.ns[0]+"L · "+Math.round(f.ewFeet)+" ft F"+f.ew[0]+"L";
  }
  // Walk the form in travel order for both the live readouts and placement.
  // A blank optional group is skipped. An incomplete point breaks the chain
  // until a valid absolute location establishes a new origin.
  function solve(live=false) {
    reconciledNote="";
    let from=null, origin="Surface";
    function checkedPoint(prefix,label,group) {
      const relative=prefix!=="surface" && get(prefix+"mode")==="relative";
      const output=relative && group.querySelector(".mw-result");
      if (relative) group.querySelector(".mw-origin").textContent="From "+origin+" · Clockwise from true north";
      try {
        const point=relative ? relativePoint(prefix,from) : pointFor(prefix,priorFor(prefix,group));
        if (point) {
          if (prefix==="surface" && adjustment) Object.assign(point,adjustment);
          from=point;
          origin=label;
        }
        if (output) {
          output.classList.remove("mw-error");
          output.textContent="WGS 84 · "+fmtPoint(point)+"\nPLSS estimate · "+mappedCalls(point);
        }
        return point;
      } catch (err) {
        from=null;
        origin=label;
        if (output) {
          output.classList.add("mw-error");
          output.textContent=err.message;
        }
        if (live) return null;
        if (group.tagName==="DETAILS") group.open=true;
        group.scrollIntoView({block:"nearest"});
        invalid(label+" · "+err.message);
      }
    }
    const surface = checkedPoint("surface","Surface",$("mw-surface"));
    const kop = checkedPoint("kop","KOP",$("mw-kop"));
    const pathPoints = Array.from(pointList.children,(row,i)=>{
      const prefix = row.dataset.prefix;
      const point = checkedPoint(prefix,"Point "+(i+1),row.querySelector("details"));
      return {...point,label:get(prefix+"label")};
    });
    const bottom = checkedPoint("bottom","Bottom hole",$("mw-bottom"));
    if (live) return;
    const path = kop || pathPoints.length ? {pathType:"multi-point",kop,pathPoints} : {};
    return {surface:surface.fields,lat:surface.lat,lng:surface.lng,sectionKey:surface.sectionKey,
      county:surface.county,method:surface.method,distance:surface.distance,bottom,...path};
  }
  function refreshLegs() {
    if (form.querySelector('.mw-method input[value="relative"]:checked')) solve(true);
  }
  function reportPosition() {
    const match = !draft.sectionKey ? " · CHECK · No visible mapped section at this point." : draft.distance == null ? "" : " · calls agree within "+Math.ceil(draft.distance)+" ft";
    status(fmtPoint(draft)+" · "+draft.method+match+(reconciledNote?"\n"+reconciledNote:"")+"\nDrag the ring to refine the surface, then save.");
  }
  function sampling(busy) {
    editor.querySelector(".mw-scroll").inert=busy;
    $("mw-place").disabled=busy;
    if (busy) handle.dragging.disable();
    else handle?.dragging.enable();
  }
  function resetHandle() {
    handle?.remove(); handle=null; draft=null;
    sampling(false);
    $("mw-save").disabled=true;
  }
  function locationChanged() {
    resetHandle();
    refreshLegs();
    // A failed Place leaves its reason in the feedback line (e.g. the footage
    // calls and the coordinates disagree, so no draft could be solved). Typing
    // must not silently replace that reason with the neutral prompt, or Save
    // stays disabled with no visible explanation of what blocks it.
    if (!feedback.classList.contains("mw-error")) status("Place the well to check the new location.");
  }
  function syncDepthRef(basisName, refName) {
    const sel = fieldOf(basisName), refInput = fieldOf(refName);
    if (!sel || !refInput) return;
    refInput.closest(".mw-depthref").hidden = sel.value !== "TVD";
  }
  function syncAllDepthRefs() {
    syncDepthRef("totalDepthBasis", "totalDepthRef");
    for (const el of form.querySelectorAll('select[name$="depthbasis"]'))
      syncDepthRef(el.name, el.name.slice(0, -"depthbasis".length) + "depthref");
  }
  function setLocation(prefix,point) {
    const relative=point?.method==="Azimuth";
    if (prefix!=="surface") {
      fieldOf(prefix+"depth").value=point?.depthFt ?? "";
      fieldOf(prefix+"depthbasis").value = point?.depthBasis ?? "unstated";
      fieldOf(prefix+"depthref").value = point?.depthBasisRef ?? "";
      syncDepthRef(prefix+"depthbasis", prefix+"depthref");
      fieldOf(prefix+"mode").value=relative?"relative":"absolute";
      fieldOf(prefix+"azimuth").value=point?.azimuth ?? "";
      fieldOf(prefix+"distanceFeet").value=point?.distanceFeet ?? "";
    }
    const values=prefix==="surface"?point:relative?null:point?.fields;
    for (const k of surfaceFields) {
      const el=fieldOf(prefix+k);
      el.value=values?.[k] ?? el.options?.[0].value ?? "";
    }
  }
  function numberPoints() {
    Array.from(pointList.children).forEach((row,i)=>{
      const name=get(row.dataset.prefix+"label"), title="Point "+(i+1);
      row.querySelector("summary").textContent=title+(name?" · "+name:"");
      row.querySelector('[data-move="up"]').disabled=!row.previousElementSibling;
      row.querySelector('[data-move="down"]').disabled=!row.nextElementSibling;
      row.querySelector(".mw-point-actions").setAttribute("aria-label",title);
    });
  }
  // A row keeps its fields when moved. Only its position in the list sets
  // the order in which it is validated, saved and drawn.
  function addPoint(point) {
    const prefix="path"+(++pointSerial)+"_";
    const row=document.createElement("div");
    row.className="mw-point";
    row.dataset.prefix=prefix;
    row.innerHTML=`
      <details><summary></summary>
        ${field(prefix+"label","Point name (optional)","Choose a plat name or type your own",'list="mw-plat-names"')}
        ${pathBlock(prefix)}
      </details>
      <div class="mw-point-actions" role="group">
        <button type="button" data-move="up">↑ Move up</button>
        <button type="button" data-move="down">↓ Move down</button>
        <button type="button" data-move="remove">Remove</button>
      </div>`;
    pointList.append(row);
    const name=fieldOf(prefix+"label");
    name.value=point?.label || "";
    name.oninput=numberPoints;
    setLocation(prefix,point);
    row.querySelector("details").open=!point;
    return row;
  }
  $("mw-add-point").onclick=()=>{
    const row=addPoint();
    numberPoints();
    locationChanged();
    row.querySelector("input").focus({preventScroll:true});
    row.scrollIntoView({block:"nearest"});
  };
  pointList.onclick=e=>{
    const button=e.target.closest("button[data-move]");
    if (!button) return;
    const row=button.closest(".mw-point");
    const next=row.nextElementSibling, prev=row.previousElementSibling;
    if (button.dataset.move==="up") prev.before(row);
    else if (button.dataset.move==="down") next.after(row);
    else row.remove();
    numberPoints();
    locationChanged();
    const target=row.isConnected?row:next||prev;
    (target?.querySelector("summary") || $("mw-add-point")).focus();
  };
  for (const prefix of ["kop","bottom"]) $("mw-clear-"+prefix).onclick=()=>{
    setLocation(prefix,null);
    $("mw-"+prefix).open=false;
    $("mw-"+prefix).querySelector("summary").focus();
    locationChanged();
  };
  function preview(d) {
    resetHandle();
    draft=d;
    const ll=L.latLng(d.lat,d.lng);
    map.setView(ll,16,{animate:false});
    handle=L.marker(ll,{draggable:true,autoPan:true,keyboard:true,title:"Drag to refine the manual surface location",
      icon:L.divIcon({className:"mw-handle",iconSize:[26,26],iconAnchor:[13,13]})}).addTo(map);
    handle.on("drag",()=>{
      status(fmtPoint(handle.getLatLng())+" · Adjusting surface…");
      $("mw-save").disabled=true;
    });
    handle.on("dragend",()=>{
      const {lat,lng}=handle.getLatLng(), key=geo.sectionName({lat,lng});
      const county=geo.countyAt({lat,lng});
      if ((!key && isOn("section") && draft.sectionKey) || lat<32 || lat>43 || lng< -126 || lng> -113) {
        handle.setLatLng([draft.lat,draft.lng]);
        status("Outside mapped sections. Restored "+fmtPoint(draft)+".",true);
      } else {
        // Keep the original calls as provenance. A moved pin is explicitly marked as adjusted.
        adjustment={lat,lng,sectionKey:key||"",county:county||draft.county,method:"Adjusted",distance:null};
        try { draft=solve(); }
        catch (err) { resetHandle(); status(err.message,true); return; }
        reportPosition();
      }
      $("mw-save").disabled=false;
    });
    $("mw-save").disabled=false;
    reportPosition();
  }
  function place() {
    resetHandle();
    try {
      const d=solve();
      // Show the location exactly as it will be saved (a reconciled method
      // drops the other method's boxes) before the ring is placed.
      if (previous) setLocation("surface", d.surface);
      if (!$("lyWells").checked) $("lyWells").click();
      preview(d);
    } catch (err) { status(err.message,true); }
  }
  function close() {
    resetHandle(); previous=null; adjustment=null; editor.hidden=true;
    add.setAttribute("aria-expanded","false");
    add.focus({preventScroll:true});
  }
  function edit(r=null) {
    clearCard();
    resetHandle();previous=r;pointList.replaceChildren();form.reset();
    status("");
    adjustment=r?.method==="Adjusted"?{lat:r.lat,lng:r.lng,sectionKey:r.sectionKey,county:r.county,method:r.method,distance:null}:null;
    $("mw-message").hidden=true;
    $("mw-title").textContent=r?"Edit manual well":"Add well by location";
    $("mw-save").textContent=r?"Save changes":"Save well";
    $("mw-kop").open=!!r?.kop;
    $("mw-bottom").open=!!r?.bottom;
    if (r) {
      for (const k of headerFields) fieldOf(k).value=r[k==="totalDepth"?"totalDepthFt":k]??"";
      setLocation("surface",r.surface);
      fieldOf("surfacedepth").value=r.surfaceDepthFt ?? "";
      fieldOf("surfacedepthbasis").value = r.surfaceDepthBasis ?? "unstated";
      fieldOf("surfacedepthref").value = r.surfaceDepthBasisRef ?? "";
      fieldOf("totalDepthBasis").value = r.totalDepthBasis ?? "unstated";
      fieldOf("totalDepthRef").value = r.totalDepthBasisRef ?? "";
      setLocation("kop",r.kop);
      for (const point of r.pathPoints || []) addPoint(point);
      numberPoints();
      setLocation("bottom",r.bottom);
      refreshLegs();
    }
    syncAllDepthRefs();
    editor.hidden=false;add.setAttribute("aria-expanded","true");
    editor.querySelector(".mw-scroll").scrollTop=0;
    fieldOf(r?"name":"operator").focus({preventScroll:true});
    if(r && $("lyWells").checked) preview({...r});
    else status($("lyWells").checked?"Place the well to check its location.":"Placing a well turns on the Wells layer.");
  }
  function message(text) {
    $("mw-message").textContent=text;
    $("mw-message").hidden=false;
  }
  function legText(from,to) {
    const leg=geo.legBetween(from,to);
    if (!leg) return "Leg unavailable · Check coordinates";
    if (leg.azimuth==null) return "Azimuth undefined · 0 ft";
    const angle=Number(leg.azimuth.toFixed(2)) % 360;
    const feet=leg.feet.toLocaleString("en-US",{maximumFractionDigits:1});
    return "Azimuth "+angle.toFixed(2)+"° · "+feet+" ft";
  }
  // WellSTAR pool labels do not establish formation top depths.
  async function sampleFormations() {return null}
  const formationBasis="CHECK · no mapped formation-top surfaces in this California release";
  const cleanDepth=value=>/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value) ? value.replaceAll(",","") : value;
  // An edit preview may share its nested points with the live record. Work
  // on copies and validate all inputs before starting any mesh loads.
  function preparePointDepths(well,old) {
    const samples=[];
    delete well.pointFormationsBasis;
    function prepare(prefix,label,point,prior) {
      const input=fieldOf(prefix+"depth"), value=cleanDepth(input.value.trim());
      const basis = fieldOf(prefix+"depthbasis").value;
      const refValue = fieldOf(prefix+"depthref").value.trim();
      const invalidDepth=value && (!numeric(value) || +value<=0);
      if (invalidDepth || (value && !point)) {
        const group=input.closest("details");
        if (group) group.open=true;
        input.focus();
        invalid(label+" · "+(invalidDepth
          ? "Enter a depth greater than zero in feet, or leave it blank."
          : "Enter a location for this depth, or leave the depth blank."));
      }
      if (!point) return point;
      const surface=prefix==="surface", target=surface ? point : {...point};
      const depthKey=surface ? "surfaceDepthFt" : "depthFt";
      const basisKey = surface ? "surfaceDepthBasis" : "depthBasis";
      const refKey = surface ? "surfaceDepthBasisRef" : "depthBasisRef";
      const listKey=surface ? "surfaceFormations" : "formations";
      if (!value) {
        delete target[depthKey];
        delete target[basisKey];
        delete target[refKey];
        delete target[listKey];
        return target;
      }
      well.pointFormationsBasis=formationBasis;
      target[depthKey]=+value;
      if (basis==="MD"||basis==="TVD") target[basisKey]=basis; else delete target[basisKey];
      if (basis==="TVD"&&refValue) target[refKey]=refValue; else delete target[refKey];
      if (prior?.[depthKey]===+value && prior.lat===point.lat && prior.lng===point.lng) {
        target[listKey]=prior[listKey];
      } else {
        samples.push(async()=>{
          target[listKey]=await sampleFormations({lng:point.lng,lat:point.lat,totalDepthFt:+value});
        });
      }
      return target;
    }
    prepare("surface","Surface",well,old);
    const kop=prepare("kop","KOP",well.kop,old?.kop);
    if (kop) well.kop=kop;
    // Form prefixes follow the DOM rows. Saved point identity follows travel order.
    if (well.pathPoints) well.pathPoints=well.pathPoints.map((point,i)=>
      prepare(pointList.children[i].dataset.prefix,"Point "+(i+1),point,old?.pathPoints?.[i]));
    const bottom=prepare("bottom","Bottom hole",well.bottom,old?.bottom);
    if (bottom) well.bottom=bottom;
    return samples;
  }
  const fmt=n=>n.toLocaleString("en-US",{maximumFractionDigits:1});
  const depthText=n=>n.toLocaleString("en-US",{maximumSignificantDigits:17})+" ft";
  const basisText=(basis,ref)=>basis==="MD" ? "Measured depth (MD)"
    : basis==="TVD" ? "True vertical depth (TVD)"+(ref ? " · Reference: "+ref : " · Reference not stated")
    : "Basis not stated";
  function noFormations() { return formationBasis; }
  function formationDetails(r,make,section,formations,pointKey) {
    make("p",formationBasis,"mw-basis-note",section);
    const actions=make("div","","mw-formation-actions",section);
    for (const label of ["Check all","Uncheck all"]) {
      const button=make("button",label,"mw-formations-bulk",actions);
      button.type="button";button.disabled=true;button.title=formationBasis;
    }
  }
  function pointFormationDetails(r,make,row,node) {
    const {pointKey,depthFt,formations}=node;
    const basis = node.kind==="surface" ? r.surfaceDepthBasis : node.point.depthBasis;
    const basisRef = node.kind==="surface" ? r.surfaceDepthBasisRef : node.point.depthBasisRef;
    make("div","Depth · "+depthText(depthFt)+" · "+basisText(basis,basisRef),"mw-line",row);
    const deepest=formations?.at(-1);
    make("div",deepest
      ? "Deepest · "+deepest.name+" · Top "+fmt(deepest.topFt)+" ft"
      : noFormations(formations,pointKey),"mw-line",row);
    const button=make("button","Formations"+(deepest?" · "+formations.length:""),"mw-point-formations-btn",row);
    button.type="button";
    button.dataset.mwPoint=pointKey;
    button.setAttribute("aria-expanded","false");
    const section=make("div","","mw-point-formations",row);
    section.hidden=true;
    button.onclick=e=>{
      e.stopPropagation();
      if (!section.hasChildNodes()) formationDetails(r,make,section,formations,pointKey);
      section.hidden=!section.hidden;
      button.setAttribute("aria-expanded",String(!section.hidden));
    };
  }
  function details(box,p) {
    const r=p.manual;
    const make=(tag,text,cls="",parent=box)=>{
      const el=document.createElement(tag);el.className=cls;el.textContent=text;parent.append(el);return el;
    };
    make("strong","MANUAL · "+p.name,"mw-badge");
    const actions=make("div","","mw-actions");
    const change=make("button","Edit well"), remove=make("button","Delete well");
    actions.append(change,remove);change.type=remove.type="button";
    change.onclick=()=>edit(r);
    remove.onclick=async()=>{
      if (!confirm("Delete only this manual well?\n"+p.name+"\n"+store.label(r)+"\n"+fmtPoint(r))) return;
      try {await save(r,null);}
      catch(err){make("div",err.message,"mw-error");}
    };
    const show=(label,v,parent=box)=>{if(v!==""&&v!=null)make("div",label+" · "+v,"mw-line",parent);};
    show("Operator",r.operator);
    show("Status",store.shownStatus(p));
    if (p.official) show("Status entered",r.status);
    show("APD / notice",r.apd||"Not entered");show("API",r.api||"Not assigned");
    if (p.official && filtered.includes(apiMap.get(p.official.api))) {
      const official=make("button","WellSTAR record · "+p.official.api,"link");
      official.type="button";official.onclick=()=>select(apiMap.get(p.official.api));
    }
    make("p","Local annotations do not affect WellSTAR counts, production or federal determinations. WellSTAR provides surface points only. Manual lines join entered positions directly. CHECK · No surveyed trajectory or proposed/actual endpoint status has been verified.","mw-basis-note");
    show("Spud Date",r.spudDate||"Not entered");show("APD Approval Date",r.apdApprovalDate||"Not entered");
    show("Elevation",r.elevation && r.elevation+" ft");show("Pool",r.pool);
    const showDepths=true;
    if (r.totalDepthFt && showDepths) {
      show("Total depth",depthText(r.totalDepthFt)+" · "+basisText(r.totalDepthBasis,r.totalDepthBasisRef));
      const section=make("div","","mw-formations");
      make("strong","Formations at this well","",section);
      formationDetails(r,make,section,r.formations);
    }
    const nodes=store.pathNodes(r).filter(n=>n.kind==="surface"||$("lyBottomHole").checked);
    const list=nodes.length>1?make("ol","","mw-sequence"):null;
    if (list) list.setAttribute("aria-label","Well path in travel order");
    for (const [i,node] of nodes.entries()) {
      const {label,point,kind}=node;
      const f=kind==="surface"?r.surface:point.fields;
      const row=list?make("li","","",list):box;
      const line=(key,value)=>show(key,value,row);
      if (list) {
        make("strong",label,"",row);
        if (i) {
          const from=nodes[i-1];
          const name=from.kind==="point" ? from.label.split(" · ")[0] : from.label;
          make("div","From "+name+" · "+legText(from.point,point),"mw-line mw-leg",row);
        }
        make("div",fmtPoint(point)+" · WGS 84","mw-line",row);
      } else show(label,fmtPoint(point)+" · WGS 84");
      if (point.method==="Azimuth") line("PLSS estimate",mappedCalls(point));
      else {
        line("Mapped section",[point.sectionKey,point.county].filter(Boolean).join(" · "));
        if (f?.section) line("Plat",[f.ul && "UL / lot "+f.ul,"Sec "+f.section,f.township,f.range,
          f.nsFeet+" ft "+f.ns,f.ewFeet+" ft "+f.ew,f.county].filter(Boolean).join(" · "));
        else if (f?.ul) line("UL or lot",f.ul);
      }
      if (point.method==="Adjusted") line("Position","Adjusted on map"+(f.lat?" · original "+f.lat+", "+f.lng:""));
      else if (point.distance!=null) line("WGS 84 vs. calls",point.distance.toFixed(1)+" ft");
      if (showDepths && node.depthFt) pointFormationDetails(r,make,row,node);
    }
    show("Notes",r.notes);
  }

  async function open(p) {
    if (!p?.manual || !filtered.includes(p) || !isOn("well")) return;
    await select(p);
    if (p.path?.length && $("lyBottomHole").checked && selected===p) {
      const size=map.getSize(), pad=Math.min(60,size.x/6,size.y/6);
      map.fitBounds([[p.y,p.x],...p.path],{paddingTopLeft:[pad,pad],
        paddingBottomRight:[Math.min(445,size.x*.48),pad],maxZoom:17,animate:false});
    }
  }
  async function save(old,value) {
    await obtain("well");
    const next=store.commit(old,value);
    close();clearCard();
    if (old) {
      const at=db.well.findIndex(w=>w.id===old.id);
      if (at>=0) db.well.splice(at,1);
      apiMap.delete(old.id);
      if (!next) {
        picked.delete(old.id);hidden.delete(old.id);
        if (typeof isolated!=="undefined" && isolated===old.id) isolated=null;
        if (!picked.size) $("nmPickedOnly").checked=false;
        if ($("q").value===old.id) {$("q").value="";$("nmMatchWells").checked=false}
      }
    }
    if (next) {db.well.push(next);apiMap.set(next.id,next);}
    manual=store.points();
    window.caManualChanged?.();
    refresh();
    if (next) {
      if (!filtered.includes(next)) message("Saved. Your current Wells filters hide this marker.");
      else await open(next);
    } else message("Deleted manual well · "+old.name);
  }
  $("mw-place").onclick=place;
  $("mw-cancel").onclick=$("mw-close").onclick=close;
  add.onclick=()=>editor.hidden?edit():close();
  editor.addEventListener("keydown",e=>{if(e.key==="Escape"){e.stopPropagation();close();}});
  form.addEventListener("change", e => {
    const n = e.target.name || "";
    if (n === "totalDepthBasis") syncDepthRef("totalDepthBasis", "totalDepthRef");
    else if (n.endsWith("depthbasis")) syncDepthRef(n, n.slice(0, -"depthbasis".length) + "depthref");
  });
  form.addEventListener("input",e=>{
    if (/^(surface|kop|path|bottom)/.test(e.target.name) && !/depth(basis|ref)?$/.test(e.target.name)) {
      if(e.target.name.startsWith("surface"))adjustment=null;
      locationChanged();
    }
  });
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!draft){place();return;}
    if ($("mw-save").disabled) return;
    const {totalDepth,...data}=Object.fromEntries(headerFields.map(k=>[k,get(k)]));
    if(!data.name){status("Enter a property or well name.",true);fieldOf("name").focus();return;}
    if(data.elevation&&!/^-?\d+(?:\.\d+)?$/.test(data.elevation)){status("Enter the elevation in feet.",true);return;}
    const depth=cleanDepth(totalDepth);
    if (depth && (!numeric(depth) || +depth<=0)) {
      status("Enter a total depth greater than zero in feet, or leave it blank.",true);
      fieldOf("totalDepth").focus();
      return;
    }
    const placed=draft, well={...placed,...data};
    if (previous?.autoMatch && previous.autoMatch.api===well.api) well.autoMatch=previous.autoMatch;
    else delete well.autoMatch;
    let samples;
    try { samples=preparePointDepths(well,previous); }
    catch (err) { status(err.message,true); return; }
    $("mw-save").disabled=true;
    if (!depth) {
      // An edit preview can still contain the previous well's sample.
      delete well.totalDepthFt;
      delete well.totalDepthBasis;
      delete well.totalDepthBasisRef;
      delete well.formations;
      delete well.formationsBasis;
    } else {
      well.totalDepthFt=+depth;
      const tb = fieldOf("totalDepthBasis").value, tref = fieldOf("totalDepthRef").value.trim();
      if (tb==="MD"||tb==="TVD") well.totalDepthBasis=tb; else delete well.totalDepthBasis;
      if (tb==="TVD"&&tref) well.totalDepthBasisRef=tref; else delete well.totalDepthBasisRef;
      if (previous?.totalDepthFt===well.totalDepthFt && previous.lat===well.lat && previous.lng===well.lng) {
        well.formations=previous.formations;
        well.formationsBasis=previous.formationsBasis;
      } else {
        well.formationsBasis=formationBasis;
        samples.unshift(async()=>{well.formations=await sampleFormations(well);});
      }
    }
    if (samples.length) {
      sampling(true);
      status("Saving entered depths…");
      for (const sample of samples) {
        await sample();
        if (placed!==draft) return; // Cancelled or replaced while meshes were loading.
      }
      sampling(false);
    }
    try {await save(previous,well);}
    catch(err){if(editor.hidden)message(err.message);else {status(err.message,true);$("mw-save").disabled=false;}}
  };
  $("lyWells").addEventListener("change",()=>{
    if (!$("lyWells").checked && handle){resetHandle();status("Wells is off. Place again to turn it on.");}

  });
  if(store.loadError)message("Manual storage unavailable. "+store.loadError);
// Keep the native status dot and bottom-hole diamond. The extra white
// backing makes the start of a multi-point path visible on dark grid cells.
function drawStations(g, legs, radius, z, L) {
  g.save();
  g.font = '600 12px "Segoe UI", sans-serif';
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const labels = [];
  function draw({kind,label,point,formations}, {x,y}) {
    if (kind === "surface") {
      g.beginPath();
      g.arc(x,y,3*scale()+1.5,0,Math.PI*2);
      g.fillStyle = "#fff";
      g.fill();
    } else if (kind !== "bottom") {
      const kop = kind === "kop";
      g.beginPath();
      if (kop) g.rect(x-radius, y-radius, 2*radius, 2*radius);
      else g.arc(x, y, radius, 0, Math.PI*2);
      g.fillStyle = kop ? lineColor : "#fff";
      g.strokeStyle = kop ? "#fff" : lineColor;
      g.lineWidth = 1.8;
      g.fill(); g.stroke();
    }
    if (z < 13) return;
    // Prefer a side clear of both the path and other point labels.
    const text = label.replace(/^Point /, "P");
    const width = g.measureText(text).width, gap = radius + 5;
    // Sampled points reserve the center line for a formation label.
    const dy = formations?.length ? 18 : 10;
    const candidates = [[x+gap,y-dy],[x+gap,y+dy],[x-gap-width,y-dy],[x-gap-width,y+dy]];
    // Leave the stack side clear, even when individual rows are toggled.

    const choices = candidates.map(([a,b]) => L.bounds([a-2,b-8],[a+width+2,b+8]));
    const free = choices.filter(rect => !labels.some(l => l.intersects(rect)));
    const rect = free.find(r => !legs.some(leg => L.LineUtil.clipSegment(leg.a,leg.b,r))) || free[0] || choices[0];
    labels.push(rect);
    const tx = rect.min.x + 2, ty = rect.min.y + 8;
    g.strokeStyle = "#fff"; g.lineWidth = 3;
    g.fillStyle = lineColor;
    g.strokeText(text,tx,ty); g.fillText(text,tx,ty);
  }
  for (const {a,b,from,to} of legs) {
    if (from.kind === "surface") draw(from,a);
    draw(to,b);
  }
  g.restore();
  return labels;
}

// Draw only on manual wells, including straight pairs. A position past
// halfway separates the two heads when a return leg retraces the first.
function drawArrows(g, segments, labels, map, L) {
  const bounds = L.bounds([0,0],map.getSize());
  g.save();
  g.lineJoin = "round";
  g.lineWidth = 1.5;
  g.strokeStyle = "#fff";
  g.fillStyle = lineColor;
  for (const {p,a,b} of segments) {
    if (!p.manual) continue;
    const visible = L.LineUtil.clipSegment(a,b,bounds);
    if (!visible) continue;
    const [start,end] = visible;
    const dx = end.x - start.x, dy = end.y - start.y;
    const length = Math.hypot(dx,dy);
    if (!length) continue;
    const size = Math.min(7, length * .14);
    // Leave point names where they are and shift the head along the line
    // if its white outline would run into a label.
    const t = [.63, .56, .76, .32, .45].find(f => {
      const x = start.x + f*dx, y = start.y + f*dy, pad = size + 2;
      const area = L.bounds([x-pad,y-pad],[x+pad,y+pad]);
      return !labels.some(label => label.intersects(area));
    }) ?? .63;
    g.save();
    g.translate(start.x + t*dx, start.y + t*dy);
    g.rotate(Math.atan2(dy,dx));
    g.beginPath();
    g.moveTo(size,0);
    g.lineTo(-size,-size*.85);
    g.lineTo(-size*.55,0);
    g.lineTo(-size,size*.85);
    g.closePath();
    g.stroke(); g.fill();
    g.restore();
  }
  g.restore();
}

  const scale=()=>window.NMPointSize?.getScale?.()||1, lineColor="#3b2f8f";
  function drawPath(p,g,px,py,rad,z,points) {
    if(!p.manual || !$("lyBottomHole").checked || !isOn("well"))return;
    const nodes=store.pathNodes(p.manual);
    if (nodes.length<2)return;
    const radius=(z<=10?1.6:z<=12?2.6:4)*scale(),legs=[];
    g.save();g.strokeStyle=lineColor;g.lineWidth=z<=10?.7:z<=12?1.1:1.7;
    g.textAlign="left";g.beginPath();
    const xy=n=>L.point(px(n.point.lng),py(n.point.lat));
    for(let i=1;i<nodes.length;i++){
      const from=nodes[i-1],to=nodes[i],a=xy(from),b=xy(to);
      legs.push({p,a,b,from,to});
      g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);
      points.push([p,b.x,b.y,radius]);
    }
    g.stroke();g.lineWidth=z<=10?.9:1.5;g.fillStyle="#fff";
    for(const {b:{x,y},to} of legs)if(to.kind==="bottom"){
      g.beginPath();g.moveTo(x,y-radius);g.lineTo(x+radius,y);g.lineTo(x,y+radius);g.lineTo(x-radius,y);g.closePath();g.fill();g.stroke();
    }
    const labels=drawStations(g,legs,radius,z,L);
    if($("lyManualArrows").checked)drawArrows(g,legs,labels,map,L);
    g.restore();
  }
  function lineHits(pt,ans){
    if(!isOn("well")||!$("lyBottomHole").checked||!manual.length)return;
    for (const r of manual) {
      if(!filtered.includes(r)||ans.includes(r))continue;
      let a=map.latLngToContainerPoint([r.y,r.x]);
      for(const ll of r.path||[]){
        const b=map.latLngToContainerPoint(ll);
        if (L.LineUtil.pointToSegmentDistance(pt,a,b)<=3){ans.push(r);break}
        a=b;
      }
    }
  }
  window.NMManualUI={open,details,drawPath,lineHits};

})();
