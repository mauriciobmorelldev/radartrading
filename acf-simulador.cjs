const {dir,bars,detect}=require('./acf-motor.cjs');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {replay,monday}=require('./btc-a-mejoras.cjs'),{fillEntry}=require('./btc-retest-backtest.cjs');
const cfg=require('./btc-acf-v1.json'),{A,C,F,capital,maxMargin,maxWeekly,leverage}=cfg;
const {maker,taker,slip}=A,m=60000,day=1440*m,week=day*7;
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json')));
function funding(rates,marks=[]){
 const prices=new Map(marks),pay=new Map();
 for(const x of rates){
  const t=Math.floor(x.fundingTime/m)*m,p=+x.markPrice||prices.get(t);
  assert(p>0&&isFinite(+x.fundingRate));pay.set(t,p*x.fundingRate);
 }
 return pay;
}
function simulate(b,pay,rows,initial=250,slippage=slip,risk=.02,adjust='base',plans=null,missed=null,rejected=[]){
 const now=b.at(-1)[0]+m,log=[],counts=new Map(),latest={};
 let weekStart=null,weekCapital=initial;
 let balance=initial,next=0,peak=initial,dd=0,active=null,skipped=0;
 for(const sig of rows){
  const {t,s,L,R,id}=sig;let target=sig.target;if(t>now)break;
  const index=(t-b[0][0])/m,stop=L-s*R;
  assert(index>=0&&Number.isInteger(index));
  const stopFill=stop*(1-s*slip),unit=s*(L-stopFill)+maker*L+taker*stopFill;
  if(t>=next&&weekStart!==monday(t)){weekStart=monday(t);weekCapital=balance}
  const budget=typeof risk==='function'?risk(sig,1-balance/peak,{balance,unit,weekReturn:balance/weekCapital-1}):risk;
  if(budget===0){rejected.push({t,id,s,reason:'Protección de capital'});continue}
  assert(Number.isFinite(budget)&&budget>0&&budget<=1);
  const q=Math.floor(Math.min(balance*maxMargin*leverage/L,balance*budget/unit)*1000)/1000;
  const plan={...sig,budget,stop,initialStop:stop,qty:q,margin:L*q/leverage,loss:q*unit,gain:q*(s*(target-L)-(target+L)*maker),
   be:(L*(1+s*maker))/((1-s*taker)*(1-s*slip)),trace:[]};
  latest[id]=plan;
  if(t<next||(counts.get(monday(t))||0)>=maxWeekly){rejected.push({t,id,s,reason:t<next?'Otra orden o posición activa':'Límite de 8 entradas semanales'});plan.status='Omitida';continue}
  if(q*L<50){rejected.push({t,id,s,reason:'El riesgo o margen disponible no cubre el mínimo de 50 USDT'});plan.status='Saldo insuficiente';skipped++;continue}
  if(plans)plans.push(plan);
  if(missed?.has(require('./delay.cjs').key(sig))){rejected.push({t:t+m,id,s,reason:'El precio cruzó la entrada antes de 30 s'});plan.status='Descartada';continue}
  const span=Math.min(b.length-index,(sig.until-t)/m);
  const f=span?fillEntry(b,{index,side:s,level:L,tick:.1},true,span,true):null;
  let until=sig.until;
  if(id!=='A')for(let j=index;j<(f?.index??index+span);j++)if(s*(b[j][s===1?2:3]-target)>=0){until=b[j][0]+m;break}
  if(!f||b[f.index][0]>=until){
   if(now>=until)rejected.push({t:until,id,s,reason:until<sig.until?'Objetivo alcanzado antes de entrar':'Venció sin ejecución'});next=until;plan.until=until;plan.status=now<until?'Pendiente':'Vencida';if(now<until)active=plan;continue;
  }
  const fill=b[f.index][0],w=monday(fill);
  counts.set(w,1+(counts.get(w)||0));
  const hold=sig.wickHold??(/^(BG|CF)-/.test(id)?240:id==='A'?60:id==='C'?240:id==='F3.2'?720:id==='Impulso'?(sig.holdMinutes??480):480);
  const candles=b.slice(f.index,f.index+hold+(sig.followTarget?60:0));
  plan.fill=fill;plan.deadline=fill+hold*m;
  for(const [j,[t]] of candles.entries())if(j&&t%(480*m)===0)assert(pay.has(t),'Funding faltante '+new Date(t).toISOString());
  let r;
  if(id==='A'){
   const path=candles.map(([t,o,h,l,c],j)=>[o,h,l,c,j?s*(pay.get(t)||0):0]);
   r=replay({side:s,level:L,filled:fill,intrabar:f.intrabar,path},R,A,slippage,plan.trace);
   plan.stop=r.stop;
  }else{
   let carry=0,liveStop=stop,rem=1,extendedAt=null;
   const chunk=Math.floor(q*500)/1000,partial=sig.partialR&&chunk*L>=50&&(q-chunk)*L>=50?Math.round((L+s*sig.partialR*R)*10)/10:null;
   for(const [j,[t,o,h,l,c]] of candles.entries()){
    const inside=j===0&&f.intrabar;
    if(j)carry+=rem*s*(pay.get(t)||0);
    let raw,reason;
    if(!inside&&s*(o-liveStop)<=1e-7){raw=o;reason='stop'}
    else if(!inside&&s*(o-target)>.05){raw=target;reason='target'}
    else if(s*((s>0?l:h)-liveStop)<=1e-7){raw=liveStop;reason='stop'}
    else if(!inside&&s*((s>0?h:l)-target)>.05){raw=target;reason='target'}
    else if(extendedAt===null&&j+1===hold){raw=c;reason='time'}
    if(reason==='target'&&sig.followTarget&&extendedAt===null&&j>=5){
     const previous=candles[j-1][4]
     const prior=candles[j-5][4]
     if(s*(previous-L)>=.8*s*(target-L)&&s*(previous-prior)>0){
      liveStop=target-s*.75*R
      extendedAt=j
      target=Math.round((target+s*R)*10)/10
      plan.target=target;plan.stop=liveStop;plan.followedTarget=t+m;plan.deadline=t+61*m
      plan.trace.push([t+m,liveStop])
      if(s*((s>0?h:l)-target)>.05)raw=target
      else reason=undefined
     }
    }
    if(!reason&&extendedAt!==null){
     if(j===extendedAt+60){raw=c;reason='time'}
     else if(s*(c-liveStop)>R){
      liveStop=c-s*R;plan.stop=liveStop;plan.trace.push([t+m,liveStop])
     }
    }
    if(partial&&rem===1&&!inside&&reason!=='stop'&&s*((s>0?h:l)-partial)>.05){
     plan.partial={t,qty:chunk,price:partial};rem=1-chunk/q;
    }
    if(reason){
     const limit=reason==='target',exit=raw*(1-(limit?0:s*slippage)),fees=L*maker+rem*exit*(limit?maker:taker)+(1-rem)*partial*maker;
     r={closed:t,exit,reason,fees,carry,slippage:rem*Math.abs(raw-exit),net:s*(rem*exit+(1-rem)*partial-L)-fees-carry};break;
    }
    if(extendedAt===null&&sig.extend&&j>0&&j<sig.extend.minutes&&s*(c-L)>=sig.extend.trigger*R&&!plan.extended){
     plan.initialTarget=target;
     target=Math.round((target+s*sig.extend.extra*R)*10)/10;
     plan.extended=t+m;plan.target=target;
     plan.gain=q*(s*(target-L)-(target+L)*maker);
    }
    if(extendedAt===null&&sig.secondExtension&&plan.extended&&!plan.secondExtended&&j>0&&sig.secondExtension(t+m,s,c,L,R)){
     plan.firstTarget=target;
     target=Math.round((target+s*R)*10)/10;
     plan.secondExtended=t+m;plan.target=target;
     plan.gain=q*(s*(target-L)-(target+L)*maker);
    }
    if(sig.swing&&j>=24&&(t+m)%(5*m)===0&&s*(c-L)>=sig.swing*R){
     let center=Infinity,outer=Infinity;
     for(let k=0;k<25;k++){
      const v=s*candles[j-k][s>0?3:2];
      if(k>=10&&k<15)center=Math.min(center,v);else outer=Math.min(outer,v);
     }
     const v=center-.1;
     if(center<outer&&v>s*liveStop&&v<s*c){plan.stop=liveStop=s*v;plan.trace.push([t+m,liveStop])}
    }
    if(adjust==='be'&&s*(c-L)>=R){
     const eq=(L*(1+s*maker)+s*carry)/((1-s*taker)*(1-s*slippage));
     const v=Math.ceil(s*eq*10)/10;
     if(v>s*liveStop&&v<s*c){plan.stop=liveStop=s*v;plan.trace.push([t+m,liveStop])}
    }
   }
  }
  if(!r||r.open){plan.status='Abierta';active=plan;next=Infinity;continue}
  if(monday(r.closed)!==weekStart){weekStart=monday(r.closed);weekCapital=balance}
  plan.status='Cerrada';balance+=q*r.net;peak=Math.max(peak,balance);dd=Math.max(dd,1-balance/peak);
  Object.assign(plan,{closed:r.closed,reason:r.reason,exit:r.exit,fees:q*r.fees,slippage:q*r.slippage,funding:q*r.carry,pnl:q*r.net,balance});
  log.push(plan);next=r.closed+m;
 }
 return {now,initial,balance,dd,skipped,active,latest,log};
}
function summary(x){
 const log=x.log,sum=k=>log.reduce((a,b)=>a+b[k],0);
 return {initial:x.initial,n:log.length,balance:x.balance,dd:x.dd,skips:x.skipped,fees:sum('fees'),funding:sum('funding'),slip:sum('slippage'),win:log.filter(y=>y.pnl>0).length,by:Object.fromEntries(['A','C','F'].map(id=>[id,log.filter(y=>y.id===id).reduce((a,b)=>a+b.pnl,0)]))};
}
const iso=t=>new Date(t).toISOString();
function weekly(x,from,to){
 const weeks=[];
 for(let t=from;t<to;t+=week){
  const log=x.log.filter(y=>y.closed>=t&&y.closed<t+week),n=log.length,pnl=log.reduce((s,y)=>s+y.pnl,0);
  weeks.push({start:iso(t).slice(0,10),end:iso(t+week-day).slice(0,10),n,win:log.filter(y=>y.pnl>0).length,patterns:log.map(y=>y.id).join('+'),pnl,balance:x.log.filter(y=>y.closed<t+week).at(-1)?.balance??x.initial});
 }
 return weeks;
}
function csv(name,rows){fs.writeFileSync(path.join(dir,name+'.csv'),[Object.keys(rows[0]).join(','),...rows.map(x=>Object.values(x).join(','))].join('\n'))}
function historical(){
 const results={},all=[];
 for(const y of [2026,2021,2022,2023]){
  const b=bars(y),pay=funding(read('acf-rates-'+y),y===2026?[]:read('acf-mark-'+y)),rows=read('acf-signals-'+y);
  const x=simulate(b,pay,rows);
  results[y]={...summary(x),stress:simulate(b,pay,rows,250,.0002).balance};
  for(const a of x.log)all.push({year:y,id:a.id,signal:iso(a.t),fill:iso(a.fill),lastMinute:iso(a.closed),side:a.s,price:a.L,qty:a.qty,stop:a.initialStop,target:a.target,exit:a.exit,reason:a.reason,fees:a.fees,slip:a.slippage,funding:a.funding,pnl:a.pnl,balance:a.balance});
  if(y===2026){
   const end=monday(x.now),start=end-8*week;
   const slice=simulate(b.slice(0,(end-b[0][0])/m),pay,rows.filter(a=>a.t>=start&&a.t<end));
   const w=weekly(slice,start,end);
   results.weeks=w;results.through=x.now;results.current=weekly(simulate(b,pay,rows.filter(a=>a.t>=start)),end,x.now);
   results.recent=summary(slice);results.open=slice.active;
   csv('acf-ocho-semanas',w);
   const old=fs.readFileSync(path.join(dir,'acfg-sinG.csv'),'utf8').trim().split('\n').filter(a=>a.startsWith('2026')).map(a=>a.split(','));
   console.log('control',old.length,x.log.slice(0,old.length).filter((a,i)=>a.fill===Date.parse(old[i][4])&&Math.abs(a.balance-old[i][17])<1e-6).length);
   old.forEach((v,i)=>{assert.equal(x.log[i].fill,Date.parse(v[4]));assert(Math.abs(x.log[i].balance-v[17])<1e-6)});
   console.log(w);
  }
  console.log(y,results[y]);
 }
 csv('acf-historico',all);
 fs.writeFileSync(path.join(dir,'acf-prueba.json'),JSON.stringify(results,null,2));
}
if(require.main===module)historical();
module.exports={simulate,weekly,funding,summary,read,minute:m,day,week,monday,dir,bars,detect};
