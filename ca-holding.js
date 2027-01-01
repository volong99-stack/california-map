/* The CA screen is computed offline by reporting API, field, area and pool.
   Read its completion evidence separately from ONRR's active commitments. */
window.CAHolding = (() => {
  "use strict";
  let associationRequest, accuracyRequest;
  const state = () => window.NMNoCapableWell.state;

  function ensureOnrrHolding() {
    if (associationRequest) return associationRequest;
    associationRequest = (async () => {
      if (!window.NM_ONRR_HOLDING) await loadScript("data/onrr-holding.js");
      const data = window.NM_ONRR_HOLDING;
      if (!data?.cases || !data.extractSha256) throw Error("ONRR data unavailable");
      const byLease = new Map();
      for (const [serial, c] of Object.entries(data.cases)) {
        // Geometry fallback candidates are never commitments.
        if (c.source !== "ONRR") continue;
        for (const lease of c.committedLeases || []) {
          if (!lease.mlrs || !lease.inMap) continue;
          if (!byLease.has(lease.mlrs)) byLease.set(lease.mlrs, []);
          byLease.get(lease.mlrs).push({serial, c, lease});
        }
      }
      return {data, byLease};
    })().catch(error => { associationRequest = null; throw error; });
    return associationRequest;
  }

  // Match the public screen's cache-busting status check and last-good retry.
  function loadFresh(path, key) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script"), prior = window[key];
      const timer = setTimeout(() => finish(false), 30000);
      function finish(ok) {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        const value = window[key];
        if (ok && value && value !== prior) resolve(value);
        else reject(Error("Unavailable " + path));
      }
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      script.src = "data/" + path + ".js?t=" + Date.now();
      document.body.append(script);
    });
  }

  function usable(a) {
    const total = Object.values(a?.coverage?.results || {}).reduce((n, count) => n + count, 0);
    return !!(a?.dataId && a.asOf?.screen && a.asOf.productionFile && a.asOf.files?.onrrExtract &&
      a.producingSince && a.wells && a.pools && Object.keys(a.wells).length && Object.keys(a.pools).length &&
      a.cases && total && total === Object.keys(a.cases).length &&
      Object.values(a.cases).every(c => c?.result && Array.isArray(c.via) && Array.isArray(c.completions)));
  }
  function renderFreshness(s) {
    const host = $("nocap-fresh"), a = s.accuracy, status = s.refresh;
    host.textContent = "WellSTAR / MLRS screen · " + (a?.asOf.screen || "2026-12-31") +
      " · Reported oil or gas since " + (a?.producingSince || "2026-08") + ". ONRR XREF · Dec 2, 2025.";
    if (a && status?.ok && typeof status.checkedAt === "string" && a.dataId === status.dataId)
      host.append(" Packaged facts checked " + status.checkedAt.slice(0, 10) + ".");
    const warn = !a ? "Completion evidence unavailable. Showing the saved screen." :
      s.accuracyFallback ? "Using last verified completion evidence." :
      !status?.ok || status.dataId !== a.dataId ? "Cannot confirm this snapshot’s refresh status." : "";
    if (warn) {
      const d = document.createElement("div");
      d.className = "nocap-fresh-warn";
      d.textContent = "CHECK · " + warn;
      host.append(d);
    }
  }
  function check() {
    if (accuracyRequest) return accuracyRequest;
    const s = state();
    accuracyRequest = (async () => {
      s.refresh = await loadFresh("holding-refresh-status", "NM_HOLDING_REFRESH").catch(() => null);
      if (!s.accuracy || s.accuracyFallback || !s.refresh?.ok || s.refresh.dataId !== s.accuracy.dataId) {
        s.accuracyFallback = true;
        for (const file of ["holding-accuracy", "holding-accuracy-last-good"]) {
          const a = await loadFresh(file, "NM_HOLDING_ACCURACY").catch(() => null);
          if (!usable(a) || (s.accuracy && a.asOf.productionFile < s.accuracy.asOf.productionFile)) continue;
          if (file === "holding-accuracy" && s.refresh?.ok && a.dataId !== s.refresh.dataId) continue;
          s.accuracy = a;
          s.accuracyFallback = file !== "holding-accuracy";
          break;
        }
        window.NM_HOLDING_ACCURACY = s.accuracy;
      }
      renderFreshness(s);
      return s.accuracy;
    })().finally(() => { accuracyRequest = null; });
    return accuracyRequest;
  }

  function add(host, tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    host.append(el);
    return el;
  }
  function rows(host, headings, body) {
    const wrap = add(host, "div", null, "ca-evidence-scroll");
    const t = add(wrap, "table"), tr = add(t, "tr");
    for (const title of headings) add(tr, "th", title).scope = "col";
    for (const values of body) {
      const line = add(t, "tr");
      for (const v of values) add(line, "td", v || "—");
    }
  }
  function showIdentifiers(host, r, {data, byLease}) {
    host.replaceChildren();
    add(host, "h3", "ONRR identifiers");
    if (r.kind === "Lease") {
      const matches = byLease.get(r.id) || [];
      add(host, "div", "MLRS serial · " + r.id);
      if (!matches.length) {
        add(host, "p", "CHECK · No active agreement link for this lease in the extract.");
      } else {
        for (const {serial, c, lease} of matches) {
          const group = add(host, "div", null, "ca-onrr-link");
          group.dataset.agreement = serial;
          add(group, "strong", c.onrrName || c.mapName || serial);
          add(group, "div", "MLRS agreement · " + serial + (r.via.includes(serial) ? " · Allocation route" : ""));
          add(group, "div", "ONRR agreement number · " + (c.onrrAgreementNbr || "—"));
          add(group, "div", "Legacy agreement number · " + (c.legacyAgreementNbr || "—"));
          add(group, "div", "ONRR lease number · " + (lease.onrrLease || "—"));
          add(group, "div", "Legacy lease number · " + (lease.legacy || "—"));
        }
      }
    } else {
      const c = data.cases[r.id];
      if (c?.source === "ONRR") {
        for (const [label, value] of [
          ["ONRR name", c.onrrName], ["MLRS serial", r.id],
          ["ONRR agreement number", c.onrrAgreementNbr], ["Legacy agreement number", c.legacyAgreementNbr]
        ]) add(host, "div", label + " · " + (value || "—"));
        const leases = c.committedLeases || [];
        add(host, "strong", "ONRR committed leases (" + leases.length + ")");
        if (leases.length) rows(host, ["MLRS serial", "Legacy lease number", "ONRR lease number"],
          leases.map(l => [l.inMap ? l.mlrs : (l.mlrs || "CHECK · No MLRS serial") + " (not on this map)", l.legacy, l.onrrLease]));
        else add(host, "p", "CHECK · No active lease commitment in the extract.");
      } else add(host, "p", "CHECK · No verified ONRR commitment. A spatial match alone cannot establish allocation.");
    }
    add(host, "p", "XREF " + data.xrefUpdated + " · Associations only. Production comes from WellSTAR.", "muted");
    const link = add(host, "a", "ONRR association extract (CSV)");
    link.href = "update-data/holding-refresh/onrr-association-extract.csv";
    link.download = "onrr-association-extract.csv";
  }

  function showCompletions(host, r, a, assoc) {
    const item = a?.cases[r.id];
    if (!item || item.result !== r.status || item.via.join() !== r.via.join()) {
      host.textContent = "CHECK · Completion facts unavailable or inconsistent with the saved screen.";
      return;
    }
    if (item.via.length && (!assoc || a.asOf.files.onrrExtract !== assoc.data.extractSha256 ||
        !item.via.every(id => assoc.byLease.get(r.id)?.some(m => m.serial === id)))) {
      host.textContent = "CHECK · Could not confirm the saved allocation against this ONRR extract.";
      return;
    }
    const sources = item.via.length ? item.via : [r.id];
    const facts = sources.flatMap(id => a.cases[id]?.completions || []);
    if (!facts.length && !r.apis.length) return;
    const apis = [...new Set(facts.map(([api]) => api.slice(2, 10)))].sort();
    if (apis.join() !== r.apis.join() || facts.some(([api, key, month]) =>
        month < a.producingSince || !a.wells[api.slice(0, 10)]?.p.includes(key) || !a.pools[key])) {
      host.textContent = "CHECK · Could not verify the completed intervals for this case.";
      return;
    }
    const d = add(host, "details");
    add(d, "summary", "WellSTAR completion evidence (" + facts.length + ")");
    add(d, "p", (item.via.length ? "Allocated through " + item.via.join(", ") + ". " : "") +
      "Last positive reported oil or gas by completion. Field, area and pool identify the reporting interval.");
    rows(d, ["Reporting API", "Field / area / pool", "Last month", "Interval basis"],
      facts.map(([api, key, month, basis]) => [api, key + " · " + a.pools[key].name, month, basis]));
  }
  function append(parent, r) {
    const ids = add(parent, "section", "Loading ONRR identifiers…", "mcp-onrr");
    const facts = add(parent, "section", null, "ca-holding-facts");
    const links = ensureOnrrHolding().then(assoc => {
      if (ids.isConnected) showIdentifiers(ids, r, assoc);
      return assoc;
    }).catch(() => {
      ids.textContent = "CHECK · ONRR identifiers could not be loaded.";
      return null;
    });
    Promise.all([links, accuracyRequest || state().accuracy || check()]).then(([assoc, a]) => {
      if (facts.isConnected) showCompletions(facts, r, a, assoc);
    }).catch(() => { facts.textContent = "CHECK · Completion evidence could not be read."; });
  }
  return {append, check};
})();
