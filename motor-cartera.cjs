const MINUTE = 60000
const DAY = 1440 * MINUTE
const SLIP = .0002
const MAKER = .0002
const TAKER = .0005
const artDay = time => Math.floor((time - 180 * MINUTE) / DAY)
const weekOf = time => Math.floor((time + 3 * DAY) / (7 * DAY))
const stopCost = ({ L, R, s }) => {
 const stop = (L - s * R) * (1 - s * SLIP)
 return s * (L - stop) + MAKER * L + TAKER * stop
}

function simulatePortfolio(ordered, market, start, end, config) {
 const barAt = market
 let balance = 250, peak = 250, equityPeak = 250, dd = 0, minute = start
 let date = NaN, opening = balance, best = 0, count = 0, paused = false
 const active = [], trades = [], events = [], winners = new Set(), weekly = new Map()
 const skips = { position: 0, duplicate: 0, size: 0, pause: 0, parent: 0, context: 0 }
 function roll(t) {
  const d = artDay(t)
  if (date === d) return
  date = d
  opening = balance
  count = 0
  best = 0
  paused = false
 }
 const weeklyLimit=source=>config.weeklyLimits?.[source]??(source==='Manual + K'?8:Infinity)
 const weeklyKey=(source,t)=>source+'/'+weekOf(t)
 function floor() {
  if (!config.protect || best < .005) return -config.dailyLoss
  return best >= .02 ? .015 : best >= .01 ? .005 : 0
 }
 function emit(type, p, at, extra = {}) {
  if (!config.events) return
  const { t, source, id, L, R, s, target, until } = p.x
  events.push({ type, at, t, source, id, L, stop: L - s * R, s, target, until, qty: p.qty, risk:p.allocated, ...extra })
 }
 function advance(t) {
  while (active.length && minute < t) {
   roll(minute)
   const bar = barAt(minute)
   let bestOpen = 0, worstOpen = 0
   for (let i = active.length - 1; i >= 0; i--) {
    const p = active[i], { x, qty } = p
    if (!p.open) {
     if (x.cancelAt === minute) {
      emit('Cancelada', p, minute + MINUTE, {reason:'Cruce antes de la demora mínima'})
      active.splice(i, 1)
      continue
     }
     if (minute >= x.until) {
      emit('Vencida', p, x.until)
      active.splice(i, 1)
      continue
     }
     if (minute !== x.fill) continue
     p.open = true
     count++
     if (Number.isFinite(weeklyLimit(x.source))) {
      const w=weeklyKey(x.source,minute)
      weekly.set(w,(weekly.get(w)||0)+1)
     }
     emit('Entrada', p, minute + MINUTE)
    }
    if (minute > x.fill) p.funding += x.s * (bar.funding || 0)
    if (minute === x.closed) {
     const pnl = qty * x.net
     balance += pnl
     if (pnl > 0) winners.add(x)
     trades.push({ source: x.source, id: x.id, signal: x.t, entry: x.fill, close: minute, qty, pnl, balance, L:x.L, s:x.s, initialStop:x.L-x.s*x.R, target:x.plan?.target??x.target,
      exit:x.plan?.exit, reason:x.plan?.reason, fees:qty*(x.feePerUnit??0), slippage:qty*(x.slipPerUnit??0), funding:qty*(x.fundingPerUnit??0) })
     emit('Cierre', p, minute + MINUTE, { pnl })
     active.splice(i, 1)
     continue
    }
    const mark = value => {
     const exit = value * (1 - x.s * SLIP)
     return qty * (x.s * (exit - x.L) - MAKER * x.L - TAKER * exit - p.funding)
    }
    const high = minute === x.fill ? bar.close : x.s > 0 ? bar.high : bar.low
    const low = x.s > 0 ? bar.low : bar.high
    bestOpen += mark(high)
    worstOpen += mark(low)
   }
   peak = Math.max(peak, balance)
   equityPeak = Math.max(equityPeak, balance, balance + bestOpen)
   dd = Math.max(dd, 1 - (balance + worstOpen) / equityPeak, 1 - balance / equityPeak)
   const gain = balance / opening - 1
   best = Math.max(best, gain)
   if (gain <= floor() || config.dailyTarget && best >= config.dailyTarget) {
    paused = true
    for (let i = active.length - 1; i >= 0; i--) {
     if (active[i].open) continue
     emit('Cancelada', active[i], minute + MINUTE)
     active.splice(i, 1)
    }
   }
   minute += MINUTE
  }
  minute = t
 }
 const priority = new Map(config.sources.map((source, i) => [source, i]))
 function rank(x) {
  let value = -priority.get(x.source)
  if (config.routing === 'regime' || config.routing === 'rolling') {
   if (x.source === 'Manual + K' && (x.id === 'K' || x.market === 'Rango')) value += 4
   if (x.source === 'Ganadora' && x.market === 'Tendencia') value += 4
   if (x.source === 'CS' && x.market === 'Expansión') value += 4
  }
  if (config.routing === 'rolling') value += Math.max(-5, Math.min(5, 12 * x.history))
  return value
 }
 for (let offset = 0; offset < ordered.length;) {
  const t = ordered[offset].t
  if (t > end || t === end && !config.includeCurrent) break
  let next = offset + 1
  while (ordered[next]?.t === t) next++
  const pool = ordered.slice(offset, next).filter(x => priority.has(x.source))
  offset = next
  if (t < start || !pool.length) continue
  advance(t)
  roll(t)
  pool.sort((a,b) => rank(b) - rank(a))
  for (const x of pool) {
   if (config.free && x.source===config.free && (active.length||count)) continue
   if (paused || count + active.filter(p => !p.open).length >= config.dailyMax) { skips.pause++; continue }
   if ((weekly.get(weeklyKey(x.source,t)) || 0) >= weeklyLimit(x.source)) { skips.pause++; continue }
   if (x.parent && !active.some(p => p.x === x.parent && p.open) || x.previous && !winners.has(x.previous)) { skips.parent++; continue }
   if (active.some(p => p.x.s === x.s && (p.x.id === x.id || Math.abs(p.x.L / x.L - 1) < .0001))) { skips.duplicate++; continue }
   if (active.length >= config.slots || active.some(p => p.x.s !== x.s)) { skips.position++; continue }
   if (config.gate && x.history < -.18 && x.sample >= 20) { skips.context++; continue }
   const riskUsed = active.reduce((a,p) => a + p.qty * p.unit, 0)
   const notional = active.reduce((a,p) => a + p.qty * p.x.L, 0)
   const unit = stopCost(x)
   const requested = config.risk(x, { balance, peak, opening, unit }) * config.scale
   const available = Math.min(requested * balance, balance * config.sharedRisk - riskUsed, balance - opening * (1 + floor()) - riskUsed)
   const qty = Math.floor(1000 * Math.min(available / unit, (balance * 5 - notional) / x.L)) / 1000
   if (qty * x.L < 50 || !Number.isFinite(qty)) { skips.size++; continue }
   const p = { x, qty, unit, allocated: available / balance, open: false, funding: 0 }
   active.push(p)
   emit('Señal', p, t)
  }
 }
 advance(end)
 return { balance, dd, trades, active, skips, events }
}

module.exports = { simulatePortfolio, artDay, stopCost, MINUTE, DAY }
