// Demo local. Lee exclusivamente el historial y la caché pública de radar-acf.
const {simulate,summary,funding,read,bars,detect,day,minute:m,dir}=require('./acf-simulador.cjs');
const {group}=require('./btc-cinco.cjs'),{combined}=require('./impulso-riesgo.cjs');
const {annotate}=require('./impulso-calidad.cjs'),{original,mild}=require('./impulso-proteccion.cjs');
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),http=require('http');
const three=x=>x.id==='Impulso'?{...x,target:Math.round((x.L+x.s*3*x.R)*10)/10,holdMinutes:960}:x;
function adaptive(x){
 const r=three(x);
 if(x.id==='Impulso'&&x.flags.trend&&x.flags.volume&&x.flags.strong)r.target=Math.round((x.L+x.s*6*x.R)*10)/10;
 return r;
}
const minimum={risk:(x,dd,{balance,unit})=>{
 const normal=original.risk(x),art=new Date(x.t-180*m);
 if(art.getUTCDay()!==6&&art.getUTCHours()!==5)return normal;
 return Math.min(normal,Math.ceil(50000/x.L)*.001*unit/balance+1e-10);
}};
const {key,seventh}=require('./delay.cjs');
const eighth=Date.UTC(2026,11,28,15,11);
const flexibleStart=Date.UTC(2026,11,28,15,29);
const extendedStart=Date.UTC(2026,11,28,16,19);
function k45(x){
 return x.id==='K'?{...x,target:Math.round((x.L+x.s*4.5*x.R)*10)/10}:x;
}
function flexibleRows(b,start,cs){
 const f=require('./cf32-riesgo.cjs').signals(b,start,[],null,true).rows;
 const impulse=require('./cf32-complementos.cjs').generate(b,start,null,1.20).get('Impulso_60_0_1.5_4');
 const k=require('./k.cjs').generate(b,start,null,.30);
 const rows=annotate(b,cs.filter(x=>x.id==='C'&&x.t>=start).map(x=>({...x})).concat(f,impulse,k).sort((a,b)=>a.t-b.t));
 return [rows,rows.filter(x=>x.id!=='Impulso'||x.strength>1.21)];
}
const aaStart=Date.UTC(2026,11,28,17,24);
function confluence(rows,missed){
 const earlier=rows.filter(x=>!missed.has(key(x)));
 return rows.map(x=>{
  let age=Infinity;
  for(let i=earlier.length-1;i>=0;i--){
   const p=earlier[i];
   if(x.t-p.t>240*m)break;
   if(p.t<x.t&&x.id!==p.id&&x.s===p.s){age=(x.t-p.t)/m;break}
  }
  return {...x,age};
 });
}
function aa(profile){
 const p=protection(profile===1?1:2);
 return {risk(x,d,c){
  let r=p.risk(x,d,c);
  const art=new Date(x.t-180*m);
  if(art.getUTCDay()===6||art.getUTCHours()===5)return r;
  if(x.age<=(profile===1?180:240))r*=1.25;
  r*=c.weekReturn>=.01?1.15:c.weekReturn<=-.02?.75:1;
  r*=x.relative>1.3?.8:x.relative<.8?1.1:1;
  return Math.min(.01,r)*(profile===2&&d<.12?1.25:1);
 }};
}
const yzStart=Date.UTC(2026,11,28,17,14);
function yzRows(b,rows){
 const bars=group(b,15),hist=require('./btc-futures-signals.cjs').macdHistogram(bars);
 const volumes=bars.map((_,i)=>b.slice(i*15,i*15+15).reduce((s,x)=>s+x[5],0));
 function secondExtension(t,s,c,L,R){
  if(t%(15*m)||s*(c-L)<2*R)return false;
  const i=(t-b[0][0])/(15*m)-1;
  return i>=20&&20*volumes[i]>1.2*volumes.slice(i-20,i).reduce((a,b)=>a+b,0)
   &&s*hist[i]>0&&s*(hist[i]-hist[i-1])>0;
 }
 return rows.map(x=>({...x,secondExtension}));
}
function protection(level){
 return {risk(x,d,c){
  const r=minimum.risk(x,d,c),art=new Date(x.t-180*m);
  if(art.getUTCDay()===6||art.getUTCHours()===5)return r;
  const factor=level===1?(d>=.10?.75:d>=.06?.9:1):(d>=.10?.6:d>=.05?.85:1);
  return Math.min(.01,r*((x.quality?1.3:1)*factor));
 }};
}
const uStart=Date.UTC(2026,11,28,17,0);
function uRows(b,rows){
 const hist=require('./btc-futures-signals.cjs').macdHistogram(group(b,15));
 return rows.map(x=>{
  const i=Math.floor((x.t-b[0][0])/(15*m))-1;
  return {...x,quality:i>=3&&x.flags.trend&&x.flags.volume&&x.s*hist[i]>0};
 });
}
const u20={risk(x,d,c){
 const r=minimum.risk(x,d,c),art=new Date(x.t-180*m);
 return !x.quality||art.getUTCDay()===6||art.getUTCHours()===5?r:Math.min(.01,r*1.2);
}};
const freeStart=Date.UTC(2026,11,28,16,52);
function freeRows(b,start,baseline,limit){
 const f=require('./cf32-riesgo.cjs').signals(b,start,[],null,true,true,limit).rows;
 const order=['C','F3.2','Impulso','K'];
 return baseline.filter(x=>x.id!=='F3.2').concat(annotate(b,f)).sort((a,b)=>a.t-b.t||order.indexOf(a.id)-order.indexOf(b.id));
}
const dynamicStart=Date.UTC(2026,11,28,16,36);
function runner(x,minutes){
 let y=x.id==='Impulso'?{...adaptive(x),until:x.t+90*m}:k45(x);
 if(minutes===60){
  if(x.id==='K')y={...y,target:Math.round((x.L+x.s*7*x.R)*10)/10};
  if(x.id==='C')y={...y,target:Math.round((x.target+x.s*x.R)*10)/10};
 }
 return x.s*(y.target-x.L)>x.R?{...y,extend:{minutes,trigger:1,extra:1}}:y;
}
function build(b,pay,signals,start,third=start,fourth=start,fifth=fourth,sixth=Date.UTC(2026,11,28,0,56),latency={missed:new Set()},extra=[],manual=latency,flex=[]){
 const accounts=[original,mild,original,original,original,minimum,minimum,minimum,minimum,minimum,minimum,minimum,minimum,minimum,minimum,minimum,u20,protection(1),protection(2),aa(0),aa(1),aa(2)].map((p,i)=>{
  const since=[start,start,third,fourth,fifth,sixth,seventh,eighth,flexibleStart,flexibleStart,extendedStart,extendedStart,dynamicStart,dynamicStart,freeStart,freeStart,uStart,yzStart,yzStart,aaStart,aaStart,aaStart][i];
  const timing=i>=8?(flex[i-8]?.timing||{missed:new Set()}):i===7?manual:latency,rejected=[];
  const blocked=i>=6?timing.blocked:null;
  const sample=blocked?b.slice(0,(blocked-b[0][0])/m):b;
  const source=i>=8?(flex[i-8]?.rows||[]):i===7?signals.concat(extra).sort((a,b)=>a.t-b.t):signals;
  const rows=i>=2?source.filter(x=>x.t>=since).map(i>=12?x=>runner(x,i===12?75:60):i===2?three:i===3?adaptive:x=>x.id==="Impulso"?{...adaptive(x),until:x.t+90*m}:i>=10?k45(x):x):signals;
  const plans=[],r=simulate(sample,pay,rows.filter(x=>!blocked||x.t<blocked),250,.0001,p.risk,'base',plans,i>=6?timing.missed:null,rejected),events=[];
  for(const x of plans){
   const add=(at,type)=>events.push({at,type,t:x.t,id:x.id,s:x.s,L:x.L,initialStop:x.initialStop,stop:x.stop,target:x.extended&&at<x.extended?x.initialTarget:x.secondExtended&&(at<x.secondExtended||type==="TP ampliado")?x.firstTarget:x.target,qty:x.qty,risk:x.budget,until:x.until,deadline:x.deadline,reason:x.reason,pnl:type==='Cierre'?x.pnl:undefined});
   add(x.t,'Señal');
   if(x.status==='Descartada'){add(x.t+m,'Cruce antes de 30 s');continue}
   if(i>=6&&x.status==='Pendiente'&&x.t===b.at(-1)[0]+m)x.status='Verificando 30 s';
   if(x.fill)add(x.fill+m,'Entrada');if(x.extended)add(x.extended,'TP ampliado');if(x.secondExtended)add(x.secondExtended,'Segundo TP ampliado');if(x.closed)add(x.closed+m,'Cierre');if(x.status==='Vencida')add(x.until,'Vencida');
  }
  return {name:['Calidad','Protección suave','Calidad 3R · 16 h','Adaptativa 3R–6R','Adaptativa · 90 min','90 min · Mínimo sáb / 05 h','Manual · 30 s','Manual + K','Flexible · 1,20 ATR','Flexible · 1,21 ATR','Flexible · 1,20 ATR · K 4,5R','Flexible · 1,21 ATR · K 4,5R','Flexible · 1,20 ATR · Extensión 75 min','Flexible · 1,20 ATR · Extensión 60 min + K7','Pendiente libre · 20%','Pendiente libre · 25%','Pendiente libre · 20% + U20','Y1 + Z2','Y2 + Z2','AA · Moderado','AA · Equilibrado','AA · Agresivo'][i],rejected:rejected.slice(-50),candidates:rows.length,start:since,blocked,...summary(r),active:blocked?null:r.active,events,log:r.log};
 });
 const charts={};
 for(const tf of [1,5,15,60])charts[tf]=group(b.slice(-((b.length%tf)+120*tf)),tf);
 return {start,end:b.at(-1)[0]+m,charts,accounts,signals:signals.length};
}
module.exports={build,three,adaptive,minimum,eighth,flexibleRows,flexibleStart,extendedStart,k45,dynamicStart,runner,freeStart,freeRows,uStart,uRows,u20,yzStart,yzRows,protection,aaStart,confluence,aa};

