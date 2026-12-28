const {rules,loadYear,test,B,S,split,annual,results,weekly,logs}=require('./impulso-calidad.cjs');
const {csv}=require('./acf-seis.cjs'),assert=require('assert/strict');
const original=rules.find(x=>x.name==='sweep30');
function protect(x,dd){
 if(dd>=.12)return x.flags.sweep?.0035:0;
 return original.risk(x)*(dd>=.08?.5:dd>=.05?.75:1);
}
const protectedRule={name:'proteccion',risk:protect};
const mild={name:'suave',risk:(x,d)=>original.risk(x)*(d>=.12?(x.flags.sweep?.5:0):d>=.08?.8:d>=.05?.9:1)};
function main(){
 const fake={flags:{sweep:true},relative:1};
 for(const [d,r] of [[0,.0078],[.05,.00585],[.08,.0039],[.12,.0035]])assert(Math.abs(protect(fake,d)-r)<1e-9);
 assert.equal(protect({...fake,flags:{sweep:false}},.12),0);
 for(let y=2021;y<=2026;y++)loadYear(y);
 assert(B.every((x,i)=>x[0]===B[0][0]+i*60000));
 const hold=B.slice((split-B[0][0])/60000),later=S.filter(x=>x.t>=split);
 const delayed=S.filter(x=>{
 const bar=B[(x.t-B[0][0])/60000];
 return x.s*(bar[x.s>0?2:3]-x.target)<0&&x.s*(bar[x.s>0?3:2]-x.L)>-x.R;
 }).map(x=>({...x,t:x.t+60000})).filter(x=>x.t<x.until);
 for(const p of [original,protectedRule,mild]){
 for(const slip of [.0001,.0002]){
 test(p,B,S,'full',slip);test(p,hold,later,'hold',slip);
 }
 test(p,B,delayed,'delay1m');
 }
 assert(Math.abs(results[0].bal-401.432446)<1e-5);
 for(const [k,v] of Object.entries({annual,results,weekly,logs}))csv('impulso-proteccion-'+k,v);
 console.table(results.map(x=>[x.name,x.phase,x.slip,...['ret','minRet','dd','mtm','freq','minFreq','bal'].map(k=>x[k].toFixed(2)),x.hit,x.zero,x.ok]));
}
if(require.main===module)main();
module.exports={protect,mild,original};
