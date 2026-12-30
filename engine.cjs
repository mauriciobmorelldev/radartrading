const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const {build}=require('./radar-calidad.cjs'),{funding,detect,minute:m}=require('./acf-simulador.cjs');
const {annotate}=require('./impulso-calidad.cjs'),{combined}=require('./impulso-riesgo.cjs');
const seed=JSON.parse(z.gunzipSync(fs.readFileSync(process.cwd()+'/inicio.gz')));
const base=seed.bars.at(-1)[0]+m;
async function market(path){
 const res=await fetch('https://fapi.binance.com/fapi/v1/'+path,{signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error('Mercado HTTP '+res.status);
 return res.json();
}
function engine(cache,request=market){
 const b=seed.bars.slice(),rates=seed.rates.slice();
 let last,job;
 async function cached(key,ttl,run){
 let item;try{item=await cache?.get(key)}catch{}
 if(item!=null)return item;
 const value=await run();
 try{await cache?.set(key,value,{ttl})}catch{}
 return value;
 }
 async function refresh(end){
 if(last?.end===end)return last;
 const result=await cached('wallet34-v1-'+seed.fifth+'-'+end,100,async()=>{
 let t=b.at(-1)[0]+m;
 assert(t<=end);
 if(t>base){t=Math.max(base,t-4*m);b.length=(t-b[0][0])/m}
 const until=end-1;
 while(t<end){
 const to=Math.min(end,t+1000*m);
 const get=async()=>{
 const rows=(await request('klines?symbol=BTCUSDT&interval=1m&limit=1000&startTime='+t+'&endTime='+(to-1))).map(x=>x.slice(0,6).map(Number));
 assert.equal(rows.length,(to-t)/m);
 assert(rows.every((a,i)=>a.length===6&&a[0]===t+i*m&&a.every(Number.isFinite)&&a[3]>0&&a[2]>=Math.max(a[1],a[4])&&a[3]<=Math.min(a[1],a[4])));
 return rows;
 };
 const rows=to-t===1000*m?await cached('btc1m-'+t,2592000,get):await get();
 b.push(...rows);t=to;
 }
 let rate=Math.floor(rates.at(-1).fundingTime/m)*m+480*m;
 while(rate<end){
 const start=rate;
 const items=await cached('funding-'+rate+'-'+Math.floor(until/(480*m)),86400,async()=>{
 const items=await request('fundingRate?symbol=BTCUSDT&limit=1000&startTime='+rate+'&endTime='+until);
 assert(items.length>0,'Falta financiación');return items;
 });
 for(const x of items){assert.equal(Math.floor(x.fundingTime/m)*m,rate);rates.push(x);rate+=480*m}
 assert(rate>start);
 }
 const diag={};
 const signals=annotate(b,combined(b,seed.start,detect(b,36*1440,diag).rows,diag));
 const {eighth,flexibleStart,extendedStart,dynamicStart,freeStart,freeRows,uStart,uRows,yzStart,yzRows,aaStart,confluence,flexibleRows}=require('./radar-calidad.cjs');
 const extra=annotate(b,require('./k.cjs').generate(b,seed.start,diag));
 const merged=signals.concat(extra).sort((a,b)=>a.t-b.t);
 const latency=await require("./delay.cjs").verify(b,signals,cached,request);
 const manual=await require("./delay.cjs").verify(b,merged,cached,request,eighth);
 const flex=[];
 const verified=new Map();
 async function shared(k,ttl,fn){
  if(!verified.has(k))verified.set(k,cached(k,ttl,fn));
  return verified.get(k);
 }
 const variants=flexibleRows(b,seed.start,signals);
 for(const since of [flexibleStart,extendedStart])for(const rows of variants){
  const timing=await require('./delay.cjs').verify(b,rows,shared,request,since);
  flex.push({rows,timing});
 }
 const dynamic={rows:variants[0],timing:await require('./delay.cjs').verify(b,variants[0],shared,request,dynamicStart)};
 flex.push(dynamic,dynamic);
 for(const limit of [.20,.25]){
  const rows=freeRows(b,seed.start,variants[0],limit);
  flex.push({rows,timing:await require('./delay.cjs').verify(b,rows,shared,request,freeStart)});
 }
 const quality=uRows(b,flex[6].rows);
 flex.push({rows:quality,timing:await require('./delay.cjs').verify(b,quality,shared,request,uStart)});
 const yz={rows:yzRows(b,quality),timing:await require('./delay.cjs').verify(b,quality,shared,request,yzStart)};
 flex.push(yz,yz);
 const timingAA=await require('./delay.cjs').verify(b,quality,shared,request,aaStart-240*m);
 const profile={rows:confluence(yz.rows,timingAA.missed),timing:timingAA};
 flex.push(profile,profile,profile);
 const data=build(b,funding(rates),signals,seed.start,seed.third,seed.fourth,seed.fifth,undefined,latency,extra,manual,flex);
 const bg=require('./bg-bi.cjs'),bgRows=yz.rows.map(x=>require('./radar-calidad.cjs').runner(x,60))
 for(const profile of [0,1,2,3,4,5])data.accounts.push(bg.account(b,funding(rates),bgRows,profile===5?bg.winnerStart:profile>=3?bg.newStart:profile?bg.contextStart:bg.start,profile))
 const {demoAccounts,start:portfolioStart,s8Start}=require('./cartera-demo.cjs');
 const portfolioTiming=await require('./delay.cjs').verify(b,merged,shared,request,portfolioStart);
 const extraS8={rows:flex[6].rows,timing:await require('./delay.cjs').verify(b,flex[6].rows,shared,request,s8Start)}
 data.accounts.push(...demoAccounts(b,funding(rates),bgRows,merged,portfolioTiming,undefined,undefined,undefined,extraS8));
 data.diag=diag;
 const pay=funding(rates)
 for(const [i,a] of data.accounts.entries()){
  for(const p of a.positions||[a.active]){
   if(!p)continue
   p.exitSlip=i>=25?.0002:.0001
   p.carryUnit=0
   if(p.fill)for(const [at,v] of pay)if(at>p.fill&&at<end)p.carryUnit+=p.s*v
  }
 }
 data.wallet=require('./cuenta-unica.cjs').wallet(data.accounts,end)
 for(const a of data.accounts){a.events=a.events.slice(-100);a.log=a.log.slice(-500)}
 try{data.preview=require('./preview.cjs').preview(b)}catch(e){console.error('Preview',e.message);data.preview=null}
 data.computedAt=Date.now();
 return data;
 });
 last=result;return result;
 }
 return now=>job??=(async()=>{
  const clock=now??(await request('time')).serverTime;
  assert(Number.isFinite(clock));
  return refresh(Math.floor((clock-(now==null?4000:0))/m)*m);
 })().finally(()=>{job=null});
}
module.exports={engine,base};
