const { fillEntry, exits, summary } = require('./btc-retest-backtest.cjs');
const day = 86400000;

function replayOrders(minutes, funding, selected, execution, contract) {
  const { maker, taker, tick } = contract;
  const { slip, orderMinutes, holdMinutes } = execution;
  const trades = [];
  let available = 0;
  let fillDay = -1;
  let fillsToday = 0;
  for (const order of selected) {
    if (order.index<available) continue;
    if (Math.floor(order.time/day)===fillDay && fillsToday>=execution.dailyLimit) continue;
    const { side, level, stop, target } = order;
    const fill = fillEntry(minutes,order,true,orderMinutes,true);
    if (!fill) {
      available = order.index + orderMinutes;
      continue;
    }
    const exit = exits(minutes,fill,side,stop,target,holdMinutes,tick);
    const date = Math.floor(minutes[fill.index][0]/day);
    if (date !== fillDay) { fillDay = date; fillsToday = 0; }
    fillsToday++;
    available = exit.i + 1;
    const limit = exit.reason==='target';
    const price = exit.raw*(1-(limit?0:side*slip));
    const fee = level*maker + price*(limit?maker:taker);
    let carry = 0;
    for(let j=fill.index+1;j<=exit.i;j++) carry+=side*(funding.get(minutes[j][0])??0);
    const gross = side*(price-level);
    const net = gross-fee-carry;
    trades.push({ ...order, filled:minutes[fill.index][0], closed:minutes[exit.i][0],
      reason:exit.reason, ambiguous:exit.ambiguous, price, gross:gross/level, fee:fee/level,
      funding:carry/level, net:net/level, risk:Math.abs(level-stop)/level, netR:net/Math.abs(level-stop) });
  }
  return trades;
}
function report(trades, from, until) {
  const sample=trades.filter(t=>t.filled>=from && t.filled<until);
  const counts=new Map();
  for (const trade of sample) {
    const key=Math.floor(trade.filled/day);
    counts.set(key,(counts.get(key)??0)+1);
  }
  const days=(until-from)/day;
  return { ...summary(sample), days, perDay:sample.length/days, active:counts.size,
    twiceOrMore:[...counts.values()].filter(v=>v>=2).length };
}

module.exports = { replayOrders, report };
