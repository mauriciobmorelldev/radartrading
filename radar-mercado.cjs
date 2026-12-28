const { ema, macdLine } = require('./btc-futures-signals.cjs');
const step = 300000;

function pivots(bars, field) {
  const points = [];
  const sign = field === 2 ? 1 : -1;
  for (let i = 2; i < bars.length - 2; i++) {
    if ([-2, -1, 1, 2].every(j => sign * (bars[i][field] - bars[i+j][field]) > 0)) {
      points.push({ i, price: bars[i][field], time: bars[i][0] });
    }
  }
  return points;
}

function context(bars) {
  const closes = bars.map(b => b[4]);
  const fast = ema(closes, 20);
  const slow = ema(closes, 50);
  const recent = bars.slice(-12);
  const high = Math.max(...recent.map(b => b[2]));
  const low = Math.min(...recent.map(b => b[3]));
  const spread = high - low;
  const slope = fast.at(-1) - fast.at(-4);
  const gap = fast.at(-1) - slow.at(-1);
  const side = Math.sign(gap);
  const direction = side * slope > spread * 0.035 && Math.abs(gap) > spread * 0.08 &&
    side * (closes.at(-1) - slow.at(-1)) > 0 ? side : 0;
  const flat = Math.abs(slope) <= spread * 0.07 && Math.abs(gap) <= spread * 0.25;
  return { direction, regime: direction > 0 ? 'Alcista' : direction < 0 ? 'Bajista' :
    flat ? 'Lateral' : 'Transición', high, low, mid: (high + low) / 2,
    fast: fast.at(-1), slow: slow.at(-1) };
}

function divergence(points, line, side, bars) {
  if (points.length < 2) return null;
  const [a,b] = points.slice(-2);
  if (bars.length - b.i > 14 || b.i - a.i > 36 || side * (b.price - a.price) >= 0 ||
      side * (line[b.i] - line[a.i]) <= 0) return null;
  if (bars.slice(b.i + 1).some(row => side * (row[side === 1 ? 3 : 2] - b.price) < 0)) return null;
  return { side, a, b };
}

function block(bars, side) {
  // A block has to exist before the retest candle opens.
  for (let i = bars.length - 2; i >= bars.length - 36; i--) {
    const [, open,,, close] = bars[i];
    const source = bars[i-1];
    const prior = bars.slice(i-20, i);
    const mean = prior.reduce((sum,b) => sum + Math.abs(b[4]-b[1]), 0) / 20;
    if (side * (close - open) <= mean * 1.5 || side * (source[4] - source[1]) >= 0) continue;
    const edge = Math.max(...prior.slice(-6).map(b => side * b[side === 1 ? 2 : 3]));
    if (side * close <= edge) continue;
    const stop = source[side === 1 ? 3 : 2];
    if (bars.slice(i+1).some(b => side * (b[4] - stop) < 0)) continue;
    return { time: source[0], low: source[3], high: source[2], side };
  }
  return null;
}

