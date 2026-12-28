const fs=require('fs'),assert=require('assert/strict');
async function get(url){
 for(let i=0;i<3;i++){
 try{const r=await fetch('https://fapi.binance.com/fapi/v1/'+url,{signal:AbortSignal.timeout(16000)});if(!r.ok)throw Error(r.status);return await r.json()}
 catch(e){if(i===2)throw e;await new Promise(res=>setTimeout(res,1200))}
 }
}
async function main(){
 for(const y of [2021,2022,2023,2026]){
 const a=Date.UTC(y,0,1),end=Math.min(Date.now(),Date.UTC(y+1,0,1));
 const rates=(await Promise.all([a,Date.UTC(y,6,1)].map((t,i)=>get('fundingRate?symbol=BTCUSDT&limit=1000&startTime='+t+'&endTime='+((i?end:Date.UTC(y,6,1))-1))))).flat();
 console.log(y,rates.length,rates.filter(x=>!(+x.markPrice)).length,rates[0]);
 fs.writeFileSync('resultados-retest-btc-1m/acf-rates-'+y+'.json',JSON.stringify(rates));
 }
 const first=Date.UTC(2026,11,13),last=Math.floor(Date.now()/60000)*60000,rows=[];
 for(let i=first;i<last;i+=3000*60000){
 const pages=await Promise.all([i,i+60000000,i+120000000].filter(x=>x<last).map(x=>get('klines?symbol=BTCUSDT&interval=1m&limit=1000&startTime='+x+'&endTime='+(last-1))));
 rows.push(...pages.flat().map(x=>x.slice(0,6).map(Number)));
 }
 assert(rows.every((x,i)=>x[0]===first+i*60000)&&rows.at(-1)[0]===last-60000);
 fs.writeFileSync('resultados-retest-btc-1m/acf-dic.json',JSON.stringify(rows));
 console.log(rows.length,new Date(last));
}
if(require.main===module)main();module.exports={get};
