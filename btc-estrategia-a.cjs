const { contracts, rules } = require('./radar-mercado.cjs');
const contract = contracts.BTCUSDT;

// Use only the last completed radar context, before the candle being evaluated.
function earlier(bars, first, contexts, interval, lookback) {
  const signals = [];
  const history = [];
  let pending;
  for (let i=first-interval*lookback;i+interval+75<=bars.length;i+=interval) {
    const group=bars.slice(i,i+interval);
    const high=Math.max(...group.map(b=>b[2]));
    const low=Math.min(...group.map(b=>b[3]));
    const close=group.at(-1)[4];
    const ctx=contexts.get(i-i%5);
    if (ctx) {
      const index=i+interval;
      const time=bars[index][0];
      const top=Math.max(...history.map(b=>b.high));
      const bottom=Math.min(...history.map(b=>b.low));
      if (pending) {
        const {side,edge}=pending;
        if (index>pending.until || ctx.side===-side || side*(close-edge)<=0) pending=null;
        else if (side*(side===1?low-edge:high-edge)<=0) {
          signals.push({ time,index,side,level:edge,close,pattern:'Ruptura y retroceso',
            stop:(side===1?low:high)-side*contract.tick,tick:contract.tick });
          pending=null;
        }
      }
      if (ctx.flat && !pending && (close>top || close<bottom)) {
        const side=close>top?1:-1;
        pending={side,edge:side===1?top:bottom,until:index+12*interval};
      }
      if (ctx.side && signals.at(-1)?.index!==index) {
        const side=ctx.side;
        const wick=side===1?low:high;
        const edge=side===1?bottom:top;
        if (side*(wick-edge)<0 && side*(close-edge)>0 && side*(close-ctx.mid)<=0) {
          signals.push({time,index,side,level:edge,close,pattern:'Barrida de liquidez',
            stop:wick-side*contract.tick,tick:contract.tick});
        }
      }
    }
    history.push({high,low});
    if(history.length>lookback)history.shift();
  }
  return signals;
}

function ordersFor(signals, entry, stopFactor, multiple) {
  const orders=[];
  for(const s of signals) {
    const quote=entry==='nivel'?s.level:(s.level+s.close)/2;
    const units=s.side*Math.floor(s.side*quote*10+1e-6);
    const distance=Math.round(s.side*(units-s.stop*10)*stopFactor);
    if(distance<1)continue;
    const targetUnits=units+s.side*Math.round(multiple*distance);
    orders.push({...s,level:units/10,stop:(units-s.side*distance)/10,target:targetUnits/10});
  }
  return orders;
}


function strategyA(bars, first, contexts) {
  const signals = earlier(bars, first, contexts, 3, 12);
  return ordersFor(signals, 'mitad', 0.75, 3).filter(order =>
    contract.maker * order.level + (contract.taker + rules.slip) * order.stop <=
    0.5 * Math.abs(order.level - order.stop));
}

module.exports = { strategyA, earlier, ordersFor };
