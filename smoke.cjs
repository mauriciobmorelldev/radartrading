const {engine,base}=require('./engine.cjs'),assert=require('node:assert/strict');
(async()=>{
const run=engine(null,async()=>[[base,100,101,99,100,1]]);
const a=await run(base);assert.equal(a.accounts.length,6);assert.equal(a.end,base);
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
console.log('OK');
})();
