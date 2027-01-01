/* Full raw DOC reporting keys. No edits to surface geometry, grid totals, credits or fits. */
(() => {
  'use strict';
  const d = document.createElement('dialog');
  d.id = 'ca-history';
  d.setAttribute('aria-labelledby', 'hist-title');
  d.innerHTML = '<header><div><h2 id="hist-title">Monthly well records</h2><div>Production and injection · California Department of Conservation</div></div><button id="hist-close">Close</button></header>'+
    '<div class="ha-source">Reporting months · Jan 1977 – Dec 2019, UCSB mirror · Jan 2020 – Oct 2026 production / Sep 2026 injection, WellSTAR. Pre-1977 is request-only and was not downloaded. <a href="sources.html#archive" target="_blank" rel="noopener">Source checks &amp; gaps</a></div>'+
    '<div class="ha-body"><aside><label for="hist-query">Reporting API or prefix</label><input id="hist-query" type="search" placeholder="04-029-… or full API" autocomplete="off">'+
    '<select id="hist-scope" aria-label="Record group"><option value="all">All reporting APIs</option><option value="historical">With 1977–2019 records</option><option value="only">Historical only</option><option value="unmatched">Unmatched · historical only</option><option value="shared">Unmatched · both periods</option><option value="suffix">Nonzero suffix</option><option value="changes">API changes · crosswalk</option></select>'+
    '<div id="hist-count" role="status"></div><div id="hist-list"></div><div class="ha-bar"><button id="hist-prev">Previous</button><span id="hist-page"></span><button id="hist-next">Next</button></div><button id="hist-index">Export matching IDs</button></aside>'+
    '<section id="hist-detail" aria-live="polite"></section></div>';
  document.body.append(d);
  const by = id => d.querySelector('#hist-'+id);
  const pretty = x => x.toLocaleString('en-US');
  const el = (host,tag,txt,cls) => {
    const n=document.createElement(tag);
    if (txt!=null) n.textContent=txt;
    if (cls) n.className=cls;
    host.append(n);
    return n;
  };
  const button = (host,label,fn) => {
    const b=el(host,'button',label);
    b.type='button'; b.onclick=fn;
    return b;
  };
  function download(name, data, type='text/csv;charset=utf-8') {
    const link=document.createElement('a');
    link.download=name;
    link.href=URL.createObjectURL(new Blob([data],{type}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  async function inflate(s) {
    if(!window.DecompressionStream) throw Error('Open the complete map in current Chrome or Edge.');
    const b=Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
  }
  const pending=new Map(), cache=new Map();
  function receive(key, payload) {
    const entry=pending.get(key);
    if(!entry) return;
    pending.delete(key);
    if(key!=='index'){
      if(cache.size>=2)cache.delete(cache.keys().next().value);
      cache.set(key,payload);
    }
    entry.resolve(payload);
  }
  function asset(key) {
    if(cache.has(key))return Promise.resolve(cache.get(key));
    if(pending.has(key))return pending.get(key).promise;
    const tag=document.createElement('script');
    const item={};
    item.promise=new Promise((resolve,reject)=>{item.resolve=resolve;item.reject=reject;});
    pending.set(key,item);
    tag.src=caLayerRoutes['archive/'+key+'.js']||'archive/'+key+'.js';
    tag.onload=tag.onerror=()=>{
      tag.remove();
      if(pending.get(key)===item){
        pending.delete(key);
        item.reject(Error('Cannot read '+key+'.js. Keep the archive folder beside the map.'));
      }
    };
    document.head.append(tag);
    return item.promise;
  }
  let readyIndex, idx, missing, matches=[], page=0, serial=0, active='', timer, xmode=false, chart;
  const chunk=30, detail=by('detail'), list=by('list');
  const apiChanges=new Map();
  const csvLine=r=>r.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',');
  async function loadIndex(){
    idx=JSON.parse(await inflate(await asset('index')));
    missing=new Set(idx.unmatched);
    for(const row of idx.migration){
      for(const key of row.slice(0,2)){
        if(!apiChanges.has(key)) apiChanges.set(key,[]);
        apiChanges.get(key).push(row);
      }
    }
  }
  function resetDetail(){
    ++serial;
    chart?.destroy();chart=null;active='';
    detail.replaceChildren(); detail.scrollTop=0;
    for(const n of list.children)n.removeAttribute('aria-current');
  }
  function overview(){
    resetDetail();
    const a=el(detail,'div',null,'ha-intro');
    el(a,'h3','48,506,090 historical records');
    el(a,'p','Choose a reporting API to inspect raw months, pools, volumes and source flags. Each suffix stays separate. Enter an eight-digit map ID or use the ten-digit prefix to see available completions.');
    el(a,'p','39,688,357 production rows and 8,817,733 injection rows come from the 2023 UCSB mirror of DOC records. The 2018–19 state backups were compared separately. No backup rows were added.');
    const tools=el(a,'div',null,'ha-bar');
    button(tools,'1,206 unmatched historical IDs',()=>search('', 'unmatched'));
    button(tools,'3 unmatched in both periods',()=>search('', 'shared'));
    button(tools,'API change crosswalk',()=>search('', 'changes'));
    el(a,'p','CHECK · The GIS layer supplies surface locations only. A prefix match does not verify a completion. Records without a match remain unlocated, even when the state lists an API change. No historical volume enters the map’s 2020+ grid, decline fits or federal screen.','ha-check');
    el(a,'p','Local files checked (UTC) · '+idx.checked+' · Source vintage · UCSB 2023 and individual WellSTAR catalog dates. The last reporting month alone does not establish completeness.','ha-note');
  }
  function renderPage(){
    list.replaceChildren();
    const start=page*chunk, end=Math.min(matches.length,start+chunk);
    by('count').textContent=pretty(matches.length)+(xmode?(matches.length===1?' change':' changes'):(matches.length===1?' reporting API':' reporting APIs'));
    by('page').textContent=matches.length?pretty(start+1)+'–'+pretty(end):'0';
    by('prev').disabled=page===0; by('next').disabled=end>=matches.length;
    by('index').disabled=!matches.length;
    by('index').textContent=xmode?'Export matching changes':'Export matching IDs';
    for(const row of matches.slice(start,end)){
      const [api,hp,hi,rp,ri]=row;
      const b=button(list,api,()=>xmode?showChange(row,b):showAPI(row,b));
      b.dataset.id=api;
      if(api===active)b.setAttribute('aria-current','true');
      el(b,'small',xmode?'→ '+row[1]:(missing.has(api)?'CHECK · unlocated · ':'')+pretty(hp+hi+rp+ri)+' rows');
    }
    list.scrollTop=0;
  }
  function filter(){
    if(!idx)return;
    clearTimeout(timer);
    const s=by('scope').value, q=by('query').value.replace(/[.\s-]/g,'');
    xmode=s==='changes'; page=0;
    const valid=/^\d{0,12}$/.test(q);
    matches=!valid?[]:xmode?idx.migration.filter(r=>r.slice(0,4).some(k=>k.startsWith(q)||q.startsWith(k))):idx.apis.filter(([a,hp,hi,rp,ri])=>{
      if(q&&(q.length===8?a.slice(2,10)!==q:!a.startsWith(q)))return false;
      switch(s){
        case 'historical':return hp+hi>0;
        case 'only':return rp+ri===0;
        case 'unmatched':return missing.has(a)&&!rp&&!ri;
        case 'shared':return missing.has(a)&&rp+ri>0;
        case 'suffix':return !a.endsWith('00');
        default:return true;
      }
    });
    overview();renderPage();
    if(!matches.length){
      detail.replaceChildren();
      el(detail,'h3','No matching records');
      el(detail,'p','Check the source digits and selected group. A monthly API has 12 digits, including the initial 04 and the two-digit suffix. Missing data is unknown.');
      button(detail,'Clear filters',()=>search('','all'));
    }else if(matches.length===1) list.firstChild.click();
    else if(xmode)showChange(matches[0],list.firstChild);
  }
  function search(q,scope){
    by('query').value=q; by('scope').value=scope; filter();
  }
  function showChange(r,b){
    resetDetail();active=r[0];b.setAttribute('aria-current','true');
    el(detail,'h3','API change · '+r[0]+' → '+r[1]);
    el(detail,'p','CalGEM WellSTAR · API Change since April 2018. The state lists a change at the prefix level. The leading zero in the lookup key is for searching. Source values are shown below.');
    const table=el(detail,'table');
    idx.crosswalk.columns.forEach((label,i)=>{
      const tr=el(table,'tr'); el(tr,'th',label);el(tr,'td',r[i]);
    });
    el(detail,'p','CHECK · No completion suffix, location, effective month or production was transferred.','ha-check');
    if(idx.noNewSurface.includes(r[1]))el(detail,'p','CHECK ? New key absent from the GIS snapshot. No coordinates assigned.','ha-check');
    const bar=el(detail,'div',null,'ha-bar');
    button(bar,'Search old prefix',()=>search(r[0],'all'));
    button(bar,'Search new prefix',()=>search(r[1],'all'));
    el(detail,'p','Checked (UTC) · '+idx.crosswalk.checkedUtc+' · Source vintage · '+idx.crosswalk.vintageUtc+' · Reporting month · not applicable','ha-note');
  }
  const types=['Production','Injection'];
  function makeSelect(host,name,options,fn){
    const label=el(host,'label',name);
    const sel=el(label,'select');sel.setAttribute('aria-label',name);
    for(const [v,t] of options)sel.add(new Option(t,v));
    sel.onchange=fn;return sel;
  }
  async function showAPI(row,b){
    resetDetail(); const token=serial,api=active=row[0];
    b.setAttribute('aria-current','true');
    el(detail,'h3','API '+api);
    el(detail,'p','Loading records…');
    try {
      const shard=String(Number(api.slice(7,10))%256).padStart(3,'0');
      const lines=await inflate((await asset(shard))[api]);
      if(serial!==token||!d.open)return;
      const rows=lines.trimEnd().split(/\r?\n/).map(raw=>{
        const f=raw.split(','),kind=f.length===19?0:1;
        if(f[1]!==api || f.length!==idx.headers[kind].length)throw Error('Record key or column mismatch.');
        return {raw,f,kind,month:f[6].slice(0,7),pool:f.slice(2,5).join('/'),est:f.at(-1)==='Estimated'};
      });
      if(rows.length!==row.slice(1).reduce((n,v)=>n+v,0))throw Error('Index count differs from the records.');
      rows.sort((a,b)=>a.month.localeCompare(b.month));
      present(api,rows);
    }catch(e){if(serial===token)detail.lastChild.textContent='CHECK · '+e.message;}
  }
  function present(api,rows){
    detail.lastChild.remove();
    const info=el(detail,'div',null,'ha-bar');
    if(missing.has(api))el(info,'span','CHECK · No GIS prefix match. No coordinates assigned.','ha-check');
    else {
      el(info,'span','CHECK · '+api.slice(0,10)+' is a surface candidate only.');
      const well=apiMap.get(api.slice(2,10));
      if(well&&!well.local&&canSelect(well)){
        button(info,'View candidate surface',()=>{if(canSelect(well)){d.close();select(well);}});
      } else el(info,'span','Enable Wells and include this surface in the map filters to view it.','ha-note');
    }
    if(idx.noRoster.includes(api))el(info,'span','CHECK ? No exact match in the 2020?26 reporting rosters.','ha-check');
    if(idx.otherSuffix[api])el(info,'span','CHECK ? Same prefix, different recent suffix. Separate records for '+idx.otherSuffix[api].join(', ')+'.','ha-note');
    for(const change of apiChanges.get(api.slice(0,10))||[]){
      button(info,'API change · '+change[0]+' → '+change[1],()=>search(change[0],'changes'));
    }
    const controls=el(detail,'div',null,'ha-bar ha-controls');
    const kind=makeSelect(controls,'Series',types.map((k,i)=>[i,k]).filter(([v])=>rows.some(r=>r.kind===v)),changeSeries);
    const period=makeSelect(controls,'Source',[],update);
    const pool=makeSelect(controls,'Field / area / pool',[],update);
    const measure=makeSelect(controls,'Volume',[],update);
    const range=el(detail,'div',null,'ha-bar');
    const limits=['From','Through'].map(t=>{const n=el(el(range,'label',t),'input');n.type='month';n.min='1977-01';n.max='2026-10';n.onchange=update;return n;});
    button(range,'All months',()=>{for(const n of limits)n.value='';update();});
    const csv=button(range,'Download raw CSV',()=>{});
    const status=el(detail,'div',null,'ha-stat');
    const graph=el(detail,'div',null,'ha-chart'),canvas=el(graph,'canvas');
    const legend=el(detail,'p','Each dot is a source row. Teal indicates reported and amber indicates estimated. Empty amounts have no dot. Rows at the same month and value may coincide.','ha-note');
    const tableWrap=el(detail,'div',null,'ha-table');
    const foot=el(detail,'div',null,'ha-note');
    function changeSeries(){
      const k=+kind.value, subset=rows.filter(r=>r.kind===k);
      period.replaceChildren(); pool.replaceChildren(); measure.replaceChildren();
      period.add(new Option('Both sources','all'));
      if(subset.some(r=>r.month<'2020'))period.add(new Option('UCSB · 1977–2019','old'));
      if(subset.some(r=>r.month>='2020'))period.add(new Option('WellSTAR · 2020+','new'));
      pool.add(new Option('All keys',''));
      for(const p of new Set(subset.map(r=>r.pool).sort()))pool.add(new Option(p,p));
      for(const [i,t] of k?[[9,'Steam / water (bbl)'],[8,'Gas / air (Mcf)']]:[[14,'Oil / condensate (bbl)'],[16,'Gas (Mcf)'],[17,'Water (bbl)']])measure.add(new Option(t,i));
      const best=Array.from(measure.options).find(o=>subset.some(r=>Number(r.f[o.value])>0));
      if(best)measure.value=best.value;
      update();
    }
    function update(){
      const k=+kind.value,v=+measure.value,header=idx.headers[k],label=measure.selectedOptions[0].text;
      const subset=rows.filter(r=>r.kind===k&&(!pool.value||pool.value===r.pool)&&
        (period.value==='all'||(period.value==='old')===(r.month<'2020'))&&
        (!limits[0].value||r.month>=limits[0].value)&&(!limits[1].value||r.month<=limits[1].value));
      const months=new Set(subset.map(r=>r.month));
      const ordinal=m=>12*Number(m.slice(0,4))+Number(m.slice(5,7))-1;
      const monthAt=n=>Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');
      chart?.destroy();chart=null; tableWrap.replaceChildren(); foot.replaceChildren();
      graph.hidden=legend.hidden=csv.disabled=!subset.length;
      if(!subset.length){status.textContent='CHECK · No rows in this selection. Missing months are unknown.';return;}
      const first=subset[0].month,last=subset.at(-1).month;
      const gaps=[];
      for(let n=ordinal(first);n<=ordinal(last);n++)if(!months.has(monthAt(n)))gaps.push(monthAt(n));
      status.textContent='Reporting months · '+first+' – '+last+'   /   '+pretty(subset.length)+' rows   /   '+pretty(months.size)+' months   /   '+pretty(gaps.length)+' gaps inside range';
      csv.onclick=()=>download(api+'-'+types[k]+'.csv',[header.join(','),...subset.map(r=>r.raw)].join('\r\n')+'\r\n');
      const points=subset.filter(r=>r.f[v]!==''&&Number.isFinite(+r.f[v])).map(r=>({x:ordinal(r.month),y:+r.f[v],row:r}));
      graph.hidden=legend.hidden=!points.length;
      if(points.length)chart=new Chart(canvas,{type:'scatter',data:{datasets:[{label,data:points,pointRadius:2.8,pointHoverRadius:5,pointBackgroundColor:c=>c.raw?.row.est?'#b05708':'#06766d',borderWidth:0}]},
        options:{responsive:true,maintainAspectRatio:false,animation:false,parsing:false,
          plugins:{legend:{display:false},tooltip:{callbacks:{title:items=>items[0].raw.row.month,label:c=>c.raw.row.f[v]+' · '+c.raw.row.pool+' · '+c.raw.row.f.at(-1)}}},
          scales:{x:{min:ordinal(first)-1,max:ordinal(last)+1,ticks:{maxTicksLimit:6,precision:0,callback:n=>monthAt(Math.round(n))}},y:{title:{display:true,text:label}}}}});
      else el(foot,'p','CHECK · No numeric amount for this stream.');
      const table=el(tableWrap,'table'),thead=el(table,'thead'),tr=el(thead,'tr'),tbody=el(table,'tbody');
      const order=k?[6,9,8,10,15,2,3,4]:[6,14,16,17,15,18,2,3,4];
      header.forEach((_,i)=>{if(!order.includes(i))order.push(i);});
      const short={6:'Reporting month',2:'Field',3:'Area',4:'Pool',...(k?{9:'Steam / water (bbl)',8:'Gas / air (Mcf)',10:'Days',15:'Source flag'}:{14:'Oil (bbl)',16:'Gas (Mcf)',17:'Water (bbl)',15:'Days',18:'Source flag'})};
      for(const i of order)el(tr,'th',short[i]||header[i]).title=header[i];
      el(tr,'th','Source file');
      const used=new Set();
      for(const r of subset){
        const t=el(tbody,'tr'),file=idx.files[idx.monthFiles[k][r.month]];
        used.add(file);
        for(const i of order){
          const td=el(t,'td',i===6?r.month:r.f[i]||'—');
          if(i===6)td.title=r.f[i];
          if(i===r.f.length-1&&r.est)td.className='ha-amber';
        }
        el(t,'td',file.name);
      }
      el(foot,'p','A dash marks an empty field. Raw CSV includes the original date, source headers and all fields for the selected series and filters. Import APINumber as text to retain zeros.');
      if(gaps.length){
        const z=el(foot,'details');el(z,'summary','Missing months within this selection · '+gaps.length);el(z,'p',gaps.join(', '));
      }
      for(const f of used)el(foot,'p',f.name+' · Source vintage · '+f.vintage+' · Checked (UTC) · '+f.checked+' · Reporting months in file · '+f.first+' – '+f.last);
    }
    changeSeries();
  }
  async function open(q=''){
    if(!d.open)d.showModal();
    by('query').focus();
    if(!idx){
      by('count').textContent='Opening API index…';
      detail.textContent='Opening monthly records…';
      try{await(readyIndex ||= loadIndex());}catch(e){readyIndex=null;by('count').textContent='CHECK';detail.textContent=e.message;return;}
    }
    if(d.open)search(q,'all');
  }
  by('close').onclick=()=>d.close();
  d.onclose=()=>{clearTimeout(timer);resetDetail();};
  d.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();d.close();}});
  by('query').oninput=()=>{clearTimeout(timer);timer=setTimeout(filter,140);};
  by('query').onkeydown=e=>{if(e.key==='Enter'){filter();if(matches.length>1)list.firstChild?.focus();}};
  by('scope').onchange=filter;
  by('prev').onclick=()=>{page--;renderPage();};
  by('next').onclick=()=>{page++;renderPage();};
  by('index').onclick=()=>{
    const data=xmode?[idx.crosswalk.columns,...matches]:[['APINumber','MirrorProductionRows','MirrorInjectionRows','WellSTARProductionRows','WellSTARInjectionRows','GISPrefixScreen'],...matches.map(r=>[...r,missing.has(r[0])?'CHECK - unlocated':'CHECK - candidate only'])];
    download(xmode?'API-changes.csv':'Reporting-APIs.csv',data.map(csvLine).join('\r\n')+'\r\n');
  };
  document.getElementById('archive-open').onclick=()=>{
    const s=document.getElementById('q').value.replace(/[.\s-]/g,'');
    open(/^\d{8}$|^04\d{8}(?:\d\d)?$/.test(s)?s:'');
  };
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-archive-api]');
    if(b)open(b.dataset.archiveApi);
  });
  window.CAHist=Object.freeze({open,receive});
})();