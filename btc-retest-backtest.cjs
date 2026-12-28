const fs = require('node:fs');
const path = require('node:path');

const MINUTE = 60_000;
const TICK = 0.1;
const MAKER = 0.0002;
const TAKER = 0.0005;
const START = Date.parse('2025-05-13');
const RECENT = Date.parse('2026-09-13');
const END = Date.parse('2026-12-13');
const HOLD = 30;
const RETEST = 15;

function loadCandles(directory, columns = 5, start = START, end = END, symbol = 'BTCUSDT') {
  const files = fs.readdirSync(directory).filter(file =>
    file.startsWith(symbol + '-1m-') && file.endsWith('.csv'))
    .sort((a, b) => a.slice(0, -4).localeCompare(b.slice(0, -4)));
  const bars = files.flatMap(file => fs.readFileSync(path.join(directory, file), 'utf8').trim()
    .split(/\r?\n/).filter(line => /^\d/.test(line)).map(line => line.split(',', columns).map(Number)));
  // Daily supplements can precede the first candle of a partial monthly archive.
  if (bars.some((bar, i) => i && bar[0] < bars[i - 1][0])) bars.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < bars.length; i++) {
    const [t, o, h, l, c] = bars[i];
    if (!bars[i].every(Number.isFinite) || t % MINUTE || l <= 0 ||
        h < Math.max(o, c) || l > Math.min(o, c) || (i && t - bars[i - 1][0] !== MINUTE)) {
      throw new Error('Invalid or missing candle at ' + new Date(t).toISOString());
    }
  }
  if (!bars.length || bars[0][0] >= start || bars.at(-1)[0] + MINUTE < end) {
    throw new Error('Missing warmup or requested coverage');
  }
  return bars;
}

function aggregate(bars, index, count) {
  const candles = bars.slice(index - count + 1, index + 1);
  return [
    candles[0][0], candles[0][1], Math.max(...candles.map(bar => bar[2])),
    Math.min(...candles.map(bar => bar[3])), candles.at(-1)[4]
  ];
}

function marketStructure() {
  const recent = [];
  const highs = [];
  const lows = [];
  return {
    update(bar) {
      recent.push(bar);
      if (recent.length < 5) return;
      const pivot = recent[2];
      const neighbors = recent.filter(other => other !== pivot);
      if (neighbors.every(other => other[2] < pivot[2])) highs.push(pivot);
      if (neighbors.every(other => other[3] > pivot[3])) lows.push(pivot);
      recent.shift();
    },
    setup() {
      if (highs.length < 2 || lows.length < 2) return null;
      const higherHigh = highs.at(-1)[2] > highs.at(-2)[2];
      const higherLow = lows.at(-1)[3] > lows.at(-2)[3];
      const lowerHigh = highs.at(-1)[2] < highs.at(-2)[2];
      const lowerLow = lows.at(-1)[3] < lows.at(-2)[3];
      if (higherHigh && higherLow) return { side: 1, level: lows.at(-1)[3], pivot: lows.at(-1)[0] };
      if (lowerHigh && lowerLow) return { side: -1, level: highs.at(-1)[2], pivot: highs.at(-1)[0] };
      return null;
    }
  };
}

