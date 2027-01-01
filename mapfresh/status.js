(() => {
  "use strict";
  const version = JSON.parse(document.getElementById("ca-version").textContent);
  const all = window.CAFreshSources;
  if (!Array.isArray(all) || !all.length) {
    const warning = document.createElement("p");
    warning.textContent = "Warning · Source list unavailable. Data freshness cannot be verified.";
    document.querySelector("#side h1").after(warning);
    return;
  }
  const file = location.protocol === "file:";
  const local = file && !!window.CAFreshLocal;
  const registry = new Map(all.map(s => [s.id, s]));
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const fmt = text => typeof text !== "string" ? "Not recorded" : text.includes("T") && !isNaN(Date.parse(text))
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
    '<footer>Flagged sources did not update. A count or key comparison cannot verify record contents. Times are in UTC.</footer>';
  document.body.appendChild(box);
  const q = selector => box.querySelector(selector);
  const choices = ["All statuses", "UPDATED", "FLAGGED", "Checking"];
  choices.forEach(label => q("select").add(new Option(label, label)));
  bar.onclick = () => { box.showModal(); render(); };
  q("#mf-close").onclick = () => box.close();
  q("input").oninput = q("select").onchange = () => { q("#mf-scroll").scrollTop = 0; render(); };
  let feed = {}, banner = "", failed = false, checking = false;
  function rowFor(s) {
    const row = feed.rows?.[s.id];
    if (failed) return {status:"FLAGGED", reason:banner};
    if (!row || !feed.complete) return {status:"Checking", reason:"Waiting for a completed check."};
    if (row.status === "UPDATED" && feed.active !== version.id)
      return {...row, status:"FLAGGED", reason:"Source updated in a newer edition. Reload to see it."};
    if (!recent(row.checked))
      return {...row, status:"FLAGGED", reason:"Saved check expired. Last run " + row.status + " · " + row.reason};
    return row;
  }
  // The status table and both point details read the same verified receipt.
  // A count, a check time or a changed source never advances a record's vintage.
  window.CAFreshness = Object.freeze({source(id) {
    const s = registry.get(id);
    if (!s) return null;
    const row = rowFor(s), pin = version.pins[id] || s;
    return {id, label:s.label, status:row.status, flagged:row.status==="FLAGGED", reason:row.reason, checked:row.checked,
      vintage:pin.vintage || pin.retrieved, retrieved:pin.retrieved, checking};
  }});
  function render() {
    const list = all.map(s => [s, rowFor(s)]);
    const counts = {};
    for (const [, r] of list) counts[r.status] = 1 + (counts[r.status] || 0);
    const warning = counts.FLAGGED ? counts.FLAGGED + " sources flagged as not updated" : "";
    const hint = [counts.FLAGGED && counts.FLAGGED + " flagged",
      counts.UPDATED && counts.UPDATED + " updated", counts.Checking && counts.Checking + " checking"].filter(Boolean).join(" · ");
    barTitle.textContent = "Data freshness" + (hint ? " · " + hint : " · " + list.length + " sources");
    barDetail.textContent = banner || warning || "View check times and installed versions";
    bar.classList.toggle("mf-warn", !!warning);
    document.dispatchEvent(new Event("california:source-status"));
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
      const pin = version.pins[s.id] || {};
      const vintage = pin.vintage || s.vintage || "Vintage unknown";
      if (!vintage.startsWith("Retrieved ") || !s.retrieved) installed.append(el("span", vintage));
      if (s.period && !vintage.includes(s.period)) installed.append(el("small", "Period · " + s.period));
      if (pin.retrieved || s.retrieved || !s.vintage) installed.append(el("small", "Retrieved · " + fmt(pin.retrieved || s.retrieved)));
      const stamp = el("td", r.checked ? fmt(r.checked) : "No check yet");
      if (r.requested) stamp.append(el("small", "Requested · " + fmt(r.requested)));
      if (r.signal?.modified && !/^\d{14}/.test(r.signal.modified)) stamp.append(el("small", "Source modified · " + r.signal.modified));
      result.append(el("b", r.status, "mf-badge mf-" + r.status), el("small", r.reason || ""));
      if (r.index) {
        const index = r.index;
        const number = n => Number.isSafeInteger(n) ? n.toLocaleString() : "unknown";
        const detail = el("details");
        detail.append(el("summary", "Key comparison"),
          el("small", "Source rows · " + number(index.count) + " · Installed · " + number(index.installedCount)),
          el("small", "Missing here · " + number(index.missing) + " · Retained here only · " + number(index.retained)));
        if (index.sha256) detail.append(el("small", "Index SHA-256 " + index.sha256));
        result.append(detail);
      }
      if (r.signal?.sha256) {
        const detail = el("details");
        detail.append(el("summary", "Revision evidence"), el("small", "Source SHA-256 " + r.signal.sha256));
        if (r.signal.idsSha256) detail.append(el("small", "Ordered IDs " + r.signal.idsSha256));
        if (r.signal.scope?.fields && Number.isSafeInteger(r.signal.scope.count)) detail.append(el("small", "Compared · "+r.signal.scope.fields+
          (r.signal.scope.geometry?" and geometry":"")+" · "+r.signal.scope.count.toLocaleString()+" rows"));
        if (r.signal.transferBytes!=null) detail.append(el("small", "Response bodies · "+r.signal.transferBytes.toLocaleString()+" bytes"));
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
  // The receipt can describe the installed edition but cannot supply scripts,
  // paths or replacement rows. Only a checked, atomically switched index can.
  function verifyReceipt(data, active) {
    const {edition, rows}=data;
    requireCheck(data.complete===true && edition?.schema===1 && edition.id===data.active &&
      edition.installedSha256===version.installedSha256 && sameKeys(rows,all.map(s=>s.id)) &&
      Date.parse(data.completed)<=Date.now()+300000, "Missing or inconsistent check.");
    if(active) {
      requireCheck(data.active===version.id, "A different edition is available. Reload the map.");
      for(const group of ["routes","hashes","pins"]) {
        requireCheck(sameKeys(edition[group],Object.keys(version[group])));
        for(const k of Object.keys(version[group]))
          requireCheck(JSON.stringify(edition[group][k])===JSON.stringify(version[group][k]));
      }
    }
    for(const s of all) {
      const row=rows[s.id], sig=row?.signal, pin=edition.pins[s.id] || s;
      requireCheck(row && ["FLAGGED","UPDATED"].includes(row.status) && typeof row.reason==="string" &&
        row.reason.trim() && typeof row.checked==="string" && Date.parse(row.checked)<=Date.parse(data.completed) &&
        (row.flagged==null || row.flagged===(row.status==="FLAGGED")));
      if(row.status==="FLAGGED")continue;
      requireCheck(data.base!==data.active && pin.retrieved===row.checked &&
        ["added","backfills","corrections"].some(k=>Number.isSafeInteger(row.counts?.[k]) && row.counts[k]>0) &&
        digest(sig?.sha256) && sig.sha256===pin.sha256 &&
        (s.kind==="file" ? Number.isSafeInteger(sig.bytes) && sig.bytes>0 :
         s.kind==="arcgis" && sig.fullReads===2 && sig.count===pin.count &&
         sig.count>0 && digest(sig.idsSha256) && sig.idsSha256===pin.idsSha256));
    }
  }
  function published(data) {
    requireCheck(data.schema===2);
    verifyReceipt(data,true);
    feed=data;
    banner=(recent(data.completed)?"":"Expired · ")+(file?"Saved check · ":"Published check · ")+fmt(data.completed)+
      (file && !local?". Use Open California Map.pyw for live checks.":"");
    render();
  }
  let sessionData=false;
  document.addEventListener("california:update-overlay",()=>{sessionData=true;});
  function ingest(data) {
    requireCheck(data.schema===1 && !!data.rows && data.base===version.id,
      "The check belongs to another map version. Reload to check this edition.");
    if(data.complete) {
      requireCheck(data.verified===true);
      verifyReceipt(data,data.active===version.id);
      checking=false;
      banner="Local check · "+fmt(data.completed);
      if(data.commitError)banner="No changes applied. "+data.commitError;
      if(data.active!==version.id) {
        banner="Verified edition ready. Reload to open it.";
        // A reload also rebuilds every live index. Never discard a session import.
        if(!sessionData && !document.querySelector("dialog[open],input[type=file]:valid:required")) {
          if(ready)save();
          location.reload();
          return;
        }
      }
      feed=data;
    } else {
      // Until readback succeeds, leave the previous completed outcome in
      // each point and identify it as such while the new run progresses.
      checking=true;
      banner="Checking sources · "+Object.keys(data.rows).length+" of "+all.length+
        (feed.complete?". Showing the last completed run.":"");
    }
    render();
  }
  async function check() {
    try {
      if (!local) {
        const signal = AbortSignal.timeout(45000);
        const data = file ? JSON.parse(document.getElementById("ca-snapshot").textContent) :
          await (await get("mapfresh/status.json", signal)).json();
        published(data);
        return;
      }
      try { published(JSON.parse(document.getElementById("ca-snapshot").textContent)); }
      catch { /* A verified helper response can still supply a complete receipt. */ }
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
        ingest(data);
        if (data.complete) break;
        await pause(2200);
        data = await request("state/" + id);
      }
    } catch (err) {
      feed = {};
      checking = false;
      failed = true;
      banner = local ? "Local check unavailable. Open the map with Open California Map.pyw. " + err.message :
        "Check unavailable. " + err.message;
      render();
    }
  }
  render();
  check();
})();
