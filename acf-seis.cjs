const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {simulate,funding,summary,read,minute:m,day,week,monday,dir,bars,detect}=require('./acf-simulador.cjs');
const {group}=require('./btc-cinco.cjs'),{ema}=require('./btc-futures-signals.cjs');
const years=[2021,2022,2023,2024,2025,2026],risks=[.005,.01],systems=['A','C','F','CF','ACF'];
function decorate(b,rows){
 const base=b[0][0],h=group(b,60),q=group(b,15),e=ema(h.map(x=>x[4]),20),slow=ema(h.map(x=>x[4]),50);
 let pos=0,neg=0,adx=0,sum=0,atr=0;
 const hourly=h.map((x,i)=>{
  const a=h[i-1]||x,u=x[2]-a[2],v=a[3]-x[3];
  pos+=((u>v&&u>0?u:0)-pos)/14;neg+=((v>u&&v>0?v:0)-neg)/14;
  adx+=(100*Math.abs(pos-neg)/(pos+neg||1)-adx)/14;
  if(i<24)return {};
  let travel=0;for(let j=i-23;j<=i;j++)travel+=Math.abs(h[j][4]-h[j-1][4]);
  return {adx,er:Math.abs(x[4]-h[i-24][4])/(travel||1),trend:Math.sign(e[i]-slow[i]),slope:Math.sign(e[i]-e[i-4])};
 });
 const rel=[],vol=q.map((x,i)=>{
  const prev=q[i-1]?.[4]??x[1];
  atr+=(Math.max(prev,x[2])-Math.min(prev,x[3])-atr)/14;
  rel.push(atr/x[4]);const v=rel[i]*2880/sum;sum+=rel[i]-(rel[i-2880]||0);return v;
 });
 return rows.map(x=>{
  const i=(x.t-base)/m,ctx=hourly[Math.floor(i/60)-1],v=vol[Math.floor(i/15)-1];
  assert(Number.isFinite(v)&&Number.isFinite(ctx.er));
  return {...x,...ctx,vol:v,width:x.R/x.L};
 });
}
const filters={
 base:x=>true,normal:x=>x.vol>=.7&&x.vol<=1.5,calma:x=>x.vol<1,activa:x=>x.vol>=1,
 sinPicos:x=>x.vol<=1.3,adx20:x=>x.adx>=20,adx25:x=>x.adx>=25,lateral:x=>x.adx<25,
 erBajo:x=>x.er<.25,erAlto:x=>x.er>=.25,pendiente:x=>x.slope===x.s,
 amplio:x=>x.width>=.003,moderado:x=>x.width<.003,liquida:x=>{const h=new Date(x.t).getUTCHours();return h>=7&&h<21},
 adaptado:x=>x.id==='A'?x.adx<25:x.vol<=1.5,
 mixto:x=>x.id==='A'?x.er<.25:x.slope===x.s,
};
function run(b,pay,signals,c){
 const rows=signals.filter(x=>c.system.includes(x.id)&&filters[c.filter](x));
 return simulate(b,pay,rows,250,.0001,c.risk,c.adjust);
}
function diag(b,x){
 let best=0,adverse=0;
 for(let i=0;i<(x.closed-x.fill)/m;i++){
  const v=b[(x.fill-b[0][0])/m+i],move=x.s*(v[4]-x.L)/x.R;
  best=Math.max(best,move);adverse=Math.min(adverse,move);
 }
 const gross=x.pnl+x.fees+x.funding+x.slippage;
 const reason=x.pnl>=0?'positiva':gross>=0?'costos':x.reason==='time'?'tiempo':best>=1?'devolvio1R':best>=.5?'devolvio0.5R':'sin0.5R';
 return {id:x.id,signal:new Date(x.t).toISOString(),fill:new Date(x.fill).toISOString(),end:new Date(x.closed).toISOString(),side:x.s,entry:x.L,stop:x.initialStop,target:x.target,exit:x.exit,qty:x.qty,fees:x.fees,slip:x.slippage,funding:x.funding,gross,net:x.pnl,balance:x.balance,bestCloseR:best,worstCloseR:adverse,vol:x.vol,adx:x.adx,er:x.er,reason};
}
function csv(name,rows){fs.writeFileSync(path.join(dir,name+'.csv'),[Object.keys(rows[0]).join(','),...rows.map(x=>Object.values(x).join(','))].join('\n'))}
function main(){
 const variants=[],ledger=[],byWeek=[],info={};
 for(const system of systems)for(const risk of risks)for(const filter of Object.keys(filters))for(const adjust of system==='A'?['base']:['base','be'])variants.push({system,risk,filter,adjust,r:[]});
 let chosen;
 for(const y of years){
  const b=bars(y),start=Date.UTC(y,0,1);
  let rows=read((y<2024?'acf':'seis')+'-signals-'+y),rates=read('acf-rates-'+y);
  if(y===2026){
   const live=read('acf-en-vivo'),seed=b.at(-1)[0]+m;
   assert.equal(seed,live.seed);b.push(...live.bars);rates=live.rates;
   const cut=Math.floor((seed-4*3600000)/day)*day;
   const chunk=b.slice((cut-36*day-b[0][0])/m);
   rows.push(...detect(chunk,36*1440).rows.filter(x=>x.t>seed));
  }
  const end=b.at(-1)[0]+m,signals=decorate(b,rows),pay=funding(rates,y<2024?read('acf-mark-'+y):[]);
  assert(b.every((v,j)=>v[0]===b[0][0]+j*m));
  const weeks=[];for(let t=start;t+week<=end;t+=day)if(t===monday(t))weeks.push(t);
  info[y]={end:new Date(end).toISOString(),weeks:weeks.length};
  for(const c of variants){
   const r=run(b,pay,signals,c),counts=new Map(weeks.map(t=>[t,0])),plain=c.filter==='base'&&c.adjust==='base';
   for(const x of r.log){
    const w=monday(x.fill);if(counts.has(w))counts.set(w,counts.get(w)+1);
    if(plain)ledger.push({year:y,system:c.system,risk:c.risk,...diag(b,x)});
   }
   const n=[...counts.values()];assert(n.every(k=>k<=8));
   const a=summary(r);
   if(plain)for(const [t,k] of counts)byWeek.push({system:c.system,risk:c.risk,mondayUTC:new Date(t).toISOString().slice(0,10),entries:k,net:r.log.filter(x=>monday(x.fill)===t).reduce((s,x)=>s+x.pnl,0)});
   delete a.by;
   c.r.push({y,...a,avg:n.reduce((s,k)=>s+k,0)/weeks.length,band:n.filter(k=>k>=4&&k<=8).length,weeks:weeks.length});
  }
  // Freeze before evaluating the remaining dates. Exclude sparse fits and rank by worst annual drawdown-adjusted return.
  if(y===2023){
   const score=c=>Math.min(...c.r.map(x=>Math.log(x.balance/250)-x.dd));
   chosen=systems.flatMap(system=>risks.map(risk=>variants.filter(c=>c.system===system&&c.risk===risk&&c.r.every(x=>x.n>=5)&&c.r.reduce((s,x)=>s+x.n,0)>=45).sort((a,b)=>score(b)-score(a))[0])).filter(Boolean);
  }
 }
 const base=variants.filter(c=>c.filter==='base'&&c.adjust==='base'),green=v=>v.r.every(x=>x.balance>250),freq=v=>v.r.every(x=>x.avg>=4&&x.avg<=8);
 const result={info,total:variants.length,positive:variants.filter(green).length,frequency:variants.filter(freq).length,both:variants.filter(v=>green(v)&&freq(v)).length,base,chosen,variants};
 fs.writeFileSync(path.join(dir,'seis-resumen.json'),JSON.stringify(result,null,1));
 csv('seis-variantes',variants.flatMap(({r,...c})=>r.map(a=>({...c,...a}))));
 csv('seis-operaciones',ledger);csv('seis-semanas',byWeek);
 console.log(result.total,result.positive,result.frequency,result.both);
 for(const c of [...base,...chosen])console.log(c.system,c.risk,c.filter,c.adjust,c.r.map(x=>[+x.balance.toFixed(2),x.n,+x.avg.toFixed(2)]).flat().join(' '));
}
if(require.main===module)main();
module.exports={decorate,filters,run,diag,csv,risks,systems};
