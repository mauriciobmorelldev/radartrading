const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { radar, contracts, rules } = require('./radar-mercado.cjs');
const { strategyA, ordersFor } = require('./btc-estrategia-a.cjs');
const { loadCandles } = require('./btc-retest-backtest.cjs');
const { replayOrders } = require('./radar-replay.cjs');

const minute = 60000;
const day = 1440 * minute;
const contract = contracts.BTCUSDT;
const ranges = {
  2024: ['2024-01-01','2025-01-01'],
  2025: ['2025-05-13','2026-01-01'],
  2026: ['2026-01-10','2026-12-13']
};

function generate(bars, first) {
  const contexts = new Map();
  const five = [];
  const groups = { B:[], C:[], D:[], E:[] };
  const used = new Set();
  let asiaHigh, asiaLow, breakout;
  for (let i=first-2250; i+80<=bars.length; i+=5) {
    const group = bars.slice(i,i+5);
    const index = i+5;
    const time = bars[index][0];
    const high = Math.max(...group.map(b=>b[2]));
    const low = Math.min(...group.map(b=>b[3]));
    const open = bars[i][1], close = bars[i+4][4];
    five.push([bars[i][0],open,high,low,close]);
    if (index<first) continue;
    const d = radar(five,'BTCUSDT');
    const side = d.direction;
    contexts.set(index,{side,flat:d.regime==='Lateral',mid:d.mid});
    function add(key, direction, level, stopBase, id) {
      const tag = key+'-'+id;
      if (used.has(tag) || direction*(close-level)<=0 || direction*(level-stopBase)<=0) return;
      used.add(tag);
      groups[key].push({index,time,side:direction,level,close,stop:stopBase-direction*contract.tick,tick:contract.tick});
    }
    // B: a pullback to the last closed 15m EMA followed by a close through the prior 5m extreme.
    const prior = five.at(-2);
    if (side && side*(close-open)>0 && side*(d.macd-d.signal)>0) {
      const trigger = side===1?prior[2]:prior[3];
      const wick = side===1?Math.min(low,prior[3]):Math.max(high,prior[2]);
      if (side*(wick-d.fast)<=0 && side*(close-d.fast)>0) add('B',side,trigger,wick,time);
    }
    // C: confirmed regular divergence in the outer quarter of the range, then a local break.
    if (d.div && d.div.side!==-side) {
      const s = d.div.side;
      const edge = s===1?d.low:d.high;
      const pivot = d.div.b;
      if (s*(pivot.price-edge)<=(d.high-d.low)/4) {
        const lastThree = five.slice(-4,-1);
        const trigger = s===1?Math.max(...lastThree.map(b=>b[2])):Math.min(...lastThree.map(b=>b[3]));
        add('C',s,trigger,pivot.price,pivot.time);
      }
    }
    // D: displacement broke structure when the block formed. Require rejection on its retest.
    const block = d.blocks.find(b=>b.side===side);
    if (block && low<=block.high && high>=block.low && side*(close-open)>0 && side*(close-d.mid)<=0) {
      add('D',side,side===1?block.high:block.low,
        side===1?Math.min(low,block.low):Math.max(high,block.high),block.time);
    }
    // E: 00:00-08:00 UTC range. First break, then retest before 16:00.
    const offset = bars[i][0]%day;
    if (offset===0) { asiaHigh=-Infinity; asiaLow=Infinity; breakout=null; }
    if (offset<8*60*minute) {
      asiaHigh=Math.max(asiaHigh,high);
      asiaLow=Math.min(asiaLow,low);
    } else if (offset<16*60*minute) {
      if (!breakout && (close>asiaHigh || close<asiaLow)) {
        breakout={s:close>asiaHigh?1:-1,edge:close>asiaHigh?asiaHigh:asiaLow};
      } else if (breakout && !breakout.done) {
        const {s,edge}=breakout;
        if (s*(close-edge)<=0) breakout.done=true;
        else if (s!==-side && s*((s===1?low:high)-edge)<0) {
          add('E',s,edge,s===1?low:high,time);
          breakout.done=true;
        }
      }
    }
  }
  const orders={ A:strategyA(bars,first,contexts) };
  for (const [key,signals] of Object.entries(groups)) {
    orders[key]=ordersFor(signals,'mitad',1,3).filter(o=>
      contract.maker*o.level+(contract.taker+rules.slip)*o.stop<=0.5*Math.abs(o.level-o.stop));
  }
  for (const [key,items] of Object.entries(orders)) {
    for (const item of items) item.strategy=key;
  }
  return orders;
}

function runPeriod(directory, year) {
  const [start,end]=ranges[year].map(date=>Date.parse(date));
  const bars=loadCandles(directory,5,start,end);
  const rates=JSON.parse(fs.readFileSync(path.join(directory,'rates.json'),'utf8').replace(/^\uFEFF/,''));
  const funding=new Map(rates.map(r=>[Math.floor(r.fundingTime/minute)*minute,Number(r.fundingRate)*Number(r.markPrice)]));
  assert([...funding.values()].every(Number.isFinite));
  const orders=generate(bars,(start-bars[0][0])/minute);
  const all=Object.values(orders).flat().sort((a,b)=>a.index-b.index || a.strategy.localeCompare(b.strategy));
  const outcomes={};
  for (const [name,list] of Object.entries({...orders,ABCDE:all})) {
    const trades=replayOrders(bars,funding,list,rules,contract);
    if(name==='A' && year!=='2024') assert.equal(trades.length,year==='2025'?30:79);
    for(let i=1;i<trades.length;i++)assert(trades[i].time>trades[i-1].closed);
    outcomes[name]={trades,signals:list.length};
    if(name==='ABCDE'||name==='A')outcomes[name].stress=replayOrders(bars,funding,list,{...rules,slip:0.0002},contract);
  }
  fs.writeFileSync(path.join(directory,'outcomes.json'),JSON.stringify(outcomes));
  console.log(year,Object.entries(outcomes).map(([key,x])=>[key,x.trades.length]));
}
if(require.main===module)runPeriod(process.argv[2],process.argv[3]);
module.exports={ranges};
