'use strict'
const crypto=require('node:crypto')
const {broker,DemoError}=require('../binance-demo.cjs')
const {getCache}=require('@vercel/functions')
const run=require('../engine.cjs').engine(process.env.VERCEL?getCache():null)
const hash=s=>crypto.createHash('sha256').update(s).digest()
const expected=process.env.RADAR_PASSWORD?hash('radar:'+process.env.RADAR_PASSWORD):Buffer.from(require('../verifier.json').digest,'hex')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Type','application/json')
 const reply=(code,obj)=>{res.statusCode=code;res.end(JSON.stringify(obj))}
 const auth=req.headers.authorization||''
 if(!auth.startsWith('Basic ')||!crypto.timingSafeEqual(hash(Buffer.from(auth.slice(6),'base64')),expected))return reply(401,{error:'Iniciá sesión en el radar.'})
 if(req.method!=='POST'||req.headers.origin!=='https://radar.maumorelldev.com'||req.headers['x-radar-demo']!=='1'||req.headers['content-type']?.split(';')[0]!=='application/json')return reply(403,{error:'Origen o formato no permitido.'})
 const client=broker({key:process.env.BINANCE_DEMO_KEY,secret:process.env.BINANCE_DEMO_SECRET,enabled:process.env.BINANCE_DEMO_ENABLED==='true'})
 try{
  const input=req.body
  if(input?.action==='status')return reply(200,await client.inspect())
  if(!['review','send'].includes(input?.action)||typeof input.ref!=='string'||input.ref.length>150)return reply(400,{error:'Solicitud inválida.'})
  const data=await run()
  return reply(200,input.action==='review'?await client.review(data,input.ref):await client.send(data,input))
 }catch(e){
  return reply(409,{error:e instanceof DemoError?e.message:'No se pudo verificar Binance Demo. Revisá órdenes y posiciones en Binance antes de volver a intentar.'})
 }
}
