const assert=require('node:assert/strict')
const {broker}=require('./binance-demo.cjs')
const handle=require('./api/demo.js')
const now=Date.now(),symbol='BTCUSDT',ref='test'
const signal={ref,s:1,L:50000,qty:.002,stop:49500,target:51500,loss:1.1,until:now+120000,status:'Pendiente'}
const data={end:now-10000,wallet:{balance:250,positions:[signal]}}
let fail='',posts=[],askPrice=50000,dupe=false
const lot={minQty:.0001,maxQty:1000,stepSize:.0001}
const info={symbols:[{symbol,status:'TRADING',timeInForce:['FOK'],filters:[
 {filterType:'PRICE_FILTER',minPrice:1,maxPrice:1e6,tickSize:.1},{filterType:'LOT_SIZE',...lot},{filterType:'MARKET_LOT_SIZE',...lot},{filterType:'MIN_NOTIONAL',notional:50}]}]}
async function request(url,options){
 const u=new URL(url)
 assert.equal(u.origin,'https://demo-fapi.binance.com')
 const name=u.pathname.split('/').at(-1)
 if(options.method==='POST'){
  const a=Object.fromEntries(new URLSearchParams(options.body))
  posts.push(a)
  assert.ok(a.signature)
  if(fail===a.type)return Response.json({code:-1234})
  if(name==='algoOrder')return Response.json({clientAlgoId:a.clientAlgoId,algoStatus:'NEW'})
  if(fail==='timeout')throw Error()
  if(fail==='expired')return Response.json({clientOrderId:a.newClientOrderId,status:'EXPIRED',executedQty:0})
  return Response.json({clientOrderId:a.newClientOrderId,status:'FILLED',executedQty:a.quantity,avgPrice:50000})
 }
 return Response.json(({time:{serverTime:now},bookTicker:{bidPrice:50000,askPrice},exchangeInfo:info,
  positionRisk:[],openOrders:[],openAlgoOrders:[],symbolConfig:[{symbol,leverage:25}],dual:{dualSidePosition:false},
  order:dupe?{status:'FILLED'}:{code:-2013}})[name])
}
async function test(){
 for(const authorization of ['', 'Basic dGVzdA==']){
  const res={setHeader(){},end(){}}
  await handle({headers:{authorization}},res)
  assert.equal(res.statusCode,401)
 }
 const read=broker({request})
 assert.equal((await read.inspect()).enabled,false)
 await assert.rejects(read.review(data,ref),/desactivado/)
 const b=broker({request,key:'dummy',secret:'dummy',enabled:true,now:()=>now})
 const preview=await b.review(data,ref)
 const input={...preview,ref,confirm:'CONFIRMAR DEMO',qty:5}
 const send=()=>b.send(data,input)
 await assert.rejects(b.send(data,{...input,confirm:''}),/confirmar/)
 await assert.rejects(b.send(data,{...input,proof:'bad'}),/caducó/)
 await assert.rejects(b.review({...data,end:now-150000},ref),/vencida/)
 dupe=true
 await assert.rejects(send(),/ya se envió/)
 dupe=false
 askPrice++
 await assert.rejects(send(),/fuera del límite/)
 askPrice--
 assert.equal(posts.length,0)
 assert.equal((await send()).status,'protected')
 assert.deepEqual(posts.map(x=>x.type),['LIMIT','STOP_MARKET','TAKE_PROFIT_MARKET'])
 assert.equal(posts[0].timeInForce,'FOK')
 assert.ok(posts.every(x=>x.quantity==='0.002'))
 assert.ok(posts.slice(1).every(x=>x.reduceOnly==='true'&&x.side==='SELL'))
 for(const error of ['STOP_MARKET','TAKE_PROFIT_MARKET']){
  posts=[];fail=error
  assert.equal((await send()).status,'rescued')
  assert.equal(posts.at(-1).type,'MARKET')
  assert.equal(posts.at(-1).reduceOnly,'true')
 }
 posts=[];fail='expired'
 assert.equal((await send()).status,'expired')
 assert.equal(posts.length,1)
 posts=[];fail='timeout'
 await assert.rejects(send(),/incierto/)
 assert.equal(posts.length,1)
 posts=[];fail=''
 Object.assign(signal,{s:-1,stop:50500,target:49000})
 await assert.rejects(send(),/cambió/)
 Object.assign(input,await b.review(data,ref))
 assert.equal((await send()).status,'protected')
 assert.deepEqual(posts.map(x=>x.side),['SELL','BUY','BUY'])
 console.log('OK Binance Demo · respuestas simuladas')
}
test().catch(err=>{console.error(err);process.exitCode=1})
