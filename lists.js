"use strict";
const card=$('mcp-panel'),perPage=25;
let screenHighlight=null,view=pref.list?.view||grid(),page=pref.list?.page||0,allRows=[],currentHits=[],cardToken=0,clickedAt=null;
const queries=pref.list?.queries||{},delay=(fn,ms=180)=>{let t;return(...args)=>{clearTimeout(t);t=setTimeout(()=>fn(...args),ms)}};
const monthText=n=>n?String(n).slice(0,4)+'-'+String(n).slice(4):null;
const compare=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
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
 const available=layers().filter(k=>!['CA','Unit','section','township','surface',...inventorySlots].includes(k));
 if(isOn('production'))available.unshift(grid());
 if(isOn('agreements'))available.splice(available.findIndex(k=>!['section','township','well','facilities','Lease'].includes(k))<0?available.length:available.findIndex(k=>!['section','township','well','facilities','Lease'].includes(k)),0,'agreements');
 if(isOn('surface'))available.push('surface');
 if(isOn('production'))available.push('reported');
 if(isOn('well'))available.push('mine',...($('lyStartupRank').checked?['startup']:[]),'idle','idleExcluded','standing');
 return available;
}
function listData(){
 if(view==='mine')return myRows();
 if(view==='startup')return filtered.filter(r=>!r.local&&r.startup!=null).sort((a,b)=>b.startup-a.startup);
 if(view==='idle')return filtered.filter(r=>!r.local&&r.idle).sort((a,b)=>idleMonths(b)-idleMonths(a));
 if(view==='idleExcluded')return filtered.filter(excludedFromIdle);
 if(view==='standing'){
  const ops=new Map();
  for(const r of filtered)if(!r.local){
   const id=r.code||r.operator;if(!ops.has(id))ops.set(id,{id,name:r.operator,count:0,idle:0,federal:0});
   const o=ops.get(id);o.count++;if(r.idle){o.idle++;if(r.jurisdiction==='Federal')o.federal++}
  }
  return [...ops.values()].sort((a,b)=>b.idle-a.idle);
 }
 if(view==='Lease')return [...visible('Lease'),...visible('leaseInventory')];
 if(view==='PA')return [...visible('PA'),...visible('paInventory')];
 return visible(view);
}
function openList(what,k,q=''){
 if(k==='CA'||k==='Unit')k='agreements';
 if(!choices().includes(k))return;view=k;page=0;queries[k]=q;
 $('layerListFilterOn').checked=true;$('activeLayerList').open=true;
 showList();$('activeLayerList').scrollIntoView({block:'start'});save();
}
function idleExclusionLabel(){
 return $('fIdle').checked?'View excluded wells (clears idle filters)':'View excluded wells';
}
function idleDescription(r){
 if(!r.idleClass)return r.zeroMonths+' months';
 return [r.idleClass,r.type,(r.idleMonthsMinimum?'≥ ':'')+r.idleMonths+' months',
  r.lastInjectionDate?'last injection '+r.lastInjectionDate:'no recorded injection date',r.injectionEvidence].join(' · ');
}
function injectionNote(r,inj){
 if(inj.mixed)return 'Current production or mixed-use reporting. The injection threshold does not apply.';
 if(!inj.last)return 'CHECK · No positive OG110B entry. '+(inj.months?inj.months+' consecutive reported zero months.':'No confirmed zero run at the cutoff.');
 return 'Active on the injection screen · '+monthText(inj.last)+' · '+inj.evidence+' · '+inj.months+' months without injection.';
}
function showIdleExclusions(){
 if(!isOn('well'))return;
 if($('fIdle').checked){
  $('fIdle').checked=$('fProducerOnly').checked=false;
  refresh();
 }
 openList('layers','idleExcluded');
 // The floating panel can obscure the rows and their export button.
 const panel=$('nocap-panel');
 if(panel&&!panel.hidden){
  const box=panel.getBoundingClientRect(),list=$('activeLayerList').getBoundingClientRect();
  if(box.left<list.right&&box.right>list.left&&box.top<list.bottom&&box.bottom>list.top)$('nocap-close').click();
 }
 $('layerListChoice').focus({preventScroll:true});
}
$('showIdleExcluded').onclick=showIdleExclusions;
function showList(){
 const ks=choices();
 if(view==='idleExcluded'&&$('fIdle').checked)view='idle';
 if(!ks.includes(view)){view=ks[0];page=0}
 const base=map.hasLayer(baseStreet)?'Street basemap (Esri)':map.hasLayer(baseSat)?'Satellite (Esri)':map.hasLayer(ownBase)?'Surface ownership (BLM SMA, plain background)':'No basemap (offline)';
 $('layersOnList').innerHTML=[base,...ks.filter(k=>!['mine','startup','idle','idleExcluded','standing','reported','surface'].includes(k)).map(k=>names[k])].map(n=>'<li>'+esc(n)+'</li>').join('');
 setOptions('layerListChoice',ks.map(k=>[k,k==='idleExcluded'&&$('fIdle').checked?idleExclusionLabel():names[k]]));$('layerListChoice').disabled=!view;
 if(view)$('layerListChoice').value=view;
 $('layerListQuery').value=queries[view]||'';$('layerListQuery').disabled=!view||!$('layerListFilterOn').checked;
 const q=$('layerListQuery').disabled?'':$('layerListQuery').value.trim().toLowerCase(),source=view?listData():[];
 const terms=q.split(/\s+/).map(t=>t.replaceAll('-',''));
 // A complete survey label is one key. Separate search terms could otherwise
 // match the section number inside an unrelated feature's object ID.
 const survey=(view==='section'||view==='township')&&/^(md|sb|h) \d\d[ns] \d\d[ew]( \d\d)?$/.test(q);
 const match=(r,t)=>contains(r,t)||(view==='idle'&&r.idleClass&&r.idleClass.toLowerCase().includes(t));
 allRows=!q?source:survey?source.filter(r=>r.name.toLowerCase()===q):source.filter(r=>match(r,q)||terms.every(t=>match(r,t)));
 const note=$('idleExcludedNote');
 note.hidden=view!=='idleExcluded';
 if(!note.hidden){
  const counts=new Map();
  for(const r of allRows)counts.set(r.type,(counts.get(r.type)||0)+1);
  note.textContent='Unranked · Wells from the four-month screen with recent injection, insufficient evidence or a mixed role. '+[...counts].sort(([a],[b])=>a.localeCompare(b)).map(([type,n])=>type+' '+fmt(n)).join(' · ');
 }
 $('listExportResult').textContent='';pageRows();
}
function pageRows(){
 page=Math.min(Math.max(0,Math.ceil(allRows.length/perPage)-1),page);
 const start=page*perPage,rows=allRows.slice(start,start+perPage);
 $('layerRowsCount').textContent=rows.length?fmt(start+1)+'-'+fmt(start+rows.length)+' of '+fmt(allRows.length)+' matches':'0 matches';
 $('layerRows').innerHTML=rows.map((r,i)=>'<button type="button" data-row="'+(start+i)+'">'+esc([r.id,r.name,r.disposition||r.status, fed.includes(r.layer)?r.status:null,mlrsLayer[r.layer]&&!r.g?'CHECK · no polygon':null,r.operator||r.OperatorName,view==='idle'?idleDescription(r):view==='idleExcluded'?r.type+(idleRole(r)?' · '+idleRole(r)+' injection':'')+' · '+r.zeroMonths+' zero months':view==='startup'?fmt(r.startup)+' bbl/d':view==='standing'?fmt(r.count)+' wells':r.kind].filter(Boolean).join(' · '))+'</button>').join('');
 $('layerRows').scrollTop=0;$('layerPrev').disabled=!page;$('layerNext').disabled=start+rows.length>=allRows.length;
 $('exportLayer').disabled=!allRows.length;$('exportLayer').textContent='Export all '+fmt(allRows.length)+' matches to CSV';
 pref.list={view,page,queries,filter:$('layerListFilterOn').checked};
}
$('layerListFilterOn').checked=pref.list?.filter!==false;
$('layerListChoice').onchange=e=>{if(e.target.value==='idleExcluded')return showIdleExclusions();view=e.target.value;page=0;showList();save()};
$('layerListFilterOn').onchange=()=>{page=0;showList();save()};
$('layerListQuery').oninput=delay(()=>{queries[view]=$('layerListQuery').value;page=0;showList();save()});
$('clearLayerListQuery').onclick=()=>{queries[view]='';page=0;showList();save()};
$('layerPrev').onclick=()=>{if(page>0){page--;pageRows();save()}};
$('layerNext').onclick=()=>{if((page+1)*perPage<allRows.length){page++;pageRows();save()}};
$('layerRows').onclick=e=>{const r=allRows[e.target.dataset.row];if(!r)return;if(view==='standing')openList('layers','well',r.id);else select(r)};
function exportRow(r,detail=false){
 if(!CAGrid.isSurvey(r)&&!r.g&&r.layer!=='well'&&!mlrsLayer[r.layer])return r;
 const obj={...r};
 if(mlrsLayer[r.layer]){
  obj.sourceLayer=mlrsLayer[r.layer];
  obj.disposition=r.disposition||r.disp;
  obj.location=r.g?'Mapped':'CHECK';
 }
 if(r.g)obj.geometry_rings_wgs84=CARegister.rings(r);
 if(CAGrid.isSurvey(r)){
  for(const k of ['oil','oil3','oil3wells','wells'])delete obj[k];
  Object.assign(obj,CAGrid.exportFields(r));
  if(detail&&window.CA_AREAS?.[areaKey(r)])obj.all_pool_series=CA_AREAS[areaKey(r)];
 }
 if(detail&&r.layer==='well'&&window.CA_HISTORY?.[r.id])obj.monthly_series=CA_HISTORY[r.id];
 return obj;
}
$('exportLayer').onclick=()=>{if(!choices().includes(view))return;
 toCSV(view,['well','mine','startup','idle','idleExcluded','standing'].includes(view)?allRows:allRows.map(r=>exportRow(r)));
 $('listExportResult').textContent='CSV download started · '+fmt(allRows.length)+' records.'};