function collectSignals(bars, sweepMinutes, retestMinutes, retestWindow = RETEST) {
  const structure = marketStructure();
  const used = new Set();
  const signals = [];
  let setup;
  let pending;
  for (let i = 0; i < bars.length - HOLD - 3; i++) {
    const end = bars[i][0] + MINUTE;
    const previousSetup = setup;
    if (end % (15 * MINUTE) === 0 && i >= 14) {
      structure.update(aggregate(bars, i, 15));
      setup = structure.setup();
    }
    if (!setup || !previousSetup || setup.side !== previousSetup.side || setup.pivot !== previousSetup.pivot) {
      pending = undefined;
      continue;
    }
    const { side, level, pivot } = setup;
    const key = side + ':' + pivot;
    const wickAt = bar => bar[side === 1 ? 3 : 2];
    const isInside = bar => side * (bar[4] - level) > 0;
    if (pending && (pending.key !== key || end > pending.expires)) pending = undefined;

    if (pending && end % (retestMinutes * MINUTE) === 0) {
      const bar = aggregate(bars, i, retestMinutes);
      if (side * (wickAt(bar) - pending.wick) < 0 || !isInside(bar)) {
        pending = undefined;
      } else if (side * (wickAt(bar) - level) <= 0) {
        if (end >= START && end < END) {
          signals.push({ index: i + 1, time: end, side, level, stop: pending.wick - side * TICK });
        }
        used.add(key);
        pending = undefined;
      }
    }
    if (!pending && !used.has(key) && end % (sweepMinutes * MINUTE) === 0) {
      const bar = aggregate(bars, i, sweepMinutes);
      if (side * (wickAt(bar) - level) < 0 && isInside(bar)) {
        pending = { key, wick: wickAt(bar), expires: end + retestWindow * MINUTE };
      }
    }
  }
  return signals;
}

function fillEntry(bars, signal, passive, orderMinutes = 3, strictFill = false) {
  const { index, side, level, stop } = signal;
  if (side * (bars[index][1] - level) <= 0) return null;
  if (!passive) return { index, raw: bars[index][1], intrabar: false };
  for (let i = index; i < index + orderMinutes; i++) {
    const [, open, high, low] = bars[i];
    // A resting order crossed by a gap fills before the protective stop is checked.
    if (!strictFill && side * (open - stop) <= 0) return null;
    if (side * (open - level) < 0 || (!strictFill && open === level)) {
      return { index: i, raw: level, intrabar: false };
    }
    if (side * ((side === 1 ? low : high) - level) <= -(signal.tick ?? TICK) / 2) {
      return { index: i, raw: level, intrabar: true };
    }
  }
  return null;
}

function exits(bars, fill, side, stop, target, holdMinutes = HOLD, tick = TICK) {
  const last = fill.index + holdMinutes - 1;
  for (let i = fill.index; i <= last; i++) {
    const [, open, high, low, close] = bars[i];
    const entryInsideBar = i === fill.index && fill.intrabar;
    const stopHit = side * ((side === 1 ? low : high) - stop) <= 0;
    const targetPassed = side * ((side === 1 ? high : low) - target) >= tick / 2;
    if (!entryInsideBar && side * (open - stop) <= 0) return { i, raw: open, reason: 'stop', ambiguous: false };
    if (!entryInsideBar && side * (open - target) >= tick / 2) return { i, raw: target, reason: 'target', ambiguous: false };
    if (stopHit) return { i, raw: stop, reason: 'stop', ambiguous: targetPassed && !entryInsideBar };
    if (!entryInsideBar && targetPassed) return { i, raw: target, reason: 'target', ambiguous: false };
    if (i === last) return { i, raw: close, reason: 'time', ambiguous: false };
  }
}

