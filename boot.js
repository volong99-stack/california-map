"use strict";
function refresh(){
 clearCard();filters();scaleGrid();draw();page=0;showList();save()
}
function togglePick(id){if(picked.has(id))picked.delete(id);else picked.add(id);if(!picked.size)$('nmPickedOnly').checked=false;filters();draw();save();showList()}
function syncSize(){const s=NMPointSize.getScale();$('ptSizeRange').value=s;$('ptSizeVal').textContent=s.toFixed(1)+'×';draw()}
$('ptSizeRange').oninput=e=>NMPointSize.setScale(e.target.value);
$('ptSizeInc').onclick=()=>NMPointSize.step(.1);$('ptSizeDec').onclick=()=>NMPointSize.step(-.1);
window.addEventListener('nm-point-size-change',syncSize);
$('startupRank').onclick=()=>openList('layers','startup');
$('idleRank').onclick=()=>openList('screen','idle');
$('areaList').onclick=()=>openList('layers','reported');
$('menu').onclick=()=>$('side').classList.toggle('mobile');
$('home').onclick=()=>{clearCard();closeList();map.fitBounds([[32.40,-124.55],[42.08,-114.1]],{padding:[18,18]})};
$('nmResetSettings').onclick=()=>{ready=false;NMPointSize.reset();try{localStorage.setItem(key,JSON.stringify({manual}))}catch(e){}location.reload()};
$('nmPickedClear').onclick=()=>{picked.clear();$('nmPickedOnly').checked=false;refresh()};
$('nmPickedExport').onclick=()=>toCSV('My-wells',filtered.filter(r=>picked.has(r.id)));
$('nmPickedToggle').onclick=()=>{let v=$('nmPickedList').hidden;$('nmPickedList').hidden=!v;$('nmPickedToggle').textContent=v?'Close':'Open';$('nmPickedToggle').setAttribute('aria-expanded',v)};
$('restore').onclick=()=>{hidden.clear();refresh()};
$('areaCounty').onclick=async()=>{let n=$('fCounty').value;if(!n||!isOn('well'))return;let c=visible('county').find(r=>r.name===n);
 if(c)return select(c);
 if(areas['county:'+n]){
  clearCard();let t=cardToken;card.hidden=false;fold(card,false);$('cardTitle').textContent='WellSTAR reporting area · '+n;
  await script('areas/'+areas['county:'+n][4]+'.js');if(cardToken===t)renderDCA($('dca-box'),CA_AREAS['county:'+n],n,true)
 }
};
$('mw-add').onclick=()=>{$('manual').hidden=!$('manual').hidden};
$('manual').onsubmit=async e=>{
 e.preventDefault();const path=$('mpath').value.trim().split(/\n/).filter(Boolean).map(l=>l.split(',').map(Number));
 if(path.some(p=>p.length!==2||!p.every(Number.isFinite)||p[0]<32||p[0]>43||p[1]<-126||p[1]>-113)){status('Enter valid California latitude, longitude pairs.');return}
 const r={id:'LOCAL-'+Date.now(),local:true,layer:'well',name:$('mname').value.trim(),x:+$('mlon').value,y:+$('mlat').value,path,status:'Local',type:'Local',operator:'Local entry'};
 if(!isOn('well')){$('lyWells').checked=true;await update()}
 if(!db.well)await obtain('well');manual.push(r);db.well.push(r);apiMap.set(r.id,r);
 $('manual').reset();$('manual').hidden=true;refresh();if(filtered.includes(r))select(r);else status('Local well saved outside active filters.')
};
$('q').oninput=delay(refresh);$('qClear').onclick=()=>{$('q').value='';$('nmMatchWells').checked=false;refresh()};
$('clearWellDates').onclick=()=>{$('fWellFrom').value=$('fWellTo').value='';refresh()};
$('side').addEventListener('click',e=>{let b=e.target.closest('[data-well]');if(b)select(apiMap.get(b.dataset.well));if(e.target.id==='browseSearch')openList('layers','well',$('q').value)});
$('side').addEventListener('change',async e=>{
 const id=e.target.id;
 if(e.target.dataset.pick){togglePick(e.target.dataset.pick);return}
 if(!id||id==='q'||id==='ptSizeRange'||e.target.closest('form'))return;
 if(id==='fTwp'){secs();if(isOn('production')&&towns[e.target.value])go(towns[e.target.value])}
 if(id==='fSec'&&e.target.value&&isOn('section')){const r=db.section.find(r=>r.name===$('fTwp').value+' '+e.target.value);if(r)go(r)}
 if(Object.values(ids).includes(id)||['section','township'].includes(id)||id.startsWith('own')){
  save();await update()
 }else refresh()
});
for(const d of document.querySelectorAll('#side details'))d.addEventListener('toggle',save);
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!card.hidden)clearCard();else if(!panel.hidden)closeList();else $('side').classList.remove('mobile')}});
$('methods').innerHTML='<p>'+link('WellSTAR wells','https://gis.conservation.ca.gov/server/rest/services/WellSTAR/Wells/MapServer/0')+' · '+link('Fields','https://gis.conservation.ca.gov/server/rest/services/CalGEM/Admin_Bounds/MapServer/0')+' · '+link('BLM PLSS','https://gis.blm.gov/natlplss/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer')+' · '+link('ONRR reference lists','https://onrr-frontend.app.cloud.gov/references/reference-lists')+' · '+link('Pull and coverage notes','sources.html')+'</p>'+
 '<p>January 2020 onward. August 2026 is the screening month. Later reporting is incomplete. Unreported volume is unknown. Grid shading uses non-directional survey keys and eight equal steps on the log scale. Zoom in for section lines and labels.</p>'+
 '<p>Use No producing to inspect authorized federal records and CHECK listings. Only reported, qualifying non-directional production can support direct credit. A CA requires its own formation. A producing agreement can hold leases committed through ONRR. Estimated ends use 10 years for leases and 2 for CAs after MLRS and ONRR dates.</p>'+
 '<p>CA primary-term protection applies to committed leases. Qualifying elimination extensions under 43 CFR 3107.40 are automatic. Unverified elimination dates need CHECK. Review the register before relying on any result.</p>';
async function boot(){
 restoreInputs();
 if(pref.open)for(let d of document.querySelectorAll('#side details'))d.open=pref.open.includes(d.id);
 if(pref.base){[baseStreet,baseSat,nmNoBasemap].forEach(layer=>map.removeLayer(layer));({sat:baseSat,none:nmNoBasemap,street:baseStreet})[pref.base].addTo(map)}
 if(pref.camera)map.setView(pref.camera.slice(0,2),pref.camera[2]);
 $('side').inert=true;
 await Promise.all([obtain('areas'),obtain('jurisdiction')]);
 const js={};for(const [,j] of Object.values(jurisdiction))js[j]=(js[j]||0)+1;
 choice('juris',js,'All jurisdictions');await obtain('township');
 setOptions('fTwp',[['','All townships'],...Object.keys(towns).sort().map(k=>[k,k])]);restoreInputs();secs();restoreInputs();
 await update();ready=true;$('side').inert=false;syncSize();save();
}
boot().catch(e=>{status('Layer loading failed. '+e.message);throw e});

