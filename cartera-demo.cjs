const {simulatePortfolio, MINUTE:m}=require('./motor-cartera.cjs')
const {portfolioRisk}=require('./cartera-riesgo.cjs')
const {simulate}=require('./acf-simulador.cjs')
const {adaptive,minimum,runner}=require('./radar-calidad.cjs')
const {account}=require('./bg-bi.cjs')
const {key}=require('./delay.cjs')
const {wickTarget,wickHold}=require('./mecha-m5.cjs')

const start=1798540980000
const wickStart=1798541340000
const names=['Cartera BTC · Ganadora + Manual + K','Cartera BTC · Ganadora + Manual + K + BG','Cartera BTC · BG + TP Mecha M5','Cartera BTC · Mecha M5 · Calidad 25x','Cartera BTC · Mecha M5 · Conservadora 25x','Cartera BTC · S8 dinámica 25x']
const config={routing:'fixed',slots:2,scale:1.4,dailyMax:8,dailyLoss:.01,sharedRisk:.01,protect:true,risk:portfolioRisk,includeCurrent:true,events:true}

const qualityStart=Date.UTC(2026,11,29,17,41)
function grade(b,x){
 const i=(x.t-b[0][0])/m, end=i-(x.t/m)%5
 if(end<151||!Number.isInteger(i))return null
 let prior=0,recent=0
 for(let j=end-150;j<end;j+=5){
  const prev=b[j-1][4]
  let high=prev,low=prev
  for(let k=j;k<j+5;k++){high=Math.max(high,b[k][2]);low=Math.min(low,b[k][3])}
  const tr=(high-low)/prev
  if(j<end-30)prior+=tr
  else recent+=tr
 }
 const vol=prior?4*recent/prior:1
 const cost=(.0002*x.L+.0007*(x.L-x.s*x.R))/x.R
 return [x.s*(b[i-1][4]-b[i-60][1])>0,vol>=.8&&vol<=1.4,cost<=.16].filter(Boolean).length
}
function factor(v,conservative){
 return v<=1?(conservative?.8:.95):v===3?(conservative?1.1:1.2):1
}
const s8Start=Date.UTC(2026,11,29,22,15)
const free='Pendiente libre 20%'
function defensive(b,x){
 const i=(x.t-b[0][0])/m,j=i-(x.t/m)%5
 if(j<65)return true
 let recent=0,past=0
 for(let k=j-65;k<j;k++)if(k<j-5)past+=b[k][5];else recent+=b[k][5]
 const ratio=12*recent/Math.max(.01,past)
 return ratio<.7||ratio>2.5||x.s*(b[i-1][4]-b[i-61][4])<=0
}
function demoAccounts(b,pay,winnerRows,manualRows,timing,since=start,mechaSince=wickStart,qualitySince=qualityStart,extra={},only=false){
 const now=b.at(-1)[0]+m
 const end=Math.min(now,timing.blocked??Infinity)
 const sample=end<now?b.slice(0,(end-b[0][0])/m):b
 const rows=[]
 const alternatives=new Map()
 function candidateFor(x,p,source,meta={}){
  const cancelAt=(source==='Manual + K'||source===free)?(timing.missed.has(key(x))?x.t:undefined):p.fill===x.t?x.t:undefined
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
 if(only)for(const raw of extra.rows||[]){
  if(raw.t<s8Start||raw.t>end)continue
  const x=runner(raw,60),plans=[]
  simulate(sample,pay,[x],250,.0002,.1,'base',plans)
  if(plans[0])rows.push(candidateFor(x,plans[0],free))
 }
 const accounts=names.map((name,i)=>{
  if(only!==(i===5))return null
  const sources=['Ganadora','Manual + K',...(i?['BG']:[])]
  if(only)sources.push(free)
  const begins=only?s8Start:i>=3?qualitySince:i===2?mechaSince:since
  let candidates=i>=2?rows.map(x=>alternatives.get(x)??x):rows
  let risk=portfolioRisk
  const votes=new Map()
  if(i>=3){
   const used=new Set()
   candidates=candidates.filter(x=>x.t>=begins).sort((a,b)=>a.t-b.t||sources.indexOf(a.source)-sources.indexOf(b.source)).filter(x=>{
    const k=[x.id,x.t,x.s].join('/')
    if(used.has(k))return false
    used.add(k)
    const v=grade(sample,x)
    votes.set(x,v)
    return v!==null
   })
   risk=(x,ctx)=>x.source===free?minimum.risk(x,1-ctx.balance/ctx.peak,ctx):portfolioRisk(x,ctx)*factor(votes.get(x),i===4||(only&&defensive(sample,x)))
  }
  const sim=simulatePortfolio(candidates,candle,begins,end,{...config,...(only?{dailyMax:2,free,weeklyLimits:{[free]:8}}:{}),risk,sources,includeCurrent:!timing.blocked})
  const positions=sim.active.map(({x,qty,unit,open,allocated})=>{
   const moved=open&&x.plan.followedTarget&&x.plan.followedTarget<=end
   const pendingCheck=(x.source==='Manual + K'||x.source===free)&&x.t===end
   return {...x,mode:only?(x.source===free?free:defensive(sample,x)?'Conservadora':'Calidad'):undefined,votes:votes.get(x),allocated,plan:undefined,parent:undefined,status:open?'Abierta':pendingCheck?'Verificando 30 s':'Pendiente',qty,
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
 if(only)return accounts[5]
 const blocked=Math.min(timing.blocked??Infinity,extra.timing?.blocked??Infinity)
 const combined={missed:new Set([...timing.missed,...(extra.timing?.missed||[])]),blocked:isFinite(blocked)?blocked:undefined}
 accounts[5]=demoAccounts(b,pay,winnerRows,manualRows,combined,since,mechaSince,qualitySince,extra,true)
 return accounts
}

module.exports={s8Start,defensive,demoAccounts,start,wickStart,names,grade,factor}
