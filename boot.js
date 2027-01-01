"use strict";
function legendModel(){
 const out=[],add=(id,title,entries,breaks)=>{if(entries.length)out.push({id,title,entries,breaks})};
 const owner=map.hasLayer(ownBase);$('map').classList.toggle('nm-own-basemap',owner);
 add('ownership','Surface ownership (BLM SMA)'+(owner?' · basemap':''),agencyCats.filter(([k])=>ownerOn(k)).map(([k,label,color])=>({label,color})));
 if(isOn('production')&&gridMax>0){
  const at=t=>fmt(Math.expm1(Math.log1p(gridMin)+t*(Math.log1p(gridMax)-Math.log1p(gridMin))));
  const a=NMMap2DBands.on()?Array.from({length:8},(_,i)=>({label:'≈ '+at(i/8)+' – '+at((i+1)/8)+(i===0?' (from min)':i===7?' (to max)':''),color:ramp((i+.5)/8)})):[0,.25,.5,.75,1].map(t=>({label:'≈ '+at(t),color:ramp(t)}));
  add('production','Production cells · '+$('metric').selectedOptions[0].text+' · log scale',[...a,{label:'No supported value (unshaded)',color:'#e8e2d4'}],a.map(e=>e.label));
 }
 if(isOn('well')){
  const entries=Object.entries(wc).filter(([k])=>sw.choice('status',k==='Canceled'?'Cancelled':k)).map(([label,color])=>({label,color,kind:'dot'}));
  if(entries.length)entries.push({label:'Black ring = injection / disposal',color:'#fff',kind:'dot',ring:true});
  if($('lyBottomHole').checked&&manual.length)entries.push({label:'◇ Bottom hole + direction',color:'#3b2f8f',kind:'line'});
  add('wells','WellSTAR wells · status',entries);
 }
 for(const k of ['facilities','field','permits'])if(isOn(k))add(k,names[k],[{label:names[k],color:colors[k],kind:k==='field'?'box':'dot'}]);
 add('cases','Leases & agreements',blmKeys.filter(k=>isOn(k)&&visible(k).length).map(k=>({label:names[k],color:colors[k]})));
 if(isOn('county'))add('county','Boundaries',[{label:'County boundary',kind:'line',color:'#444'}]);
 return out;
}
function refresh(){clearCard(false);stopHover();filters();scaleGrid();draw();page=0;showList();save()}
function setPickedMode(on){$('nmPickedOnly').checked=on&&picked.size>0;$('nmMatchWells').checked=false;isolated=null}
function togglePick(id){
 if(picked.has(id)){picked.delete(id);if(!picked.size)setPickedMode(false)}
 else{picked.add(id);setPickedMode(true)}
 filters();draw();showList();save();
}
async function nmSelectArea(bounds){
 const wells=filtered.filter(r=>bounds.contains([r.y,r.x]));
 for(const r of wells)picked.add(r.id);
 if(wells.length){setPickedMode(true);refresh()}
 const cases=await window.CAFederal?.selectInBounds(bounds);
 $('status').textContent='Area selection: '+fmt(wells.length)+' wells, '+fmt(cases?.found||0)+' leases / cases from the layers that are on.';
}
function syncSize(){const s=NMPointSize.getScale();$('ptSizeRange').value=s;$('ptSizeVal').textContent=s.toFixed(1)+'×';if(ready)draw()}
$('ptSizeRange').oninput=e=>NMPointSize.setScale(e.target.value);
$('ptSizeInc').onclick=()=>NMPointSize.step(.2);$('ptSizeDec').onclick=()=>NMPointSize.step(-.2);
window.addEventListener('nm-point-size-change',syncSize);
$('nmResetSettings').onclick=()=>{
 ready=false;
 try{
  const saved={picked:[...picked],cases:{picked:pref.cases?.picked||[]}};
  localStorage.setItem(key,JSON.stringify(saved));localStorage.removeItem('ca_point_size_scale_v1');
  if(!NMMapStates.map2d.reset({wells:['picked'],cases:['picked']},{}))throw Error('Storage unavailable');
  location.reload();
 }catch(e){ready=true;status('Not reset · browser storage is unavailable.')}
};
$('nmPickedClear').onclick=()=>{picked.clear();setPickedMode(false);refresh()};
$('nmPickedExport').onclick=()=>toCSV('My-wells',myRows());
function pickedOpen(v){$('nmPickedList').hidden=!v;$('nmPickedToggle').textContent=v?'Close':'Open';$('nmPickedToggle').setAttribute('aria-expanded',v)}
$('nmPickedToggle').onclick=()=>{pickedOpen($('nmPickedList').hidden);save()};
$('nmHiddenWellsRestore').onclick=()=>{hidden.clear();refresh()};
$('nmShowAllWells').onclick=()=>{setPickedMode(false);refresh()};
$('areaCounty').onclick=()=>{if(!$('areaCounty').disabled){$('areaAuto').checked=true;save();window.CAAnalytics?.county()}};
$('q').oninput=delay(refresh);$('qClear').onclick=()=>{$('q').value='';$('nmMatchWells').checked=false;refresh();$('q').focus()};
$('clearWellDates').onclick=()=>{$('fWellFrom').value=$('fWellTo').value='';refresh()};
$('side').addEventListener('click',e=>{
 const b=e.target.closest('[data-well],[data-well-pick],[data-wpage]');
 if(b?.closest('#results,#nmPickedList')){
  if(b.dataset.wellPick){togglePick(b.dataset.wellPick);return}
  if(b.dataset.wpage){wellPage+=Number(b.dataset.wpage);renderPicked();return}
  const r=apiMap.get(b.dataset.well);
  if(!canSelect(r)){$('status').textContent='This well is hidden or isolated. Restore hidden wells or choose Show all wells.';return}
  $('results').replaceChildren();select(r);return;
 }
 if(e.target.id==='browseSearch')openList('layers','well',$('q').value);
 if(e.target.id==='addMatches'||e.target.id==='removeMatches'){
  const add=e.target.id==='addMatches';for(const r of searched)add?picked.add(r.id):picked.delete(r.id);
  if(add||!picked.size)setPickedMode(add);refresh();
 }
});
for(const el of [$('q'),$('results')])el.addEventListener('keydown',e=>{
 const buttons=[...$('results').querySelectorAll('button')];if(e.key==='Escape'){$('results').replaceChildren();$('q').focus();return}
 if(buttons.length&&(e.key==='Enter'&&e.target===$('q')||['ArrowUp','ArrowDown'].includes(e.key))){e.preventDefault();const i=buttons.indexOf(e.target)+(e.key==='ArrowUp'?-1:1);(i<0?$('q'):buttons[Math.min(i,buttons.length-1)]).focus()}
});
$('side').addEventListener('change',async e=>{
 const el=e.target,id=el.id;
 if(el.dataset.wellToggle){el.checked?hidden.delete(el.dataset.wellToggle):hidden.add(el.dataset.wellToggle);refresh();return}
 if(!id||el.closest(skipScope)||['q','ptSizeRange','pickFeature','spacingUnitsSearch','fmSearch','fmTableQuery','layerListQuery'].includes(id))return;
 if(id==='fProducerOnly'&&el.checked)$('fIdle').checked=true;
 if(id==='fIdle'&&!el.checked)$('fProducerOnly').checked=false;
 if(id==='nmMatchWells'){isolated=null;$('nmPickedOnly').checked=false}
 if(id==='nmPickedOnly'){isolated=null;$('nmMatchWells').checked=false}
 if(id==='fTwp'){secs();if(isOn('production')&&towns[el.value])go(towns[el.value])}
 if(id==='fSec'&&el.value&&isOn('section')){const r=db.section.find(r=>r.name===$('fTwp').value+' '+el.value);if(r)go(r)}
 if(id.startsWith('ly')||['section','township'].includes(id)||id.startsWith('own')||id==='fCounty'&&!db.well){save();await update()}else refresh()
});
for(const d of document.querySelectorAll('#side details[id]'))d.addEventListener('toggle',save);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!card.hidden&&!document.getElementById('ca-history')?.open)clearCard()});
$('spacingUnitsSearch').oninput=()=>{$('spacingUnitsResults').textContent=$('spacingUnitsSearch').value?'CHECK · No California spacing-unit dataset to search.':''};
function oseSync(){
 const on=$('oseOn').checked;
 for(const id of ['oseCounty','oseQ','oseFind','oseClear'])$(id).disabled=!on;
 $('oseResult').textContent=on?'CHECK · No California diversion data.':'Layer off.';
 $('nmActiveEvidence').textContent=on?'OSE water diversions · CHECK · No California coverage.':'Evidence overlays off.';
 window.CAEngineering?.sync();pref.ose={on,q:$('oseQ').value,counties:Array.from($('oseCounty').selectedOptions,o=>o.value)};save()
}
$('oseFind').onclick=$('oseOn').onchange=$('oseCounty').onchange=$('oseQ').oninput=oseSync;
$('oseClear').onclick=()=>{$('oseQ').value='';oseSync()};
window.addEventListener('offline',()=>{if(!map.hasLayer(ownBase)){map.removeLayer(baseStreet);map.removeLayer(baseSat);nmNoBasemap.addTo(map)}});
$('methods').innerHTML='<p>'+link('WellSTAR wells','https://gis.conservation.ca.gov/server/rest/services/WellSTAR/Wells/MapServer/0')+' · '+link('Fields','https://gis.conservation.ca.gov/server/rest/services/CalGEM/Admin_Bounds/MapServer/0')+' · '+link('BLM PLSS','https://gis.blm.gov/natlplss/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer')+' · '+link('ONRR reference lists','https://onrr-frontend.app.cloud.gov/references/reference-lists')+' · '+link('Pull and coverage notes','sources.html')+'</p>'+
 '<p>Monthly records use the 2023 UCSB mirror of DOC reports for 1977–2019 and WellSTAR files from 2020. Pre-1977 is request-only and was not downloaded. Surface summaries and screening use WellSTAR from January 2020. August 2026 is the screening month. Later reporting is incomplete. Unreported volume is unknown. Grid shading uses non-directional survey keys and eight equal steps on the log scale. Zoom in for section lines and labels.</p>'+
 '<p>Use No producing to inspect authorized federal records and CHECK listings. Only reported, qualifying non-directional production can support direct credit. A CA requires its own formation. A producing agreement can hold leases committed through ONRR. Estimated ends use 10 years for leases and 2 for CAs after MLRS and ONRR dates.</p>'+
 '<p>CA primary-term protection applies to committed leases. Qualifying elimination extensions under 43 CFR 3107.40 are automatic. Unverified elimination dates need CHECK. Review the register before relying on any result.</p>';

