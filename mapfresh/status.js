(() => {
  "use strict";
  const version = JSON.parse(document.getElementById("ca-version").textContent);
  const all = window.CAFreshSources;
  if (!Array.isArray(all) || !all.length) {
    caPublished.select();
    const warning = document.createElement("p");
    warning.textContent = "Warning · Source list unavailable. Data freshness cannot be verified.";
    document.querySelector("#side h1").after(warning);
    return;
  }
  const file = location.protocol === "file:";
  const local = file && !!window.CAFreshLocal;
  let activeVersion = version;
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const fmt = text => text && text.includes("T") && !isNaN(Date.parse(text))
    ? new Date(text).toISOString().replace("T", " ").slice(0, 19) + " UTC" : text || "Not recorded";
  const bar = el("button", null, "mf-open");
  bar.id = "caFreshness";
  bar.type = "button";
  bar.setAttribute("aria-haspopup", "dialog");
  const barTitle = el("strong", "Data freshness");
  const barDetail = el("span", "Checking sources in the background");
  bar.append(barTitle, barDetail);
  const host = document.querySelector("#side .nm-view-switcher") || document.querySelector("#side h1");
  host.after(bar);
  const box = el("dialog");
  box.id = "mf-panel";
  box.setAttribute("aria-labelledby", "mf-title");
  box.innerHTML = '<header><div><h2 id="mf-title">Data freshness</h2><p id="mf-summary"></p></div><button type="button" id="mf-close">Close</button></header>' +
    '<div id="mf-alert" role="status"></div><div id="mf-tools"><input type="search" placeholder="Find a source or layer" aria-label="Find a source or layer"><select aria-label="Filter by status"></select><span></span></div>' +
    '<div id="mf-scroll"><table><thead><tr><th>Source and layer</th><th>Installed data</th><th>Checked</th><th>Result</th></tr></thead><tbody></tbody></table></div>' +
    '<footer>Only complete verified updates are applied. Reload to check again. Times are in UTC.</footer>';
  document.body.appendChild(box);
  const q = selector => box.querySelector(selector);
  const choices = ["All statuses", "FRESH", "UPDATED", "STALE", "UNAVAILABLE", "UNVERIFIABLE", "Checking"];
  choices.forEach(label => q("select").add(new Option(label, label)));
  bar.onclick = () => { box.showModal(); render(); };
  q("#mf-close").onclick = () => box.close();
  q("input").oninput = q("select").onchange = () => { q("#mf-scroll").scrollTop = 0; render(); };
  let feed = {}, banner = "", failed = false;
  function rowFor(s) {
    const row = feed.rows?.[s.id];
    if (s.kind === "manual" || s.kind === "catalog")
      return {status:"UNVERIFIABLE", reason:s.reason, checked:null};
    if (row?.status === "UPDATED" && !feed.complete) return {status:"Checking", reason:"Waiting for final version verification."};
    if (row && choices.slice(1, 6).includes(row.status) && Number.isFinite(Date.parse(row.checked))) {
      if (row.status === "FRESH" || row.status === "UPDATED") {
        const age = Date.now() - Date.parse(row.checked);
        if (age < -300000 || age > 86400000 || !/^[a-f0-9]{64}$/.test(row.signal?.sha256))
          return {status:"UNVERIFIABLE", reason:"No recent verified source digest for this edition."};
        const pin = activeVersion.pins[s.id] || s;
        const matches = pin.sha256 === row.signal.sha256;
        const verifiedSpatial = s.kind !== "arcgis" || (row.signal.fullReads === 2 &&
          row.signal.idsSha256 === pin.idsSha256 && row.signal.count === pin.count);
        const verifiedEdition = row.status === "FRESH" ? matches :
          (feed.base !== feed.active && feed.active === activeVersion.id && matches);
        if (!verifiedSpatial || !verifiedEdition || !["arcgis", "file"].includes(s.kind))
          return {status:"UNVERIFIABLE", reason:"The runner evidence does not match this installed edition."};
      }
      return row;
    }
    if (failed || feed.complete) return {status:local ? "UNAVAILABLE" : "UNVERIFIABLE", reason:banner || "No current check result."};
    return {status:"Checking", reason:"Using the installed version."};
  }
  function render() {
    const list = all.map(s => [s, rowFor(s)]);
    const counts = {};
    for (const [, r] of list) counts[r.status] = 1 + (counts[r.status] || 0);
    const warning = counts.UNVERIFIABLE ? "Warning · " + counts.UNVERIFIABLE + " sources cannot be verified" : "";
    const hint = [counts.STALE && counts.STALE + " stale", counts.UNAVAILABLE && counts.UNAVAILABLE + " unavailable",
      counts.UPDATED && counts.UPDATED + " updated", counts.Checking && counts.Checking + " checking"].filter(Boolean).join(" · ");
    barTitle.textContent = "Data freshness" + (hint ? " · " + hint : " · " + list.length + " sources");
    barDetail.textContent = failed ? banner : file && !local ? "Saved check only · For live checks use Open California Map.pyw" :
      warning || banner || "View check times and installed versions";
    bar.classList.toggle("mf-warn", !!(warning || counts.STALE || counts.UNAVAILABLE));
    if (!box.open) return;
    q("#mf-summary").textContent = (local ? "Local helper" : file ? "Bundled check" : "Published checks") + " · " +
      choices.slice(1).filter(k => counts[k]).map(k => counts[k] + " " + k.toLowerCase()).join(" · ");
    q("#mf-alert").textContent = [warning && warning + ". Their data may be out of date.", banner].filter(Boolean).join(" ");
    q("#mf-alert").hidden = !q("#mf-alert").textContent;
    const term = q("input").value.toLowerCase().trim();
    const chosen = q("select").value;
    const rows = document.createDocumentFragment();
    let total = 0;
    for (const [s, r] of list) {
      if (chosen !== choices[0] && r.status !== chosen) continue;
      if (![s.id, s.label, ...s.layers].join(" ").toLowerCase().includes(term)) continue;
      const tr = el("tr"), source = el("td"), installed = el("td"), result = el("td");
      tr.dataset.source = s.id;
      source.append(el("strong", s.label), el("small", s.layers.join(" · ")));
      const pin = activeVersion.pins[s.id] || {};
      const vintage = pin.vintage || s.vintage || "Vintage unknown";
      if (!vintage.startsWith("Retrieved ") || !s.retrieved) installed.append(el("span", vintage));
      if (s.period && !vintage.includes(s.period)) installed.append(el("small", "Period · " + s.period));
      if (pin.retrieved || s.retrieved || !s.vintage) installed.append(el("small", "Retrieved · " + fmt(pin.retrieved || s.retrieved)));
      const stamp = el("td", r.checked ? fmt(r.checked) : "No check yet");
      if (r.signal?.modified && !/^\d{14}/.test(r.signal.modified)) stamp.append(el("small", "Source modified · " + r.signal.modified));
      result.append(el("b", r.status, "mf-badge mf-" + r.status), el("small", r.reason || ""));
      if (r.signal?.sha256) {
        const detail = el("details");
        detail.append(el("summary", "Revision evidence"), el("small", "Source SHA-256 " + r.signal.sha256));
        if (r.signal.idsSha256) detail.append(el("small", "Ordered IDs " + r.signal.idsSha256));
        if (r.signal.count) detail.append(el("small", r.signal.count.toLocaleString() + " source records"));
        if (r.counts) for (const [k, n] of Object.entries(r.counts)) detail.append(el("small", k + " · " + n));
        result.append(detail);
      }
      tr.append(source, installed, stamp, result);
      rows.append(tr);
      ++total;
    }
    q("tbody").replaceChildren(rows);
    q("#mf-tools span").textContent = total + " of " + list.length;
  }
  const pause = ms => new Promise(done => setTimeout(done, ms));
  const digest = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
  function requireCheck(ok, message) {
    if (!ok) throw Error(message || "Inconsistent published evidence. Kept the installed edition.");
  }
  const sameKeys = (obj, keys) => obj && !Array.isArray(obj) && typeof obj === "object" &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
  function recent(value) {
    const age = Date.now() - Date.parse(value);
    return typeof value === "string" && age >= -300000 && age <= 86400000;
  }
  async function get(path, signal) {
    const r = await fetch(path, {cache:"no-store", credentials:"same-origin", mode:"same-origin", redirect:"error", signal});
    requireCheck(r.ok, "Published file unavailable. Kept the installed edition.");
    return r;
  }
  async function verifiedText(path, sha, signal) {
    requireCheck(digest(sha) && globalThis.crypto?.subtle, "Cannot verify replacement bytes in this browser.");
    const bytes = await (await get(path, signal)).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    requireCheck(Array.from(hash, v => v.toString(16).padStart(2, "0")).join("") === sha,
      "Published file failed its SHA-256 check. No replacements activated.");
    return new TextDecoder("utf-8", {fatal:true}).decode(bytes);
  }
  async function readLayer(name, path, sha, signal) {
    const text = await verifiedText(path, sha, signal);
    return decodeLayer(name, text);
  }
  async function decodeLayer(name, text) {
    const prefix = 'CAdata("' + name + '","';
    requireCheck(text.startsWith(prefix) && text.trimEnd().endsWith('");'));
    const b64 = text.trimEnd().slice(prefix.length, -3);
    requireCheck(/^[A-Za-z0-9+/]+={0,2}$/.test(b64));
    const records = await caUnzip(b64).json();
    requireCheck(Array.isArray(records) && records.length > 0);
    return records;
  }
  function facilityGroups(rows) {
    const groups = new Map();
    for (const r of rows) {
      const key = JSON.stringify([r.Kind,r.FacilityKey,r.FacilityID]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    return groups;
  }
  function repeatedSites(rows) {
    return rows.map(r => JSON.stringify(Object.keys(r).sort()
      .filter(k => !["id","OBJECTID","layer"].includes(k)).map(k => [k,r[k]]))).sort().join("\n");
  }
  // The host checks source IDs and geometry twice. Independently check the
  // projected rows against the actual pinned release before any route changes.
  function compareLayer(name, before, after) {
    requireCheck(before.length === after.length);
    const inventory = ["row","materials","nonenergy","lua"].includes(name);
    const sites = name === "facilities" ? new Map(before.map(r => [r.id,r])) : null;
    const seen = new Set();
    for (let i = 0; i < after.length; ++i) {
      const r = after[i], old = sites ? sites.get(r.id) : before[i];
      requireCheck(old && r.id === old.id && !seen.has(r.id) && typeof r.name === "string");
      seen.add(r.id);
      if (sites) {
        requireCheck(sameKeys(r,Object.keys(old).filter(k => k !== "layer")) &&
          r.Kind === old.Kind && r.OBJECTID === old.OBJECTID && r.FacilityKey && r.FacilityID &&
          Object.keys(r).every(k => ["x","y"].includes(k) || typeof r[k] === "string") &&
          Number.isFinite(r.x) && Number.isFinite(r.y) && r.x > -125 && r.x < -113 && r.y > 32 && r.y < 43);
      } else {
        requireCheck(r.url === old.url && JSON.stringify(r.g) === JSON.stringify(old.g) &&
          typeof r.status === "string" && r.status && (r.acres == null || (Number.isFinite(r.acres) && r.acres >= 0)));
        if (inventory) requireCheck(["disp","status","typeCode","product","location"].every(k => r[k] === old[k]));
        else requireCheck(r.status.toLowerCase() !== "closed");
      }
    }
    if (sites) {
      const prior = facilityGroups(before), next = facilityGroups(after);
      requireCheck(prior.size === next.size);
      for (const [key, group] of prior) {
        const proposed = next.get(key);
        requireCheck(proposed?.length === group.length &&
          (group.length === 1 || repeatedSites(group) === repeatedSites(proposed)));
      }
    }
  }
  async function published(data, signal) {
    const {edition, rows} = data;
    requireCheck(data.schema === 2 && data.complete === true && data.base === version.id &&
      edition?.schema === 1 && edition.id === data.active && edition.installedSha256 === version.installedSha256 &&
      sameKeys(rows, all.map(s => s.id)), "Missing, incomplete or mismatched published check.");
    requireCheck(recent(data.completed), "Published check is invalid, future-dated or over 24 hours old.");
    const updates = [], paths = [];
    for (const s of all) {
      const r = rows[s.id], sig = r?.signal;
      requireCheck(r && choices.slice(1,6).includes(r.status) && typeof r.reason === "string");
      if (!["FRESH","UPDATED"].includes(r.status)) continue;
      requireCheck(recent(r.checked) && Date.parse(r.checked) <= Date.parse(data.completed) &&
        digest(sig?.sha256) && (s.kind === "file" ? Number.isSafeInteger(sig.bytes) && sig.bytes > 0 :
          s.kind === "arcgis" && sig.fullReads === 2 && sig.count === s.count && sig.idsSha256 === s.idsSha256));
      if (r.status === "FRESH") requireCheck(sig.sha256 === s.sha256);
      else {
        const pin = edition.pins[s.id];
        requireCheck(pin && pin.sha256 === sig.sha256 && sig.sha256 !== s.sha256 &&
          pin.count === s.count && pin.idsSha256 === s.idsSha256 && pin.retrieved === r.checked &&
          typeof pin.vintage === "string");
        updates.push(s.id);
      }
    }
    const proposed = new Set(updates);
    for (const [path, name] of caPublished.layers) {
      const group = caPublished.sources[name];
      if (!group.some(id => proposed.has(id))) continue;
      for (const id of group) {
        requireCheck(["FRESH","UPDATED"].includes(rows[id]?.status));
        proposed.delete(id);
      }
      paths.push(path);
    }
    requireCheck(!proposed.size && sameKeys(edition.pins, updates) && sameKeys(edition.routes, paths) &&
      sameKeys(edition.hashes, paths) && (paths.length ? /^[a-f0-9]{24}$/.test(edition.id) : edition.id === version.id));
    const staged = new Map();
    if (file && paths.length) {
      for (const id of updates) rows[id] = {...rows[id], status:"UNVERIFIABLE",
        reason:"This download cannot verify hosted replacements. Open the hosted map or run the local helper."};
    } else if (paths.length) {
      const pins = JSON.parse(await verifiedText("mapfresh/installed.json", version.installedSha256, signal));
      for (const path of paths) {
        const name = caPublished.layers.get(path), sha = edition.hashes[path], route = edition.routes[path];
        requireCheck(digest(sha) && sha !== pins[path] && route === "mapfresh/versions/" + edition.id + "/" + sha + ".js");
        const [before, after] = await Promise.all([
          readLayer(name, path, pins[path], signal), readLayer(name, route, sha, signal)
        ]);
        compareLayer(name, before, after);
        staged.set(name, after);
      }
    }
    requireCheck(!signal.aborted && caPublished.select(staged), "Verification timed out. Kept the installed edition.");
    if (staged.size) activeVersion = edition;
    feed = data;
    banner = (file ? "Bundled runner check · " : "Published runner check · ") + fmt(data.completed) +
      (file ? ". Saved result only. Use Open California Map.pyw for automatic Windows checks." :
        staged.size ? ". Verified replacements are active in this tab." : ". Checked on the host, read on open.");
    render();
  }
  // The authenticated helper returns only the immutable objects committed by
  // this pass. Keep the visible edition while checking the complete set.
  async function activate(data) {
    const {edition,rows,objects}=data;
    requireCheck(recent(data.completed) && sameKeys(rows,all.map(s=>s.id)) &&
      edition?.schema===1 && edition.id===data.active && edition.installedSha256===version.installedSha256);
    const updates = new Set(all.filter(s=>rows[s.id].status==="UPDATED").map(s=>s.id));
    const paths = [...caPublished.layers].filter(([,name])=>caPublished.sources[name].some(k=>updates.has(k)));
    requireCheck(sameKeys(objects,paths.map(([path])=>path)));
    if (!paths.length) {
      requireCheck(!updates.size && data.active===version.id);
      return;
    }
    requireCheck(/^[a-f0-9]{24}$/.test(data.active) && data.active!==version.id);
    const staged = new Map();
    for (const [path,name] of paths) {
      for (const id of caPublished.sources[name]) {
        const r=rows[id], pin=edition.pins[id] || all.find(s=>s.id===id);
        requireCheck(["FRESH","UPDATED"].includes(r.status) && recent(r.checked) &&
          Date.parse(r.checked)<=Date.parse(data.completed) && r.signal.fullReads===2 &&
          r.signal.sha256===pin.sha256 && r.signal.count===pin.count && r.signal.idsSha256===pin.idsSha256);
        if (updates.has(id)) requireCheck(pin.retrieved===r.checked && pin.sha256!==(version.pins[id]||all.find(s=>s.id===id)).sha256);
        updates.delete(id);
      }
      const sha=edition.hashes[path], text=objects[path];
      requireCheck(digest(sha) && typeof text==="string" &&
        edition.routes[path]==="mapfresh/versions/"+edition.id+"/"+sha+".js");
      const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)));
      requireCheck(Array.from(hash,v=>v.toString(16).padStart(2,"0")).join("")===sha);
      const after=await decodeLayer(name,text);
      await obtain(name);
      const prior=db[name], joined=!!mlrsLayer[name];
      compareLayer(name,joined?prior.map(r=>({...r,g:r.g?true:null})):prior,after);
      for (let i=0;i<after.length;i++) {
        const row=after[i];
        row.layer=name;
        if (joined) row.g=prior[i].g;
        if (row.g) bounds(row);
      }
      staged.set(name,after);
    }
    requireCheck(!updates.size);
    // No await or UI callback between assignments. Joined polygon rings and
    // serials have already been verified. New arrays get fresh spatial indices.
    for (const [name,arr] of staged) db[name]=arr;
    activeVersion=edition;
    if (db.well) recountWellSTAR();
    if (ready) {
      if (currentHits.some(r=>staged.has(r.layer))) clearCard(false);
      stopHover(); draw(); showList(); window.CAEngineering?.selection();
    }
    banner="Verified replacements are active in this tab.";
  }
  async function ingest(data) {
    if (data.schema !== 1 || !data.rows || data.base !== version.id)
      throw Error("The check belongs to another map version. Reload to check this edition.");
    if (data.complete) await activate(data);
    feed = data;
    render();
  }
  async function check() {
    try {
      if (!local) {
        const signal = AbortSignal.timeout(45000);
        const data = file ? JSON.parse(document.getElementById("ca-snapshot").textContent) :
          await (await get("mapfresh/status.json", signal)).json();
        await published(data, signal);
        return;
      }
      const config = window.CAFreshLocal;
      if (!config || !/^[a-f0-9]{64}$/.test(config.key) || !Number.isInteger(config.port))
        throw Error("Checks have not been configured for this copy.");
      const request = async action => {
        const response = await fetch("http://127.0.0.1:" + config.port + "/" + action, {
          method:"POST", cache:"no-store", credentials:"omit", body:config.key,
          signal:AbortSignal.timeout(10000)
        });
        if (!response.ok) throw Error("Local helper could not check the installed version.");
        return response.json();
      };
      let data;
      for (let attempt = 0; attempt < 3; ++attempt) {
        try { data = await request("check"); break; }
        catch (e) { if (attempt === 2) throw e; await pause(1200); }
      }
      const id = data.run;
      while (true) {
        if (data.failure) throw Error(data.failure);
        requireCheck(data.run===id);
        await ingest(data);
        if (data.complete) break;
        await pause(2200);
        data = await request("state/" + id);
      }
    } catch (err) {
      caPublished.select();
      feed = {};
      failed = true;
      banner = local ? "Local check unavailable. Open the map with Open California Map.pyw. " + err.message :
        "Check unavailable. " + err.message;
      render();
    }
  }
  render();
  check();
})();
