/* WellSTAR reporting pools for the main map. */
(()=>{
"use strict";
const pools=Object.keys(M.pools).filter(Boolean).sort(), match=q=>pools.filter(x=>x.toLowerCase().includes(q.trim().toLowerCase()));
const poolNote='CHECK · WellSTAR pool names do not establish formation depths or pressure.';
function results(){
 const q=$('fmSearch').value.trim(),v=$('formation').value;
 $('fmSearchClear').hidden=!q;
 $('fmApplied').hidden=!v;$('fmApplied').innerHTML=v?'<button id="fmRemove">'+esc(v)+' ×</button>':'';
 const a=q?match(q):[];
 $('fmResults').innerHTML=q?(a.length?'<div>'+fmt(a.length)+' reporting pools · grid and area</div>'+a.map(x=>'<button data-pool="'+esc(x)+'">'+esc(x)+' · '+fmt(M.pools[x])+' point references</button>').join(''):'No matching reporting pools.')+'<div class="muted">'+poolNote+'</div>':'';
}
function apply(v){$('formation').value=v;$('fmSearch').value='';results();refresh()}
$('fmSearch').oninput=()=>{results();save()};
$('fmSearchClear').onclick=()=>{$('fmSearch').value='';results();save();$('fmSearch').focus()};
$('fmSearch').onkeydown=e=>{if(e.key==='Enter')document.querySelector('#fmResults button')?.click();if(e.key==='Escape')$('fmSearchClear').click()};
$('fmResults').onclick=e=>{if(e.target.dataset.pool)apply(e.target.dataset.pool)};
$('fmApplied').onclick=()=>apply('');
function sync(){
 $('lyAnalystNote').hidden=!$('lyAnalyst').checked;
 $('lyAllWellsStatus').disabled=!$('lyAnalyst').checked;
 results();
}
window.CAGeology={sync,ready:sync};
})();
