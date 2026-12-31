/* California Map. Decline screen and Arps math from the public Lea-Eddy Auto-fit EUR v2.
   Adapter accepts WellSTAR numeric volumes, including flagged estimates. */
(function(root){
"use strict";
const WINDOW=36,NMIN=30,R2MIN=0.5,DEMIN=0.05,DEMAX=0.80,HORIZONS=[10,20,30];
const DMIN=-Math.log(1-0.05);
const BITS=[[1,"No monthly records in the WellSTAR extract."],[2,"No positive production reported through the anchor month."],
 [4,"No positive production in the 36-month screening window."],[8,"Too few positive-production months: fewer than three in the window."],
 [16,"Too few positive-production months: fewer than 30 of the 36 months in the screening window."],[32,"Anchor month has no positive production (shut in, or not yet reported)."],
 [64,"No declining segment: the fitted trend is flat or rising."],[128,"Fit quality below the screen: R² under 0.50."],
 [256,"Decline steeper than the 80%/yr screen limit."],[512,"Decline shallower than the 5%/yr screen limit."]];
const BF_FAIL={1:"fewer than 12 positive months in the screened segment",2:"hyperbolic fit did not converge (initial decline at the search bound)",3:"fitted b above 1.5",4:"R² gain over exponential below 0.02"};
const mk=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5))-1:null;
const ym=k=>String(Math.floor(k/12)).padStart(4,"0")+"-"+String(k%12+1).padStart(2,"0");
const days=k=>new Date(Date.UTC(Math.floor(k/12),k%12+1,0)).getUTCDate();
const unit=p=>p==="gas"?"Mcf":"bbl";

