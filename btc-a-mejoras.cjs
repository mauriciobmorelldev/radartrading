const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');
const path = require('node:path');
const { ranges } = require('./btc-cartera-abcde.cjs');
const { contracts, rules } = require('./radar-mercado.cjs');
const { maker,taker } = contracts.BTCUSDT;
const dir = path.join(__dirname,'resultados-retest-btc-1m');
const minute=60000, day=1440*minute;
const monday=t=>Math.floor((t+3*day)/(7*day))*7*day-3*day;
const years=Object.keys(ranges);
let sources;
function historicalSources(){return sources??=years.map(year=>{
  const rows=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir,'senales-a-'+year+'.json.gz'))));
  const [start,end]=ranges[year].map(date=>Date.parse(date));
  const weeks=[];
  for(let t=start;t+7*day<=end;t+=day)if(t===monday(t))weeks.push(t);
  return {year,rows,weeks};
});}

function replay(s,risk,config,slip,trace) {
  const {side,level}=s;
  let stop=level-side*risk;
  const target=level+side*risk*config.target;
  let carry=0, peak=0;
  for(let i=0;i<60;i++){
    if(!s.path[i])return {stop,target,open:true};
    const [open,high,low,close,payment]=s.path[i];
    carry+=payment;
    const adverse=side===1?low:high;
    const favorable=side===1?high:low;
    const inside=i===0 && s.intrabar;
    let raw,reason;
    if(!inside && side*(open-stop)<=1e-8) {raw=open;reason='stop';}
    else if(!inside && side*(open-target)>=0.05) {raw=target;reason='target';}
    else if(side*(adverse-stop)<=1e-8) {raw=stop;reason='stop';}
    else if(!inside && side*(favorable-target)>=0.05) {raw=target;reason='target';}
    else if(i===59) {raw=close;reason='time';}
    if(reason){
      const limit=reason==='target';
      const exit=raw*(1-(limit?0:side*slip));
      const cost=level*maker+exit*(limit?maker:taker)+carry;
      const net=side*(exit-level)-cost;
      return {time:s.filled,closed:s.filled+i*minute,level,reason,net,netR:net/risk,pattern:s.pattern,exit,stop,target,carry,fees:cost-carry,slippage:Math.abs(raw-exit),side};
    }
    // Only completed closes ratchet the stop for the next minute.
    peak=Math.max(peak,side*(close-level));
    if(config.management==='fixed' || peak<config.activation*risk)continue;
    const breakEven=(level*(1+side*maker)+side*carry)/((1-side*taker)*(1-side*slip));
    let candidate=side*breakEven;
    if(config.management==='trail')candidate=Math.max(candidate,side*level+peak-risk*config.trail);
    const next=Math.ceil(candidate*10)/10;
    if(next<side*close && next>side*stop){stop=side*next;trace?.push([s.filled+(i+1)*minute,stop]);}
  }
}

function run(source,config,slip=rules.slip) {
  const trades=[];
  let available=0;
  const weeks=new Map(source.weeks.map(t=>[t,0]));
  const counts=new Map();
  for(const s of source.rows) {
    if(s.time<available || !config.filters.every(f=>s[f]))continue;
    const risk=Math.round(s.distance*config.factor)/10;
    if(!risk || risk/s.level>=0.035)continue;
    const estimated=maker*s.level+(taker+rules.slip)*(s.level-s.side*risk);
    if(estimated>config.cap*risk)continue;
    const key=monday(s.time);
    if((counts.get(key)||0)>=(config.weeklyLimit??Infinity))continue;
    if(!s.filled) {available=s.time+15*minute;continue;}
    const trade=replay(s,risk,config,slip);
    available=trade.closed+minute;
    trades.push(trade);
    const week=monday(s.filled);
    counts.set(week,1+(counts.get(week)||0));
    if(weeks.has(week))weeks.set(week,counts.get(week));
  }
  const totals=[...weeks.values()];
  const n=trades.length;
  const average=totals.reduce((a,b)=>a+b,0)/totals.length;
  const netBps=n?trades.reduce((a,t)=>a+t.net/t.level,0)*10000/n:null;
  const meanR=n?trades.reduce((a,t)=>a+t.netR,0)/n:null;
  return {trades,stats:{n,average,weeks:weeks.size,inBand:totals.filter(k=>k>=4&&k<=8).length,netBps,meanR}};
}

