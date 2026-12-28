const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {read,simulate,summary,funding,bars,detect,dir,minute:m,day}=require('./acf-simulador.cjs');
const {ema,macdHistogram}=require('./btc-futures-signals.cjs'),{group}=require('./btc-cinco.cjs');
const {csv}=require('./acf-seis.cjs');
const {maker,taker,slip}=require('./btc-acf-v1.json').A;
const candidate=read('f32-candidata');
assert.deepEqual(candidate.c,{expand:false,withC:true,tf:15,trend:1,rr:4,min:.005,cap:.2,filter:4,hours:12,be:false});
const modes=['0.5%','1%','1.5%','2%','dinamico'];
const dynamic=v=>Math.min(.02,Math.max(.005,.01/v));
const budget=mode=>mode==='dinamico'?x=>dynamic(x.relative):parseFloat(mode)/100;
function signals(b,from,cSignals,diag,allHours=false,freeSlope=false,costLimit=.2){
 const base=b[0][0],f=group(b,15),h=group(b,60);
 assert.equal(base%day,0);
 const e=ema(f.map(x=>x[4]),20),hist=macdHistogram(f);
 const fast=ema(h.map(x=>x[4]),20),slow=ema(h.map(x=>x[4]),50);
 const vol=[],rel=[],ratios=[],rows=[];
 let pv=0,v=0,atr=0,total=0,prior=0;
 for(let i=0;i<f.length;i++){
  const [time,o,high,low,c]=f[i],t=time+15*m;
  if(time%day===0){pv=0;v=0}
  let volume=0;
  for(let j=i*15;j<i*15+15;j++){
   const [,open,h,l,last,qty]=b[j];pv+=(h+l+last)/3*qty;v+=qty;volume+=qty;
  }
  vol.push(volume);
  const p=f[i-1]?.[4]??o;
  atr+=(Math.max(p,high)-Math.min(p,low)-atr)/14;
  rel[i]=atr/c;
  ratios[i]=rel[i]*2880/total;
  total+=rel[i]-(rel[i-2880]||0);
  prior+=(vol[i-1]||0)-(vol[i-21]||0);
  const hour=new Date(t).getUTCHours();
  if(diag&&i===f.length-1){
   const s=Math.sign(c-o),k=Math.floor((i+1)/4)-1,w=j=>s*f[j][s>0?3:2];
   const L=s*Math.floor(s*(e[i-1]+c)*5+1e-6)/10,outer=s*Math.min(w(i),w(i-1));
   const R=Math.ceil(Math.max(s*(L-outer)+.1,.00165*L,.45*atr)*10-1e-7)/10,stop=L-s*R;
   diag['F3.2']={t,s,checks:[
    ['Cierre de 04:00 a 17:45 ART',hour>=7&&hour<21],
    ['Vela alineada con EMA20 y EMA50 de 1 h',s!==0&&Math.sign(fast[k]-slow[k])===s],
    ['Histograma MACD a favor',s*hist[i]>0],
    ['Precio a favor del VWAP',s*(c-(v?pv/v:c))>0],
    ['EMA20 de 15 min '+(s<0?'bajista':'alcista')+' · '+e[i-4].toFixed(1)+' → '+e[i-1].toFixed(1),s*(e[i-1]-e[i-4])>0],
    ['Cierre previo '+f[i-1][4].toFixed(1)+(s<0?' por debajo':' por encima')+' de EMA20 '+e[i-1].toFixed(1),s*(f[i-1][4]-e[i-1])>0],
    ['Toque y recuperación de EMA20',w(i)<=s*e[i-1]&&s*(c-e[i-1])>0],
    ['Volumen '+(2000*volume/(prior||1)).toFixed(0)+'% de la media · mínimo 80%',20*volume/(prior||1)>=.8],
    ['Entrada válida, stop < 3,5% y objetivo ≥ 0,5%',s*(c-L)>0&&s*(L-outer)>0&&R/L<.035&&4*R>=L*.005-1e-7&&s*(L+s*4*R-c)>0],
    ['Costo estimado '+(R>0?(100*(maker*L+stop*slip+taker*stop*(1-s*slip))/R).toFixed(2):'—')+'% de 1R · máximo 20%',R>0&&(maker*L+stop*slip+taker*stop*(1-s*slip))/R<=.2]
   ]};
  }
  if(t<from||(!allHours&&(hour<7||hour>=21))||i<2880)continue;
  const s=Math.sign(c-o),k=Math.floor((i+1)/4)-1;
  if(!s||Math.sign(fast[k]-slow[k])!==s||s*hist[i]<=0)continue;
  const wick=j=>s*f[j][s>0?3:2];
  if(!(s*(c-(v?pv/v:c))>0&&(freeSlope||s*(e[i-1]-e[i-4])>0)&&s*(f[i-1][4]-e[i-1])>0&&wick(i)<=s*e[i-1]&&s*(c-e[i-1])>0&&20*volume/(prior||1)>=.8))continue;
  const L=s*Math.floor(s*(e[i-1]+c)*5+1e-6)/10,outer=s*Math.min(wick(i),wick(i-1));
  if(s*(c-L)<=0||s*(L-outer)<=0)continue;
  const R=Math.ceil(Math.max(s*(L-outer)+.1,.00165*L,.45*atr)*10-1e-7)/10;
  const stop=L-s*R,target=L+s*4*R;
  if(R/L>=.035||4*R<L*.005-1e-7||s*(target-c)<=0||(maker*L+stop*slip+taker*stop*(1-s*slip))/R>costLimit)continue;
  rows.push({id:'F3.2',tf:15,t,s,L,R,target,until:t+30*m});
 }
 for(const x of cSignals)if(x.id==='C'&&x.t>=from)rows.push({...x});
 for(const x of rows){
  x.relative=ratios[Math.floor((x.t-base)/(15*m))-1];
  assert(Number.isFinite(x.relative)&&x.relative>0);
 }
 return {rows:rows.sort((a,b)=>a.t-b.t||a.id.localeCompare(b.id)),relative:ratios.at(-1)};
}
function compare(b,pay,rows){
 return modes.map(mode=>{
  const r=simulate(b,pay,rows,250,slip,budget(mode));
  return {mode,...summary(r),active:r.active,latest:r.latest,log:r.log};
 });
}
function historical(){
 const rows=[],all=[],original=fs.readFileSync(path.join(dir,'f32-candidata.csv'),'utf8').trim().split('\n').slice(1).map(x=>x.split(','));
 for(let y=2021;y<=2026;y++){
  const b=bars(y),start=Date.UTC(y,0,1);
  let rates=read('acf-rates-'+y),cs=read((y<2024?'acf':'seis')+'-signals-'+y);
  if(y===2026){
   const feed=read('acf-en-vivo');
   assert.equal(b.at(-1)[0]+m,feed.seed);
   b.push(...feed.bars);rates=feed.rates;
   const cut=Math.floor((feed.seed-4*3600000)/day)*day;
   cs.push(...detect(b.slice((cut-36*day-b[0][0])/m),36*1440).rows.filter(x=>x.t>feed.seed));
  }
  const pay=funding(rates,y<2024?read('acf-mark-'+y):[]),end=b.at(-1)[0]+m;
  assert(b.every((a,j)=>a[0]===b[0][0]+j*m));
  for(let t=start;t<end;t+=480*m)assert(pay.has(t));
  const sig=signals(b,start,cs);
  const tests=compare(b,pay,sig.rows);
  const expected=original.filter(x=>+x[2]===y);
  const base=tests[0].log.filter(x=>x.t<Date.parse(candidate.cutoffs[y-2021]));
  assert.equal(base.length,expected.length);
  base.forEach((x,i)=>{assert.equal(x.fill,Date.parse(expected[i][6]));assert(Math.abs(x.balance-expected[i][19])<1e-6)});
  for(const r of tests){
   let bal=250,peak=250,dd=0,riskSum=0,capped=0,prev=0;
   for(const x of r.log){
    assert(x.t>prev&&x.loss<=bal*x.budget+1e-6&&x.margin<=.2*bal+1e-6);
    prev=x.closed;riskSum+=x.loss/bal;
    if(Math.floor(bal*5/x.L*1000)<Math.floor(bal*x.budget/(x.loss/x.qty)*1000))capped++;
    const fee=x.qty*(maker*x.L+(x.reason==='target'?maker:taker)*x.exit);
    bal+=x.qty*x.s*(x.exit-x.L)-fee-x.funding;
    peak=Math.max(peak,bal);dd=Math.max(dd,1-bal/peak);
    assert(Math.abs(bal-x.balance)<1e-6);
    all.push({year:y,mode:r.mode,id:x.id,signal:new Date(x.t).toISOString(),entryUTC:new Date(x.fill).toISOString(),lastMinuteUTC:new Date(x.closed).toISOString(),relative:x.relative,budget:x.budget,estimatedLoss:x.loss,side:x.s,qty:x.qty,margin:x.margin,entry:x.L,SL:x.initialStop,TP:x.target,exit:x.exit,reason:x.reason,fees:x.fees,slip:x.slippage,funding:x.funding,pnl:x.pnl,balance:x.balance});
   }
   assert(Math.abs(r.dd-dd)<1e-7&&Math.abs(r.balance-bal)<1e-6);
   const stress=simulate(b,pay,sig.rows,250,slip*2,budget(r.mode));
   rows.push({year:y,end:new Date(end).toISOString(),mode:r.mode,n:r.n,skips:r.skips,balance:bal,returnPct:(bal/250-1)*100,maxDdPct:dd*100,meanRiskPct:100*riskSum/r.n,marginLimited:capped,fees:r.fees,slip:r.slip,funding:r.funding,stressBalance:stress.balance});
  }
  console.log(y,tests.map(x=>[x.balance.toFixed(2),(x.dd*100).toFixed(2),x.n]));
 }
 csv('cf32-riesgo',rows);csv('cf32-operaciones',all);
 fs.writeFileSync(path.join(dir,'cf32-riesgo.json'),JSON.stringify(rows,null,2));
}
if(require.main===module)historical();
module.exports={signals,compare,modes,dynamic};