/* ---------------- exponential (unchanged Recovery method) ---------------- */
function seriesFromHistory(d) {
  return new Map(d.sourceRows.map(r=>[monthKey(r[0]),{oil:r[1],gas:r[2]}]));
}
function fitPhase(series,phase,anchorKey){
 let cum=0,anyPositive=false;
 for(const [k,v] of series){const x=v[phase];if(k<=anchorKey&&x!==null){cum+=x;if(x>0)anyPositive=true;}}
 const pts=[];
 for(let k=anchorKey-WINDOW+1;k<=anchorKey;k++){const v=series.get(k);const x=v?v[phase]:null;if(x!==null&&x>0)pts.push([k,x]);}
 const n=pts.length;
 const res={phase,unit:unit(phase),cum,n,mask:0,q:null,b:null,r2:null,rmse:null,windowStart:ym(anchorKey-WINDOW+1),windowEnd:ym(anchorKey),
  firstPositive:n?ym(pts[0][0]):null,lastPositive:n?ym(pts[n-1][0]):null,anchor:ym(anchorKey),forecastStart:ym(anchorKey+1)+"-01",pts};
 if(!series.size){res.mask=1|2|4|8|16|32;return finish(res);}
 let mask=0;
 if(!anyPositive)mask|=2;if(n===0)mask|=4;if(n<3)mask|=8;if(n<NMIN)mask|=16;
 const av=series.get(anchorKey);if(!(av&&av[phase]!==null&&av[phase]>0))mask|=32;
 if(n>=3){
  const xs=pts.map(([k])=>(k+0.5-(anchorKey+1))/12),ys=pts.map(([k,v])=>Math.log(v/days(k)));
  let mx=0,my=0;for(let i=0;i<n;i++){mx+=xs[i];my+=ys[i];}mx/=n;my/=n;
  let sxx=0,sxy=0;for(let i=0;i<n;i++){sxx+=(xs[i]-mx)**2;sxy+=(xs[i]-mx)*(ys[i]-my);}
  const b=sxy/sxx,a=my-b*mx;
  let ssr=0,sst=0;for(let i=0;i<n;i++){ssr+=(ys[i]-a-b*xs[i])**2;sst+=(ys[i]-my)**2;}
  const r2=sst>0?1-ssr/sst:null;
  Object.assign(res,{q:Math.exp(a),b,r2,rmse:Math.sqrt(ssr/n)});
  const de=-Math.expm1(b);
  if(!(b<0))mask|=64;if(r2===null||r2<R2MIN)mask|=128;if(b<0&&de>DEMAX)mask|=256;if(b<0&&de<DEMIN)mask|=512;
 }
 res.mask=mask;return finish(res);
}
function remaining(q,b,h){const d=-b;return q*365.25/d*(-Math.expm1(-d*h));}
function finish(res){
 res.supported=res.mask===0;
 res.reasons=BITS.filter(([bit])=>res.mask&bit).map(([,t])=>t);
 if(res.b!==null){res.annualEffectiveDecline=-Math.expm1(res.b);res.monthlyNominalDecline=-res.b/12;res.monthlyEffectiveDecline=-Math.expm1(res.b/12);}
 res.horizons={};
 for(const h of HORIZONS){
  if(res.supported){const rem=remaining(res.q,res.b,h);res.horizons[h]={remaining:rem,eur:res.cum+rem};}
  else res.horizons[h]={remaining:null,eur:null};
 }
 return res;
}
/* ---------------- b-factor (same algorithm as CC-Build-QA/autofit_ext_build.py) ---------------- */
function hypEval(ts,ys,b,di){
 const n=ts.length,g=new Array(n);let s=0;
 for(let i=0;i<n;i++){g[i]=Math.log1p(b*di*ts[i])/b;s+=ys[i]+g[i];}
 const lq=s/n;let ssr=0;for(let i=0;i<n;i++){const r=ys[i]-(lq-g[i]);ssr+=r*r;}
 return [ssr,lq];
}
function scan(ts,ys,grid,lo0,hi0,best){
 const gr=(Math.sqrt(5)-1)/2;
 for(const b of grid){
  let a=lo0,c=hi0,x1=c-gr*(c-a),x2=a+gr*(c-a),f1=hypEval(ts,ys,b,Math.exp(x1))[0],f2=hypEval(ts,ys,b,Math.exp(x2))[0];
  for(let it=0;it<60;it++){
   if(f1<f2){c=x2;x2=x1;f2=f1;x1=c-gr*(c-a);f1=hypEval(ts,ys,b,Math.exp(x1))[0];}
   else{a=x1;x1=x2;f1=f2;x2=a+gr*(c-a);f2=hypEval(ts,ys,b,Math.exp(x2))[0];}
  }
  const u=(a+c)/2,di=Math.exp(u),[ssr,lq]=hypEval(ts,ys,b,di);
  if(!best||ssr<best[0]*(1-1e-12)-1e-15)best=[ssr,b,di,lq,u];
 }
 return best;
}
const r2round=x=>Math.round(x*100)/100;
function hypFit(ts,ys){
 const lo0=Math.log(1e-3),hi0=Math.log(100);
 let best=scan(ts,ys,Array.from({length:60},(_,i)=>r2round(0.05*(i+1))),lo0,hi0,null);
 const fine=[];for(let j=-4;j<=4;j++){const v=best[1]+0.01*j;if(v>0.005&&v<3.0001)fine.push(r2round(v));}
 best=scan(ts,ys,fine,lo0,hi0,best);
 const [ssr,b,di,lq,u]=best;let my=0;for(const y of ys)my+=y;my/=ys.length;let sst=0;for(const y of ys)sst+=(y-my)**2;
 return {b,di,qi:Math.exp(lq),r2:sst>0?1-ssr/sst:null,atBound:(u-lo0)<1e-4||(hi0-u)<1e-4};
}
function hypCum(qi,b,di,t){
 const ts=di>DMIN?(di/DMIN-1)/(b*di):0;
 const G=x=>Math.abs(b-1)<1e-12?qi/di*Math.log1p(di*x):qi/(di*(1-b))*(1-Math.pow(1+b*di*x,1-1/b));
 if(t<=ts)return G(t);
 const qs=qi/Math.pow(1+b*di*ts,1/b);return G(ts)+qs/DMIN*(-Math.expm1(-DMIN*(t-ts)));
}
function hypRate(qi,b,di,t){
 const ts=di>DMIN?(di/DMIN-1)/(b*di):0;
 if(t<=ts)return qi/Math.pow(1+b*di*t,1/b);
 return qi/Math.pow(1+b*di*ts,1/b)*Math.exp(-DMIN*(t-ts));
}
const hypRemaining=(qi,b,di,ta,h)=>365.25*(hypCum(qi,b,di,ta+h)-hypCum(qi,b,di,ta));
/* exp fit result f (from fitPhase, supported) -> [eligible, code, b, qi, di, r2exp, r2hyp, ta] — same layout as the ext file */
function bfactorTest(f,anchorKey){
 const pts=f.pts,n=pts.length,k0=pts[0][0];
 const ts=pts.map(([k])=>(k+0.5-k0)/12),ys=pts.map(([k,v])=>Math.log(v/days(k))),ta=(anchorKey+1-k0)/12;
 if(n<12)return [0,1,null,null,null,f.r2,null,ta];
 const h=hypFit(ts,ys);let code=0;
 if(h.atBound||!(h.di>0))code=2;else if(!(h.b>0&&h.b<=1.5))code=3;else if(h.r2===null||h.r2-f.r2<0.02)code=4;
 return [code===0?1:0,code,h.b,h.qi,h.di,f.r2,h.r2,ta];
}
function fitWell(d){
 const anchorKey=mk(d?.cutoff);if(anchorKey===null)throw Error("Anchor month unavailable.");
 const s=d.sourceRows?seriesFromHistory(d):new Map();
 const out={api:d.api,anchor:ym(anchorKey),anchorKey,series:s,oil:fitPhase(s,"oil",anchorKey),gas:fitPhase(s,"gas",anchorKey)};
 for(const ph of ["oil","gas"]){const f=out[ph];f.bf=f.supported?bfactorTest(f,anchorKey):null;
  if(f.bf&&f.bf[0]){f.asfit={};for(const h of HORIZONS){const rem=hypRemaining(f.bf[3],f.bf[2],f.bf[4],f.bf[7],h);f.asfit[h]={remaining:rem,eur:f.cum+rem};}}}
 return out;
}
const anchor='2026-08';
const monthKey=yyyymm=>Math.floor(yyyymm/100)*12+(yyyymm%100)-1;
const fmt=(v,p=0)=>Number.isFinite(v)?v.toLocaleString('en-US',{maximumFractionDigits:p}):'—';
const fields=[['Oil / condensate','bbl','#097458'],['Gas','Mcf','#b66a17'],['Produced water','bbl','#2367b7'],['Injected steam / water','bbl','#885ebb'],['Injected gas / air','Mcf','#a14460']];
const activeCharts=new Map();
let cleanup;
function clearChart(host){
 const chart=activeCharts.get(host);
 if(chart){chart.destroy();activeCharts.delete(host);}
}
function watch(){
 if(cleanup)return;
 cleanup=new MutationObserver(()=>{
  for(const [host,chart] of activeCharts)if(!host.isConnected||!host.contains(chart.canvas))clearChart(host);
  if(!activeCharts.size){cleanup.disconnect();cleanup=null;}
 });
 cleanup.observe(document.body,{childList:true,subtree:true});
}
function tag(host,name,txt,cl){
 const node=document.createElement(name);
 if(txt!==undefined)node.textContent=txt;
 if(cl)node.className=cl;
 host.append(node);return node;
}
function styles(){
 if(document.getElementById('ca-dca-style'))return;
 const style=tag(document.head,'style');style.id='ca-dca-style';
 style.textContent=`
 .dca{font:12px/1.46 system-ui,sans-serif;color:#172d41;max-width:100%;min-width:0;text-align:left}
 .dca .dc-title{font-size:13px;line-height:1.4;overflow-wrap:anywhere;margin:8px 0 2px;font-weight:700}
 .dca .dc-note{font-size:11.5px;line-height:1.45;color:#4e6273;margin:5px 0;overflow-wrap:anywhere}
 .dca .dc-warn{color:#854200;background:#fff4d9;padding:6px 8px;border-left:3px solid #d3982b;margin:6px 0;font-size:11.5px}
 .dca .dc-controls{display:flex;flex-wrap:wrap;align-items:flex-end;gap:5px 8px;margin:8px 0}
 .dca .dc-controls label{display:flex;flex-flow:column;flex:1 1 125px;gap:2px;font-size:11px;text-transform:none;color:#385467;font-weight:600;min-width:0}
 .dca .dc-controls select,.dca .dc-controls button{box-sizing:border-box;font:12px system-ui,sans-serif;border-radius:4px;padding:5px 6px;line-height:1.3;min-height:29px;margin:0;max-width:100%}
 .dca .dc-controls select{width:100%;min-width:0;border:1px solid #b7c8d2;color:#183a51;background:white}
 .dca .dc-controls button{flex:0 1 auto;background:#155776;color:white;border:1px solid #155776;cursor:pointer}
 .dca .dc-controls button:hover{background:#0a3a55}
 .dca .dc-controls :focus-visible,.dca summary:focus-visible{outline:2px solid #2487ce;outline-offset:1px}
 .dca .dc-chart{position:relative;height:216px;width:100%;min-width:0;margin:6px 0}
 .dca .dc-chart canvas{width:100%;max-width:100%;max-height:216px}
 .dca .dc-main{font-weight:700;color:#164968;font-size:13px;margin:7px 0 3px;font-variant-numeric:tabular-nums}
 .dca .dc-main strong{font-size:16px;display:block;margin-top:1px}
 .dca .dc-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:4px 10px;border-top:1px solid #d4e1e7;border-bottom:1px solid #d4e1e7;padding:6px 0;margin:5px 0}
 .dca .dc-metrics span{display:block;color:#52677a;font-size:10px}
 .dca .dc-metrics b{display:block;font-size:12px;font-variant-numeric:tabular-nums}
 .dca details{margin:6px 0;border:0;background:transparent;padding:0}
 .dca details > summary{display:list-item;padding:3px 0;font-size:12px;font-weight:600;color:#174f71;cursor:pointer}
 .dca .dc-grid{max-height:250px;overflow:auto;max-width:100%;margin:4px 0;overscroll-behavior:contain}
 .dca .dc-grid table{border-collapse:collapse;min-width:100%;width:auto;font-variant-numeric:tabular-nums}
 .dca .dc-grid th,.dca .dc-grid td{padding:4px 6px;background:white;border:0;border-bottom:1px solid #dae3e7;text-align:right;font-size:11px;white-space:nowrap;color:#253a4a}
 .dca .dc-grid th{position:sticky;top:0;background:#e7f0f4;font-weight:600}
 .dca .dc-grid .dc-sel td{background:#e7f7ef}
 .dca .dc-grid tr td:first-child,.dca .dc-grid tr th:first-child{text-align:left}
 `;
}
function preferences(){
 try{return JSON.parse(localStorage.getItem('california-map.dca.v1'))||{};}catch{return {};}
}
function save(prefs){
 try{localStorage.setItem('california-map.dca.v1',JSON.stringify(prefs));}catch{}
}
function csvDownload(title,rows,isArea){
 const header=['Month','Oil_or_condensate_bbl','Gas_Mcf','Produced_water_bbl','Steam_water_injected_bbl','Gas_air_injected_Mcf','Production_includes_estimate','Injection_includes_estimate'];
 if(isArea)header.push('Well_count_with_rows');
 const body=[header,...rows.map(r=>{
  const a=[ym(monthKey(r[0])),...r.slice(1,6),r[1]===null?'':r[6]&1?'yes':'no',r[4]===null?'':r[6]&2?'yes':'no'];
  if(isArea)a.push(r[7]);return a;
 })];
 const data=body.map(a=>a.map(x=>x??'').join(',')).join('\r\n')+'\r\n';
 const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
 const a=tag(document.body,'a');a.hidden=true;a.href=url;
 a.download='California-WellSTAR-'+String(title).replace(/[^a-z0-9_-]+/gi,'-').slice(0,92)+'-monthly.csv';
 a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function grid(host,head){
 const box=tag(host,'div',undefined,'dc-grid');box.tabIndex=0;
 const t=tag(box,'table'),tr=tag(tag(t,'thead'),'tr');
 for(const text of head)tag(tr,'th',text).scope='col';
 return tag(t,'tbody');
}
function addRow(body,values,cl){
 const tr=tag(body,'tr',undefined,cl);
 for(const v of values)tag(tr,'td',v);
}
function fold(host,label){
 const d=tag(host,'details');tag(d,'summary',label);return d;
}
function note(host,text,warning=false){return tag(host,'p',text,warning?'dc-warn':'dc-note');}
function renderDCA(container,series,title,isArea=false){
 styles();clearChart(container);container.replaceChildren();
 const host=tag(container,'section',undefined,'dca');
 host.setAttribute('aria-label','WellSTAR monthly production and decline analysis');
 tag(host,'div',title||'WellSTAR monthly history','dc-title');
 if(!Array.isArray(series)||!series.length){
  note(host,'CHECK · No matched monthly rows are available in the 2020–2026 extract.',true);return;
 }
 const rows=series.slice().sort((a,b)=>a[0]-b[0]);
 const byMonth=new Map(rows.map(r=>[monthKey(r[0]),r]));
 const first=monthKey(rows[0][0]),last=monthKey(rows.at(-1)[0]);
 const fit=fitWell({api:title,cutoff:anchor,sourceRows:rows});
 const ak=fit.anchorKey;
 const prefs=preferences();
 note(host,'WellSTAR · '+ym(first)+' to '+ym(last)+' · '+fmt(rows.length)+' months with records. August 2026 is the forecast anchor. Later reports are incomplete.');
 if(isArea)note(host,'Area totals use matched wells with data in each month. The contributing wells can change. PLSS totals omit directional wells. The decline fit uses the combined series.',true);
 const controls=tag(host,'div',undefined,'dc-controls');
 function select(label,list,property,fallback){
  const l=tag(controls,'label',label),s=tag(l,'select');s.dataset.dca=property;
  s.setAttribute('aria-label',label);
  for(const [v,name] of list)tag(s,'option',name).value=String(v);
  s.value=list.some(([v])=>String(v)===prefs[property])?prefs[property]:String(fallback);
  s.onchange=()=>{prefs[property]=s.value;save(prefs);draw();};return s;
 }
 const available=fields.map(([name],i)=>[i+1,name]).filter(([i])=>rows.some(r=>Number.isFinite(r[i])));
 if(!available.length){note(host,'CHECK · The monthly rows do not contain usable volumes.',true);return;}
 const initial=available.find(([i])=>rows.some(r=>r[i]>0))||available[0];
 const stream=select('Stream',available,'stream',initial[0]);
 const method=select('Decline model',[['exp','Exponential'],['asfit','As-fit (b-factor)']],'method','exp');
 const horizon=select('Forecast horizon',HORIZONS.map(h=>[h,h+' years']),'horizon',10);
 const view=select('Chart',[['fit','Rate + forecast'],['volume','Monthly volume'],['rate','Daily rate'],['cum','Cumulative']],'view','fit');
 const download=tag(controls,'button','Monthly CSV');download.type='button';download.dataset.dca='csv';
 download.onclick=()=>csvDownload(title,rows,isArea);
 const summary=tag(host,'div');summary.setAttribute('aria-live','polite');
 const chartBox=tag(host,'div',undefined,'dc-chart');
 const analysis=tag(host,'div');
 const history=fold(host,'Monthly records · '+fmt(rows.length));
 history.ontoggle=()=>{
  if(!history.open||history.querySelector('table'))return;
  const columns=['Month','Oil bbl','Gas Mcf','Water bbl','Steam / water bbl','Gas / air Mcf','Estimates'];
  if(isArea)columns.push('Wells');
  const body=grid(history,columns);
  for(const r of rows.slice().reverse()){
   const a=[ym(monthKey(r[0])),...r.slice(1,6).map(v=>fmt(v,2)),['—','Prod','Inj','Both'][r[6]]];
   if(isArea)a.push(fmt(r[7]));addRow(body,a);
  }
 };
 const info=fold(host,'Coverage and decline method');
 note(info,'The public files start in January 2020. Earlier production is absent. Blank months are unknown. The chart includes CalGEM estimates, shown in amber. Separate streams retain their source units.');
 note(info,'The fit uses positive volumes divided by calendar days in September 2023 through August 2026. It requires at least 30 of 36 positive months, a positive August anchor, a declining trend, R² of at least 0.50 and 5–80% effective annual decline.');
 note(info,'The P90 case uses exponential decline. P50 uses the modified Arps fit when b is at most 1.5, the fit converges and R² improves by at least 0.02. A 5% effective annual decline floor applies. Otherwise P50 uses exponential decline.');
 note(info,'EUR combines the available cumulative volume through August 2026 and a fixed forecast horizon. The P50 and P90 labels identify screening cases. They give no assurance of reserves or full-life recovery.');
 const src=tag(info,'a','CalGEM WellSTAR bulk downloads');src.href='https://wellstar-public.conservation.ca.gov/General/PublicDownloads/Index';src.target='_blank';src.rel='noopener noreferrer';
 function draw(){
  clearChart(container);summary.replaceChildren();analysis.replaceChildren();chartBox.replaceChildren();
  const i=Number(stream.value),[name,u,color]=fields[i-1],h=Number(horizon.value);
  const f=i===1?fit.oil:i===2?fit.gas:null;
  const estimates=rows.filter(r=>r[6]&(i<=3?1:2)).length;
  const observed=rows.filter(r=>Number.isFinite(r[i])),total=observed.reduce((s,r)=>s+r[i],0);
  const lastObs=observed.at(-1);
  const showFit=!!f?.supported&&view.value==='fit';
  const useB=!!f?.bf?.[0]&&method.value==='asfit';
  method.disabled=!f;horizon.disabled=!f;
  const main=tag(summary,'div',undefined,'dc-main');
  if(f){
   tag(main,'span',(isArea?'Area ':'')+name+' · EUR P50 · '+h+' years');
   const p50=f.asfit||f.horizons;
   tag(main,'strong',f.supported?fmt(p50[h].eur)+' '+u:'CHECK · Unknown');
   if(f.supported)note(summary,'Exponential P90 · '+fmt(f.horizons[h].eur)+' '+u+' · '+(f.asfit?'P50 uses modified Arps.':'P50 uses the exponential fit.'));
   else note(summary,f.reasons.filter((r,j)=>j===0||j===f.reasons.length-1).join(' '),true);
  }else tag(main,'span',name+' · observed volumes');
  const mets=tag(summary,'div',undefined,'dc-metrics');
  function measure(label,value){
   const part=tag(mets,'div');tag(part,'span',label);tag(part,'b',value);
  }
  measure('All months · '+u,fmt(total));measure(ym(monthKey(lastObs[0]))+' · '+u,fmt(lastObs[i],2));
  measure('Months with estimates',fmt(estimates));
  if(f){measure('Positive months',f.n+' / 36');measure('R² · exponential',fmt(f.r2,3));measure('Annual decline',f.b!==null&&f.b<0?fmt(f.annualEffectiveDecline*100,1)+'%':'—');}
  if(isArea)measure('Wells in '+ym(monthKey(lastObs[0])),fmt(lastObs[7]));
  const daily=view.value==='fit'||view.value==='rate';
  const labels=[],points=[],colors=[],fitted=[],forecast=[];
  let run=0;
  for(let k=first;k<=Math.max(last,showFit?ak+h*12:last);k++){
   labels.push(ym(k));const row=byMonth.get(k),v=row?.[i];
   if(Number.isFinite(v))run+=v;
   points.push(!Number.isFinite(v)?null:view.value==='cum'?run:daily?v/days(k):v);
   colors.push(row&&(row[6]&(i<=3?1:2))?'#e18a22':color);
   const t=(k+.5-ak-1)/12;
   let pred=null;
   if(showFit&&k>=ak-WINDOW+1){
    if(useB){if(t+f.bf[7]>=0)pred=hypRate(f.bf[3],f.bf[2],f.bf[4],t+f.bf[7]);}
    else pred=f.q*Math.exp(f.b*t);
   }
   fitted.push(k<=ak?pred:null);forecast.push(k>=ak?pred:null);
  }
  const axis=u+(daily?'/day':'');
  const sets=[{label:name+' · '+axis,data:points,pointRadius:2,pointHoverRadius:4,pointBackgroundColor:colors,pointBorderColor:colors,borderWidth:1.4,borderColor:color,spanGaps:false}];
  if(showFit){
   sets.push({label:useB?'Arps fit':'Exponential fit',data:fitted,pointRadius:0,borderColor:'#273d69',borderWidth:2});
   sets.push({label:'Forecast',data:forecast,pointRadius:0,borderColor:'#7350b0',borderWidth:2,borderDash:[5,4]});
  }
  const canvas=tag(chartBox,'canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label',title+' · '+name+' ('+axis+')');
  if(typeof root.Chart==='function'){
   const chart=new root.Chart(canvas,{type:'line',data:{labels,datasets:sets},options:{
    responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},
    scales:{x:{grid:{display:false},ticks:{maxTicksLimit:6,maxRotation:32,font:{size:10}}},
      y:{beginAtZero:true,grid:{color:'#e6eef3'},ticks:{maxTicksLimit:6,font:{size:10},callback:x=>Number(x).toLocaleString('en-US',{notation:'compact',maximumFractionDigits:1})}}},
    plugins:{legend:{display:true,position:'bottom',labels:{boxWidth:12,boxHeight:2,padding:9,font:{size:10}}},tooltip:{callbacks:{
     label:c=>c.dataset.label+' · '+fmt(c.parsed.y,3)+(c.datasetIndex===0&&colors[c.dataIndex]==='#e18a22'?' (includes estimates)':'')
    }}}}});
   activeCharts.set(container,chart);watch();
  }else note(chartBox,'Chart library unavailable. Monthly data are listed below.',true);
  if(estimates)note(analysis,'Amber points include CalGEM estimates. Gaps have no reported value.');
  if(f){
   note(analysis,'2020+ data only. EUR includes available volume through August 2026 plus the selected forecast. Earlier production is outside this estimate.');
   const results=fold(analysis,'Decline diagnostics and horizons');
   if(f.supported){
    const methodInfo=f.asfit?'Modified Arps · b '+fmt(f.bf[2],2)+' · initial nominal decline '+fmt(f.bf[4]*100,1)+'%/yr · R² '+fmt(f.bf[6],3):'Exponential fallback · '+BF_FAIL[f.bf[1]]+'.';
    note(results,methodInfo);
    note(results,'At the anchor, cumulative production was '+fmt(f.cum)+' '+u+' and fitted exponential rate was '+fmt(f.q,3)+' '+u+'/day. Log-rate RMSE was '+fmt(f.rmse,3)+'.');
    const body=grid(results,['Years','P50 EUR','P90 EUR','P50 remaining','P90 remaining']);
    for(const n of HORIZONS){
     const a=(f.asfit||f.horizons)[n],e=f.horizons[n];
     addRow(body,[n,fmt(a.eur),fmt(e.eur),fmt(a.remaining),fmt(e.remaining)],n===h?'dc-sel':'');
    }
   }else{
    for(const reason of f.reasons)note(results,reason);
    note(results,'Recovery remains unknown. Only observed values are charted.');
   }
  }
 }
 draw();
 return fit;
}
root.renderDCA=renderDCA;
})(window);