async function boot(){
 $('side').inert=true;
 restoreInputs();pickedOpen(pref.pickedOpen!==false);
 if(pref.open)for(const d of document.querySelectorAll('#side details[id]'))if(!d.closest('#nmCasePick,#startupRankBody,#areaPanel,#dca-box,#autofit-box,#autofit-county'))d.open=pref.open.includes(d.id);
 if(pref.base){[baseStreet,baseSat,nmNoBasemap,ownBase].forEach(layer=>map.removeLayer(layer));({ownership:ownBase,sat:baseSat,none:nmNoBasemap,street:baseStreet})[pref.base]?.addTo(map)}
 map.invalidateSize({pan:false});if(pref.camera)map.setView(pref.camera.slice(0,2),pref.camera[2]);
 else map.fitBounds([[32.4,-124.55],[42.08,-114.1]],{padding:[18,18]});
 // These option counts come from data/jurisdiction.js. Its per-API detail is only needed with wells.
 choice('juris',{
  "Federal": 5353,
  "Federal minerals · surface unresolved": 2441,
  "Federal surface · minerals unresolved": 6834,
  "Local surface": 107,
  "Local surface · minerals unresolved": 9,
  "Private / unknown": 20,
  "State surface": 459,
  "State surface · minerals unresolved": 93,
  "Tribal / BIA": 18,
  "Unresolved": 227355
},'All jurisdictions');
 // Start independent files together. A saved county also needs wells for its status counts.
 const initial=new Set(['areas','county','township',...layers()]);
 if(isOn('labels'))initial.add(grid());
 if($('fCounty').value)initial.add('well');
 // Let the small boundary layer paint before the two largest geometry
 // scripts compete for bandwidth and the main thread on a cold open.
 const preview=isOn('county');
 const boundaries=obtain('county').then(()=>{
  if(preview&&!db[grid()]&&layers().every(k=>k==='county'||!db[k]))draw();
 });
 await Promise.all(Array.from(initial,k=>{
  if(k==='county')return boundaries;
  if(preview&&(k==='surface'||k==='section'))return boundaries.then(()=>obtain(k));
  return obtain(k);
 }));
 setOptions('oseCounty',db.county.map(r=>[r.name,r.name]).sort());for(const o of $('oseCounty').options)o.selected=!pref.ose||pref.ose.counties.includes(o.value);
 $('oseOn').checked=!!pref.ose?.on;$('oseQ').value=pref.ose?.q||'';oseSync();
 setOptions('fTwp',[['','Select township…'],...Object.keys(towns).sort().map(k=>[k,k])]);restoreInputs();secs();restoreInputs();
 syncSize();await update();ready=true;window.CAGeology?.ready();$('side').inert=false;save();
}
boot().catch(e=>{status('Layer loading failed. '+e.message);throw e});
