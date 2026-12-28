const {combined,budget}=require('./impulso-riesgo.cjs');
const {bars,funding,read,simulate,summary,week,monday,minute:m}=require('./acf-simulador.cjs');
const {csv}=require('./acf-seis.cjs'),assert=require('assert/strict');
const {group}=require('./btc-cinco.cjs'),{ema}=require('./btc-futures-signals.cjs');
const reduced=budget(.7,.006),hour=60*m;
function annotate(b,rows){
 const h=group(b,60),close=h.map(v=>v[4]),fast=ema(close,20),slow=ema(close,50);
 for(const x of rows){
 const i=Math.floor((x.t-b[0][0])/hour)-1,s=x.s;
 assert(i>=50&&h[i][0]+hour<=x.t);
 const dir=j=>s*h[j][s>0?2:3],opp=j=>s*h[j][s>0?3:2];
 const trend=s*(fast[i]-slow[i])>0&&s*(fast[i]-fast[i-3])>0;
 let max=-Infinity,prior=0,vol=0,sweep=false;
 for(let j=i-20;j<i;j++)max=Math.max(max,dir(j));
 const breakout=s*close[i]>max;
 for(let j=i-2;j<=i;j++){
 let low=Infinity;for(let k=j-12;k<j;k++)low=Math.min(low,opp(k));
 if(opp(j)<low&&s*close[j]>low)sweep=true;
 }
 for(let j=(i-20)*60;j<i*60;j++)prior+=b[j][5];
 for(let j=i*60;j<(i+1)*60;j++)vol+=b[j][5];
 const volume=vol>1.2*prior/20,strong=s*close[i]>opp(i)+.8*(dir(i)-opp(i));
 const score=[trend,breakout,sweep,volume,strong].filter(Boolean).length;
 x.flags={trend,breakout,sweep,volume,strong,three:score>=3,continuation:trend&&breakout,participation:volume&&strong};
 }
 return rows;
}
const rules=[{name:'base',risk:reduced}];
for(const flag of ['trend','breakout','sweep','volume','strong','three','continuation','participation'])for(const pct of [10,20,30]){
 rules.push({name:flag+pct,risk:x=>reduced(x)*(x.flags[flag]?1+pct/100:1)});
}
const B=[],S=[],P=new Map(),annual=[],results=[],weekly=[],logs=[];
const split=Date.UTC(2024,0,1);
function loadYear(y){
 const b=bars(y),start=Date.UTC(y,0,1),end=b.at(-1)[0]+m;
 const pay=funding(read('acf-rates-'+y),y<2024?read('acf-mark-'+y):[]);
 for(const [t,v] of pay)if(t>=start&&t<end)P.set(t,v);
 for(const x of b)if(x[0]>=start)B.push(x);
 const rows=combined(b,start,read((y<2024?'acf':'seis')+'-signals-'+y)).filter(x=>x.t<end);
 S.push(...annotate(b,rows));
}
function test({name,risk},b,rows,phase,slip=.0001){
 const z=simulate(b,P,rows,250,slip,risk),counts=new Map(),stats=summary(z),label={phase,name,slip};
 let peak=250,dd=0,bal=250,boost=0;
 for(const x of z.log){
 const w=monday(x.fill);counts.set(w,(counts.get(w)||0)+1);
 let pay=0;
 for(let t=x.fill;t<x.closed;t+=m){
 const part=x.partial,done=part&&t>=part.t?part.qty:0;
 if(t>x.fill)pay+=x.s*(x.qty-(part&&t>part.t?part.qty:0))*(P.get(t)||0);
 const exit=b[(t-b[0][0])/m][4]*(1-x.s*slip);
 const eq=bal+(x.qty-done)*(x.s*(exit-x.L)-.0002*x.L-.0005*exit)-pay+(done?done*(x.s*(part.price-x.L)-.0002*(part.price+x.L)):0);
 peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak);
 }
 const done=x.partial?.qty||0;
 if(x.closed>x.fill)pay+=x.s*(x.qty-(done&&x.closed>x.partial.t?done:0))*(P.get(x.closed)||0);
 bal+=(x.qty-done)*(x.s*(x.exit-x.L)-.0002*x.L-(x.reason==='target'?.0002:.0005)*x.exit)-pay+(done?done*(x.s*(x.partial.price-x.L)-.0002*(x.partial.price+x.L)):0);
 assert(Math.abs(bal-x.balance)<1e-6);
 peak=Math.max(peak,bal);dd=Math.max(dd,1-bal/peak);
 if(x.budget>reduced(x))boost++;
 if(phase==='full'&&slip===.0001)logs.push({name,id:x.id,signal:new Date(x.t).toISOString(),entry:new Date(x.fill).toISOString(),closed:new Date(x.closed).toISOString(),risk:x.budget,boosted:x.budget>reduced(x),qty:x.qty,s:x.s,L:x.L,exit:x.exit,fees:x.fees,slip:x.slippage,funding:x.funding,pnl:x.pnl,balance:bal});
 }
 let hit=0,total=0,zero=0;
 for(let t=monday(b[0][0]-1)+week;t+week<=z.now;t+=week){
 const n=counts.get(t)||0;total++;if(n>=4&&n<=8)hit++;if(!n)zero++;
 if(phase==='full'&&slip===.0001)weekly.push({name,week:new Date(t).toISOString().slice(0,10),n});
 }
 let from=250,minRet=Infinity,minFreq=Infinity,maxFreq=0;
 for(let y=new Date(b[0][0]).getUTCFullYear();Date.UTC(y,0,1)<z.now;y++){
 const year=x=>new Date(x).getUTCFullYear()===y;
 const trades=z.log.filter(x=>year(x.closed)),balance=trades.at(-1)?.balance??from;
 const ret=100*(balance/from-1),n=z.log.filter(x=>year(x.fill)).length,freq=n*week/(Math.min(z.now,Date.UTC(y+1,0,1))-Date.UTC(y,0,1));
 minRet=Math.min(minRet,ret);minFreq=Math.min(minFreq,freq);maxFreq=Math.max(maxFreq,freq);
 annual.push({...label,y,n,freq,balance,ret});from=balance;
 }
 const r={...label,bal,ret:(bal/250-1)*100,minRet,minFreq,maxFreq,dd:z.dd*100,mtm:dd*100,n:stats.n,freq:stats.n*week/(z.now-b[0][0]),hit,total,zero,boost,fees:stats.fees,slippage:stats.slip,funding:stats.funding,active:z.active?.status||'-',ok:minRet>0&&minFreq>=4&&maxFreq<=8&&dd<.15&&z.dd<.15};
 results.push(r);return r;
}
function main(){
 for(let y=2021;y<=2023;y++)loadYear(y);
 const train=rules.map(r=>test(r,B,S,'train')).filter(x=>x.ok&&x.name!=='base').sort((a,b)=>b.bal-a.bal);
 const best=rules.find(r=>r.name===train[0].name);
 console.log('2021-23',train.slice(0,3).map(x=>[x.name,x.bal]));
 for(let y=2024;y<=2026;y++)loadYear(y);
 assert(B.every((x,i)=>x[0]===B[0][0]+i*m));
 const hold=B.slice((split-B[0][0])/m),later=S.filter(x=>x.t>=split);
 const controls=rules.filter(r=>r===rules[0]||r===best||r.name.startsWith('sweep'));
 for(const r of controls){
 for(const slip of [.0001,.0002]){
 test(r,hold,later,'hold',slip);test(r,B,S,'full',slip);
 }
 }
 console.table(results.filter(x=>x.phase!=='train').map(x=>[x.name,x.phase,x.slip,...['ret','minRet','dd','mtm','freq'].map(k=>x[k].toFixed(2)),x.hit,x.ok]));
 assert(Math.abs(results.find(x=>x.name==='base'&&x.phase==='full').bal-386.6072751397)<1e-6);
 for(const r of rules)if(!controls.includes(r))test(r,B,S,'full');
 const top=results.filter(x=>x.phase==='full'&&x.slip===.0001&&x.ok&&x.bal>386.61).sort((a,b)=>b.bal-a.bal);
 console.log('exploratorio',top.map(x=>[x.name,x.bal.toFixed(2),x.mtm.toFixed(2)]));
 if(top.length&&top[0].name!==best.name)test(rules.find(x=>x.name===top[0].name),B,S,'full',.0002);
 for(const [k,v] of Object.entries({annual,results,weekly,logs}))csv('impulso-calidad-'+k,v);
}
if(require.main===module)main();
module.exports={annotate,rules,loadYear,test,B,S,split,annual,results,weekly,logs};
