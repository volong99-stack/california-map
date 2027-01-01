// Report 122 uses the exact serial, with the quotation marks inside the query value.
window.CARegister = (() => {
  "use strict";
  const srp = window.NM_SRP;
  const serials = new Set(srp?.serials || []);
  const byRow = new WeakMap();
  const url = id => srp?.landing && serials.has(id)
    ? 'https://reports.blm.gov/iReport/MLRS/122/?sn=' + encodeURIComponent('"' + id + '"')
    : null;

  function registerLink(id) {
    const href = url(id);
    if (!href) return '<span class="muted">CHECK · No Report 122 entry in this index.</span>';
    return '<a class="mcp-srp" target="_blank" rel="noopener noreferrer" href="' + esc(href) +
      '" title="Serial Register Page for ' + esc(id) + '">Open BLM SRP ↗</a>' +
      '<div class="muted">BLM Report 122 · ' + esc(id) + '. If prompted, accept the DOI notice to continue.</div>';
  }

  // Keep the original screening rows and credited intervals. Both the map
  // and the picker use the published agreement shape, including its holes.
  function geometry(row) {
    const item = byRow.get(row);
    return item ? item.feature.geometry : row.g?.length ? {type:'Polygon', coordinates:row.g} : null;
  }
  function attach(row, feature) {
    const g = feature.geometry;
    const rings = !g ? null : g.type === 'MultiPolygon' ? g.coordinates.flat() : g.coordinates;
    byRow.set(row, {feature, rings});
    return rings;
  }
  function rings(row) {
    return byRow.has(row) ? byRow.get(row).rings : row.g;
  }
  function index(collection) {
    const entries = new Map();
    for (const f of collection.features) {
      const id = f.properties.nr;
      if (!id || entries.has(id) || (f.geometry && !['Polygon','MultiPolygon'].includes(f.geometry.type)))
        throw Error('Invalid agreement record ' + id);
      entries.set(id, f);
    }
    return entries;
  }

  async function federal(rows) {
    // Read the original register enrichment before loading the full inventory.
    // The two source files use the same global, but serve different purposes.
    await script('data/screen/agreements.js');
    const entries = index(window.NM_AGREEMENTS);
    delete window.NM_AGREEMENTS;
    const cases = rows.filter(r => r.kind === 'CA' || r.kind === 'Unit');
    if (entries.size !== cases.length || cases.some(r => !entries.has(r.id)))
      throw Error('Agreement serials differ from the federal screen');
    for (const r of cases) {
      const f = entries.get(r.id);
      attach(r, f);
      // Keep register wording separate from the formation used by the screen.
      r.registerFormation = f.properties.frmtn;
      r.registerCounties = f.properties.counties;
      r.registerEffective = f.properties.eff;
      r.registerExpiration = f.properties.exp;
    }
  }
  async function state() {
    await script('data/agreements-state.js');
    const rows = [];
    for (const feature of index(window.NM_AGREEMENTS_STATE).values()) {
      const p = feature.properties;
      const r = {id:p.nr, name:p.name, kind:p.prod, disposition:p.disp, acres:p.acres,
        counties:p.counties, effective:p.eff, end:p.exp, formation:p.frmtn, production:p.prdcng};
      r.g = attach(r, feature);
      rows.push(r);
    }
    return rows;
  }

  function agreementDetail(r) {
    const p = byRow.get(r)?.feature.properties;
    if (!p) return '';
    const isState = r.layer === 'stateAgreements';
    const heading = isState ? 'State Lands Commission agreement' : 'MLRS agreement · Report 122';
    const source = isState
      ? '<p class="note">Partial register including historical instruments. Verify current terms with the ' +
        link('California State Lands Commission', 'https://www.slc.ca.gov/oil-gas/leases/lease-information/') + '.</p>'
      : '<p class="muted">Register labels are shown as recorded. Confirm the completed interval before crediting production.</p>';
    return '<h3>' + heading + '</h3>' + table([
      ['Record', p.nr], ['Name', p.name], ['Instrument', p.prod], ['Case type', isState ? null : p.type],
      ['Counties', p.counties.join(', ') || 'CHECK'], ['Disposition', p.disp || 'CHECK'],
      ['Recorded acres', p.acres], ['Formation', p.frmtn || 'CHECK'], ['Effective', p.eff || 'CHECK'],
      ['Recorded end', p.exp || 'CHECK'], ['Production label', p.prdcng || 'CHECK']
    ]) + source;
  }
  return {url, registerLink, geometry, rings, attach, federal, state, agreementDetail};
})();
