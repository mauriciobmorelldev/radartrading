// Replay profile events before the API trims history. Only one owner controls each order.
const {artDay}=require('./motor-cartera.cjs')
function wallet(accounts,end){
 const priority=[28,33,14,...accounts.map((_,i)=>i).filter(i=>![28,33,14].includes(i))]
 const key=x=>[x.t,x.id,x.s,Math.round(x.L*10)].join('/')
 const timeline=[],positions=[],events=[],log=[],rejected=[]
 let balance=250,peak=250,dd=0,opening=250,date,dayBest=0,count=0,candidates=0
 const start=Math.min(...accounts.map(a=>a.start))
 const blocked=Math.min(...accounts.map(a=>a.blocked||Infinity))
 for(const i of priority){
  const a=accounts[i]
  if(!a)continue
  const trades=new Map(a.log.map(x=>[key(x),x]))
  for(const e of a.events)if(e.at<=end&&e.at<=blocked)timeline.push({i,e,trade:e.type==='Cierre'?trades.get(key(e)):null})
 }
 // Existing orders settle before any new order at the same timestamp.
 timeline.sort((a,b)=>a.e.at-b.e.at||Number(a.e.type==='Señal')-Number(b.e.type==='Señal'))
 const seen=new Set()
 for(const {i,e,trade} of timeline){
  const signal=e.type==='Señal',ref=i+'/'+key(e),day=artDay(e.at-(signal?0:1))
  if(day!==date){date=day;opening=balance;dayBest=count=0}
  let p=positions.find(x=>x.ref===ref)
  const name=accounts[i].name
  if(signal){
   candidates++
   const duplicate=[e.t,e.s,Math.round(e.L*10)].join('/')
   if(seen.has(duplicate))continue
   seen.add(duplicate)
   const reject=(reason,detail={})=>rejected.push({t:e.t,id:e.id,source:name,reason,s:e.s,L:e.L,target:e.target,...detail})
   if(positions.some(x=>x.s!==e.s)){reject('Dirección opuesta');continue}
   if(positions.some(x=>Math.abs(x.L/e.L-1)<.0001||x.t===e.t&&x.id===e.id)){reject('Coincidencia');continue}
   if(positions.length>=2||count+positions.filter(x=>!x.fill).length>=8){reject('Límite de órdenes');continue}
   const slip=i>=25?.0002:.0001,stop=e.initialStop??e.stop,exit=stop*(1-e.s*slip)
   const unit=e.s*(e.L-exit)+.0002*e.L+.0005*exit
   const used=positions.reduce((s,x)=>s+x.loss,0),notional=positions.reduce((s,x)=>s+x.qty*x.L,0)
   const floor=dayBest>=.02?.015:dayBest>=.01?.005:dayBest>=.005?0:-.01
   const room=Math.min(balance*.01-used,balance-opening*(1+floor)-used,balance*e.risk)
   const qty=Math.floor(1000*Math.min(room/unit,(balance*5-notional)/e.L)+1e-9)/1000
   if(!(qty>0&&unit>0&&qty*e.L>=50)){
    const minimum=Math.ceil(50000/e.L)/1000
    const limits=[['Riesgo conjunto',balance*.01-used],['Protección diaria',balance-opening*(1+floor)-used],['Riesgo del perfil',balance*e.risk],['Margen disponible',(balance*5-notional)*unit/e.L]]
    reject('Riesgo o margen disponible',{limit:limits.sort((a,b)=>a[1]-b[1])[0][0],room:Math.max(0,room),minimum,required:minimum*unit})
    continue
   }
   p={ref,owner:i,source:name,t:e.t,id:e.id,s:e.s,L:e.L,stop,target:e.target,until:e.until,qty,loss:qty*unit,budget:qty*unit/balance,allocated:room/balance,exitSlip:slip,status:'Pendiente',flags:{}}
   positions.push(p)
  }else if(!p)continue
  const event={...e,source:name,qty:p.qty,stop:p.stop,risk:p.budget}
  if(e.type==='Entrada'){p.fill=e.at-60000;p.status='Abierta';count++}
  if(e.type.includes('ampliado'))p.target=e.target
  if(e.type==='Cierre'){
   if(!trade||!p.fill||!Number.isFinite(trade.pnl)||!(trade.qty>0))throw Error('Cierre sin respaldo en '+name)
   const ratio=p.qty/trade.qty,pnl=trade.pnl*ratio
   balance+=pnl;peak=Math.max(peak,balance);dd=Math.max(dd,1-balance/peak);dayBest=Math.max(dayBest,balance/opening-1)
   const cost=k=>(trade[k]||0)*ratio
   log.push({...p,status:'Cerrada',target:trade.target,closed:trade.closed,reason:trade.reason,exit:trade.exit,fees:cost('fees'),funding:cost('funding'),slippage:cost('slippage'),pnl,balance})
   event.pnl=pnl
  }
  events.push(event)
  if(['Cierre','Cancelada','Vencida','Cruce antes de 30 s'].includes(e.type))positions.splice(positions.indexOf(p),1)
 }
 let pending=blocked
 for(const p of positions){
  const a=accounts[p.owner],x=(a.positions||[a.active]).find(x=>x&&key(x)===key(p))
  if(!x){pending=Math.min(pending,p.t);continue}
  for(const k of ['carryUnit','deadline','flags','status','stop','target','extended','secondExtended'])if(x[k]!=null)p[k]=x[k]
 }
 const day=artDay(end),shift=10800000,dt=new Date(end-shift)
 const week=day-(dt.getUTCDay()+6)%7,month=day-dt.getUTCDate()+1
 const returns=[day,week,month].map(d=>{
  const net=log.reduce((n,x)=>n+(artDay(x.closed)>=d?x.pnl:0),0)
  return {net,pct:100*net/(balance-net),partial:start>d*86400000+shift}
 })
 const used=positions.reduce((n,x)=>n+x.loss,0)
 const floor=dayBest>=.02?.015:dayBest>=.01?.005:dayBest>=.005?0:-.01
 const daily=day===date?balance-opening*(1+floor):balance*.01
 const risk={used,cap:balance*.01,free:Math.max(0,Math.min(balance*.01,daily)-used),protected:day===date&&floor>=0}
 return {name:'Cuenta única · BTC',balance,initial:250,dd,start,blocked:Number.isFinite(pending)?pending:null,candidates,n:log.length,win:log.filter(x=>x.pnl>0).length,positions,active:positions.at(-1)||null,events:events.slice(-100),log:log.slice(-500),rejected:rejected.slice(-50),risk,returns}
}
module.exports={wallet}
