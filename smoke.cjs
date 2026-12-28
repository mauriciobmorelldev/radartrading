const {engine,base}=require('./engine.cjs'),assert=require('node:assert/strict');
(async()=>{
const run=engine(null,async()=>[[base,100,101,99,100,1]]);
const a=await run(base);assert.equal(a.accounts.length,5);assert.equal(a.end,base);
assert.equal((await run(base+60000)).end,base+60000);
assert.equal(require('./api/radar.js') instanceof Function,true);
console.log('OK');
})();
