const {simulate,summary,monday,minute:m}=require('./acf-simulador.cjs')
const seed=require('./bi-history.json')
const start=Date.UTC(2026,11,29,1,5)
function second(b,x,p){
 if(!p.fill)return
 const {s,L,R}=x,off=s>0?3:2
 const first=(p.fill-b[0][0])/m
 let armed=false
 for(let i=first;i<Math.min(first+60,b.length);i++){
  const [u,,,,c]=b[i],t=u+m
  if(p.closed&&t>=p.closed)break
  if(s*(c-L)>.5*R)armed=true
  if(!armed||s*(c-L)<=0||i<15)continue
  const level=Math.min(...b.slice(i-15,i).map(v=>s*v[off]))
  if(s*b[i][off]>=level||s*c<=level)continue
  const entry=Math.round((c+b[i][off])*5)/10,stop=L-s*R
  if(s*(entry-stop)/entry<.002||s*(entry-L)<=0||s*(c-entry)<=0||s*(x.target-entry)<=0)return
  return {...x,id:'BG-'+x.id,parent:p,L:entry,R:s*(entry-stop),t,until:t+6*m,extend:null,secondExtension:null}
 }
}

const contextStart=Date.UTC(2026,11,29,1,9)
const contextSeed=require('./bq-history.json')
function weight(records,slot,regime,strict){
 const avg=(list,min)=>list.length>=min?list.reduce((v,y)=>v+y.r,0)/list.length:0
 if(avg(records.filter(y=>y.slot===slot).slice(-60),15)<=.15)return 1
 if(!strict)return 1.5
 if(avg(records.filter(y=>y.regime===regime).slice(-60),15)<=0)return 1
 const edge=avg(records.slice(-60),25)
 return edge>.35?1.75:edge>.20?1.5:1.25
}
const winnerStart=Date.UTC(2026,11,29,1,26)
function marketContext(b,index,relative){
 if(index<1440)return {hot:false,wide:false}
 let high=-Infinity,low=Infinity,volume=0,recentVolume=0,weeklyRange=0
 for(let i=Math.max(0,index-10080);i<index;i++){
  const [,,h,l,,v]=b[i]
  weeklyRange+=h-l
  if(i>=index-1440){high=Math.max(high,h);low=Math.min(low,l);volume+=v}
  if(i>=index-360)recentVolume+=v
 }
 const expanded=high/low>1.02
 return {
  hot:expanded&&recentVolume*4>volume,
  wide:index>=10080&&expanded&&relative>=1&&(high-low)/Math.sqrt(1440)>weeklyRange/10080
 }
}
const newStart=Date.UTC(2026,11,29,1,20)
function follow(b,x,p,mult){
 const {s,R}=x,price=p.reason==='target'?p.target:b[(p.closed-b[0][0])/m][4]
 const j=(p.closed-b[0][0])/m
 for(let i=j+6;i<=Math.min(b.length,j+60);i++){
  const [u,o,h,l,c]=b[i-1]
  if(s*(c-price)<-.5*R)return
  if(s*(c-o)<=0||s*(c-b[i-2][4])<=0||s*(c-price)<=0||s*((s>0?l:h)-price)>0)continue
  const L=Math.round((c+price)*5)/10,t=u+m,stop=L-s*R
  if(R/L<.002||s*(c-L)<=0)continue
  if(b[i]&&s*(b[i][s>0?3:2]-L)<-.05)continue
  return {...x,id:'CF-'+x.id,t,L,target:L+s*3*R,until:t+10*m,cfMult:mult,
   unit:R+.0002*L+.0006*stop-.00000005*s*stop,extend:null,secondExtension:null}
 }
}
function account(b,pay,rows,since=start,profile=0,collect){
 const now=b.at(-1)[0]+m,signals=[],past=[],history={},events=[],log=[],active=[],rejected=[],counts=new Map()
 const day=t=>Math.floor((t-180*m)/(1440*m))
 for(const x of rows.slice().sort((a,b)=>a.t-b.t)){
  if(x.t<(profile?Date.UTC(2026,11,27,23,1)-240*m:since-240*m)||x.t>now)continue
  const {s,L,R,t,id,flags}=x,stop=L-s*R,unit=R+.0002*L+.0006*stop-.00000005*s*stop
  const score=[flags.trend,flags.volume,flags.sweep,x.quality,s*(x.target-L)/R>=4,unit/R<=1.16].filter(Boolean).length
  if(t>=since||(profile&&t>=Date.UTC(2026,11,27,23,1)))signals.push({...x,unit,score,age:(t-(past.findLast(y=>y.t<t&&y.s===s&&y.id!==id)?.t??-Infinity))/m})
  const bar=b[(t-b[0][0])/m]
  if(bar&&s*(bar[s>0?3:2]-L)>=-.05)past.push(x)
 }
 let balance=250,peak=250,dd=0,week,wb=250,skipped=0
 const winner=profile===5,guarded=profile>=3,slip=guarded?.0002:.0001
 let today,opening=250,best=0,paused=false
 function reset(t){
  if(today!==day(t)){today=day(t);opening=balance;best=0;paused=false}
 }
 function floor(){
  const protectedFloor=best>=.02?.015:best>=.01?.005:best>=.005?0:-Infinity
  if(profile===3)return -.01
  return winner?Math.max(-.01,protectedFloor):protectedFloor
 }
 function settle(t){
  const done=active.filter(p=>p.closed<t).sort((a,b)=>a.closed-b.closed||b.t-a.t)
  for(const p of done){
   if(!active.includes(p))continue
   reset(p.closed)
   if(week!==monday(p.closed)){week=monday(p.closed);wb=balance}
   balance+=p.pnl;p.balance=balance;peak=Math.max(peak,balance);dd=Math.max(dd,1-balance/peak);log.push(p)
   if(!guarded||done.some(y=>y!==p&&y.closed===p.closed&&!log.includes(y)&&active.includes(y)))continue
   const gain=balance/opening-1
   best=Math.max(best,gain)
   if(gain<=floor()||profile===4&&best>=.01-1e-10){
    paused=true
    for(const y of active.slice()){
     if(y.fill&&y.fill<=p.closed||y.until<=p.closed+m&&!y.fill)continue
     active.splice(active.indexOf(y),1)
     if(y.fill)counts.set(day(y.fill),counts.get(day(y.fill))-1)
     for(let k=events.length-1;k>=0;k--)if(events[k].t===y.t&&events[k].at>p.closed+m)events.splice(k,1)
     events.push({at:p.closed+m,t:y.t,id:y.id,s:y.s,type:'Cancelada',L:y.L,stop:y.initialStop,target:y.target,qty:y.qty})
    }
   }
  }
  for(let i=active.length-1;i>=0;i--){
   const p=active[i]
   if(p.closed<t||(!p.fill&&p.until<=t))active.splice(i,1)
  }
 }
 const queue=signals.filter(x=>x.score>=3)
 while(queue.length){
  queue.sort((a,b)=>a.t-b.t||b.score-a.score)
  const x=queue.shift(),{t,s,L,id,parent,unit}=x
  settle(t);reset(t)
  if(week!==monday(t)){week=monday(t);wb=balance}
  const plans=[]
  const j=(t-b[0][0])/m
  const context=winner?marketContext(b,j,x.relative):{}
  const planSignal=winner&&context.wide&&!parent?{...x,followTarget:true}:x
  simulate(b,pay,[planSignal],250,slip,collect?.1:.01,'base',plans)
  const p=plans[0]
  if(!p)continue
  if(!collect&&p.fill===t){rejected.push({t:t+m,id,s,reason:'Cruce durante los primeros 60 s'});continue}
  const key=id+s,records=history[key]??=[]
  const sample=[...(seed[key]||[]),...records.filter(y=>y.closed<t).map(y=>y.r)].slice(-60)
  const good=parent?parent.good:sample.length>=25&&sample.reduce((a,v)=>a+v,0)>.15*sample.length
  const slot=Math.floor(new Date(t).getUTCHours()/8)
  let top=-Infinity,bot=Infinity
  for(let k=Math.max(0,j-240);k<j;k++){top=Math.max(top,b[k][2]);bot=Math.min(bot,b[k][3])}
  const regime=x.relative>1.3?'volatile':j&&Math.abs(b[j-1][4]-b[Math.max(0,j-240)][1])>.55*(top-bot)?'trend':'range'
  const mult=x.cfMult??(profile?(parent?parent.mult:weight([...(contextSeed[key]||[]),...records].filter(y=>y.closed<t),slot,regime,profile===2)):(good?1.5:1))
  if(p.closed&&!parent&&!x.cfMult){
   const ref=[]
   if(guarded)simulate(b,pay,[x],250,.0001,collect?.1:.01,'base',ref)
   const h=ref[0]||p
   if(h.closed&&p.fill!==t)records.push({closed:h.closed,r:h.pnl/h.qty/unit,slot,regime})
  }
  if(t<since)continue
  if(collect){
   const edgeHistory=(contextSeed[key]||[]).concat(records).filter(y=>y.closed<t).slice(-60)
   const edge=edgeHistory.length>=25?edgeHistory.reduce((sum,y)=>sum+y.r,0)/edgeHistory.length:0
   const candidate=collect(x,p,{session:mult>1,edge,hot:context.hot,sweep:x.flags.sweep})
   if(p.fill===t)continue
   const child=second(b,x,p)
   if(child){
    delete child.followTarget
    const childPlans=[]
    simulate(b,pay,[child],250,slip,.1,'base',childPlans)
    if(childPlans[0])collect(child,childPlans[0],{parent:candidate,session:mult>1,edge,sweep:x.flags.sweep})
   }
   continue
  }
  if(paused){rejected.push({t,id,s,reason:'Pausa diaria ART'});continue}
  if(active.length>=2||active.some(y=>y.s!==s||y.id===id||y.t===t)||parent&&!active.includes(parent)||
    (counts.get(day(t))||0)+active.filter(y=>!y.fill||y.fill>=t).length>=6){
    rejected.push({t,id,s,reason:'Límite de posiciones o entradas'});continue
  }
  const art=new Date(t-180*m),d=1-balance/peak,wr=balance/wb-1
  let r=Math.min(Math.max(guarded?.0035:.005,.007/x.relative),.006)*(x.flags.sweep?1.3:1)
  if(art.getUTCDay()===6||art.getUTCHours()===5)r=Math.min(r,Math.ceil(50000/L-1e-10)*.001*unit/balance+1e-10)
  else r=Math.min(.01,r*(x.quality?1.3:1)*(d>=.1?.6:d>=.05?.85:1)*(x.age<=240?1.25:1)*(wr>=.01?1.15:wr<=-.02?.75:1)*(x.relative>1.3?.8:x.relative<.8?1.1:1))
  const plus=profile&&balance>250&&d<.04?1+Math.min(.25,(balance-250)/balance):1
  const actual=guarded?x.R+.0002*L+.0007*(L-s*x.R)*(1-s*slip):unit
  const edge=winner?(contextSeed[key]||[]).concat(records).filter(y=>y.closed<t).slice(-60):[]
  const qualifies=edge.length>=25&&edge.reduce((v,y)=>v+y.r,0)>0
  const highQuality=x.flags.trend&&x.flags.volume&&x.flags.sweep&&qualifies
  const boost=winner&&!parent?(context.hot?1.25:.85)*(balance>opening?1.3:1)*(highQuality?1.5:1):1
  const room=(balance-opening*(1+floor())-active.reduce((v,y)=>v+(profile===3||winner?y.loss:y.qty*y.unit),0))/balance
  const total=Math.min(.015,.008*plus*boost)-active.reduce((v,y)=>v+y.qty*y.unit,0)/balance
  const budget=Math.min(room,r*mult*plus*boost,.0056*mult*plus*boost,parent ? .002 : 1,total)
  const qty=Math.floor(Math.min(balance*budget/actual,(balance*5-active.reduce((v,y)=>v+y.qty*y.L,0))/L)*1000)/1000
  if(qty*L<50){skipped++;rejected.push({t,id,s,reason:'Margen o riesgo insuficiente'});continue}
  for(const k of ['fees','funding','slippage','pnl','gain','margin'])if(p[k]!=null)p[k]*=qty/p.qty
  Object.assign(p,{qty,budget,loss:qty*actual,good,mult});delete p.parent
  if(p.fill)counts.set(day(p.fill),(counts.get(day(p.fill))||0)+1)
  if(!parent&&!x.cfMult){
   if(profile===4&&p.closed&&p.pnl>0){
    const next=follow(b,x,p,mult)
    if(next)queue.push(next)
   }
   const child=second(b,x,p)
   if(child){child.unit=child.R+.0002*child.L+.0006*p.stop-.00000005*s*p.stop;queue.push(child)}
  }
  const emit=(at,type,target=p.target)=>events.push({at,t,id,s,type,L,initialStop:p.initialStop,stop:p.stop,target,qty,risk:budget,until:p.until,deadline:p.deadline,pnl:type==='Cierre'?p.pnl:undefined})
  emit(t,'Señal',x.target)
  if(p.fill)emit(p.fill+m,'Entrada',x.target)
  if(p.extended)emit(p.extended,'TP ampliado',p.firstTarget??p.target)
  if(p.followedTarget)emit(p.followedTarget,'TP ampliado')
  if(p.secondExtended)emit(p.secondExtended,'Segundo TP ampliado')
  if(p.closed)emit(p.closed+m,'Cierre')
  if(p.status==='Vencida')emit(p.until,'Vencida')
  active.push(p)
 }
 settle(now)
 events.sort((a,b)=>a.at-b.at)
 return {name:['BG + BI','BG + BI + BQ + BU','BG + BI + BQ + BR + BS + BU','24 + CG','24 + CC + CF + CI','CG + CJ + CK + CL + CM + CO'][profile],start:since,candidates:signals.filter(x=>x.t>=since).length,rejected:rejected.slice(-50),events,log,active:active.at(-1)||null,positions:active,...summary({initial:250,balance,dd,skipped,log})}
}
module.exports={account,start,newStart,winnerStart,contextStart,weight}