function simulate(bars, signals, multiple, execution, fundingTimes) {
  const {
    passive, allTaker, feeDiscount = 1, slip = 0, maxFeeToRisk = Infinity,
    holdMinutes = HOLD, fundingWindow = holdMinutes, orderMinutes = 3
  } = execution;
  const entryFee = passive ? MAKER : TAKER;
  const trades = [];
  let available = 0;
  let skippedFunding = 0;
  let unfilled = 0;
  let rejectedForFee = 0;
  for (const signal of signals) {
    if (signal.index < available) continue;
    const latestExit = signal.time + (fundingWindow + (passive ? orderMinutes - 1 : 0)) * MINUTE;
    if (latestExit > END) continue;
    if (fundingTimes.some(time => time >= signal.time && time <= latestExit)) {
      skippedFunding++;
      continue;
    }
    const { side, stop } = signal;
    const quote = passive ? signal.level : bars[signal.index][1];
    // Estimate the cost from the entry quote and planned stop before evaluating fills.
    const plannedRisk = side * (quote - stop);
    if (plannedRisk <= 0) continue;
    const plannedFees = feeDiscount * (quote * entryFee + stop * TAKER);
    const feeToRisk = plannedFees / plannedRisk;
    if (feeToRisk > maxFeeToRisk) {
      rejectedForFee++;
      continue;
    }
    const fill = fillEntry(bars, signal, passive, orderMinutes, execution.strictFill);
    if (!fill) {
      if (passive) {
        unfilled++;
        available = signal.index + orderMinutes;
      }
      continue;
    }
    const entry = fill.raw * (1 + (passive ? 0 : side * slip));
    const risk = side * (entry - stop);
    if (risk <= 0) continue;
    const idealTarget = entry + side * multiple * risk;
    const tick = signal.tick ?? TICK;
    const units = side * idealTarget / tick;
    const target = side * Math.ceil(units - (signal.tick ? 1e-7 : 0)) * tick;
    const exit = exits(bars, fill, side, stop, target, holdMinutes, tick);
    const restingTarget = exit.reason === 'target' && !allTaker;
    const exitPrice = exit.raw * (1 - (restingTarget ? 0 : side * slip));
    const gross = side * (exitPrice - entry);
    const fee = feeDiscount * (entry * entryFee + exitPrice * (restingTarget ? MAKER : TAKER));
    trades.push({
      time: signal.time, side, reason: exit.reason, ambiguous: exit.ambiguous,
      entry, stop, target, exit: exitPrice, gross: gross / entry, fee: fee / entry,
      net: (gross - fee) / entry, netR: (gross - fee) / risk, risk: risk / entry, feeToRisk
    });
    available = exit.i + 1;
  }
  return { trades, skippedFunding, unfilled, rejectedForFee };
}

function summary(trades) {
  const n = trades.length;
  const avg = key => +(10000 * trades.reduce((total, row) => total + row[key], 0) / n).toFixed(3);
  const percent = count => +(100 * count / n).toFixed(2);
  return {
    n, grossBps: avg('gross'), feeBps: avg('fee'), netBps: avg('net'),
    meanNetR: +(trades.reduce((total, row) => total + row.netR, 0) / n).toFixed(3),
    netWinPct: percent(trades.filter(row => row.net > 0).length),
    tpPct: percent(trades.filter(row => row.reason === 'target').length),
    medianStopBps: +(10000 * (trades.map(row => row.risk).sort((a, b) => a - b)[Math.floor(n / 2)] ?? NaN)).toFixed(3),
    ambiguous: trades.filter(row => row.ambiguous).length
  };
}

function loadFundingTimes(directory) {
  return [...new Set(fs.readdirSync(directory).filter(file => /^BTCUSDT-fundingRate-.*\.csv$/.test(file))
    .flatMap(file => fs.readFileSync(path.join(directory, file), 'utf8').trim().split(/\r?\n/)
      .filter(line => /^\d/.test(line)).map(line => Math.floor(Number(line.split(',')[0]) / MINUTE) * MINUTE)))];
}

function runCostFilter(bars, fundingTimes) {
  const signals = collectSignals(bars, 5, 1);
  const executions = { market: {}, marketSlip: { slip: 0.0001 }, passive: { passive: true } };
  const result = [];
  for (const cap of [null, 1, 0.75, 0.5, 1 / 3, 0.25]) {
    for (const multiple of [1, 3]) {
      for (const [kind, execution] of Object.entries(executions)) {
        const { trades, rejectedForFee } = simulate(bars, signals, multiple,
          { ...execution, maxFeeToRisk: cap ?? Infinity }, fundingTimes);
        if (cap !== null && trades.some(trade => trade.feeToRisk > cap)) {
          throw new Error('Trade exceeds the pre-entry fee cap');
        }
        result.push({
          cap, multiple, kind, rejectedForFee,
          full: summary(trades),
          previous: summary(trades.filter(trade => trade.time < RECENT)),
          recent: summary(trades.filter(trade => trade.time >= RECENT))
        });
      }
    }
  }
  return { first: START, recentStart: RECENT, endExclusive: END, signals: signals.length, result };
}

