const {bars,funding,read,simulate,summary,week,monday,minute:m}=require('./acf-simulador.cjs');
const {signals,dynamic}=require('./cf32-riesgo.cjs'),{generate}=require('./cf32-complementos.cjs'),{csv}=require('./acf-seis.cjs'),assert=require('assert/strict');
function combined(b,start,cs,diag){
 return signals(b,start,cs,diag).rows.concat(generate(b,start,diag).get('Impulso_60_0_1.5_4')).sort((a,b)=>a.t-b.t);
}
const budget=(scale,cap)=>x=>Math.min(dynamic(x.relative)*scale,cap);
function history(){
 const B=[],P=new Map(),S=[],annual=[],tests=[],weekly=[],ledger=[];
 for(let y=2021;y<=2026;y++){
 const b=bars(y),start=Date.UTC(y,0,1),end=b.at(-1)[0]+m;
 const pay=funding(read('acf-rates-'+y),y<2024?read('acf-mark-'+y):[]);
 for(const [t,v] of pay)if(t>=start&&t<end)P.set(t,v);
 for(const x of b)if(x[0]>=start)B.push(x);
 S.push(...combined(b,start,read((y<2024?'acf':'seis')+'-signals-'+y)).filter(x=>x.t<end));
 }
 assert(B.every((x,i)=>x[0]===B[0][0]+i*m));
 for(const scale of [1,.8,.7,.6,.55,.50,.45,.40,.35,.30,.25])for(const cap of [.02,.0075,.006,.005,.004])for(const slip of [.0001,.0002]){
 if(cap<.02&&(cap<=scale*.005||cap>=scale*.02))continue;
 const z=simulate(B,P,S,250,slip,budget(scale,cap)),a=[],counts=new Map(),label={scale,cap,slip};
 let bal=250,peak=250,dd=0,mtm=0,high=250;
 for(const x of z.log){
 const w=monday(x.fill);counts.set(w,(counts.get(w)||0)+1);
 let carry=0;
 for(let t=x.fill;t<x.closed;t+=m){
 if(t>x.fill)carry+=x.s*x.qty*(P.get(t)||0);
 const exit=B[(t-B[0][0])/m][4]*(1-x.s*slip);
 const equity=bal+x.qty*(x.s*(exit-x.L)-.0002*x.L-.0005*exit)-carry;
 high=Math.max(high,equity);mtm=Math.max(mtm,1-equity/high);
 }
 if(x.closed>x.fill)carry+=x.s*x.qty*(P.get(x.closed)||0);
 bal+=x.qty*(x.s*(x.exit-x.L)-.0002*x.L-(x.reason==='target'?.0002:.0005)*x.exit)-carry;
 assert(Math.abs(bal-x.balance)<1e-6);peak=Math.max(peak,bal);dd=Math.max(dd,1-bal/peak);
 high=Math.max(high,bal);mtm=Math.max(mtm,1-bal/high);
 if(slip===.0001)ledger.push({...label,id:x.id,fill:new Date(x.fill).toISOString(),closed:new Date(x.closed).toISOString(),s:x.s,risk:x.budget,qty:x.qty,entry:x.L,stop:x.initialStop,target:x.target,exit:x.exit,fees:x.fees,funding:x.funding,slippage:x.slippage,pnl:x.pnl,balance:bal});
 }
 assert(Math.abs(dd-z.dd)<1e-7);
 if(scale===1&&cap===.02&&slip===.0001)assert(Math.abs(bal-591.5671583182218)<1e-6);
 let hit=0,total=0,zero=0;
 for(let t=monday(B[0][0])+week;t+week<=z.now;t+=week){
 const n=counts.get(t)||0;total++;if(n>=4&&n<=8)hit++;if(!n)zero++;
 weekly.push({...label,week:new Date(t).toISOString().slice(0,10),n});
 }
 for(let y=2021;y<=2026;y++){
 const trades=z.log.filter(x=>new Date(x.closed).getUTCFullYear()===y);
 const from=a.at(-1)?.balance||250,balance=trades.at(-1)?.balance??from;
 let p=from,d=0;for(const x of trades){p=Math.max(p,x.balance);d=Math.max(d,1-x.balance/p)}
 const freq=trades.length*week/(Math.min(z.now,Date.UTC(y+1,0,1))-Date.UTC(y,0,1));
 a.push({...label,y,n:trades.length,freq,balance,ret:100*(balance/from-1),dd:d*100});
 }
 annual.push(...a);
 const r=summary(z);
 tests.push({...label,dd:dd*100,mtm:mtm*100,green:a.filter(x=>x.ret>0).length,minRet:Math.min(...a.map(x=>x.ret)),minFreq:Math.min(...a.map(x=>x.freq)),freq:r.n*week/(z.now-B[0][0]),hit,total,zero,n:r.n,balance:bal,skips:r.skips,fees:r.fees,slippage:r.slip,funding:r.funding,active:z.active?.status||'-'});
 }
 for(const [k,v] of Object.entries({annual,tests,weekly,ledger}))csv('impulso-riesgo-'+k,v);
 console.table(tests.filter(x=>x.slip===.0001&&(x.cap===.02||x.green===6&&x.dd<15)).map(x=>[x.scale,x.cap,...['dd','mtm','minRet','minFreq','freq','balance'].map(k=>x[k].toFixed(2)),x.hit]));
}
if(require.main===module)history();
module.exports={combined,budget};