function analyze(bars) {
  if (bars.length < 240) throw Error('Historial insuficiente');
  const frames = [];
  const contexts = [];
  for (let i = 0; i < bars.length; i++) {
    const [time,open,high,low,close] = bars[i];
    if ((i && time !== bars[i-1][0]+step) || time % step ||
        ![time,open,high,low,close].every(Number.isFinite) || low <= 0 ||
        low > Math.min(open,close) || high < Math.max(open,close)) throw Error('Serie incompleta');
    if (i >= 2 && (time + step) % (3*step) === 0) {
      frames.push([time-2*step,bars[i-2][1],Math.max(high,bars[i-1][2],bars[i-2][2]),
        Math.min(low,bars[i-1][3],bars[i-2][3]),close]);
    }
    if (i >= bars.length - 20) contexts[i] = context(frames);
  }
  const now = contexts.at(-1);
  const last = bars.at(-1);
  const price = last[4];
  const highs = pivots(bars,2), lows = pivots(bars,3);
  const line = macdLine(bars);
  const signal = ema(line,9);
  const div = [divergence(lows,line,1,bars),divergence(highs,line,-1,bars)]
    .filter(Boolean).sort((a,b) => b.b.i - a.b.i)[0];
  const blocks = [block(bars,1),block(bars,-1)].filter(Boolean);
  const base = { ...now, price, time:last[0]+step, blocks, div, macd:line.at(-1),
    signal:signal.at(-1), histogram:line.slice(-80).map((value,i) => value-signal.at(i-80)),
    candles:bars.slice(-80), side:now.direction, confirmed:false };
  function result(pattern, next, extra={}) { return { ...base, pattern, next, ...extra }; }
  if (now.regime === 'Transición') {
    return result('Dirección indefinida','Esperar que la pendiente y las medias coincidan.');
  }

  // Anchor the range before the breakout, then require two separate closed candles.
  for (let i = bars.length-12; i < bars.length; i++) {
    const prior = contexts[i-1];
    if (prior.regime !== 'Lateral') continue;
    const side = bars[i][4] > prior.high ? 1 : bars[i][4] < prior.low ? -1 : 0;
    if (!side || now.direction === -side) continue;
    const edge = side === 1 ? prior.high : prior.low;
    if (side * (bars[i-1][4]-edge) > 0) continue;
    const after = bars.slice(i+1);
    if (after.some(b => side*(b[4]-edge) <= 0)) continue;
    const info = { side, level:edge, eventTime:bars[i][0], high:prior.high, low:prior.low, mid:prior.mid };
    const touch = after.findIndex(b => side*(b[side===1?3:2]-edge) <= 0);
    if (touch < 0) return result('Ruptura de rango','Esperar el retesteo del borde roto.',info);
    const trigger = after[touch][side===1?2:3];
    const broke = after.slice(touch+1).find(b=>side*(b[4]-trigger)>0);
    if (broke && broke !== last) break;
    return result('Ruptura y retroceso', broke ? 'El cierre superó el extremo del retesteo.' :
      'Esperar un cierre que supere el extremo del retesteo.', { ...info, trigger, confirmed:!!broke,
        invalidation: side === 1 ? Math.min(...after.slice(touch).map(b=>b[3])) :
          Math.max(...after.slice(touch).map(b=>b[2])) });
  }
  const side = now.direction;
  if (!side) return result('Rango sin ruptura','Esperar un cierre fuera del rango y su retesteo.');
  const location = side*(price-now.mid)<=0 && price>=now.low && price<=now.high;
  const zone = side === 1 ? 'inferior' : 'superior';
  const favorable = blocks.find(b=>b.side===side);
  const against = div?.side === -side;
  for (let i=bars.length-7;i<bars.length;i++) {
    const range = contexts[i-1];
    if (range.direction !== side) continue;
    const wick = bars[i][side===1?3:2];
    const reference = (side===1?lows:highs).findLast(p=>p.i+2<i && i-p.i<=36);
    if (!reference || side*(wick-reference.price)>=0 || side*(bars[i][4]-reference.price)<=0 ||
        side*(wick-range.mid)>0) continue;
    const after = bars.slice(i+1);
    if (after.some(b=>side*(b[side===1?3:2]-wick)<0)) continue;
    const trigger = side===1?Math.max(...bars.slice(i-3,i).map(b=>b[2])):Math.min(...bars.slice(i-3,i).map(b=>b[3]));
    if (side*(bars[i][4]-trigger)>0) continue;
    const broke = after.find(b=>side*(b[4]-trigger)>0);
    if (broke && broke!==last) break;
    const pivot = (side===1?highs:lows).filter(p=>p.i+2<i).slice(-2);
    const changed = pivot.length===2 && side*(pivot[1].price-pivot[0].price)<0 &&
      side*(price-pivot[1].price)>0 && side*(bars.at(-2)[4]-pivot[1].price)<=0;
    return result(changed?'Barrida y CHoCH':'Barrida de liquidez',
      !broke?'Esperar el quiebre de la estructura local.':!location?'El quiebre quedó fuera de la zona de entrada.':
      against?'Divergencia contraria. Esperar otra señal.':'Quiebre confirmado en la mitad '+zone+'.',
      { level:reference.price, trigger, invalidation:wick, eventTime:bars[i][0], confirmed:!!broke && location && !against });
  }
  if (!location) return result('Retroceso pendiente','Esperar que vuelva a la mitad '+zone+' del rango.');
  if (favorable && last[3]<=favorable.high && last[2]>=favorable.low) {
    const rejection = side*(price-(side===1?favorable.high:favorable.low))>0 && side*(price-last[1])>0;
    const aligned = side*(base.macd-base.signal)>0 || div?.side===side;
    const confirmed = rejection && aligned && !against;
    return result('Retesteo de order block', confirmed?'Rechazo del bloque con apoyo del MACD.':
      'Esperar rechazo del bloque y confirmación del MACD.', { confirmed, level:side===1?favorable.high:favorable.low,
        invalidation:side===1?Math.min(last[3],favorable.low):Math.max(last[2],favorable.high) });
  }
  return result('Retroceso en tendencia','Esperar barrida y quiebre, o rechazo de un bloque vigente.');
}
const contracts = {
  BTCUSDT: { tick:0.1, maker:0.0002, taker:0.0005 },
  XAUUSDT: { tick:0.01, maker:0, taker:0.0004 }
};
const rules = { orderMinutes:15, holdMinutes:60, multiple:2, slip:0.0001 };

function radar(bars, symbol) {
  const state = analyze(bars.slice(-450));
  if (!state.confirmed) return { ...state, plan:null };
  const { side, trigger, level, invalidation } = state;
  const { tick, maker, taker } = contracts[symbol];
  const units = Math.round((trigger ?? level) / tick);
  const stopUnits = Math.round(invalidation / tick) - side;
  const risk = side * (units - stopUnits);
  if (risk <= 0) throw Error('Stop inválido');
  const entry = +(units * tick).toFixed(2);
  const stop = +(stopUnits * tick).toFixed(2);
  const target = +((units + side * rules.multiple * risk) * tick).toFixed(2);
  const stopFill = stop * (1 - side * rules.slip);
  const netLoss = side * (entry - stopFill) + maker * entry + taker * stopFill;
  const netGain = side * (target - entry) - maker * (entry + target);
  return { ...state, plan:{ entry, stop, target, netRatio:netGain/netLoss,
    expires:state.time + rules.orderMinutes * 60000, holdMinutes:rules.holdMinutes } };
}
module.exports={analyze, radar, contracts, rules};
