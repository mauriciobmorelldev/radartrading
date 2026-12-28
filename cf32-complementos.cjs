const {bars,funding,read,simulate,summary,day,week,monday,minute:m,dir}=require('./acf-simulador.cjs');
const {signals,dynamic}=require('./cf32-riesgo.cjs'),{group}=require('./btc-cinco.cjs'),{ema}=require('./btc-futures-signals.cjs'),{csv}=require('./acf-seis.cjs'),assert=require('assert/strict');
const families=['Canal','Barrida','Banda','Impulso','Cruce','Compresion'];
const variants=[];
for(const id of families)for(const tf of [15,60])for(const gated of [0,1])for(const width of [1.5,2.5])for(const rr of [2,4])variants.push({id,tf,gated,width,rr,key:[id,tf,gated,width,rr].join('_')});
const budget=x=>dynamic(x.relative);
function generate(b,start,diag,threshold=1.25){
 const out=new Map(variants.map(x=>[x.key,[]])),rel=[];
 for(const tf of [15,60]){
 const a=group(b,tf),c=a.map(x=>x[4]),fast=ema(c,12),slow=ema(c,48);
 let atr=0,total=0;
 for(let i=0;i<a.length;i++){
 const [time,o,h,l,p]=a[i],t=time+tf*m,prev=c[i-1]??o;
 const last=atr;
 atr+=(Math.max(h,prev)-Math.min(l,prev)-atr)/14;
 if(tf===15){rel[i]=atr/p;const old=total;total+=rel[i]-(rel[i-2880]||0);a[i].ratio=rel[i]*2880/old}
 if(t<start||i<50)continue;
 let hi=-Infinity,lo=Infinity,sum=0,sq=0;
 for(let j=i-20;j<i;j++){hi=Math.max(hi,a[j][2]);lo=Math.min(lo,a[j][3]);sum+=c[j];sq+=c[j]**2}
 const mean=sum/20,band=2*Math.sqrt(Math.max(0,sq/20-mean**2)),trend=Math.sign(fast[i]-slow[i]);
 if(diag&&tf===60&&i===a.length-1){
   const s=Math.sign(p-o),L=s*Math.floor(s*(p-s*.3*atr)*10)/10;
   const R=Math.ceil(Math.max(.0041*L,1.5*atr)*10)/10;
   diag.Impulso={t,s,checks:[
    ['Cuerpo '+Math.abs(p-o).toFixed(1)+' USDT · requiere más de '+(1.25*last).toFixed(1),Math.abs(p-o)>1.25*last],
    ['Stop ≤ 3% de la entrada',L>0&&R/L<=.03]
   ]};
 }
 const sides=[p>hi?1:p<lo?-1:0,l<lo&&p>lo&&p>o?1:h>hi&&p<hi&&p<o?-1:0,
 l<mean-band&&p>mean-band&&p>o?1:h>mean+band&&p<mean+band&&p<o?-1:0,
 Math.abs(p-o)>threshold*last?Math.sign(p-o):0,trend!==Math.sign(fast[i-1]-slow[i-1])?trend:0,
 a[i-1][2]-a[i-1][3]<.7*last?(p>a[i-1][2]?1:p<a[i-1][3]?-1:0):0];
 for(let n=0;n<sides.length;n++){
 const s=sides[n];if(!s)continue;
 const L=s*Math.floor(s*(p-s*.3*atr)*10)/10;
 for(const v of variants){
 if(v.id!==families[n]||v.tf!==tf||v.gated&&(s!==trend||s*(slow[i]-slow[i-12])<=0))continue;
 const R=Math.ceil(Math.max(.0041*L,v.width*atr)*10)/10;
 if(R/L>.03)continue;
 out.get(v.key).push({id:v.id,tf,t,s,L,R,...(threshold!==1.25?{strength:Math.abs(p-o)/last}:{}),target:Math.round((L+s*v.rr*R)*10)/10,until:t+tf*2*m,relative:tf===15?a[i].ratio:ratios[(i+1)*tf/15-1]});
 }
 }
 }
 if(tf===15)ratios=a.map(x=>x.ratio);
 }
 return out;
}
let ratios;
const all=[],logs=[],weeks=[],sets=[[],...variants.map(v=>[v.key])];
function score(k){
 const train=all.filter(x=>x.y<=2023&&x.name===k);
 return Math.min(...train.map(x=>x.ret)) + train.reduce((s,x)=>s+x.ret/3-x.dd/6-5*Math.max(0,2-x.freq),0);
}
function shortlist(){
 const best=families.map(id=>variants.filter(x=>x.id===id).map(x=>x.key).sort((a,b)=>score(b)-score(a))[0]);
 for(let i=0;i<best.length;i++)for(let j=i+1;j<best.length;j++)sets.push([best[i],best[j]]);
 sets.push(best);console.log('seleccion',best);
}
function run(y,pairsOnly=false){
 const b=bars(y),start=Date.UTC(y,0,1),end=b.at(-1)[0]+m;
 const pay=funding(read('acf-rates-'+y),y<2024?read('acf-mark-'+y):[]);
 assert(b.every((a,j)=>a[0]===b[0][0]+j*m));
 for(let t=start;t<end;t+=480*m)assert(pay.has(t));
 const base=signals(b,start,read((y<2024?'acf':'seis')+'-signals-'+y)).rows;
 const extra=generate(b,start);
 for(const set of sets){
 if(pairsOnly&&set.length<2)continue;
 const name=set.join('+')||'Base',rows=base.concat(...set.map(k=>extra.get(k))).sort((a,b)=>a.t-b.t);
 const r=simulate(b,pay,rows,250,.0001,budget),z=summary(r),counts=new Map();
 if(!set.length)assert(Math.abs(z.balance-read('cf32-riesgo').find(x=>x.mode==='dinamico'&&x.year===y).balance)<1e-6);
 for(const x of r.log){
 const w=monday(x.fill);counts.set(w,(counts.get(w)||0)+1);
 logs.push({name,y,id:x.id,fill:new Date(x.fill).toISOString(),close:new Date(x.closed).toISOString(),s:x.s,L:x.L,qty:x.qty,stop:x.initialStop,target:x.target,exit:x.exit,reason:x.reason,fees:x.fees,slip:x.slippage,funding:x.funding,pnl:x.pnl,balance:x.balance});
 }
 let hit=0,nw=0,zero=0;
 for(let t=monday(start-1)+week;t+week<=end;t+=week){
 const n=counts.get(t)||0;nw++;if(n>=4&&n<=8)hit++;if(!n)zero++;
 weeks.push({name,y,week:new Date(t).toISOString().slice(0,10),n});
 }
 all.push({name,y,end:new Date(end).toISOString(),n:z.n,freq:z.n*week/(end-start),hit,nw,zero,ret:(z.balance/250-1)*100,dd:z.dd*100,balance:z.balance,fees:z.fees,slip:z.slip,funding:z.funding,open:r.active?.status||'-'});
 }
 console.log(y,all.length,new Date(end));
}
module.exports={generate};if(require.main===module){for(let y=2021;y<=2023;y++)run(y);
shortlist();
for(let y=2021;y<=2026;y++)run(y,y<=2023);
csv('complementos-anual',all);csv('complementos-semanas',weeks);csv('complementos-trades',logs);
const table=sets.map(set=>{
 const name=set.join('+')||'Base',a=all.filter(x=>x.name===name),sum=k=>a.reduce((s,x)=>s+x[k],0);
 return {name,green:a.filter(x=>x.ret>0).length,train:score(name),min:Math.min(...a.map(x=>x.ret)),freq:sum('n')*week/a.reduce((s,x)=>s+Date.parse(x.end)-Date.UTC(x.y,0,1),0),freqOK:a.every(x=>x.freq>=4&&x.freq<=8),dd:Math.max(...a.map(x=>x.dd)),hit:sum('hit'),nw:sum('nw'),zero:sum('zero'),n:sum('n'),...Object.fromEntries(a.map(x=>[x.y,x.ret]))};
}).sort((a,b)=>b.green-a.green||b.min-a.min);
csv('complementos-resumen',table);console.log(table.slice(0,3),table.filter(x=>x.freqOK).length);

}
