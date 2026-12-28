const FIVE_MINUTES = 300_000;
const HOUR = 3_600_000;
const BARS_PER_DAY = 288;
const FIB_LOOKBACK = 72;
const MACD_STOP_BARS = 6;

function ema(values, period) {
  const alpha = 2 / (period + 1);
  let average = values[0];
  return values.map(value => {
    average += alpha * (value - average);
    return average;
  });
}

function macdLine(bars) {
  const closes = bars.map(bar => bar[4]);
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  return fast.map((value, i) => value - slow[i]);
}

function macdHistogram(bars) {
  const line = macdLine(bars);
  const signal = ema(line, 9);
  return line.map((value, i) => value - signal[i]);
}

function hourlyEmaTrend(bars) {
  const hourlyCloses = bars.filter(bar => (bar[0] + FIVE_MINUTES) % HOUR === 0);
  const averages = ema(hourlyCloses.map(bar => bar[4]), 20);
  const trends = new Map();
  for (let i = 1; i < hourlyCloses.length; i++) {
    const [time, , , , close] = hourlyCloses[i];
    const slope = Math.sign(averages[i] - averages[i - 1]);
    if (slope !== 0 && Math.sign(close - averages[i]) === slope) {
      trends.set(time + FIVE_MINUTES, slope);
    }
  }
  return trends;
}

function fibonacciStop(bars, index) {
  const prior = bars.slice(index - FIB_LOOKBACK, index);
  let peak = 0;
  for (let i = 1; i < prior.length; i++) {
    if (prior[i][2] > prior[peak][2]) peak = i;
  }
  if (peak === 0 || prior.length - peak < 3) return null;

  const high = prior[peak][2];
  const low = Math.min(...prior.slice(0, peak).map(bar => bar[3]));
  const move = high - low;
  if (move / Math.abs(low) < 0.005) return null;

  const halfway = high - move * 0.5;
  const deep = high - move * 0.618;
  const [, open, , signalLow, close] = bars[index];
  return bars[index - 1][4] > halfway && signalLow <= halfway && signalLow >= deep &&
    close > halfway && close > open ? deep : null;
}

function createStructureSignal(name, warmup, dataset, direction = 1, filterHourlyTrend = false) {
  const history = [...warmup.slice(-BARS_PER_DAY), ...dataset];
  const hourlyTrend = filterHourlyTrend ? hourlyEmaTrend([...warmup, ...dataset]) : null;
  // Negating prices and swapping high and low mirrors the signal rules for shorts.
  const bars = direction === 1 ? history : history.map(([time, open, high, low, close]) =>
    [time, -open, -low, -high, -close]
  );
  const histogram = name === 'macd' ? macdHistogram(bars) : null;
  const ema20 = name === 'pullback' ? ema(bars.map(bar => bar[4]), 20) : null;

  return (offset, cutoff, firstSignalBar = 3) => {
    const first = BARS_PER_DAY + offset;
    const priorLow = name === 'liquidity'
      ? Math.min(...bars.slice(first - BARS_PER_DAY, first).map(bar => bar[3]))
      : null;
    for (let index = first + firstSignalBar; index < bars.length && bars[index][0] + FIVE_MINUTES <= cutoff; index++) {
      const [time, open, , low, close] = bars[index];
      if (hourlyTrend) {
        // At the signal close the current hour is usable only if it has just closed.
        const lastHourClose = Math.floor((time + FIVE_MINUTES) / HOUR) * HOUR;
        if (hourlyTrend.get(lastHourClose) !== direction) continue;
      }
      let stopLevel = null;
      if (name === 'liquidity') {
        if (bars[index - 1][4] > priorLow && low < priorLow && close > priorLow) stopLevel = low;
      } else if (name === 'macd') {
        if (histogram[index - 1] <= 0 && histogram[index] > 0) {
          stopLevel = Math.min(...bars.slice(index - MACD_STOP_BARS + 1, index + 1).map(bar => bar[3]));
        }
      } else if (name === 'pullback') {
        const level = ema20[index - 1];
        if (level > ema20[index - 3] && bars[index - 1][4] > level &&
            low <= level && close > level && close > open) {
          stopLevel = Math.min(...bars.slice(index - MACD_STOP_BARS + 1, index + 1).map(bar => bar[3]));
        }
      } else if (name === 'rolling-breakout') {
        const prior = bars.slice(index - MACD_STOP_BARS, index);
        if (close > Math.max(...prior.map(bar => bar[2]))) {
          stopLevel = Math.min(low, ...prior.slice(1).map(bar => bar[3]));
        }
      } else {
        stopLevel = fibonacciStop(bars, index);
      }
      if (stopLevel !== null) {
        // The recorded BTCUSDT perpetual prices use 0.10 USDT increments.
        const stop = direction * (Math.ceil(Number((stopLevel * 10).toFixed(8))) - 1) / 10;
        return { signalIndex: index - first, stop };
      }
    }
    return { signalIndex: -1 };
  };
}

module.exports = { createStructureSignal, ema, macdLine, macdHistogram };
