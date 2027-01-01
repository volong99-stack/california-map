// The saved screen owns its 439 rows. Inventory adds only the remaining
// serials in each source layer, including unscreened Authorized products.
window.CACoreInventory = (() => {
  "use strict";
  const families = {
    leases: {service:"Leases", kinds:["Lease"]},
    agreements: {service:"Agreements", kinds:["CA","Unit"]},
    participating: {service:"Participating_Areas", kinds:["PA"]}
  };
  function rows(layer, features, unlocated, screen) {
    const {service, kinds} = families[layer];
    const url = "https://nlsdbpubgis.blm.gov/arcgishub/rest/services/HUB/BLM_Natl_MLRS_Oil_and_Gas_" +
      service + "/FeatureServer/0/query?where=CSE_NR%3D%27";
    const anchors = new Map([...screen].filter(([,r]) => kinds.includes(r.kind)));
    const seen = new Set(), out = [];
    for (const group of [features, unlocated]) for (const f of group) {
      const p = f.properties, id = p.nr, mapped = group === features;
      if (!id || seen.has(id) || (mapped ? !["Polygon","MultiPolygon"].includes(f.geometry?.type) : f.geometry !== null))
        throw Error("Invalid MLRS inventory record in " + layer + " · " + id);
      seen.add(id);
      const kind = layer !== "agreements" ? kinds[0] : p.type === "318310" ? "CA" :
        p.prod.includes("UNIT AGREEMENT") ? "Unit" : "Other";
      const prior = anchors.get(id);
      if (p.anchor !== !!prior || (prior && (prior.kind !== kind || prior.typeCode !== p.type ||
          prior.disposition !== "Authorized" || p.disp !== prior.disposition || prior.hasGeometry !== mapped)))
        throw Error("MLRS screen mismatch in " + layer + " · " + id);
      if (prior) {
        anchors.delete(id);
        continue;
      }
      const r = {id, name:p.name, kind, disposition:p.disp, product:p.prod, typeCode:p.type,
        counties:p.counties, county:p.county, effective:p.eff, end:p.exp, formation:p.frmtn,
        sourceProduction:p.prdcng, acres:p.acres,
        url:url + encodeURIComponent(id) + "%27&outFields=%2A&returnGeometry=false&f=html"};
      if (!mapped) r.location = "CHECK";
      r.g = CARegister.attach(r, f);
      out.push(r);
    }
    if (anchors.size) throw Error("Missing MLRS screen records in " + layer);
    return out;
  }
  return {rows};
})();

// Join display attributes to the public MLRS files only when a layer opens.
// The unlocated script is a file:// compatible copy of the coverage JSON.
window.CAMLRS = (() => {
  "use strict";
  const symbols = {
    leases:'NM_LEASES', agreements:'NM_AGREEMENTS', participating:'NM_PARTICIPATING',
    'rights-of-way':'NM_RIGHTS_OF_WAY', 'mineral-materials':'NM_MINERAL_MATERIALS',
    'non-energy-leasables':'NM_NON_ENERGY', geothermal:'NM_GEOTHERMAL', 'lua-lpe':'NM_LUA_LPE'
  };

  async function load(key, layer) {
    const core = inventorySlots.includes(key);
    // The original agreement register uses NM_AGREEMENTS too. Finish that
    // exact join and release its global before loading all 209 mapped rows.
    if (core) await obtain('federal');
    const [, , rows] = await Promise.all([
      script('data/' + layer + '.js'), script('data/mlrs-unlocated.js'),
      core ? null : data(key, key === 'geothermal' ? 'geothermal-display' : key)
    ]);
    const mapped = window[symbols[layer]].features;
    const missing = CA_MLRS_UNLOCATED[layer].features;
    if (core) return CACoreInventory.rows(layer, mapped, missing, caseMap);

    // The CA projection keeps legacy numbers, public party and status dates.
    // It contains location flags, never a second set of polygons.
    const remaining = new Map();
    for (const group of [mapped, missing]) for (const f of group) {
      const id = f.properties.nr;
      if (!id || remaining.has(id) || (group === mapped ?
          !['Polygon','MultiPolygon'].includes(f.geometry?.type) : f.geometry !== null))
        throw Error('Invalid MLRS feature in ' + layer + ' · ' + id);
      remaining.set(id, f);
    }
    for (const r of rows) {
      const f = remaining.get(r.id);
      if (!f || r.disp !== f.properties.disp || r.status !== r.disp ||
          (f.geometry ? r.g !== true : r.g !== null || r.location !== 'CHECK'))
        throw Error('MLRS display mismatch in ' + layer + ' · ' + r.id);
      remaining.delete(r.id);
      r.g = CARegister.attach(r, f);
    }
    if (remaining.size) throw Error('Missing display attributes for ' + layer);
    return rows;
  }

  function detail(r) {
    const source = r.layer === 'geothermal' && CARegister.url(r.id) ? ' · ' + CARegister.registerLink(r.id) : '';
    return '<h3>MLRS inventory</h3><p class="muted">Outside the 439-case holding screen. No holding determination.</p>' +
      table([['Serial',r.id],['Disposition',r.disposition || r.disp],['Disposition date',r.statusDate],
        ['Location',r.g ? 'Mapped' : 'CHECK · no published polygon'],['Name',r.name],
        ['Product',r.product],['Case type',r.typeCode],['Legacy',r.legacy],['MLRS party',r.operator],
        ['Counties',r.counties?.join(', ')],['Recorded acres',r.acres ?? 'CHECK'],['Commodity',r.commodity],
        ['Formation',r.formation],['Effective',r.effective],['Recorded end',r.end],
        ['BLM production label',r.sourceProduction || r.producing]]) + link('MLRS record ↗',r.url) + source;
  }
  return {load, detail};
})();
