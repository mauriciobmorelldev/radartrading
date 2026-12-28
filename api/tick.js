const {QueueClient}=require('@vercel/queue');
const {getCache}=require('@vercel/functions');
const {schedule}=require('../clock.cjs');
const cache=getCache(),run=require('../engine.cjs').engine(cache);
module.exports=new QueueClient().handleNodeCallback(async({at})=>{
 if(process.env.VERCEL_ENV!=='production'||!Number.isFinite(at))return;
 const next=await schedule();
 const data=await run();
 await cache.set('heartbeat5',{at,processed:Date.now(),end:data.end,next},{ttl:3600});
 console.log('BTC demo',new Date(data.end).toISOString());
});