$('exportDetail').onclick=()=>{if(canSelect(selected)){toCSV(selected.id,[exportRow(selected,true)]);$('detailExportResult').textContent='CSV download started · 1 selected feature.'}};
function fold(el,value){
 el.classList.toggle('folded',value);el.querySelector('.fold').textContent=value?'+':'−';el.querySelector('.fold').setAttribute('aria-expanded',String(!value));
}
function rememberPane(el,handle,key){
 const pos=pref[key];if(pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)){el.style.left=Math.min(Math.max(0,pos.x),Math.max(0,(key==='legend'?map.getSize().x:innerWidth)-100))+'px';el.style.top=Math.min(Math.max(0,pos.y),innerHeight-60)+'px';el.style.right='auto'}
 NMPaneDrag.attachDrag(el,handle,{getViewport:()=>{const b=$('map').getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}}});
 handle.addEventListener('pointerup',()=>{if(el.style.left){pref[key]={x:parseFloat(el.style.left),y:parseFloat(el.style.top)};save()}});
 handle.ondblclick=e=>{if(e.target.closest('button'))return;delete pref[key];el.style.left=el.style.right=el.style.top='';save()};
}
rememberPane(card,card.querySelector('.drag'),'pointPanel');
card.querySelector('.fold').onclick=()=>fold(card,!card.classList.contains('folded'));
card.querySelector('.close').onclick=()=>{window.CAFederal?.clearHighlight();clearCard()};
function clearCard(redraw=true){
 cardToken++;selected=null;currentHits=[];clickedAt=null;card.hidden=true;
 window.CAAnalytics?.clear();window.CAEngineering?.selection();
 for(const c of $('dca-box').querySelectorAll('canvas'))Chart.getChart(c)?.destroy();
 for(const id of ['dca-box','pointBody','hitList','detailExportResult','officialWellLinks','wellSpot','gridReading','pickFeature'])$(id).replaceChildren();
 for(const id of ['dca-box','pickBox','gridReading','officialWellLinks','wellSpot','areaPanel'])$(id).hidden=true;
 $('detail').textContent='Click a grid cell, well, lease or agreement on the map — or use search — to see production, decline fit and case details here.';$('exportDetail').disabled=true;
 if(ready&&redraw)draw();
}
function pointHeader(ll,rows){
 let out='<section><h4>Location / legal section</h4>'+esc(ll?ll.lat.toFixed(6)+', '+ll.lng.toFixed(6):'CHECK · No mapped position')+'<br>'+esc(rows.find(x=>['section','township'].includes(x.layer))?.name||'No visible survey cell here')+'</section>';
 const groups=new Map();
 for(let [i,r] of rows.entries()){const k=r.layer==='surface'?'Surface owner':r.layer==='CA'||r.layer==='Unit'?'Agreements':names[r.layer];if(!groups.has(k))groups.set(k,[]);groups.get(k).push([i,r])}
 for(const [name,list] of groups)out+='<section><h4>'+esc(name)+' ('+list.length+')</h4>'+list.slice(0,60).map(([i,r])=>'<button class="mcp-item" data-hit="'+i+'"><b>'+esc(r.name||r.id)+'</b>'+esc([r.id,r.disposition||r.status,r.operator].filter(Boolean).join(' · '))+'</button>').join('')+(list.length>60?'All hits available in Detail. Zoom to separate.':'')+'</section>';
 return out;
}
function blankPoint(ll){clearCard();card.hidden=false;fold(card,false);$('cardTitle').textContent='Location';$('hitList').innerHTML=pointHeader(ll,[])+'<div class="muted">No visible features at this point.</div>'}
function link(label,url){return '<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(label)+'</a>'}
function jump(r){return '<button class="link" data-go="'+esc(r.layer)+'" data-id="'+esc(r.id)+'">'+esc(r.id)+'</button>'}
function table(pairs){return '<table>'+pairs.filter(a=>a&&a[1]!=null&&a[1]!=='').map(([label,v])=>'<tr><td>'+esc(label)+'</td><td>'+esc(fmt(v))+'</td></tr>').join('')+'</table>'}
function caseLinks(ids){
 return (ids||[]).map(id=>{let r=caseMap.get(id);return canSelect(r)?jump(r):esc(id)}).join(' · ');
}
function go(r){
 if(r.box){let [x,y,X,Y]=r.box;map.fitBounds([[y,x],[Y,X]],{maxZoom:15,paddingTopLeft:[14,20],paddingBottomRight:[Math.min(445,map.getSize().x*.48),30]})}
 else if(r.y!=null){let z=Math.max(14,map.getZoom());map.setView(map.unproject(map.project([r.y,r.x],z).add([Math.min(215,map.getSize().x*.24),0]),z),z)}
}
let revisionData;
const revisionLayers=new Set(['well','permits','facilities','field']);
function revisionKey(r){
 return r.layer==='facilities'?[r.Kind,r.FacilityKey,r.FacilityID,r.id].join('|'):
  r.layer==='field'?r.code+'|'+r.name:r.id;
}
const verifiedDate=t=>new Date(t).toISOString().slice(0,19).replace('T',' ')+' UTC';
async function recordVintage(r,src){
 // A partial refresh touches just the fetched keys. In particular, a retained
 // record cannot inherit the date of another record in the same source.
 const key=revisionKey(r), history=await (revisionData??=data('revisions'));
 let prior;
 for(let i=history.length-1;i>=0;i--){
  const item=history[i].inputs[src];
  if(!item)continue;
  prior=item.previousVintage;
  if(item.absent.includes(key))continue;
  if(!item.scope||item.added.includes(key)||item.backfills[key]||item.corrections[key])
   return verifiedDate(item.checked)+' · revision '+item.sha256.slice(0,12);
 }
 return prior||r.sourceUpdate.vintage;
}
function renderSource(){
 const r=selected;
 if(!r||r.local)return;
 const row=r.sourceUpdate, state=row.status;
 const title=!row.id?'FLAGGED · Compiled record':state==='FLAGGED'?'FLAGGED · Source not updated':
  state==='UPDATED'?'Source UPDATED':'Checking source';
 const label=row.label||names[r.layer];
 const vintage=r.verifiedVintage||(revisionLayers.has(r.layer)&&row.id?'Reading record history…':row.vintage||'Unknown');
 for(const node of document.querySelectorAll('#pointBody .mf-record,#detail .mf-record')){
  node.dataset.source=row.id||'';
  node.dataset.status=state;
  const heading=document.createElement('strong'), reason=document.createElement('div'), stamp=document.createElement('div');
  heading.textContent=title+' · '+label;
  reason.textContent=row.reason;
  stamp.textContent='Last verified vintage · '+vintage;
  node.replaceChildren(heading,reason,stamp);
  if(row.checking&&state!=='Checking')node.append('Last completed run shown. Checking again…');
 }
}
document.addEventListener('california:source-status',renderSource);
function revisionLink(r){
 const src=sourceId(r);
 if(!src||!revisionLayers.has(r.layer))return;
 const key=revisionKey(r);
 if(!r.verifiedVintage){
  const loaded=v=>{
   if(!r.verifiedVintage)Object.defineProperty(r,'verifiedVintage',{value:v||'Unknown'});
   if(selected===r)renderSource();
  };
  recordVintage(r,src).then(loaded,()=>loaded('Unknown · record history unavailable.'));
 }
 const panel=document.createElement('details'), head=document.createElement('summary');
 head.textContent='Record history';panel.append(head);$('pointBody').append(panel);
 panel.ontoggle=async()=>{
  if(!panel.open||panel.childElementCount>1)return;
  const info=document.createElement('div');panel.append(info);
  info.textContent='Reading history…';
  try{
   const history=await (revisionData??=data('revisions'));
   const lines=[];
   for(const edition of [...history].reverse()){
    const item=edition.inputs[src], fields=[];
    if(item?.added.includes(key))fields.push('Added');
    if(item?.absent.includes(key))fields.push('Outside this pull · retained');
    for(const group of ['backfills','corrections','locators']){
     for(const [k,[a,b]] of Object.entries(item?.[group]?.[key]||{}))
       fields.push(k+' · '+(a===''?'blank':a)+' → '+(b===''?'blank':b));
    }
    const dates=r.layer==='well'&&edition.dependencies.approvedDates?.[key];
    if(dates)fields.push('Latest approved notice · '+(dates[0]||'none')+' → '+(dates[1]||'none'));
    if(fields.length){
     const evidence=item||edition.inputs['calgem-permits'];
     lines.push(evidence.source+' · '+evidence.checked+' · '+evidence.sha256.slice(0,12),...fields);
    }
   }
   info.style.whiteSpace='pre-wrap';
   info.textContent=lines.join('\n')||'Unchanged since the base edition.';
  }catch{info.textContent='History unavailable. Check the edition files.'}
 };
}
async function select(r,zoom=true,records=[],ll=null){
 if(!canSelect(r))return;
 clearCard(false);selected=r;window.CAEngineering?.selection();const k=r.layer,token=cardToken;
 if(zoom)go(r);draw();card.hidden=false;fold(card,false);
 $('cardTitle').textContent=names[k]+' · '+(r.name||r.id);
 $('detailExportResult').textContent='Scope: 1 selected feature.';$('exportDetail').disabled=false;
 const pos=ll||(r.box?L.latLng((r.box[1]+r.box[3])/2,(r.box[0]+r.box[2])/2):Number.isFinite(r.y)?L.latLng(r.y,r.x):null);clickedAt=pos;
 const hits=[...new Set([r,...(records.length?records:pos?window.caHits(map.latLngToContainerPoint(pos)):[])])].filter(canSelect);currentHits=hits;
 $('pickBox').hidden=hits.length<2;setOptions('pickFeature',hits.map((a,i)=>[i,names[a.layer]+' · '+a.id+' '+(a.name||'')]));
 $('hitList').innerHTML=pointHeader(pos,hits);
 if(!r.local&&!Object.hasOwn(r,'sourceUpdate'))bindSource(r);
 let s=r.local?'':'<div class="mf-record" aria-live="polite"></div>';
 s+='<div class="tools"><button id="cardExport">Export record to CSV</button>'+(k==='reported'?'<span class="muted">One aggregate per reporting key</span>':r.box||r.x!=null?'<button id="locate">Zoom to feature</button>':'<span class="badge">CHECK · no published geometry</span>')+'</div>';
 let hkey='',series;
 if(k==='well'){
  s+='<div class="tools"><button id="choose">'+(picked.has(r.id)?'Remove from':'Add to')+' My wells</button><button id="hideOne">Hide well</button><button id="isolate">Isolate well</button>'+(r.local?'':link('WellSTAR record ↗','https://secure.conservation.ca.gov/WellSearch/Details?api='+r.id))+'</div>';
  if(!r.local)s+='<div class="tools"><button type="button" id="well-archive" data-archive-api="04'+esc(r.id)+'">Monthly records · 1977–2026</button><span class="muted">Check reporting suffixes for this surface prefix</span></div>';
  s+=table([['API',r.id],['WellSTAR surface API',r.local?'':'04'+r.id],['Status',r.status],['Well type',r.type],['Operator',r.operator],['Lease name',r.lease],['County / area',r.county],['Field',r.field],['Field area',r.area],['Location',r.y+', '+r.x],['Source',r.source],['Survey',r.town&&r.town+' '+r.section],['Directional',r.directional],['Endpoint / path',r.geometrySource],['Idle source status',r.status],['Producer-only idle screen',r.local?null:r.producerIdle?'Eligible':!['Oil & Gas','Gas','Dry Gas','Liquefied Gas'].includes(r.type)?'Outside producer-only scope · CHECK':!r.prodMonths?'CHECK · no reported history':'No qualifying streak in snapshot'],['Spud',r.spud],['Latest approved notice',r.permit],['Surface',r.surface],['Jurisdiction',r.jurisdiction],['Confirmed idle months',r.idle&&!r.idleClass?r.zeroMonths:null],['Last WellSTAR report (2020+)',monthText(r.lastReport)],['Latest positive oil/gas',monthText(r.lastReportedProd)],[r.idleClass?'Reported injection volume (2020+)':'Latest positive injection',monthText(r.lastReportedInj)],['Oil since 2020 (bbl)',r.oil],['Gas since 2020 (Mcf)',r.gas],['Water since 2020 (bbl)',r.water],['Injected water/steam',r.injFluid],['Injected gas/air',r.injGas],['Startup (bbl/day)',r.startup],['Jun–Aug (bbl/day)',r.oil3]]);
  const inj=injectionScreen(r);
  if(r.idleClass)s+='<div class="note"><strong>'+esc(idleDescription(r))+'</strong> · through August 2026</div>';
  else if(inj)s+='<div class="note">'+(excludedFromIdle(r)?'Excluded from the idle ranking · ':'')+esc(injectionNote(r,inj))+'</div>';
  else if(excludedFromIdle(r))s+='<div class="note">Excluded from the idle ranking · '+esc(r.type)+(idleRole(r)?' · August 2026 injection filing '+idleRole(r):'')+' · '+fmt(r.zeroMonths)+' confirmed zero months. Review injection volumes separately.</div>';
  if(/horizontal/i.test(r.type)||['H','Y','D'].includes(r.directional))s+='<div class="note">Directional surface point only. No completed interval was verified for holding credit.</div>';
  if(r.operator&&!r.local)s+='<button id="opLink" class="link">Other visible wells operated by '+esc(r.operator)+'</button>';
  if(r.points?.length)s+='<h3>Reporting points and pools</h3>'+r.points.map(p=>'<div>'+esc(p[0])+' · '+esc(p[1])+'/'+esc(p[2])+'/'+esc(p[3])+' · <b>'+esc(p[4])+'</b></div>').join('');
  if(credited.has(r.id)&&credited.get(r.id).some(a=>isOn(caseMap.get(a)?.layer)))s+='<h3>Credited federal cases</h3>'+caseLinks(credited.get(r.id).filter(a=>isOn(caseMap.get(a)?.layer)));
  if(isOn('permits')&&permitsByAPI.has(r.id))s+='<h3>Notices</h3>'+permitsByAPI.get(r.id).map(jump).join(' ');
  if(r.prodMonths!=null||r.injMonths!=null){
   hkey=r.id;
   if(!r.prodMonths&&!r.injMonths)s+='<p class="badge">CHECK · Source rows exist but no non-null primary volume was reported.</p>';
  }else s+='<p class="muted">No matched 2020+ WellSTAR summary. Check Monthly records for earlier reports.</p>';
 }else if(fed.includes(k)){
  s+='<div class="badge">'+esc(r.status)+'</div> '+link('MLRS record ↗',r.url)+' · '+CARegister.registerLink(r.id)+'<p>'+esc(r.reason)+'</p>';
  if(r.note||r.listed)s+='<div class="note">'+esc(r.note||CHECK)+'</div>';
  s+=table([['Serial',r.id],['Legacy',r.legacy],['Case',r.product],['Disposition',r.disposition],['Acres',r.acres],['Group',r.bucket],['Formation',r.formation||'CHECK'],['Effective',r.effective],['Effective source',r.effectiveSource],['Term end',r.end],['Term basis',r.termSource],['MLRS production',r.mlrsProduction],['Geometry code',r.quality],['Footprint basis',r.geometryBasis],['Directional excluded',r.directionalExcluded],['Uncredited pools',r.uncreditedPools]]);
  s+=CARegister.agreementDetail(r);
  if(r.parent)s+='<p class="badge">CHECK · Possible parent '+esc(r.parent)+' from spatial screening only. No participation, lease or production credit inferred.</p>';
  if(r.links.length)s+='<h3>ONRR commitments</h3>'+caseLinks(r.links);
  if(r.via.length)s+='<h3>Allocated through</h3>'+caseLinks(r.via);
  if(r.apis.length)s+='<h3>Supporting APIs</h3>'+(isOn('well')?r.apis.map(a=>apiMap.get(a)).filter(a=>a&&filtered.includes(a)).map(jump).join(' ')||'No matching wells in current filters.':'Turn on Wells to inspect supporting points.');
 }else if(mlrsLayer[k]){
  s+=CAMLRS.detail(r);
 }else if(k==='stateAgreements'){
  s+=CARegister.agreementDetail(r);
 }else{
  const labels={x:'Longitude',y:'Latitude',operator:'MLRS party',oil:'Oil since 2020 (bbl)',oil3:'Jun–Aug 2026 (bbl/day)',oil3wells:'Rate cohort',wells:'Reporting wells'};
  if(CAGrid.isSurvey(r))s+=CAGrid.details(r);
  s+=table(Object.entries(r).filter(([k])=>!['box','g','layer','url'].includes(k)&&!(CAGrid.isSurvey(r)&&['oil','oil3','oil3wells','wells'].includes(k))).map(([k,v])=>[labels[k]||k,v]));
  if(r.url)s+=link('MLRS record ↗',r.url);
  const calgem='https://gis.conservation.ca.gov/server/rest/services/';
  const source=k==='field'?'CalGEM/Admin_Bounds/MapServer/0':k==='permits'?'WellSTAR/Notices/MapServer/1':k==='facilities'?'WellSTAR/Facilities/MapServer/'+({'Tank':0,'Pit/Sump':1,'Setting':2})[r.Kind]:null;
  if(source){
   const quoted=v=>"'"+String(v).replaceAll("'","''")+"'";
   const key=k==='permits'?'NoticePermitNumber='+quoted(r.NoticePermitNumber):
    k==='field'?'FIELD_CODE='+quoted(r.code)+' AND NAME='+quoted(r.name):
    (r.Kind==='Tank'?'FacilityTankKey':'FacilityKey')+'='+Number(r.FacilityKey)+' AND '+
    ({Tank:'TankID','Pit/Sump':'PitID',Setting:'FacilityID'})[r.Kind]+'='+quoted(r.FacilityID);
   s+=link('CalGEM record ↗',calgem+source+'/query?where='+encodeURIComponent(key)+'&outFields=*&returnGeometry=false&f=pjson');
  }
  if(k==='reported'){hkey=r.id;s+='<p class="muted">Reported totals by exact source key. Boundaries may be unavailable. Survey summaries exclude directional wells.</p>'}
  if(r.API8&&isOn('well')&&apiMap.has(r.API8)&&filtered.includes(apiMap.get(r.API8)))s+='<p>Well '+jump(apiMap.get(r.API8))+'</p>';
  if(['county','field','section','township'].includes(k)){
   if(r.surveyNote)s+='<p class="note">Use Reported areas for the unallocated history. This survey name is ambiguous.</p>';else if(areas[areaKey(r)])hkey=areaKey(r);else s+='<p class="muted">No matched summary for this area.</p>';
   if(['section','township'].includes(k))s+='<p class="muted">Non-directional reporting wells only. Survey keys are taken from WellSTAR.</p>';
   if(isOn('well')&&!r.surveyNote)s+='<button id="filterArea">Show wells in this area</button>';
  }
 }
 $('pointBody').innerHTML=s;
 revisionLink(r);
 if(r.local)window.NMManualUI.details($('pointBody'),r);
 $('detail').innerHTML='<b>'+esc(names[k]+' · '+(r.name||r.id))+'</b>'+s.replace(/<div class="tools">.*?<\/div>/g,'').replace(/<button id="(?:opLink|filterArea)".*?<\/button>/g,'').replace(/ id="[^"]*"/g,'');
 renderSource();
 if(fed.includes(k)){
  window.CAHolding?.append($('pointBody'),r);
  window.CAHolding?.append($('detail'),r);
 }
 if(k==='well'&&!r.local){
  $('officialWellLinks').hidden=false;$('officialWellLinks').innerHTML=link('WellSTAR record ↗','https://secure.conservation.ca.gov/WellSearch/Details?api='+r.id)+' · '+link('Published well attributes','https://gis.conservation.ca.gov/server/rest/services/WellSTAR/Wells/MapServer/0/query?objectIds='+r.oid+'&outFields=*&returnGeometry=false&f=html');
  $('wellSpot').hidden=false;$('wellSpot').innerHTML='<div class="nm-location-evidence"><b>'+esc(r.name)+'</b> · '+esc(r.id)+'<br>WellSTAR surface · '+esc(r.source)+'<br>'+esc(r.y+', '+r.x)+' · '+esc((r.town||'')+' '+(r.section||''))+'</div>';
 }
 if(CAGrid.isSurvey(r)){
  $('gridReading').hidden=false;$('gridReading').textContent=r.name+' · '+CAGrid.reading(r);
 }
 card.querySelector('.content').scrollTop=0;
 if(zoom)$('detailHeading').scrollIntoView({block:'start'});

 $('cardExport').onclick=()=>$('exportDetail').click();
 if($('locate'))$('locate').onclick=()=>go(r);
 if($('choose'))$('choose').onclick=()=>{togglePick(r.id);if(filtered.includes(r))select(r,false,hits);else clearCard()};
 if($('hideOne'))$('hideOne').onclick=()=>{hidden.add(r.id);refresh()};
 if($('isolate'))$('isolate').onclick=()=>{isolated=r.id;$('nmMatchWells').checked=$('nmPickedOnly').checked=false;refresh()};
 if($('opLink'))$('opLink').onclick=()=>openList('layers','well',r.operator);
 if($('filterArea'))$('filterArea').onclick=()=>{if(k==='county')$('fCounty').value=r.name;else if(k==='field'){$('q').value=r.name;$('nmMatchWells').checked=true}else{$('fTwp').value=r.name.split(' ').slice(0,3).join(' ');secs();if(k==='section')$('fSec').value=r.name.split(' ').pop()}refresh()};
 if(hkey){
  $('dca-box').hidden=false;$('dca-box').textContent='Opening monthly history…';
  if(k==='well'){await script('history/'+hkey.slice(-3)+'.js');series=window.CA_HISTORY[hkey]}
  else{await script('areas/'+areas[hkey][4]+'.js');series=window.CA_AREAS[hkey]}
  if(token===cardToken&&selected===r)window.renderDCA($('dca-box'),series,r.name+' · '+r.id,k!=='well');
 }
 if(token===cardToken&&selected===r)window.CAAnalytics?.select(r);
}
window.caHits=hits;
$('pickFeature').onchange=e=>select(currentHits[e.target.value],false,currentHits,clickedAt);
$('hitList').onclick=e=>{const b=e.target.closest('[data-hit]');if(b)select(currentHits[b.dataset.hit],false,currentHits,clickedAt)};
for(const el of [$('pointBody'),$('detail')])el.addEventListener('click',e=>{
 const {go:k,id}=e.target.dataset;if(k&&isOn(k))select(k==='well'?apiMap.get(id):db[k].find(r=>r.id===id))
});