function account(trades,leverage,fixed) {
  let balance=250,peak=250,drawdown=0,wins=0,gain=0,loss=0,skipped=0;
  for(const trade of trades) {
    const qty=Math.floor((fixed?20:balance*0.2)*leverage/trade.level*1000)/1000;
    if(qty*trade.level<50 || qty*trade.level*(1/leverage+maker)>balance){skipped++;continue;}
    const pnl=trade.net*qty;
    if(pnl>0){wins++;gain+=pnl;}else loss-=pnl;
    balance+=pnl;
    peak=Math.max(peak,balance);
    drawdown=Math.max(drawdown,1-balance/peak);
  }
  return {balance,drawdown,skipped,wins,avgWin:gain/wins,avgLoss:loss/(trades.length-skipped-wins)};
}

module.exports={run,account,get sources(){return historicalSources()},dir,monday,replay};
if(require.main===module)historicalSources();
if(require.main===module){
const variants=[];
const filters=[[],['hourly'],['four'],['hourly','four'],['liquidity'],['volatile'],
  ['liquidity','volatile'],['hourly','liquidity'],['four','volatile']];
const exits=[{management:'fixed'}, {management:'be',activation:1},{management:'be',activation:2},
  {management:'trail',activation:1,trail:1},{management:'trail',activation:2,trail:1.5}];
for(const weeklyLimit of [null,4,6,8])
for(const filter of filters)for(const factor of [0.75,1,1.5])for(const cap of [0.5,0.75,1])
for(const target of [3,4,5])for(const exit of exits) {
  const config={weeklyLimit,filters:filter,factor,cap,target,...exit};
  const results=sources.map(source=>{
    const {trades,stats}=run(source,config);
    return {...stats,fixed:account(trades,25,true),pct20:account(trades,20,false),pct25:account(trades,25,false)};
  });
  if(!variants.length) {
    results.forEach((r,i)=>{
      const expected=require(path.join(dir,'cartera-'+years[i]+'.json')).A.trades;
      const actual=run(sources[i],config).trades;
      assert.equal(r.n,expected.length);
      actual.forEach((trade,j)=>{
        assert.equal(trade.time,expected[j].filled);
        assert(Math.abs(trade.net/trade.level-expected[j].net)<1e-8);
      });
    });
  }
  variants.push({config,results});
}
const positive=r=>r.netBps>0 && r.fixed.balance>250 && r.pct20.balance>250 && r.pct25.balance>250;
const frequency=r=>r.average>=4 && r.average<=8;
const daily=variants.filter(v=>v.results.every(frequency));
const green=variants.filter(v=>v.results.every(positive));
const qualified=green.filter(v=>v.results.every(frequency));
const chosen=daily.sort((a,b)=>b.results[0].fixed.balance-a.results[0].fixed.balance)[0];
const details=[variants[0],chosen,...green.sort((a,b)=>b.results[0].n-a.results[0].n).slice(0,2)].filter(Boolean).map(v=>{
  const stress=sources.map(source=>account(run(source,v.config,0.0002).trades,25,true));
  return {...v,stress};
});
const result={ranges,years,total:variants.length,frequency:daily.length,positive:green.length,qualified:qualified.length,details,variants};
fs.writeFileSync(path.join(dir,'mejoras-estrategia-a.json'),JSON.stringify(result));
console.log(result.total,result.frequency,result.positive,result.qualified);
for(const v of details)console.log(v.config,v.results.map(r=>[r.n,r.average,r.inBand,r.weeks,r.netBps,r.fixed.balance,r.pct25.balance]));
}
