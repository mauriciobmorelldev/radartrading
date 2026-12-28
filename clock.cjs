const {send}=require('@vercel/queue');
async function schedule(first=false){
 if(process.env.VERCEL_ENV!=='production')return;
 const now=Date.now(),at=first?now+8000:Math.ceil((now+15000)/300000)*300000+5000;
 const key=(first?'start-':'tick-')+Math.floor(at/300000);
 await send('radar-btc',{at},{delaySeconds:Math.max(1,Math.ceil((at-now)/1000)),retentionSeconds:1800,idempotencyKey:key});
 return at;
}
module.exports={schedule};
