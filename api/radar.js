const crypto=require('node:crypto'),fs=require('node:fs');
const {engine}=require('../engine.cjs');
const {getCache}=require('@vercel/functions');
const run=engine(process.env.VERCEL?getCache():null);
const hash=s=>crypto.createHash('sha256').update(s).digest();
const expected=process.env.RADAR_PASSWORD?hash('radar:'+process.env.RADAR_PASSWORD):Buffer.from(require('../verifier.json').digest,'hex');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('X-Robots-Tag','noindex, nofollow');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('X-Content-Type-Options','nosniff');
 const q=new URL(req.url,'http://localhost'),sync=q.pathname==='/sync'||req.query?.sync==='1';
 if(!sync){
 const auth=req.headers.authorization||'';
 if(!auth.startsWith('Basic ')||!crypto.timingSafeEqual(hash(Buffer.from(auth.slice(6),'base64')),expected)){
 res.writeHead(401,{'WWW-Authenticate':'Basic realm="Radar BTC"'});return res.end()}
 if(q.pathname!=='/estado'&&req.query?.state!=='1'){
 res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync(process.cwd()+'/panel.html'))}
 }
 res.setHeader('Content-Type','application/json');
 try{
 const d=await run(),valid=Date.now()-d.end<130000;
 res.end(JSON.stringify(sync?{valid,end:d.end}:{...d,valid}));
 }catch(error){console.error(error.message);res.statusCode=503;res.end(JSON.stringify({valid:false,error:'Mercado pendiente'}))}
};
