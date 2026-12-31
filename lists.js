"use strict";
const panel=$('nocap-panel'),card=$('card'),perPage=50;
let screenHighlight=null,view='field',mode='layers',sortKey='id',desc=false,page=0,allRows=[],listCols=[],currentHits=[],cardToken=0;
function toCSV(name,rows){
 if(!rows?.length)return;
 const cols=[...new Set(rows.flatMap(r=>Object.keys(r)))].filter(k=>!['g','box','path'].includes(k));
 function quote(v){
  let s=v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
  if(typeof v==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
 }
 let parts=['\ufeff'+cols.map(quote).join(',')+'\r\n'];
 for(let i=0;i<rows.length;i+=1000)parts.push(rows.slice(i,i+1000).map(r=>cols.map(k=>quote(r[k])).join(',')+'\r\n').join(''));
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(parts,{type:'text/csv;charset=utf-8'}));a.download='California-'+name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
}
function choices(){
 let choices=layers();if(isOn('production'))choices.push('reported');if(isOn('well'))choices.push('mine','startup','idle','standing');
 return mode==='screen'?[...fed,'idle','standing'].filter(k=>choices.includes(k)):choices;
}
const tabNames={Lease:'Leases',CA:'CAs',PA:'PAs',Unit:'Unit CHECK',idle:'Idle wells – ranked',standing:'Operator activity'};
function openList(what,k,q=''){
 mode=what;const ks=choices();view=ks.includes(k)?k:ks[0];page=0;
 $('layerListQuery').value=q;$('bucket').value=mode==='screen'&&['Lease','CA'].includes(view)?'listed':mode==='screen'?'check':'all';
 sortKey=view==='idle'?'zeroMonths':view==='startup'?'startup':view==='standing'?'idle':view==='field'||view==='county'?'name':'id';
 desc=['idle','startup','standing'].includes(view);
 panel.hidden=false;fold(panel,false);$('nocap-display').setAttribute('aria-checked',String(mode==='screen'));
 $('panelTitle').textContent=mode==='screen'?'No producing-capable well':'Layers on and feature lists';
 clearCard();showList();$('side').classList.remove('mobile');
}
function fold(el,value){
 el.classList.toggle('folded',value);el.querySelector('.fold').textContent=value?'+':'−';el.querySelector('.fold').setAttribute('aria-expanded',String(!value));
}
function closeList(){panel.hidden=true;screenHighlight=null;$('nocap-display').setAttribute('aria-checked','false');draw()}
for(const p of [card,panel]){
 NMPaneDrag.attachDrag(p,p.querySelector('.drag'));
 p.querySelector('.fold').onclick=()=>fold(p,!p.classList.contains('folded'));
 p.querySelector('.close').onclick=p===panel?closeList:clearCard;
}
$('nocap-display').onclick=()=>panel.hidden||mode!=='screen'?openList('screen','Lease'):closeList();
$('lists').onclick=$('listOpen').onclick=()=>openList('layers',isOn('well')?'well':'field');
$('layerListChoice').onchange=e=>openList(mode,e.target.value);
$('bucket').onchange=()=>{page=0;showList()};
const delay=(fn,ms=180)=>{let t;return(...args)=>{clearTimeout(t);t=setTimeout(()=>fn(...args),ms)}};
$('layerListQuery').oninput=delay(()=>{page=0;showList()});
$('clearLayerListQuery').onclick=()=>{$('layerListQuery').value='';page=0;showList()};
$('layerPrev').onclick=()=>{if(page>0){page--;pageRows()}};
$('layerNext').onclick=()=>{if((page+1)*perPage<allRows.length){page++;pageRows()}};
$('exportLayer').onclick=()=>toCSV(view,allRows);
$('exportDetail').onclick=()=>selected&&isOn(selected.layer)&&toCSV(selected.id,[selected]);
const compare=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const monthText=n=>n?String(n).slice(0,4)+'-'+String(n).slice(4):null;
function compareRows(a,b){
 const x=a[sortKey],y=b[sortKey];
 if((x==null||x==='')!==(y==null||y===''))return x==null||x===''?1:-1;
 const c=typeof x==='number'&&typeof y==='number'?x-y:compare.compare(x??'',y??'');
 return (desc?-c:c)||compare.compare(a.id,b.id)
}
function listData(){
 if(view==='mine')return filtered.filter(r=>picked.has(r.id));
 if(view==='startup')return filtered.filter(r=>r.startup!=null);
 if(view==='idle')return filtered.filter(r=>r.idle);
 if(view==='standing'){
  const ops=new Map();
  for(let r of filtered)if(!r.local){
   const op=r.code||r.operator;if(!ops.has(op))ops.set(op,{id:op,name:r.operator,count:0,idle:0,federal:0});
   const o=ops.get(op);o.count++;if(r.idle){o.idle++;if(r.jurisdiction==='Federal')o.federal++}
  }
  return [...ops.values()];
 }
 return visible(view);
}
function showList(){
 if(panel.hidden)return;
 const ks=choices();
 if(!ks.includes(view)){view=ks[0];page=0;$('bucket').value='all';$('layerListQuery').value='';sortKey='id';desc=false}
 const isCase=fed.includes(view),screen=mode==='screen';
 $('tabs').hidden=!screen;$('layerListChoice').hidden=screen;$('bucket').hidden=!isCase;
 $('tabs').innerHTML=ks.map(k=>'<button data-tab="'+k+'" class="'+(view===k?'active':'')+'">'+esc(tabNames[k]||names[k])+'</button>').join('');
 setOptions('layerListChoice',ks.map(k=>[k,names[k]]));if(view)$('layerListChoice').value=view;
 const cat=$('bucket').value,q=$('layerListQuery').value.trim().toLowerCase(),source=view?listData():[];
 const list=source.filter(r=>(!isCase||cat==='all'||(cat==='check'?r.status==='CHECK':r.bucket===cat))&&contains(r,q));
 allRows=list.sort(compareRows);
 const sum=isCase?' · '+source.filter(r=>r.listed).length+' listed · '+source.filter(r=>r.bucket==='held').length+' held bucket · '+source.filter(r=>r.status==='CHECK').length+' CHECK':'';
 $('listCount').textContent=view?fmt(list.length)+' of '+fmt(source.length)+' · '+names[view]+sum:'Turn on a relevant layer to begin.';
 const byWell=['well','mine','idle','startup'].includes(view);
 listCols=isCase?{id:'Serial',name:'Name',status:'Result',bucket:'Group',end:'End',termSource:'Date basis',formation:'Formation',effective:'Effective',acres:'Acres',mlrsProduction:'MLRS'}:
 view==='standing'?{id:'Operator ID',name:'Operator',count:'Wells',idle:'Idle',federal:'Federal idle'}:
 byWell?{id:'API',name:'Well',...(view==='idle'?{zeroMonths:'Idle months',jurisdiction:'Jurisdiction',lastReport:'Last report'}:view==='startup'?{startup:'Startup bbl/d',startupEnd:'Through'}:{status:'Status',type:'Type'}),county:'County',operator:'Operator',field:'Field',spud:'Spud'}:
 view==='permits'?{id:'Permit',name:'Well',NoticeStatus:'Status',NoticeDateDetermination:'Determination',NoticeType:'Type',API8:'API'}:
 view==='facilities'?{id:'Record',name:'Name',Kind:'Type',FacilityStatus:'Status',OperatorName:'Operator'}:
 extra.includes(view)?{id:'Serial',name:'Name',status:'Disposition',operator:'MLRS party',product:'Product',acres:'Acres'}:
 view==='surface'?{id:'Record',name:'Agency',category:'Surface'}:
 {id:'ID',name:'Name',...(view==='field'?{code:'Code',district:'District',acres:'Acres'}:{}),wells:'Wells with data',oil:'Oil (bbl)',oil3:'3-mo bbl/d'};
 if(!(sortKey in listCols)){sortKey='id';desc=false;allRows.sort(compareRows)}
 $('checkNote').textContent=isCase?(list.some(r=>r.listed)?'For each listed case, '+CHECK.charAt(0).toLowerCase()+CHECK.slice(1)+' ':'')+'CHECK flags uncertainty. Held bucket includes protected terms, even when an estimated end also needs CHECK.':view==='idle'?'Active or Idle status with 4+ consecutive confirmed zero months through August 2026. Missing or estimated months break the streak. Injection requires reported volumes. Federal requires both surface and mineral evidence.':view==='standing'?'Counts reflect visible WellSTAR records. Operator regulatory standing needs CHECK.':view==='startup'?'First three consecutive reported positive oil months since January 2020, per calendar day. Earlier history may exist.':'';
 $('exportLayer').disabled=!list.length;
 screenHighlight=screen&&isCase?new Set(list):null;
 pageRows();draw();
}
function pageRows(){
 const pages=Math.ceil(allRows.length/perPage);page=Math.max(0,Math.min(page,pages-1));
 $('head').innerHTML='<tr>'+Object.entries(listCols).map(([k,n])=>'<th><button data-sort="'+k+'">'+n+(k===sortKey?desc?' ↓':' ↑':'')+'</button></th>').join('')+'</tr>';
 $('rows').innerHTML=allRows.slice(page*perPage,(page+1)*perPage).map((r,i)=>'<tr class="'+(r===selected?'selected':'')+'" '+(r.listed?'title="'+esc(CHECK)+'"':'')+'>'+Object.keys(listCols).map((k,j)=>'<td>'+(j?esc(fmt(['lastReport','startupEnd'].includes(k)?monthText(r[k]):r[k])):'<button class="link" data-row="'+(i+page*perPage)+'">'+esc(r[k]||'Open')+'</button>')+'</td>').join('')+'</tr>').join('');
 $('page').textContent=(pages?page+1:0)+' / '+fmt(pages);$('layerPrev').disabled=page<1;$('layerNext').disabled=page+1>=pages;$('listBody').scrollTop=0;
}
$('tabs').onclick=e=>{if(e.target.dataset.tab)openList(mode,e.target.dataset.tab)};
$('head').onclick=e=>{let k=e.target.dataset.sort;if(k){desc=k===sortKey?!desc:false;sortKey=k;page=0;allRows.sort(compareRows);pageRows()}};
$('rows').onclick=e=>{let r=allRows[e.target.dataset.row];if(!r)return;if(view==='standing')openList('layers','well',r.id);else{fold(panel,true);select(r)}};
function clearCard(){
 cardToken++;selected=null;currentHits=[];card.hidden=true;
 const c=$('dca-box').querySelector('canvas');if(c)Chart.getChart(c)?.destroy();
 $('dca-box').replaceChildren();$('pointBody').replaceChildren();$('hitList').replaceChildren();$('detail').textContent='Select a map feature or open a feature list.';$('exportDetail').disabled=true;
 if(ready)draw();
}
function link(label,url){return '<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(label)+'</a>'}
function jump(r){return '<button class="link" data-go="'+esc(r.layer)+'" data-id="'+esc(r.id)+'">'+esc(r.id)+'</button>'}
function table(pairs){return '<table>'+pairs.filter(a=>a&&a[1]!=null&&a[1]!=='').map(([label,v])=>'<tr><td>'+esc(label)+'</td><td>'+esc(fmt(v))+'</td></tr>').join('')+'</table>'}
function caseLinks(ids){
 return (ids||[]).map(id=>{let r=caseMap.get(id);return r&&isOn(r.layer)?jump(r):esc(id)}).join(' · ');
}
function go(r){
 if(r.box){let [x,y,X,Y]=r.box;map.fitBounds([[y,x],[Y,X]],{maxZoom:15,paddingTopLeft:[14,20],paddingBottomRight:[Math.min(445,map.getSize().x*.48),30]})}
 else if(r.y!=null){let z=Math.max(14,map.getZoom());map.setView(map.unproject(map.project([r.y,r.x],z).add([Math.min(215,map.getSize().x*.24),0]),z),z)}
}
async function select(r,zoom=true,hits=[]){
 if(!r||!isOn(r.layer)||r.layer==='well'&&!filtered.includes(r))return;
 clearCard();selected=r;const k=r.layer,token=cardToken;
 if(!panel.hidden)fold(panel,true);
 if(zoom)go(r);draw();card.hidden=false;fold(card,false);$('side').classList.remove('mobile');
 $('cardTitle').textContent=names[k]+' · '+(r.name||r.id);
 $('detail').textContent=(r.name||'')+' · '+r.id;$('exportDetail').disabled=false;
 currentHits=hits;
 if(hits.length>1)$('hitList').innerHTML='<label>Features at this point ('+hits.length+')<select id="pickFeature">'+hits.map((a,i)=>option(i,names[a.layer]+' · '+a.id+' '+(a.name||''))).join('')+'</select></label>';
 let s='<div class="tools"><button id="cardExport">Export record to CSV</button>'+(k==='reported'?'<span class="muted">One aggregate per reporting key</span>':r.box||r.x!=null?'<button id="locate">Zoom to feature</button>':'<span class="badge">CHECK · no published geometry</span>')+'</div>';
 let hkey='',series;
 if(k==='well'){
  s+='<div class="tools"><button id="choose">'+(picked.has(r.id)?'Remove from':'Add to')+' My wells</button><button id="hideOne">Hide well</button><button id="isolate">Isolate well</button>'+(r.local?'<button id="removeLocal">Remove local well</button>':link('WellSTAR record ↗','https://secure.conservation.ca.gov/WellSearch/Details?api='+r.id))+'</div>';
  s+=table([['API',r.id],['Full API',r.local?'':'04-'+r.id.slice(0,3)+'-'+r.id.slice(3)+'-0000'],['Status',r.status],['Well type',r.type],['Operator',r.operator],['Lease name',r.lease],['County / area',r.county],['Field',r.field],['Field area',r.area],['Location',r.y+', '+r.x],['Source',r.source],['Survey',r.town&&r.town+' '+r.section],['Directional',r.directional],['Spud',r.spud],['Latest approved notice',r.permit],['Surface',r.surface],['Jurisdiction',r.jurisdiction],['Confirmed idle months',r.idle?r.zeroMonths:null],['Last report',monthText(r.lastReport)],['Latest positive oil/gas',monthText(r.lastReportedProd)],['Latest positive injection',monthText(r.lastReportedInj)],['Oil since 2020 (bbl)',r.oil],['Gas since 2020 (Mcf)',r.gas],['Water since 2020 (bbl)',r.water],['Injected water/steam',r.injFluid],['Injected gas/air',r.injGas],['Startup (bbl/day)',r.startup],['Jun–Aug (bbl/day)',r.oil3]]);
  if(r.directional==='Y')s+='<div class="note">Directional surface point only. No completed interval was verified for holding credit.</div>';
  if(r.operator)s+='<button id="opLink" class="link">Other visible wells operated by '+esc(r.operator)+'</button>';
  if(r.points?.length)s+='<h3>Reporting points and pools</h3>'+r.points.map(p=>'<div>'+esc(p[0])+' · '+esc(p[1])+'/'+esc(p[2])+'/'+esc(p[3])+' · <b>'+esc(p[4])+'</b></div>').join('');
  if(credited.has(r.id)&&credited.get(r.id).some(a=>isOn(caseMap.get(a)?.layer)))s+='<h3>Credited federal cases</h3>'+caseLinks(credited.get(r.id).filter(a=>isOn(caseMap.get(a)?.layer)));
  if(isOn('permits')&&permitsByAPI.has(r.id))s+='<h3>Notices</h3>'+permitsByAPI.get(r.id).map(jump).join(' ');
  if(r.prodMonths||r.injMonths)hkey=r.id;else s+='<p class="muted">No matched production or injection history in this pull.</p>';
 }else if(fed.includes(k)){
  s+='<div class="badge">'+esc(r.status)+'</div> '+link('MLRS record ↗',r.url)+'<p>'+esc(r.reason)+'</p>';
  if(r.note||r.listed)s+='<div class="note">'+esc(r.note||CHECK)+'</div>';
  s+=table([['Serial',r.id],['Legacy',r.legacy],['Case',r.product],['Disposition',r.disposition],['Acres',r.acres],['Group',r.bucket],['Formation',r.formation||'CHECK'],['Effective',r.effective],['Effective source',r.effectiveSource],['Term end',r.end],['Term basis',r.termSource],['MLRS production',r.mlrsProduction],['Geometry code',r.quality],['Footprint basis',r.geometryBasis],['Directional excluded',r.directionalExcluded],['Uncredited pools',r.uncreditedPools]]);
  if(r.links.length)s+='<h3>ONRR commitments</h3>'+caseLinks(r.links);
  if(r.via.length)s+='<h3>Allocated through</h3>'+caseLinks(r.via);
  if(r.apis.length)s+='<h3>Supporting APIs</h3>'+(isOn('well')?r.apis.map(a=>apiMap.get(a)).filter(a=>a&&filtered.includes(a)).map(jump).join(' ')||'No matching wells in current filters.':'Turn on Wells to inspect supporting points.');
 }else{
  const labels={x:'Longitude',y:'Latitude',operator:'MLRS party',oil:'Oil since 2020 (bbl)',oil3:'Jun–Aug 2026 (bbl/day)',oil3wells:'Rate cohort',wells:'Reporting wells'};
  s+=table(Object.entries(r).filter(([k])=>!['box','g','layer','url'].includes(k)).map(([k,v])=>[labels[k]||k,v]));
  if(r.url)s+=link('MLRS record ↗',r.url);
  const calgem='https://gis.conservation.ca.gov/server/rest/services/';
  const source=k==='field'?'CalGEM/Admin_Bounds/MapServer/0':k==='permits'?'WellSTAR/Notices/MapServer/1':k==='facilities'?'WellSTAR/Facilities/MapServer/'+({'Tank':0,'Pit/Sump':1,'Setting':2})[r.Kind]:null;
  if(source)s+=link('CalGEM record ↗',calgem+source+'/query?objectIds='+(r.OBJECTID||r.id)+'&outFields=*&returnGeometry=false&f=pjson');
  if(k==='reported'){hkey=r.id;s+='<p class="muted">Reported totals by exact source key. Boundaries may be unavailable. Survey summaries exclude directional wells.</p>'}
  if(r.API8&&isOn('well')&&apiMap.has(r.API8)&&filtered.includes(apiMap.get(r.API8)))s+='<p>Well '+jump(apiMap.get(r.API8))+'</p>';
  if(['county','field','section','township'].includes(k)){
   if(r.surveyNote)s+='<p class="note">Use Reported areas for the unallocated history. This survey name is ambiguous.</p>';else if(areas[areaKey(r)])hkey=areaKey(r);else s+='<p class="muted">No matched summary for this area.</p>';
   if(['section','township'].includes(k))s+='<p class="muted">Non-directional reporting wells only. Survey keys are taken from WellSTAR.</p>';
   if(isOn('well')&&!r.surveyNote)s+='<button id="filterArea">Show wells in this area</button>';
  }
 }
 $('pointBody').innerHTML=s;card.querySelector('.content').scrollTop=0;
 $('cardExport').onclick=()=>$('exportDetail').click();
 if($('locate'))$('locate').onclick=()=>go(r);
 if($('choose'))$('choose').onclick=()=>{togglePick(r.id);if(filtered.includes(r))select(r,false,hits);else clearCard()};
 if($('hideOne'))$('hideOne').onclick=()=>{hidden.add(r.id);refresh()};
 if($('isolate'))$('isolate').onclick=()=>{$('q').value=r.id;$('nmMatchWells').checked=true;refresh()};
 if($('opLink'))$('opLink').onclick=()=>openList('layers','well',r.operator);
 if($('removeLocal'))$('removeLocal').onclick=()=>{manual=manual.filter(t=>t!==r);db.well=db.well.filter(t=>t!==r);apiMap.delete(r.id);picked.delete(r.id);refresh()};
 if($('filterArea'))$('filterArea').onclick=()=>{if(k==='county')$('fCounty').value=r.name;else if(k==='field'){$('q').value=r.name;$('nmMatchWells').checked=true}else{$('fTwp').value=r.name.split(' ').slice(0,3).join(' ');secs();if(k==='section')$('fSec').value=r.name.split(' ').pop()}refresh()};
 if(hkey){
  $('dca-box').textContent='Opening monthly history…';
  if(k==='well'){await script('history/'+hkey.slice(-3)+'.js');series=window.CA_HISTORY[hkey]}
  else{await script('areas/'+areas[hkey][4]+'.js');series=window.CA_AREAS[hkey]}
  if(token===cardToken&&selected===r)window.renderDCA($('dca-box'),series,r.name+' · '+r.id,k!=='well');
 }
}
$('hitList').onchange=e=>select(currentHits[e.target.value],false,currentHits);
$('pointBody').addEventListener('click',e=>{
 const {go:k,id}=e.target.dataset;if(k&&isOn(k))select(k==='well'?apiMap.get(id):db[k].find(r=>r.id===id))
});


