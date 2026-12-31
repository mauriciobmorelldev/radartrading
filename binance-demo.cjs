'use strict'
const crypto=require('node:crypto')
const host='https://demo-fapi.binance.com/fapi/', symbol='BTCUSDT'
const sign=(secret,text)=>crypto.createHmac('sha256',secret).update(text).digest('hex')
class DemoError extends Error{
 constructor(message,code){super(message);this.code=code}
}
const check=(ok,message)=>{if(!ok)throw new DemoError(message)}
const pending=new Set()
function broker({key,secret,enabled=false,request=fetch,now=Date.now}={}){
 const configured=!!(key&&secret)
 let offset=0
 async function api(path,params={},method='GET',auth=true){
  const query=new URLSearchParams(params)
  if(auth){
   check(configured,'Faltan las claves de Binance Demo en el servidor.')
   query.set('recvWindow','5000')
   query.set('timestamp',String(now()+offset))
   query.set('signature',sign(secret,query.toString()))
  }
  const post=method==='POST'
  const headers=auth?{'X-MBX-APIKEY':key}:{}
  if(post)headers['Content-Type']='application/x-www-form-urlencoded'
  const res=await request(host+path+(post?'':'?'+query),{method,headers,redirect:'error',signal:AbortSignal.timeout(6000),body:post?query.toString():undefined})
  const body=await res.json()
  if(!res.ok||body.code<0){
   const code=Number(body.code)||res.status
   throw new DemoError('Binance Demo respondió con código '+code+'. Revisá permisos, estado y filtros en Binance.',code)
  }
  return body
 }
 async function clock(){
  const {serverTime}=await api('v1/time',{},'GET',false)
  check(Number.isFinite(serverTime),'No se pudo sincronizar el reloj demo.')
  offset=serverTime-now()
 }
 const book=()=>api('v1/ticker/bookTicker',{symbol},'GET',false)
 async function inspect(){
  await clock()
  const q=await book()
  const state={configured,enabled:configured&&enabled,bid:+q.bidPrice,ask:+q.askPrice}
  if(!configured)return state
  const [pos,orders,algos,config,mode]=await Promise.all([
   api('v3/positionRisk',{symbol}),api('v1/openOrders',{symbol}),api('v1/openAlgoOrders',{symbol}),
   api('v1/symbolConfig',{symbol}),api('v1/positionSide/dual')
  ])
  const cfg=config.find(x=>x.symbol===symbol)
  check(cfg&&[pos,orders,algos].every(Array.isArray),'Respuesta incompleta. Revisá Binance Demo.')
  return {...state,leverage:+cfg.leverage,oneWay:mode.dualSidePosition===false,margin:cfg.marginType,
   positions:pos.filter(x=>+x.positionAmt!==0).map(x=>({qty:+x.positionAmt,price:+x.entryPrice})),
   orders:orders.length,algos:algos.length}
 }
 const lookup=async id=>{
  try{return await api('v1/order',{symbol,origClientOrderId:id})}
  catch(e){if(e.code===-2013)return null;throw e}
 }
 function select(data,ref,info){
  const w=data.wallet,p=w?.positions.find(x=>x.ref===ref)
  check(p&&!w.blocked&&data.end<=now()+5000&&now()-data.end<100000,'Señal vencida o radar sin datos recientes.')
  const expiry=p.fill?Math.min(p.deadline||Infinity,p.fill+180000):p.until
  check(['Pendiente','Abierta'].includes(p.status)&&expiry>now()+5000,'Esperá una orden pendiente o una entrada de menos de 3 minutos.')
  const x=info.symbols.find(x=>x.symbol===symbol)
  check(x?.status==='TRADING'&&x.timeInForce.includes('FOK'),'BTCUSDT no admite esta operación en demo.')
  const filters=Object.fromEntries(x.filters.map(f=>[f.filterType,f]))
  const price=filters.PRICE_FILTER,tick=+price.tickSize
  const round=v=>+(Math.round(v/tick)*tick).toFixed(8)
  const limit=round(p.L),stop=round(p.stop),target=round(p.target)
  check([1,-1].includes(p.s)&&[limit,stop,target].every(v=>v>=+price.minPrice&&v<=+price.maxPrice)&&p.s*(limit-stop)>0&&p.s*(target-limit)>0,'Niveles inválidos.')
  check(Math.abs(p.L-limit)<1e-7,'La entrada no coincide con el tick demo.')
  for(const lot of [filters.LOT_SIZE,filters.MARKET_LOT_SIZE]){
   const units=p.qty/+lot.stepSize
   check(p.qty>=+lot.minQty&&p.qty<=+lot.maxQty&&Math.abs(units-Math.round(units))<1e-6,'Cantidad fuera de los filtros de Binance.')
  }
  const notional=p.qty*limit
  check(notional>=+filters.MIN_NOTIONAL.notional&&notional<=w.balance*5+.00001,'Importe fuera de los límites de margen.')
  check(p.loss>0&&w.positions.reduce((sum,o)=>sum+o.loss,0)<=w.balance*.01+.00001,'La operación supera el presupuesto de riesgo.')
  const id='rd'+crypto.createHash('sha256').update(ref).digest('hex').slice(0,26)
  return {id,ref,side:p.s>0?'BUY':'SELL',qty:p.qty,limit,stop,target,expiry,source:p.source,margin:notional/25,
   risk:p.loss,leverage:25}
 }
 async function prepare(data,ref){
  const [state,info]=await Promise.all([inspect(),api('v1/exchangeInfo',{},'GET',false)])
  const ticket=select(data,ref,info)
  check(state.enabled,'Envío demo desactivado.')
  check(state.oneWay&&state.leverage===25,'Configurá BTCUSDT en modo unidireccional y 25× en Binance Demo.')
  check(!state.positions.length&&!state.orders&&!state.algos,'Hay posiciones u órdenes BTCUSDT en Binance Demo. Revisalas antes de enviar otra.')
  check(!await lookup(ticket.id),'Esta señal ya se envió. Revisá el historial en Binance Demo.')
  return {ticket,state}
 }
 const proof=(t,expires)=>sign(secret,'demo-review|'+expires+'|'+JSON.stringify(t))
 async function review(data,ref){
  const {ticket,state}=await prepare(data,ref)
  const expires=Math.min(now()+45000,ticket.expiry)
  return {ticket,state,expires,proof:proof(ticket,expires)}
 }
 async function send(data,input){
  check(input.confirm==='CONFIRMAR DEMO'&&enabled&&configured,'Falta confirmar la operación demo.')
  const {ref,expires}=input
  check(!pending.has(ref),'Ya se está procesando esa señal.')
  pending.add(ref)
  try{
   const {ticket:t,state}=await prepare(data,ref)
   check(Number.isSafeInteger(expires)&&expires>now()&&expires<=now()+45000&&proof(t,expires)===input.proof,'La revisión caducó o cambió la señal. Revisá otra vez.')
   const buy=t.side==='BUY',other=buy?'SELL':'BUY',quantity=String(t.qty)
   const q=await book(),best=buy?+q.askPrice:+q.bidPrice
   check(buy?best<=t.limit&&best>t.stop:best>=t.limit&&best<t.stop,'Precio demo fuera del límite. No se envió la orden.')
   check(now()<expires&&now()-data.end<100000,'La revisión caducó.')
   const base={symbol,quantity},post=(path,p)=>api('v1/'+path,p,'POST')
   let entry
   try{
    entry=await post('order',{...base,side:t.side,type:'LIMIT',price:t.limit,timeInForce:'FOK',newOrderRespType:'RESULT',newClientOrderId:t.id})
   }catch{
    try{entry=await lookup(t.id)}catch{}
   }
   const uncertain='Resultado incierto. Revisá de inmediato la posición y protecciones en Binance Demo. No reenvíes la orden.'
   check(entry?.clientOrderId===t.id,uncertain)
   if(['EXPIRED','CANCELED','REJECTED','EXPIRED_IN_MATCH'].includes(entry.status)&&+entry.executedQty===0)return {status:'expired',id:t.id}
   check(entry.status==='FILLED'&&+entry.executedQty===t.qty,uncertain)
   async function guard(type,triggerPrice,suffix){
    const id=t.id+suffix
    const a=await post('algoOrder',{...base,side:other,algoType:'CONDITIONAL',type,triggerPrice,workingType:'CONTRACT_PRICE',reduceOnly:'true',clientAlgoId:id})
    check(a.clientAlgoId===id&&a.algoStatus==='NEW',uncertain)
   }
   try{
    await guard('STOP_MARKET',t.stop,'sl')
    await guard('TAKE_PROFIT_MARKET',t.target,'tp')
    return {status:'protected',id:t.id,price:+entry.avgPrice}
   }catch{
    let closed
    try{closed=await post('order',{...base,side:other,type:'MARKET',reduceOnly:'true',newOrderRespType:'RESULT',newClientOrderId:t.id+'end'})}catch{}
    check(closed?.status==='FILLED'&&+closed.executedQty===t.qty,uncertain)
    return {status:'rescued',id:t.id}
   }
  }finally{pending.delete(ref)}
 }
 return {inspect,review,send}
}
module.exports={broker,DemoError}
