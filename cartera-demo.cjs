const {simulatePortfolio, MINUTE:m}=require('./motor-cartera.cjs')
const {portfolioRisk}=require('./cartera-riesgo.cjs')
const {simulate}=require('./acf-simulador.cjs')
const {adaptive}=require('./radar-calidad.cjs')
const {account}=require('./bg-bi.cjs')
const {key}=require('./delay.cjs')
const {wickTarget,wickHold}=require('./mecha-m5.cjs')

const start=1798540980000
const wickStart=1798541340000
const names=['Cartera BTC · Ganadora + Manual + K','Cartera BTC · Ganadora + Manual + K + BG','Cartera BTC · BG + TP Mecha M5']
const config={routing:'fixed',slots:2,scale:1.4,dailyMax:8,dailyLoss:.01,sharedRisk:.01,protect:true,risk:portfolioRisk,includeCurrent:true,events:true}

function demoAccounts(b,pay,winnerRows,manualRows,timing,since=start,mechaSince=wickStart){
 const now=b.at(-1)[0]+m
 const end=Math.min(now,timing.blocked??Infinity)
 const sample=end<now?b.slice(0,(end-b[0][0])/m):b
 const rows=[]
 const alternatives=new Map()
 function candidateFor(x,p,source,meta={}){
  const cancelAt=source==='Manual + K'?(timing.missed.has(key(x))?x.t:undefined):p.fill===x.t?x.t:undefined
  const candidate={...x,...meta,source,plan:p,until:p.until,fill:p.fill,closed:p.closed,cancelAt,
   net:p.pnl/p.qty,feePerUnit:p.fees/p.qty,slipPerUnit:p.slippage/p.qty,fundingPerUnit:p.funding/p.qty}
  return candidate
 }
 if(end>=since){
  account(sample,pay,winnerRows.filter(x=>x.t<=end),since,5,(x,p,meta)=>{
   const original=candidateFor(x,p,meta.parent?'BG':'Ganadora',meta)
   rows.push(original)
   if(meta.parent){
    const parent=alternatives.get(meta.parent)
    if(parent)alternatives.set(original,{...original,parent})
   }else if(x.t>=mechaSince){
    const target=wickTarget(sample,x)
    if(target!==undefined){
     const altered={...x,target,followTarget:false,extend:null,secondExtension:null,wickHold:wickHold(x.id)}
     const plans=[]
     simulate(sample,pay,[altered],250,.0002,.1,'base',plans)
     if(plans[0])alternatives.set(original,candidateFor(altered,plans[0],'Ganadora',meta))
    }
   }
   return original
  })
  for(const x of manualRows){
   if(x.t<since||x.t>end)continue
   const signal=x.id==='Impulso'?{...adaptive(x),until:x.t+90*m}:x
   const plans=[]
   simulate(sample,pay,[signal],250,.0002,.1,'base',plans)
   if(plans[0])rows.push(candidateFor(signal,plans[0],'Manual + K'))
  }
 }
 rows.sort((a,b)=>a.t-b.t||(b.score??0)-(a.score??0))
 const candle=t=>{
  const [,,high,low,close]=sample[(t-b[0][0])/m]
  return {high,low,close,funding:pay.get(t)||0}
 }
 return names.map((name,i)=>{
  const sources=['Ganadora','Manual + K',...(i?['BG']:[])]
  const begins=i===2?mechaSince:since
  const candidates=i===2?rows.map(x=>alternatives.get(x)??x):rows
  const sim=simulatePortfolio(candidates,candle,begins,end,{...config,sources,includeCurrent:!timing.blocked})
  const positions=sim.active.map(({x,qty,unit,open})=>{
   const moved=open&&x.plan.followedTarget&&x.plan.followedTarget<=end
   const pendingCheck=x.source==='Manual + K'&&x.t===end
   return {...x,plan:undefined,parent:undefined,status:open?'Abierta':pendingCheck?'Verificando 30 s':'Pendiente',qty,
    stop:open?x.plan.stop:x.L-x.s*x.R,target:moved?x.plan.target:x.target,fill:open?x.fill:undefined,
    deadline:open?x.plan.deadline:undefined,loss:qty*unit,budget:qty*unit/sim.balance}
  })
  const amendments=sim.events.filter(e=>e.type==='Entrada').flatMap(e=>{
   const x=candidates.find(y=>y.source===e.source&&y.t===e.t&&y.id===e.id&&y.L===e.L)
   const at=x?.plan.followedTarget
   return at&&at<=end?[{...e,at,type:'TP ampliado',target:x.plan.target}]:[]
  })
  const log=sim.trades.map(x=>({...x,t:x.signal,fill:x.entry,closed:x.close}))
  const sum=k=>log.reduce((v,x)=>v+x[k],0)
  return {name,start:begins,initial:250,blocked:timing.blocked>=begins?timing.blocked:null,balance:sim.balance,dd:sim.dd,n:log.length,
   win:log.filter(x=>x.pnl>0).length,candidates:candidates.filter(x=>x.t>=begins&&sources.includes(x.source)).length,rejected:[],
   active:positions.at(-1)||null,positions,events:[...sim.events,...amendments].sort((a,b)=>a.at-b.at),
   fees:sum('fees'),slip:sum('slippage'),funding:sum('funding'),skips:Object.values(sim.skips).reduce((a,b)=>a+b,0),log}
 })
}

module.exports={demoAccounts,start,wickStart,names}
