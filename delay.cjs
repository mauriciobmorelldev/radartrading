const m=60000,seventh=Date.UTC(2026,11,28,1,11);
const key=x=>[x.t,x.s,x.L].join('_');
async function early(x,request){
 const end=x.t+30000;
 let from,found=false;
 for(let page=0;page<50;page++){
  const q=from==null?'startTime='+x.t+'&endTime='+(end-1):'fromId='+from;
  const rows=await request('aggTrades?symbol=BTCUSDT&limit=1000&'+q);
  if(!Array.isArray(rows)||!rows.length||from!=null&&+rows[0].a!==from)throw Error('Serie incompleta');
  for(const r of rows){
   if(!Number.isSafeInteger(+r.a)||!(+r.p>0)||!(+r.T>=x.t))throw Error('Transacción inválida');
   if(+r.T>=end)return found;
   if(x.s*(+r.p-x.L)<=-.05)return true;
  }
  if(rows.length<1000)return false;
  from=+rows.at(-1).a+1;
 }
 throw Error('Serie demasiado extensa');
}
async function verify(b,signals,cached,request,since=seventh){
 const missed=new Set();
 for(const x of signals){
  if(x.t<since)continue;
  const bar=b[(x.t-b[0][0])/m];
  if(!bar||x.s*(bar[1]-x.L)<=0||x.s*(bar[x.s===1?3:2]-x.L)>-.05)continue;
  try{
   const v=await cached('delay30-'+key(x),2592000,async()=>({miss:await early(x,request)}));
   if(v.miss)missed.add(key(x));
  }catch{return {missed,blocked:x.t}}
 }
 return {missed};
}
module.exports={early,verify,key,seventh};
