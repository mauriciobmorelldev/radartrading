const {engine,base}=require('./engine.cjs'),assert=require('node:assert/strict');
(async()=>{
const run=engine(null,async()=>[[base,100,101,99,100,1]]);
const a=await run(base);assert.equal(a.accounts.length,7);assert.equal(a.end,base);
assert.equal((await run(base+60000)).end,base+60000);
assert.equal(require('./api/radar.js') instanceof Function,true);
const {minimum}=require('./radar-calidad.cjs');
const x={t:Date.UTC(2026,11,26,14),relative:1,L:80000,flags:{}};
const size=()=>Math.floor(minimum.risk(x,0,{balance:250,unit:300})*250000/300);
assert.equal(size(),1);
x.t=Date.UTC(2026,11,27,8,59);assert.equal(size(),1);
x.t+=60000;assert(size()>1);
const bars=JSON.parse(require('zlib').gunzipSync(require('fs').readFileSync('inicio.gz'))).bars;
const partial=bars.slice(0,Math.floor(bars.length/60)*60-1);
const n=partial.length;
assert(Array.isArray(require('./preview.cjs').preview(partial)));
assert.equal(partial.length,n);
const {early,verify,seventh:t}=require('./delay.cjs'),{build}=require('./radar-calidad.cjs');
const signal={t,s:1,L:80000,R:400,id:'Impulso',relative:1,flags:{}};
const trade=ms=>async()=>[{a:1,p:79999,T:t+ms}];
assert.equal(await early(signal,trade(29999)),true);
assert.equal(await early(signal,trade(30000)),false);
assert.equal(await early({...signal,s:-1},async()=>[{a:2,p:80001,T:t+1}]),true);
const b=[[t-60000,80100,80200,80100,80100,1],[t,80100,80200,79999,80000,1]],cache=(_,ttl,f)=>f();
for(const ms of [15000,45000,null]){
 const latency=await verify(b,[signal],cache,ms?trade(ms):async()=>{throw Error()});
 const a=build(b,new Map(),[signal],t,t,t,t,t,latency).accounts;
 assert.equal(a[5].active.status,'Abierta');
 if(ms===15000)assert.equal(a[6].events.at(-1).type,'Cruce antes de 30 s');
 else if(ms)assert.equal(a[6].active.status,'Abierta');
 else assert.equal(a[6].blocked,t);
}
console.log('OK');
})();