function runHoldingTimes(bars, fundingTimes) {
  const signals = collectSignals(bars, 5, 1);
  const slip = 0.0001;
  const maxFeeToRisk = 0.5;
  const result = [];
  for (const holdMinutes of [15, 30, 60]) {
    for (const multiple of [1, 3]) {
      for (const fundingWindow of new Set([holdMinutes, 60])) {
        const { trades, rejectedForFee, skippedFunding } = simulate(bars, signals, multiple,
          { slip, maxFeeToRisk, holdMinutes, fundingWindow }, fundingTimes);
        result.push({
          holdMinutes, multiple, fundingWindow, rejectedForFee, skippedFunding,
          full: summary(trades),
          previous: summary(trades.filter(trade => trade.time < RECENT)),
          recent: summary(trades.filter(trade => trade.time >= RECENT)),
          targets: trades.filter(trade => trade.reason === 'target').length,
          stops: trades.filter(trade => trade.reason === 'stop').length,
          timedExits: trades.filter(trade => trade.reason === 'time').length
        });
      }
    }
  }
  return { first: START, recentStart: RECENT, endExclusive: END, slip, maxFeeToRisk, result };
}

if (require.main === module) {
  const directory = process.argv[2];
  const bars = loadCandles(directory);
  const archiveFunding = loadFundingTimes(directory);
  if (archiveFunding.length < 1600) throw new Error('Missing monthly funding archives');
  for (let time = Date.parse('2026-12-01'); time < END; time += 8 * 60 * MINUTE) archiveFunding.push(time);
  if (process.argv[3] === '--cost-filter') {
    console.log(JSON.stringify(runCostFilter(bars, archiveFunding), null, 2));
    process.exit(0);
  }
  if (process.argv[3] === '--holding-times') {
    console.log(JSON.stringify(runHoldingTimes(bars, archiveFunding), null, 2));
    process.exit(0);
  }
  const modes = [[5, 5, RETEST], [5, 1, RETEST], [1, 1, RETEST], [5, 1, 3]];
  const executions = {
    market: {}, taker: { allTaker: true }, bnb: { feeDiscount: 0.9 },
    marketSlip: { slip: 0.0001 }, passive: { passive: true }, passiveSlip: { passive: true, slip: 0.0001 }
  };
  const result = [];
  for (const [sweep, retest, retestWindow] of modes) {
    const signals = collectSignals(bars, sweep, retest, retestWindow);
    for (const multiple of [1, 3]) {
      for (const [kind, execution] of Object.entries(executions)) {
        const { trades, skippedFunding, unfilled } = simulate(bars, signals, multiple, execution, archiveFunding);
        const recent = trades.filter(trade => trade.time >= RECENT);
        const previous = trades.filter(trade => trade.time < RECENT);
        result.push({
          sweep, retest, retestWindow, multiple, kind, signals: signals.length, skippedFunding, unfilled,
          full: summary(trades), previous: summary(previous), recent: summary(recent),
          longs: summary(trades.filter(trade => trade.side === 1)),
          shorts: summary(trades.filter(trade => trade.side === -1))
        });
        if (process.argv[3] && sweep === 5 && retest === 1 && retestWindow === RETEST &&
            ['market', 'passive'].includes(kind)) {
          const fields = ['time', 'side', 'entry', 'stop', 'target', 'exit', 'reason', 'gross', 'fee', 'net', 'netR', 'ambiguous'];
          const lines = trades.map(trade => fields.map(field => field === 'time'
            ? new Date(trade.time).toISOString() : trade[field]).join(','));
          fs.writeFileSync(path.join(process.argv[3], `btc-retest-${multiple}R-${kind}.csv`),
            [fields.join(','), ...lines].join('\n') + '\n');
        }
      }
    }
  }
  console.log(JSON.stringify({ candles: bars.length, first: bars[0][0], last: bars.at(-1)[0], result }, null, 2));
}

module.exports = { loadCandles, loadFundingTimes, collectSignals, fillEntry, exits, simulate, summary };
