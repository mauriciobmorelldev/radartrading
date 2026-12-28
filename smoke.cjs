const {engine,base}=require('./engine.cjs'),assert=require('node:assert/strict');
(async()=>{
const run=engine(null,async()=>[[base,100,101,99,100,1]]);
const a=await run(base);assert.equal(a.accounts.length,14);assert.equal(a.end,base);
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
const {eighth}=require('./radar-calidad.cjs');
const k={...signal,t:eighth,id:'K',until:eighth+3600000,target:81200};
const sample=b.map(([at,...v])=>[at-t+eighth,...v]);
const check=(rows,other=[k],missed=new Set())=>build(sample,new Map(),rows,t,t,t,t,t,{missed},other).accounts;
assert.deepEqual(Object.keys(a.diag).sort(),['C','F3.2','Impulso','K']);
assert(!check([])[6].active);
assert.equal(check([])[7].active.id,'K');
const shared=check([{...signal,t:eighth}])[7];
assert.equal(shared.active.id,'Impulso');
assert.equal(shared.rejected[0].reason,'Otra orden o posición activa');
assert.match(check([], [k],new Set([require('./delay.cjs').key(k)]))[7].rejected[0].reason,/30 s/);
assert.match(check([],[{...k,R:4000}])[7].rejected[0].reason,/50 USDT/);
const {flexibleStart}=require('./radar-calidad.cjs');
const f={...signal,t:flexibleStart};
const fb=b.map(([at,...v])=>[at-t+flexibleStart,...v]);
const flex=build(fb,new Map(),[],t,t,t,t,t,undefined,[],undefined,[{rows:[f]},{rows:[]}]).accounts;
assert.equal(flex[8].active.status,'Abierta');
assert(!flex[7].active&&!flex[9].active);
assert.equal(flex[9].start,flexibleStart);
const {extendedStart,k45}=require('./radar-calidad.cjs');
const kb={...k,t:extendedStart,until:extendedStart+3600000};
const lab=build(b.map(([at,...v])=>[at-t+extendedStart,...v]),new Map(),[],t,t,t,t,t,undefined,[],undefined,Array.from({length:4},()=>({rows:[kb]}))).accounts;
assert.equal(lab[8].active.target,81200);
assert.equal(lab[9].active.target,81200);
for(const j of [10,11]){
 assert.equal(lab[j].active.target,81800);
 assert.equal(lab[j].start,extendedStart);
}
assert.equal(k45({...kb,s:-1}).target,78200);
assert.deepEqual(k45(signal),signal);
assert(!lab[7].active);
const {dynamicStart:dt}=require('./radar-calidad.cjs');
const ek={...kb,t:dt,until:dt+3600000};
const ext=build([[dt,80100,80200,79999,80000,1],[dt+60000,80000,80500,80000,80450,1]],new Map(),[],t,t,t,t,t,undefined,[],undefined,Array.from({length:6},()=>({rows:[ek]}))).accounts;
for(const [i,target] of [[12,81800],[13,82800]]){
 assert.equal(ext[i].events[0].target,target);
 assert.equal(ext[i].events.at(-1).type,'TP ampliado');
 assert.equal(ext[i].active.target,target+400);
}
assert.equal(ext[10].active.target,81800);
console.log('OK');
})();
