import crypto from 'node:crypto';
import type { ExchangeId, GeminiStrategyRow, Order, ScannerRow, StrategyMatchRow } from '../src/types.ts';
import type { StoredExchangeAccount } from './storage.ts';
import { addOrderNote, recordNetworkDown, recordNetworkRestored } from './storage.ts';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function normalizeSymbol(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
  if (!clean) return 'BTC/USDT';
  if (clean.includes('/')) return clean;
  if (clean.endsWith('USDT') && clean.length > 4) {
    return `${clean.slice(0, -4)}/USDT`;
  }
  return `${clean}/USDT`;
}

export function toExchangePair(symbol: string, exchange: ExchangeId): string {
  const norm = normalizeSymbol(symbol);
  const [base, quote] = norm.split('/');
  if (exchange === 'okx') return `${base}-${quote}`;
  return `${base}${quote}`;
}

export function computeRsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gain += diff;
    else loss -= diff;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(diff, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-diff, 0)) / period;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

async function fetchJson(url: string, init?: RequestInit, endpointLabel = 'exchange'): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${txt.slice(0, 140)}`);
    }
    const data = await res.json();
    recordNetworkRestored();
    return data;
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'Request timeout (9s)' : String(err?.message || err);
    if (/fetch|timeout|ECONN|ENOTFOUND|network|abort/i.test(msg)) {
      recordNetworkDown(endpointLabel, msg);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTickerPrice(
  exchange: ExchangeId,
  symbol: string,
  testnet = false
): Promise<number> {
  const pair = toExchangePair(symbol, exchange);
  try {
    if (exchange === 'binance') {
      const host = testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
      const d = await fetchJson(`${host}/api/v3/ticker/price?symbol=${pair}`, undefined, 'binance');
      return Number(d.price);
    }
    if (exchange === 'bybit') {
      const host = testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
      const d = await fetchJson(`${host}/v5/market/tickers?category=spot&symbol=${pair}`, undefined, 'bybit');
      return Number(d?.result?.list?.[0]?.lastPrice);
    }
    if (exchange === 'okx') {
      const d = await fetchJson(`https://www.okx.com/api/v5/market/ticker?instId=${pair}`, undefined, 'okx');
      return Number(d?.data?.[0]?.last);
    }
    if (exchange === 'mexc') {
      const d = await fetchJson(`https://api.mexc.com/api/v3/ticker/price?symbol=${pair}`, undefined, 'mexc');
      return Number(d.price);
    }
  } catch (primaryErr) {
    // Fallback to Binance public price if another exchange is unreachable, only if non-testnet
    if (exchange !== 'binance') {
      try {
        const fallbackPair = toExchangePair(symbol, 'binance');
        const d = await fetchJson(`https://api.binance.com/api/v3/ticker/price?symbol=${fallbackPair}`, undefined, 'binance');
        return Number(d.price);
      } catch {
        throw primaryErr;
      }
    }
    throw primaryErr;
  }
  throw new Error(`Unsupported exchange ${exchange}`);
}

export async function fetchKlines(
  exchange: ExchangeId,
  symbol: string,
  interval = '15m',
  limit = 100,
  startTimeMs?: number,
  testnet = false
): Promise<Candle[]> {
  const pair = toExchangePair(symbol, exchange);
  if (exchange === 'binance') {
    const host = testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
    const st = startTimeMs ? `&startTime=${startTimeMs}` : '';
    const d = await fetchJson(
      `${host}/api/v3/klines?symbol=${pair}&interval=${interval}&limit=${limit}${st}`,
      undefined,
      'binance'
    );
    return (d as any[]).map((x) => ({
      time: Math.floor(Number(x[0]) / 1000),
      open: Number(x[1]),
      high: Number(x[2]),
      low: Number(x[3]),
      close: Number(x[4]),
      volume: Number(x[5]),
    }));
  }
  if (exchange === 'bybit') {
    const map: Record<string, string> = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D' };
    const host = testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
    const st = startTimeMs ? `&start=${startTimeMs}` : '';
    const d = await fetchJson(
      `${host}/v5/market/kline?category=spot&symbol=${pair}&interval=${map[interval] || '15'}&limit=${limit}${st}`,
      undefined,
      'bybit'
    );
    return ((d?.result?.list || []) as any[])
      .map((x) => ({
        time: Math.floor(Number(x[0]) / 1000),
        open: Number(x[1]),
        high: Number(x[2]),
        low: Number(x[3]),
        close: Number(x[4]),
        volume: Number(x[5]),
      }))
      .reverse();
  }
  if (exchange === 'okx') {
    const map: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D' };
    const d = await fetchJson(
      `https://www.okx.com/api/v5/market/candles?instId=${pair}&bar=${map[interval] || '15m'}&limit=${Math.min(limit, 100)}`,
      undefined,
      'okx'
    );
    return ((d?.data || []) as any[])
      .map((x) => ({
        time: Math.floor(Number(x[0]) / 1000),
        open: Number(x[1]),
        high: Number(x[2]),
        low: Number(x[3]),
        close: Number(x[4]),
        volume: Number(x[5]),
      }))
      .reverse();
  }
  // mexc
  const mapMexc: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '60m', '4h': '4h', '1d': '1d' };
  const d = await fetchJson(
    `https://api.mexc.com/api/v3/klines?symbol=${pair}&interval=${mapMexc[interval] || '15m'}&limit=${limit}`,
    undefined,
    'mexc'
  );
  return (d as any[]).map((x) => ({
    time: Math.floor(Number(x[0]) / 1000),
    open: Number(x[1]),
    high: Number(x[2]),
    low: Number(x[3]),
    close: Number(x[4]),
    volume: Number(x[5]),
  }));
}

function emaSeries(a: number[], period: number): number[] {
  if (!a.length) return [];
  const k = 2 / (period + 1);
  const out = [a[0]];
  for (let i = 1; i < a.length; i++) out.push(a[i] * k + out[i - 1] * (1 - k));
  return out;
}

function rsiSeries(a: number[], period = 14): number[] {
  if (a.length <= period) return a.map(() => NaN);
  let g = 0;
  let l = 0;
  for (let i = 1; i <= period; i++) {
    const d = a[i] - a[i - 1];
    g += Math.max(d, 0);
    l += Math.max(-d, 0);
  }
  g /= period;
  l /= period;
  const out = Array<number>(period).fill(NaN);
  out.push(l === 0 ? 100 : 100 - 100 / (1 + g / l));
  for (let i = period + 1; i < a.length; i++) {
    const d = a[i] - a[i - 1];
    g = (g * (period - 1) + Math.max(d, 0)) / period;
    l = (l * (period - 1) + Math.max(-d, 0)) / period;
    out.push(l === 0 ? 100 : 100 - 100 / (1 + g / l));
  }
  return out;
}

function smaSeries(a: number[], period: number): number[] {
  return a.map((_, i) =>
    i + 1 < period ? NaN : a.slice(i - period + 1, i + 1).reduce((x, y) => x + y, 0) / period
  );
}

function smoothedHa(c: Candle[]) {
  const eo = emaSeries(c.map((x) => x.open), 10);
  const eh = emaSeries(c.map((x) => x.high), 10);
  const el = emaSeries(c.map((x) => x.low), 10);
  const ec = emaSeries(c.map((x) => x.close), 10);
  const hc: number[] = [];
  const ho: number[] = [];
  for (let i = 0; i < c.length; i++) {
    hc[i] = (eo[i] + eh[i] + el[i] + ec[i]) / 4;
    ho[i] = i === 0 ? (eo[i] + ec[i]) / 2 : (ho[i - 1] + hc[i - 1]) / 2;
  }
  return { o: emaSeries(ho, 10), c: emaSeries(hc, 10) };
}

function pivotLows(c: Candle[]): number[] {
  const out: number[] = [];
  for (let i = Math.max(2, c.length - 45); i < c.length - 2; i++) {
    if (
      c[i].low < c[i - 1].low &&
      c[i].low < c[i - 2].low &&
      c[i].low <= c[i + 1].low &&
      c[i].low <= c[i + 2].low
    ) {
      out.push(i);
    }
  }
  return out;
}

function pivotHighs(c: Candle[]): number[] {
  const out: number[] = [];
  for (let i = Math.max(2, c.length - 45); i < c.length - 2; i++) {
    if (
      c[i].high > c[i - 1].high &&
      c[i].high > c[i - 2].high &&
      c[i].high >= c[i + 1].high &&
      c[i].high >= c[i + 2].high
    ) {
      out.push(i);
    }
  }
  return out;
}

const isGreen = (x: Candle) => x.close > x.open;
const isRed = (x: Candle) => x.close < x.open;
const pctDiff = (a: number, b: number) => ((a - b) / b) * 100;
const fmtNum = (n: number | null | undefined, d = 2) =>
  typeof n === 'number' && Number.isFinite(n) ? n.toFixed(d) : '—';

function evaluateHtmlStrategies(
  symbol: string,
  exchange: ExchangeId,
  price: number,
  data: { h1: Candle[]; m30: Candle[]; h4: Candle[]; d1: Candle[] }
): StrategyMatchRow[] {
  const out: StrategyMatchRow[] = [];
  const { h1: h, m30: m, h4: q, d1: d } = data;
  if (h.length < 35 || m.length < 35 || q.length < 10 || d.length < 20) return out;

  const hc = h.slice(0, -1);
  const mc = m.slice(0, -1);
  const qc = q.slice(0, -1);
  const live = h.at(-1)!;

  const hr = rsiSeries(h.map((x) => x.close));
  const mr = rsiSeries(m.map((x) => x.close));
  const dr = rsiSeries(d.map((x) => x.close));
  const rClosed = hr.at(-2) ?? NaN;
  const rLive = hr.at(-1) ?? NaN;
  const mClosed = mr.at(-2) ?? NaN;
  const mLive = mr.at(-1) ?? NaN;

  const ha1 = smoothedHa(h);
  const ha30 = smoothedHa(m);
  const sha1green = (ha1.c.at(-1) ?? 0) > (ha1.o.at(-1) ?? 0);
  const sha30green = (ha30.c.at(-1) ?? 0) > (ha30.o.at(-1) ?? 0);
  const e1 = emaSeries(h.map((x) => x.close), 50);
  const ed = emaSeries(d.map((x) => x.close), 50);
  const volS = smaSeries(h.map((x) => x.volume), 20);

  // 1. V1 Method
  const rsiUpD = (dr.at(-1) ?? 0) > (dr.at(-2) ?? 0);
  const rsiUp1H = rLive > rClosed;
  const rsiUp30 = mLive > mClosed;
  const v1checks: [string, boolean][] = [
    ['1D price > EMA50', (d.at(-1)?.close ?? 0) > (ed.at(-1) ?? Infinity)],
    ['1H price > EMA50', live.close > (e1.at(-1) ?? Infinity)],
    ['1H smoothed HA green', sha1green],
    ['1H volume > SMA20', live.volume > (volS.at(-1) || Infinity)],
    ['1D RSI rising', rsiUpD],
    ['1H RSI rising', rsiUp1H],
    ['30m RSI rising', rsiUp30],
    ['1H RSI crosses 55 upward', rClosed < 55 && rLive > 55],
    ['30m RSI > 1H RSI', mLive > rLive],
    ['30m smoothed HA green', sha30green],
  ];
  if (v1checks.every((x) => x[1])) {
    out.push({
      symbol,
      exchange,
      price,
      strat: 'V1 Method',
      tf: '1D + 1H + 30m',
      rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
      trendLabel: 'Multi-TF',
      momentum: `RSI rising on 1D / 1H / 30M; 30M RSI (${fmtNum(mLive)}) > 1H RSI (${fmtNum(rLive)})`,
      trig: 'BUY',
      stage: 'ALL V1 CONDITIONS MET · Monitor only',
      why: v1checks.map((x) => `✓ ${x[0]}`).join(' · '),
      kind: 'potential',
    });
  }

  // 2. ICT Method
  const hist = hc.slice(-10);
  const pumps = hist.filter((x) => isGreen(x) && pctDiff(x.close, x.open) >= 1).length;
  const latest = hc.at(-1);
  const olderRed = hc.at(-4);
  const bodyRule =
    Boolean(latest && olderRed) &&
    Math.min(latest!.open, latest!.close) <= Math.max(olderRed!.open, olderRed!.close);
  const rr = rsiSeries(hc.map((x) => x.close)).at(-1) ?? NaN;
  const range20 =
    hc.length >= 20
      ? (Math.max(...hc.slice(-20).map((x) => x.high)) - Math.min(...hc.slice(-20).map((x) => x.low))) /
        hc.at(-1)!.close
      : Infinity;
  const cons = range20 <= 0.035;
  const ictSetup =
    rr >= 30 &&
    rr <= 40 &&
    pumps >= 2 &&
    Boolean(latest && isRed(latest)) &&
    Boolean(olderRed && isRed(olderRed)) &&
    bodyRule &&
    cons;
  const liveGreen = live.close > live.open;
  if (ictSetup) {
    out.push({
      symbol,
      exchange,
      price,
      strat: 'ICT Method',
      tf: '1H',
      rv: Number.isFinite(rr) ? Number(rr.toFixed(1)) : null,
      trendLabel: '1H',
      momentum: '—',
      trig: 'BUY',
      stage: liveGreen ? 'LIVE GREEN BUILD STARTING' : 'SETUP READY · WAIT LIVE GREEN',
      why: `2+ pumps: ${pumps}; consolidation: ${fmtNum(range20 * 100)}%; last closed candle RED; body rule ${bodyRule ? 'pass' : 'fail'}; live candle ${liveGreen ? 'GREEN' : 'not green'}. Max hold: 2 days.`,
      kind: liveGreen ? 'live' : 'potential',
    });
  }

  // 3. VSA (Volume Spread Analysis)
  const vbase = h.slice(-5, -1);
  const vavg = vbase.length ? vbase.reduce((s, x) => s + x.volume, 0) / vbase.length : 0;
  const vUp = live.volume > vavg;
  const vDown = live.volume < vavg;
  if (vUp && isRed(live)) {
    out.push({
      symbol,
      exchange,
      price,
      strat: 'VSA',
      tf: '1H',
      rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
      trendLabel: '1H',
      momentum: '—',
      trig: 'WATCH',
      stage: 'Volume/Price mismatch · watch',
      why: `Volume ${fmtNum(live.volume, 0)} > prior 4-candle average ${fmtNum(vavg, 0)}; forming candle RED. Possible absorption; wait for candle close.`,
      kind: 'watch',
    });
  } else if (vDown && isGreen(live)) {
    out.push({
      symbol,
      exchange,
      price,
      strat: 'VSA',
      tf: '1H',
      rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
      trendLabel: '1H',
      momentum: '—',
      trig: 'WARNING',
      stage: 'Low-volume rise · caution',
      why: `Volume ${fmtNum(live.volume, 0)} < prior 4-candle average ${fmtNum(vavg, 0)}; forming candle GREEN. Weak-volume move; wait for close.`,
      kind: 'watch',
    });
  } else {
    out.push({
      symbol,
      exchange,
      price,
      strat: 'VSA',
      tf: '1H',
      rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
      trendLabel: '1H',
      momentum: '—',
      trig: 'WAIT',
      stage: 'No VSA mismatch · wait',
      why: `Volume ${fmtNum(live.volume, 0)} vs prior 4-candle average ${fmtNum(vavg, 0)}; candle ${isGreen(live) ? 'GREEN' : isRed(live) ? 'RED' : 'NEUTRAL'}.`,
      kind: 'watch',
    });
  }

  // 4. Hidden Bullish
  const lows = pivotLows(mc);
  const mrClosed = rsiSeries(mc.map((x) => x.close));
  if (lows.length >= 2) {
    const a = lows.at(-2)!;
    const b = lows.at(-1)!;
    const priceLL = mc[b].low < mc[a].low;
    const oscHL = mrClosed[b] > mrClosed[a];
    const r30 = mrClosed.at(-1) ?? NaN;
    const r1hClosed = rsiSeries(hc.map((x) => x.close)).at(-1) ?? NaN;
    const zone = r1hClosed >= 25 && r1hClosed <= 40;
    const mom = r30 >= r1hClosed;
    const rising = r30 > (mrClosed.at(-2) ?? Infinity);
    if (priceLL && oscHL && zone && mom && rising) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'Hidden Bullish',
        tf: '30m pivots + 1H RSI',
        rv: Number(r1hClosed.toFixed(1)),
        trendLabel: '30m pivots + 1H RSI',
        momentum: 'Positive (30M RSI ≥ 1H RSI)',
        trig: 'Pattern monitor',
        stage: 'ALL RULES MATCH',
        why: `Price Lower Low: pass; RSI Higher Low: pass; 1H RSI ${fmtNum(r1hClosed)} in 25–40: pass; 30M RSI ${fmtNum(r30)} ≥ 1H RSI: pass; RSI rising.`,
        kind: 'potential',
      });
    }
  }

  // 5. Hidden Bearish
  const highs = pivotHighs(mc);
  if (highs.length >= 2) {
    const a = highs.at(-2)!;
    const b = highs.at(-1)!;
    const priceHH = mc[b].high > mc[a].high;
    const oscLH = mrClosed[b] < mrClosed[a];
    const r30 = mrClosed.at(-1) ?? NaN;
    const zone = r30 >= 50;
    const falling = r30 < (mrClosed.at(-2) ?? -Infinity);
    if (priceHH && oscLH && zone && falling) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'Hidden Bearish',
        tf: '30m pivots',
        rv: Number(r30.toFixed(1)),
        trendLabel: '30m pivots',
        momentum: 'Negative (RSI falling)',
        trig: 'Pattern monitor',
        stage: 'ALL RULES MATCH',
        why: `Price Higher High: pass; RSI Lower High: pass; 30M RSI ${fmtNum(r30)} ≥ 50: pass; RSI currently falling.`,
        kind: 'potential',
      });
    }
  }

  // 6. OC Gap
  if (qc.length >= 3) {
    const a = qc.at(-2)!;
    const b = qc.at(-1)!;
    const gap = isGreen(a) && isGreen(b) && b.low > a.high;
    const level = a.high;
    const near = Math.abs(live.close - level) / level <= 0.005;
    const held = hc.slice(-6).some((x) => x.low <= level * 1.002 && x.close >= level);
    if (gap && near) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'OC Gap',
        tf: '4H setup + 1H confirm',
        rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
        trendLabel: '4H setup + 1H confirm',
        momentum: '—',
        trig: 'BUY',
        stage: held ? 'GAP LEVEL TEST / SUPPORT' : 'GAP APPROACH · WAIT S/R',
        why: `Gap level (prev High): ${fmtNum(level, 6)}; 1H support/retest ${held ? 'observed' : 'not confirmed'}; distance ${fmtNum((Math.abs(live.close - level) / level) * 100, 3)}%.`,
        kind: held ? 'potential' : 'watch',
      });
    }
  }

  // 7. Scalp 1
  if (hc.length >= 20) {
    const periods = [10, 20, 30, 40, 50, 75, 100].filter((n) => hc.length >= n);
    const supports = periods
      .map((n) => ({ period: n, level: Math.min(...hc.slice(-n).map((x) => x.low)) }))
      .filter((x) => x.level > 0);
    const resistances = periods
      .map((n) => ({ period: n, level: Math.max(...hc.slice(-n).map((x) => x.high)) }))
      .filter((x) => x.level > 0);
    const below = supports.filter((x) => x.level < live.close).sort((a, b) => b.level - a.level)[0];
    const above = resistances.filter((x) => x.level > live.close).sort((a, b) => a.level - b.level)[0];
    const supportZone = below && live.close >= below.level * 1.01 && live.close <= below.level * 1.03;
    const resistanceZone = above && live.close <= above.level * 0.99 && live.close >= above.level * 0.97;
    if (supportZone && below) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'Scalp 1',
        tf: '1H',
        rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
        trendLabel: '1H',
        momentum: '—',
        trig: 'WATCH',
        stage: 'SUPPORT APPROACH · WATCH ZONE',
        why: `Nearest support: ${fmtNum(below.level, 6)} (${below.period} closed 1H candles). Price ${fmtNum(live.close, 6)} is ${(100 * (live.close / below.level - 1)).toFixed(2)}% above support (1%–3% early band).`,
        kind: 'watch',
      });
    } else if (resistanceZone && above) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'Scalp 1',
        tf: '1H',
        rv: Number.isFinite(rLive) ? Number(rLive.toFixed(1)) : null,
        trendLabel: '1H',
        momentum: '—',
        trig: 'WARNING',
        stage: 'RESISTANCE APPROACH · CAUTION ZONE',
        why: `Nearest resistance: ${fmtNum(above.level, 6)} (${above.period} closed 1H candles). Price ${fmtNum(live.close, 6)} is ${(100 * (above.level / live.close - 1)).toFixed(2)}% below resistance (1%–3% early band).`,
        kind: 'watch',
      });
    }
  }

  // 8. Volume Plus Support
  if (hc.length >= 32) {
    const current = hc.at(-1)!;
    const previous = hc.at(-2)!;
    const lookback = hc.slice(-32, -2);
    const support = Math.min(...lookback.map((x) => x.low));
    const resistance = Math.max(...lookback.map((x) => x.high));
    const buyVsa = current.volume > previous.volume && isRed(current);
    const buyAtSupport = current.close >= support && current.close <= support * 1.01;
    const sellVsa = current.volume < previous.volume && isGreen(current);
    const sellAtResistance = current.close <= resistance && current.close >= resistance * 0.98;
    const rClosedH = rsiSeries(hc.map((x) => x.close)).at(-1) ?? NaN;

    if (support > 0 && buyVsa && buyAtSupport) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'Volume Plus Support',
        tf: '1H',
        rv: Number.isFinite(rClosedH) ? Number(rClosedH.toFixed(1)) : null,
        trendLabel: '1H',
        momentum: 'Volume up + red candle near support',
        trig: 'BUY',
        stage: 'CLOSED-CANDLE SETUP MATCH',
        why: `Support: ${fmtNum(support, 6)}; close: ${fmtNum(current.close, 6)}; distance: ${fmtNum((current.close / support - 1) * 100, 2)}%; closed vol ${fmtNum(current.volume, 0)} > prev ${fmtNum(previous.volume, 0)}.`,
        kind: 'potential',
      });
    } else if (resistance > 0 && sellVsa && sellAtResistance) {
      out.push({
        symbol,
        exchange,
        price,
        strat: 'Volume Plus Support',
        tf: '1H',
        rv: Number.isFinite(rClosedH) ? Number(rClosedH.toFixed(1)) : null,
        trendLabel: '1H',
        momentum: 'Volume down + green candle near resistance',
        trig: 'SELL',
        stage: 'CLOSED-CANDLE SETUP MATCH',
        why: `Resistance: ${fmtNum(resistance, 6)}; close: ${fmtNum(current.close, 6)}; distance: ${fmtNum((1 - current.close / resistance) * 100, 2)}%; closed vol ${fmtNum(current.volume, 0)} < prev ${fmtNum(previous.volume, 0)}.`,
        kind: 'potential',
      });
    }
  }

  return out;
}

export async function scanMarketsDetailed(
  exchange: ExchangeId = 'binance',
  topN = 20
): Promise<{ rows: ScannerRow[]; strategyRows: StrategyMatchRow[] }> {
  let candidates: { symbol: string; price: number; volUsdt: number; chgPct: number }[] = [];

  if (exchange === 'binance') {
    const list = await fetchJson('https://api.binance.com/api/v3/ticker/24hr', undefined, 'binance');
    candidates = (list as any[])
      .filter((x) => typeof x.symbol === 'string' && x.symbol.endsWith('USDT') && !/(UP|DOWN|BULL|BEAR)USDT$/.test(x.symbol))
      .map((x) => ({
        symbol: `${x.symbol.slice(0, -4)}/USDT`,
        price: Number(x.lastPrice),
        volUsdt: Number(x.quoteVolume) || 0,
        chgPct: Number(x.priceChangePercent) || 0,
      }))
      .filter((x) => x.price > 0)
      .sort((a, b) => b.volUsdt - a.volUsdt)
      .slice(0, topN);
  } else if (exchange === 'bybit') {
    const d = await fetchJson('https://api.bybit.com/v5/market/tickers?category=spot', undefined, 'bybit');
    candidates = ((d?.result?.list || []) as any[])
      .filter((x) => x.symbol?.endsWith('USDT'))
      .map((x) => ({
        symbol: `${x.symbol.slice(0, -4)}/USDT`,
        price: Number(x.lastPrice),
        volUsdt: Number(x.turnover24h) || 0,
        chgPct: (Number(x.price24hPcnt) || 0) * 100,
      }))
      .sort((a, b) => b.volUsdt - a.volUsdt)
      .slice(0, topN);
  } else if (exchange === 'okx') {
    const d = await fetchJson('https://www.okx.com/api/v5/market/tickers?instType=SPOT', undefined, 'okx');
    candidates = ((d?.data || []) as any[])
      .filter((x) => x.instId?.endsWith('-USDT'))
      .map((x) => ({
        symbol: x.instId.replace('-', '/'),
        price: Number(x.last),
        volUsdt: Number(x.volCcy24h) || 0,
        chgPct: Number(x.open24h) ? ((Number(x.last) - Number(x.open24h)) / Number(x.open24h)) * 100 : 0,
      }))
      .sort((a, b) => b.volUsdt - a.volUsdt)
      .slice(0, topN);
  } else {
    const list = await fetchJson('https://api.mexc.com/api/v3/ticker/24hr', undefined, 'mexc');
    candidates = (list as any[])
      .filter((x) => typeof x.symbol === 'string' && x.symbol.endsWith('USDT'))
      .map((x) => ({
        symbol: `${x.symbol.slice(0, -4)}/USDT`,
        price: Number(x.lastPrice),
        volUsdt: Number(x.quoteVolume) || 0,
        chgPct: (Number(x.priceChangePercent) || 0) * 100,
      }))
      .sort((a, b) => b.volUsdt - a.volUsdt)
      .slice(0, topN);
  }

  const orderedRows: (ScannerRow | null)[] = new Array(candidates.length).fill(null);
  const strategyRows: StrategyMatchRow[] = [];
  const batchSize = exchange === 'okx' ? 4 : topN > 80 ? 12 : 6;

  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (c, bIdx) => {
        const idx = i + bIdx;
        try {
          const [k15, k30, k1h, k4h, k1d] = await Promise.all([
            fetchKlines(exchange, c.symbol, '15m', 100),
            fetchKlines(exchange, c.symbol, '30m', 100),
            fetchKlines(exchange, c.symbol, '1h', 100),
            fetchKlines(exchange, c.symbol, '4h', 100),
            fetchKlines(exchange, c.symbol, '1d', 100),
          ]);

          const r15 = computeRsi(k15.map((k) => k.close));
          const r1h = computeRsi(k1h.map((k) => k.close));
          const r4h = computeRsi(k4h.map((k) => k.close));
          const r1d = computeRsi(k1d.map((k) => k.close));

          const last20 = k1h.slice(-20);
          let trend: ScannerRow['trend'] = 'Consolidation';
          if (last20.length >= 10) {
            const first = last20[0].close;
            const last = last20[last20.length - 1].close;
            const slope = (last - first) / first;
            if (slope > 0.015) trend = 'Uptrend';
            else if (slope < -0.015) trend = 'Downtrend';
          }

          const matches = evaluateHtmlStrategies(c.symbol, exchange, c.price, {
            h1: k1h,
            m30: k30,
            h4: k4h,
            d1: k1d,
          });
          strategyRows.push(...matches);

          const primaryMatch = matches.find((m) => m.strat !== 'VSA') || matches[0];
          orderedRows[idx] = {
            symbol: c.symbol,
            exchange,
            price: c.price,
            volUsdt: Math.round(c.volUsdt),
            chgPct: Number(c.chgPct.toFixed(2)),
            rsi15m: r15 !== null ? Number(r15.toFixed(1)) : null,
            rsi1h: r1h !== null ? Number(r1h.toFixed(1)) : null,
            rsi4h: r4h !== null ? Number(r4h.toFixed(1)) : null,
            rsi1d: r1d !== null ? Number(r1d.toFixed(1)) : null,
            trend,
            strategy: primaryMatch ? primaryMatch.strat : 'RSI Monitor',
            stage: primaryMatch ? primaryMatch.stage : 'Neutral',
            signal:
              primaryMatch?.trig === 'BUY'
                ? 'BUY'
                : primaryMatch?.trig === 'SELL'
                ? 'SELL'
                : primaryMatch?.trig === 'WATCH' || primaryMatch?.trig === 'WARNING'
                ? 'WATCH'
                : 'NEUTRAL',
          };
        } catch {
          orderedRows[idx] = {
            symbol: c.symbol,
            exchange,
            price: c.price,
            volUsdt: Math.round(c.volUsdt),
            chgPct: Number(c.chgPct.toFixed(2)),
            rsi15m: null,
            rsi1h: null,
            rsi4h: null,
            rsi1d: null,
            trend: 'Consolidation',
            strategy: 'Unavailable',
            stage: 'Data timeout',
            signal: 'NEUTRAL',
          };
        }
      })
    );
  }

  const rows = orderedRows.filter((r): r is ScannerRow => r !== null);
  return { rows, strategyRows };
}

export async function scanTopMarkets(exchange: ExchangeId = 'binance', topN = 20): Promise<ScannerRow[]> {
  const { rows } = await scanMarketsDetailed(exchange, topN);
  return rows;
}

export async function generateLocalOtherStrategies(
  exchange: ExchangeId = 'binance',
  topN = 20
): Promise<{ rows: GeminiStrategyRow[]; updatedAt: string }> {
  const { rows: marketRows } = await scanMarketsDetailed(exchange, topN);
  const valid = marketRows.filter((r) => r.price > 0 && (r.rsi15m !== null || r.rsi1h !== null));

  const out: GeminiStrategyRow[] = [];

  for (const r of valid) {
    const r15 = r.rsi15m;
    const r1h = r.rsi1h;
    const r4h = r.rsi4h;
    const r1d = r.rsi1d;
    const momText =
      r.chgPct >= 2
        ? `Strong +${r.chgPct}% 24h`
        : r.chgPct >= 0
        ? `Positive +${r.chgPct}% 24h`
        : r.chgPct <= -3
        ? `Heavy Dip ${r.chgPct}%`
        : `Pullback ${r.chgPct}%`;

    if (r15 !== null && r15 <= 38 && (r.trend !== 'Downtrend' || r15 <= 28)) {
      out.push({
        symbol: r.symbol,
        exchange,
        price: r.price,
        chgPct: r.chgPct,
        strategy: 'RSI Oversold Bounce',
        strategyScript: 'IF RSI(15m) <= 38 AND Not Deep Crash -> BUY NOW (TP 1.4%, SL 0.9%)',
        strategyText: `${r.symbol} ka 15m RSI ${r15} oversold zone mein hai — quick bounce scalp ke liye abhi BUY NOW setup active hai.`,
        timeframe: '15m',
        rsi: r15,
        trend: r.trend,
        momentum: momText,
        signal: 'BUY NOW',
        stage: 'Oversold Entry Ready',
        conditions: `15m RSI ${r15} <= 38 near short-term support. Target 1.4%, SL 0.9%.`,
        suggestedTargetPct: 1.4,
        suggestedStopPct: 0.9,
        source: 'local',
      });
      continue;
    }

    if ((r15 !== null && r15 >= 68) || (r1h !== null && r1h >= 68)) {
      const use15 = r15 !== null && r15 >= 68;
      const rsiVal = use15 ? r15! : r1h!;
      const tf: GeminiStrategyRow['timeframe'] = use15 ? '15m' : '1h';
      out.push({
        symbol: r.symbol,
        exchange,
        price: r.price,
        chgPct: r.chgPct,
        strategy: 'Overbought Take-Profit',
        strategyScript: `IF RSI(${tf}) >= 68 -> SELL / Book Profit (Avoid New Buy)`,
        strategyText: `${r.symbol} ka ${tf} RSI ${rsiVal} overbought zone mein pohanch gaya hai — profit book (SELL) karein aur naya buy avoid karein.`,
        timeframe: tf,
        rsi: rsiVal,
        trend: r.trend,
        momentum: momText,
        signal: 'SELL',
        stage: 'Overbought Zone',
        conditions: `${tf} RSI ${rsiVal} >= 68. Existing holding par profit lock karein.`,
        suggestedTargetPct: 1.0,
        suggestedStopPct: 0.8,
        source: 'local',
      });
      continue;
    }

    if (r.trend === 'Uptrend' && r1h !== null && r1h >= 38 && r1h <= 55) {
      out.push({
        symbol: r.symbol,
        exchange,
        price: r.price,
        chgPct: r.chgPct,
        strategy: 'EMA Uptrend Pullback',
        strategyScript: 'IF 1H Trend == Uptrend AND 38 <= RSI(1h) <= 55 -> BUY NOW (TP 2.2%, SL 1.2%)',
        strategyText: `${r.symbol} Uptrend mein hai aur 1H RSI ${r1h} healthy pullback zone mein hai — trend continuation par BUY NOW best hai.`,
        timeframe: '1h',
        rsi: r1h,
        trend: r.trend,
        momentum: momText,
        signal: 'BUY NOW',
        stage: 'Trend Pullback Entry',
        conditions: `1H Uptrend intact with RSI ${r1h}. Suggested TP 2.2%, SL 1.2%.`,
        suggestedTargetPct: 2.2,
        suggestedStopPct: 1.2,
        source: 'local',
      });
      continue;
    }

    if (r4h !== null && r1h !== null && r4h >= 46 && r4h <= 62 && r1h >= 45 && r1h <= 61 && r.chgPct >= 0.8) {
      out.push({
        symbol: r.symbol,
        exchange,
        price: r.price,
        chgPct: r.chgPct,
        strategy: 'Multi-TF Momentum Sync',
        strategyScript: 'IF 45 <= RSI(1h,4h) <= 62 AND 24h Chg >= +0.8% -> BUY NOW (TP 3.2%, SL 1.6%)',
        strategyText: `1H RSI (${r1h}) aur 4H RSI (${r4h}) dono bullish zone mein align hain — ${r.chgPct}% momentum ke sath 4H swing BUY NOW.`,
        timeframe: '4h',
        rsi: r4h,
        trend: r.trend,
        momentum: momText,
        signal: 'BUY NOW',
        stage: 'Multi-TF Aligned',
        conditions: `4H swing alignment confirmed (1H ${r1h} / 4H ${r4h}). TP 3.2%, SL 1.6%.`,
        suggestedTargetPct: 3.2,
        suggestedStopPct: 1.6,
        source: 'local',
      });
      continue;
    }

    if (r.trend === 'Consolidation' && r15 !== null && r15 > 38 && r15 <= 47) {
      out.push({
        symbol: r.symbol,
        exchange,
        price: r.price,
        chgPct: r.chgPct,
        strategy: 'Range Support Scalp',
        strategyScript: 'IF Consolidation AND 38 < RSI(15m) <= 47 -> BUY NOW (TP 1.2%, SL 0.8%)',
        strategyText: `Market Consolidation mein hai aur 15m RSI ${r15} lower range mein hai — chote 1.2% target scalping ke liye BUY NOW.`,
        timeframe: '15m',
        rsi: r15,
        trend: r.trend,
        momentum: momText,
        signal: 'BUY NOW',
        stage: 'Range Scalp Ready',
        conditions: `Consolidation lower band (15m RSI ${r15}). Quick TP 1.2%, SL 0.8%.`,
        suggestedTargetPct: 1.2,
        suggestedStopPct: 0.8,
        source: 'local',
      });
      continue;
    }

    if (r1d !== null && r.trend === 'Uptrend' && r1d >= 45 && r1d <= 63) {
      out.push({
        symbol: r.symbol,
        exchange,
        price: r.price,
        chgPct: r.chgPct,
        strategy: '1D Trend Continuation',
        strategyScript: 'IF 1H Uptrend AND 45 <= RSI(1d) <= 63 -> HOLD / Swing Accumulation',
        strategyText: `Daily RSI ${r1d} healthy bullish range mein hai — agar entry pehle se hai to 1D swing target ke liye HOLD karein.`,
        timeframe: '1d',
        rsi: r1d,
        trend: r.trend,
        momentum: momText,
        signal: 'HOLD',
        stage: 'Daily Swing Hold',
        conditions: `1D RSI ${r1d} balanced; wait for 1H dip (<50) to add new position.`,
        suggestedTargetPct: 4.5,
        suggestedStopPct: 2.2,
        source: 'local',
      });
      continue;
    }

    const watchRsi = r1h ?? r15;
    out.push({
      symbol: r.symbol,
      exchange,
      price: r.price,
      chgPct: r.chgPct,
      strategy: 'Dip Trigger Watchlist',
      strategyScript: 'WAIT UNTIL RSI(30m/1h) <= 42 THEN BUY | Else Stay Neutral',
      strategyText: `Abhi ${r.symbol} neutral zone (RSI ${watchRsi ?? '—'}) mein hai — RSI 42 ke neeche aane par 30m/1h par buy karein.`,
      timeframe: '30m',
      rsi: watchRsi,
      trend: r.trend,
      momentum: momText,
      signal: 'WATCH',
      stage: 'Waiting for Dip',
      conditions: `Current RSI ${watchRsi ?? '—'}. Signal bot order lagane ke liye RSI < 40 set kar sakte hain.`,
      suggestedTargetPct: 1.8,
      suggestedStopPct: 1.0,
      source: 'local',
    });
  }

  const orderWeight: Record<GeminiStrategyRow['signal'], number> = {
    'BUY NOW': 0,
    WATCH: 1,
    HOLD: 2,
    SELL: 3,
  };
  out.sort((a, b) => orderWeight[a.signal] - orderWeight[b.signal]);

  return { rows: out, updatedAt: new Date().toISOString() };
}

// ---------- Authenticated Exchange Signing (Server-Side Only) ----------

function hmacHex(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function hmacBase64(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64');
}

async function signedBinance(
  acc: StoredExchangeAccount,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  params: Record<string, string | number> = {}
): Promise<any> {
  if (!acc.apiKey || !acc.apiSecret) {
    throw new Error('Binance API key and secret are required for Real mode');
  }
  const host = acc.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
  const qs = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    timestamp: String(Date.now()),
    recvWindow: '10000',
  }).toString();
  const sig = hmacHex(acc.apiSecret, qs);
  return fetchJson(
    `${host}${path}?${qs}&signature=${sig}`,
    {
      method,
      headers: { 'X-MBX-APIKEY': acc.apiKey },
    },
    'binance-auth'
  );
}

async function signedMexc(
  acc: StoredExchangeAccount,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  params: Record<string, string | number> = {}
): Promise<any> {
  if (!acc.apiKey || !acc.apiSecret) {
    throw new Error('MEXC API key and secret are required for Real mode');
  }
  const qs = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    timestamp: String(Date.now()),
  }).toString();
  const sig = hmacHex(acc.apiSecret, qs);
  return fetchJson(
    `https://api.mexc.com${path}?${qs}&signature=${sig}`,
    {
      method,
      headers: { 'X-MEXC-APIKEY': acc.apiKey },
    },
    'mexc-auth'
  );
}

async function signedBybit(
  acc: StoredExchangeAccount,
  method: 'GET' | 'POST',
  path: string,
  params: Record<string, any> = {}
): Promise<any> {
  if (!acc.apiKey || !acc.apiSecret) {
    throw new Error('Bybit API key and secret are required for Real mode');
  }
  const host = acc.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
  const ts = String(Date.now());
  const recv = '10000';
  let query = '';
  let body = '';
  if (method === 'GET') {
    query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  } else {
    body = JSON.stringify(params);
  }
  const signPayload = `${ts}${acc.apiKey}${recv}${method === 'GET' ? query : body}`;
  const sig = hmacHex(acc.apiSecret, signPayload);
  const res = await fetchJson(
    `${host}${path}${query ? '?' + query : ''}`,
    {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-BAPI-API-KEY': acc.apiKey,
        'X-BAPI-SIGN': sig,
        'X-BAPI-TIMESTAMP': ts,
        'X-BAPI-RECV-WINDOW': recv,
      },
      body: method === 'POST' ? body : undefined,
    },
    'bybit-auth'
  );
  if (res.retCode !== 0) {
    throw new Error(`Bybit error ${res.retCode}: ${res.retMsg}`);
  }
  return res.result;
}

async function signedOkx(
  acc: StoredExchangeAccount,
  method: 'GET' | 'POST',
  path: string,
  bodyObj?: Record<string, any>
): Promise<any> {
  if (!acc.apiKey || !acc.apiSecret || !acc.passphrase) {
    throw new Error('OKX API key, secret, and passphrase are required for Real mode');
  }
  const ts = new Date().toISOString();
  const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
  const sig = hmacBase64(acc.apiSecret, `${ts}${method}${path}${bodyStr}`);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'OK-ACCESS-KEY': acc.apiKey,
    'OK-ACCESS-SIGN': sig,
    'OK-ACCESS-TIMESTAMP': ts,
    'OK-ACCESS-PASSPHRASE': acc.passphrase,
  };
  if (acc.testnet) headers['x-simulated-trading'] = '1';
  const res = await fetchJson(
    `https://www.okx.com${path}`,
    { method, headers, body: bodyObj ? bodyStr : undefined },
    'okx-auth'
  );
  if (res.code !== '0') {
    throw new Error(`OKX error ${res.code}: ${res.msg || 'Rejected'}`);
  }
  return res.data;
}

export async function testAccountConnection(acc: StoredExchangeAccount): Promise<{ ok: boolean; balanceUsdt: number | null; message: string }> {
  if (acc.mode === 'demo') {
    return {
      ok: true,
      balanceUsdt: acc.lastBalanceUsdt ?? 1000,
      message: `${acc.label} (${acc.exchange.toUpperCase()} Paper) active and connected to live market prices.`,
    };
  }
  try {
    let usdt = 0;
    if (acc.exchange === 'binance') {
      const d = await signedBinance(acc, 'GET', '/api/v3/account');
      const b = (d.balances || []).find((x: any) => x.asset === 'USDT');
      usdt = b ? Number(b.free) : 0;
    } else if (acc.exchange === 'mexc') {
      const d = await signedMexc(acc, 'GET', '/api/v3/account');
      const b = (d.balances || []).find((x: any) => x.asset === 'USDT');
      usdt = b ? Number(b.free) : 0;
    } else if (acc.exchange === 'bybit') {
      const d = await signedBybit(acc, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED', coin: 'USDT' });
      usdt = Number(d?.list?.[0]?.coin?.[0]?.walletBalance || 0);
    } else if (acc.exchange === 'okx') {
      const d = await signedOkx(acc, 'GET', '/api/v5/account/balance?ccy=USDT');
      usdt = Number(d?.[0]?.details?.[0]?.availBal || 0);
    }
    acc.status = 'verified';
    acc.lastBalanceUsdt = Number(usdt.toFixed(2));
    acc.lastCheckedAt = new Date().toISOString();
    acc.lastError = null;
    return { ok: true, balanceUsdt: acc.lastBalanceUsdt, message: `Connected! USDT balance: ${acc.lastBalanceUsdt}` };
  } catch (err: any) {
    const msg = String(err?.message || err);
    acc.status = 'error';
    acc.lastCheckedAt = new Date().toISOString();
    acc.lastError = msg;
    return { ok: false, balanceUsdt: null, message: msg };
  }
}

export async function placeRealBuyOrder(order: Order, acc: StoredExchangeAccount): Promise<{ fillPrice: number; qty: number; exchangeOrderId: string }> {
  const pair = toExchangePair(order.symbol, acc.exchange);
  if (acc.exchange === 'binance') {
    const r = await signedBinance(acc, 'POST', '/api/v3/order', {
      symbol: pair,
      side: 'BUY',
      type: 'MARKET',
      quoteOrderQty: order.perUsdt.toFixed(2),
    });
    const qty = Number(r.executedQty) || order.perUsdt / (order.nowPrice || 1);
    const cummQuote = Number(r.cummulativeQuoteQty) || order.perUsdt;
    return {
      fillPrice: qty > 0 ? cummQuote / qty : order.nowPrice || 0,
      qty,
      exchangeOrderId: String(r.orderId),
    };
  }
  if (acc.exchange === 'mexc') {
    const r = await signedMexc(acc, 'POST', '/api/v3/order', {
      symbol: pair,
      side: 'BUY',
      type: 'MARKET',
      quoteOrderQty: order.perUsdt.toFixed(2),
    });
    const px = await fetchTickerPrice('mexc', order.symbol, acc.testnet);
    const qty = Number(r.executedQty) || order.perUsdt / px;
    return { fillPrice: px, qty, exchangeOrderId: String(r.orderId) };
  }
  if (acc.exchange === 'bybit') {
    const r = await signedBybit(acc, 'POST', '/v5/order/create', {
      category: 'spot',
      symbol: pair,
      side: 'Buy',
      orderType: 'Market',
      qty: order.perUsdt.toFixed(2),
      marketUnit: 'quoteCoin',
    });
    const px = await fetchTickerPrice('bybit', order.symbol, acc.testnet);
    return { fillPrice: px, qty: order.perUsdt / px, exchangeOrderId: String(r.orderId) };
  }
  const r = await signedOkx(acc, 'POST', '/api/v5/trade/order', {
    instId: pair,
    tdMode: 'cash',
    side: 'buy',
    ordType: 'market',
    sz: order.perUsdt.toFixed(2),
  });
  const px = await fetchTickerPrice('okx', order.symbol, acc.testnet);
  return { fillPrice: px, qty: order.perUsdt / px, exchangeOrderId: String(r?.[0]?.ordId || '') };
}

export async function placeRealLimitBuy(order: Order, acc: StoredExchangeAccount): Promise<string> {
  if (!order.limitPrice || order.limitPrice <= 0) {
    throw new Error('Limit price must be above 0');
  }
  const pair = toExchangePair(order.symbol, acc.exchange);
  const qty = order.perUsdt / order.limitPrice;
  if (acc.exchange === 'binance') {
    const r = await signedBinance(acc, 'POST', '/api/v3/order', {
      symbol: pair,
      side: 'BUY',
      type: 'LIMIT',
      timeInForce: 'GTC',
      quantity: qty.toFixed(6),
      price: order.limitPrice.toPrecision(6),
    });
    return String(r.orderId);
  }
  if (acc.exchange === 'mexc') {
    const r = await signedMexc(acc, 'POST', '/api/v3/order', {
      symbol: pair,
      side: 'BUY',
      type: 'LIMIT',
      quantity: qty.toFixed(6),
      price: order.limitPrice.toPrecision(6),
    });
    return String(r.orderId);
  }
  if (acc.exchange === 'bybit') {
    const r = await signedBybit(acc, 'POST', '/v5/order/create', {
      category: 'spot',
      symbol: pair,
      side: 'Buy',
      orderType: 'Limit',
      qty: qty.toFixed(6),
      price: order.limitPrice.toPrecision(6),
    });
    return String(r.orderId);
  }
  const r = await signedOkx(acc, 'POST', '/api/v5/trade/order', {
    instId: pair,
    tdMode: 'cash',
    side: 'buy',
    ordType: 'limit',
    sz: qty.toFixed(6),
    px: order.limitPrice.toPrecision(6),
  });
  return String(r?.[0]?.ordId || '');
}

export async function placeRealLimitSell(order: Order, acc: StoredExchangeAccount): Promise<string | null> {
  if (!order.targetPrice || order.qty <= 0) return null;
  const pair = toExchangePair(order.symbol, acc.exchange);
  try {
    if (acc.exchange === 'binance') {
      const r = await signedBinance(acc, 'POST', '/api/v3/order', {
        symbol: pair,
        side: 'SELL',
        type: 'LIMIT',
        timeInForce: 'GTC',
        quantity: order.qty.toFixed(6),
        price: order.targetPrice.toPrecision(6),
      });
      return String(r.orderId);
    }
    if (acc.exchange === 'mexc') {
      const r = await signedMexc(acc, 'POST', '/api/v3/order', {
        symbol: pair,
        side: 'SELL',
        type: 'LIMIT',
        quantity: order.qty.toFixed(6),
        price: order.targetPrice.toPrecision(6),
      });
      return String(r.orderId);
    }
    if (acc.exchange === 'bybit') {
      const r = await signedBybit(acc, 'POST', '/v5/order/create', {
        category: 'spot',
        symbol: pair,
        side: 'Sell',
        orderType: 'Limit',
        qty: order.qty.toFixed(6),
        price: order.targetPrice.toPrecision(6),
      });
      return String(r.orderId);
    }
    const r = await signedOkx(acc, 'POST', '/api/v5/trade/order', {
      instId: pair,
      tdMode: 'cash',
      side: 'sell',
      ordType: 'limit',
      sz: order.qty.toFixed(6),
      px: order.targetPrice.toPrecision(6),
    });
    return String(r?.[0]?.ordId || '');
  } catch (err: any) {
    addOrderNote(order, `Limit sell placement warning: ${String(err?.message || err).slice(0, 90)}`);
    return null;
  }
}

async function placeRealMarketSell(order: Order, acc: StoredExchangeAccount): Promise<number | null> {
  if (order.qty <= 0) return null;
  const pair = toExchangePair(order.symbol, acc.exchange);
  try {
    if (acc.exchange === 'binance') {
      const r = await signedBinance(acc, 'POST', '/api/v3/order', {
        symbol: pair,
        side: 'SELL',
        type: 'MARKET',
        quantity: order.qty.toFixed(6),
      });
      const eq = Number(r.executedQty || 0);
      const cq = Number(r.cummulativeQuoteQty || 0);
      return eq > 0 && cq > 0 ? cq / eq : order.nowPrice;
    }
    if (acc.exchange === 'mexc') {
      await signedMexc(acc, 'POST', '/api/v3/order', {
        symbol: pair,
        side: 'SELL',
        type: 'MARKET',
        quantity: order.qty.toFixed(6),
      });
      return order.nowPrice;
    }
    if (acc.exchange === 'bybit') {
      await signedBybit(acc, 'POST', '/v5/order/create', {
        category: 'spot',
        symbol: pair,
        side: 'Sell',
        orderType: 'Market',
        qty: order.qty.toFixed(6),
      });
      return order.nowPrice;
    }
    await signedOkx(acc, 'POST', '/api/v5/trade/order', {
      instId: pair,
      tdMode: 'cash',
      side: 'sell',
      ordType: 'market',
      sz: order.qty.toFixed(6),
    });
    return order.nowPrice;
  } catch (err: any) {
    addOrderNote(order, `Market sell warning: ${String(err?.message || err).slice(0, 90)}`);
    return null;
  }
}

async function cancelExchangeOrderById(
  order: Order,
  acc: StoredExchangeAccount,
  remoteId: string | null
): Promise<void> {
  if (!remoteId) return;
  const pair = toExchangePair(order.symbol, acc.exchange);
  try {
    if (acc.exchange === 'binance') {
      await signedBinance(acc, 'DELETE', '/api/v3/order', {
        symbol: pair,
        orderId: remoteId,
      });
    } else if (acc.exchange === 'mexc') {
      await signedMexc(acc, 'DELETE', '/api/v3/order', {
        symbol: pair,
        orderId: remoteId,
      });
    } else if (acc.exchange === 'bybit') {
      await signedBybit(acc, 'POST', '/v5/order/cancel', {
        category: 'spot',
        symbol: pair,
        orderId: remoteId,
      });
    } else if (acc.exchange === 'okx') {
      await signedOkx(acc, 'POST', '/api/v5/trade/cancel-order', {
        instId: pair,
        ordId: remoteId,
      });
    }
  } catch (err: any) {
    addOrderNote(order, `Cancel on exchange note: ${String(err?.message || err).slice(0, 80)}`);
  }
}

export async function cancelRealSellOrder(order: Order, acc: StoredExchangeAccount): Promise<void> {
  await cancelExchangeOrderById(order, acc, order.exchangeSellOrderId);
}

export async function cancelRealBuyOrder(order: Order, acc: StoredExchangeAccount): Promise<void> {
  await cancelExchangeOrderById(order, acc, order.exchangeOrderId);
}

async function fetchExchangeOrderStatus(
  order: Order,
  acc: StoredExchangeAccount,
  remoteId: string
): Promise<{ status: string; avgPrice: number | null; executedQty: number }> {
  const pair = toExchangePair(order.symbol, acc.exchange);
  let status = 'NEW';
  let avgPrice: number | null = null;
  let executedQty = 0;

  if (acc.exchange === 'binance') {
    const r = await signedBinance(acc, 'GET', '/api/v3/order', {
      symbol: pair,
      orderId: remoteId,
    });
    status = String(r.status || '');
    executedQty = Number(r.executedQty || 0);
    const cq = Number(r.cummulativeQuoteQty || 0);
    if (executedQty > 0 && cq > 0) avgPrice = cq / executedQty;
  } else if (acc.exchange === 'mexc') {
    const r = await signedMexc(acc, 'GET', '/api/v3/order', {
      symbol: pair,
      orderId: remoteId,
    });
    status = String(r.status || '');
    executedQty = Number(r.executedQty || 0);
  } else if (acc.exchange === 'bybit') {
    const r = await signedBybit(acc, 'GET', '/v5/order/realtime', {
      category: 'spot',
      orderId: remoteId,
    });
    status = String(r?.list?.[0]?.orderStatus || '');
    executedQty = Number(r?.list?.[0]?.cumExecQty || 0);
    if (r?.list?.[0]?.avgPrice) avgPrice = Number(r.list[0].avgPrice);
  } else if (acc.exchange === 'okx') {
    const r = await signedOkx(
      acc,
      'GET',
      `/api/v5/trade/order?instId=${pair}&ordId=${remoteId}`
    );
    status = String(r?.[0]?.state || '').toUpperCase();
    executedQty = Number(r?.[0]?.accFillSz || 0);
    if (r?.[0]?.avgPx) avgPrice = Number(r[0].avgPx);
  }

  return { status, avgPrice, executedQty };
}

/**
 * Reconciles an order immediately when user clicks "Update Now" in the Device column
 * (or during background polling). Works for BOTH Demo and Real orders, including
 * checking historical candles since creation/power-off to detect targets hit while laptop was off!
 */
export async function reconcileOrderNow(
  order: Order,
  acc: StoredExchangeAccount,
  timeframe = '15m',
  onCompleted?: (order: Order, reason: string) => void
): Promise<{ statusLabel: string; summary: string }> {
  const nowIso = new Date().toISOString();
  order.lastCheckedAt = nowIso;

  // 1. REAL MODE: Verify directly with exchange API using linked API key
  if (order.mode === 'real') {
    if (!acc.apiKey || !acc.apiSecret) {
      const msg = `Real mode order ke liye ${acc.label} (${acc.exchange.toUpperCase()}) ki valid API Key aur Secret required hai.`;
      order.lastCheckSummary = msg;
      addOrderNote(order, msg);
      return { statusLabel: 'API Key Missing', summary: msg };
    }

    try {
      const px = await fetchTickerPrice(acc.exchange, order.symbol, acc.testnet);
      order.nowPrice = px;

      if (order.state === 'WAITING') {
        if (order.entry === 'limit' && order.exchangeOrderId) {
          const buyCheck = await fetchExchangeOrderStatus(order, acc, order.exchangeOrderId);
          if (buyCheck.status === 'FILLED' || buyCheck.status === 'Filled') {
            const fillPx = buyCheck.avgPrice || order.limitPrice || px;
            order.buyPrice = fillPx;
            order.buyTime = nowIso;
            order.qty = buyCheck.executedQty > 0 ? buyCheck.executedQty : order.perUsdt / fillPx;
            order.state = 'HOLDING';
            order.targetPrice = fillPx * (1 + order.targetPct / 100);
            addOrderNote(order, `REAL LIMIT BUY FILLED @ ${fillPx.toPrecision(6)}`);
            order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
            if (order.exchangeSellOrderId) {
              addOrderNote(
                order,
                `Auto-Sell Limit placed @ ${order.targetPrice.toPrecision(6)} (+${order.targetPct}%, ID ${order.exchangeSellOrderId})`
              );
            }
          } else if (buyCheck.status === 'CANCELED' || buyCheck.status === 'CANCELLED') {
            order.state = 'CANCELLED';
            order.closedAt = nowIso;
            const msg = `Exchange par Limit Buy order #${order.exchangeOrderId} cancel paya gaya.`;
            order.lastCheckSummary = msg;
            addOrderNote(order, msg);
            return { statusLabel: 'Cancelled on Exchange', summary: msg };
          } else {
            const msg = `Waiting Real Limit Buy (${acc.exchange.toUpperCase()}): Live ${px.toPrecision(6)}, Limit ${order.limitPrice}.`;
            order.lastCheckSummary = msg;
            return { statusLabel: 'Waiting Limit Buy', summary: msg };
          }
        } else if (order.entry === 'signal') {
          const klines = await fetchKlines(acc.exchange, order.symbol, timeframe, 60);
          const r = computeRsi(klines.map((k) => k.close));
          if (r !== null && r < order.rsiBelow) {
            const fill = await placeRealBuyOrder(order, acc);
            order.buyPrice = fill.fillPrice;
            order.buyTime = nowIso;
            order.qty = fill.qty;
            order.exchangeOrderId = fill.exchangeOrderId;
            order.state = 'HOLDING';
            order.targetPrice = fill.fillPrice * (1 + order.targetPct / 100);
            addOrderNote(order, `REAL SIGNAL BUY @ ${fill.fillPrice.toPrecision(6)} (RSI ${r.toFixed(1)})`);
            order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
          } else {
            const msg = `Waiting Signal (${timeframe} RSI < ${order.rsiBelow}): Live RSI ${r !== null ? r.toFixed(1) : '—'} · Price ${px.toPrecision(6)}.`;
            order.lastCheckSummary = msg;
            return { statusLabel: 'Waiting Signal', summary: msg };
          }
        }
      }

      if (order.state === 'HOLDING') {
        const stopPrice =
          order.stopPct > 0 && order.buyPrice ? order.buyPrice * (1 - order.stopPct / 100) : 0;
        if (stopPrice > 0 && px <= stopPrice) {
          await cancelRealSellOrder(order, acc);
          const exitPx = (await placeRealMarketSell(order, acc)) || px;
          completeOrder(order, exitPx, 'REAL STOP LOSS HIT', onCompleted);
          const msg = `Real Stop Loss (${order.stopPct}%) hit @ ${exitPx.toPrecision(6)} (${order.profitPct}%).`;
          order.lastCheckSummary = msg;
          return { statusLabel: 'Stop Loss Hit', summary: msg };
        }

        if (!order.exchangeSellOrderId && order.targetPrice) {
          order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
        }

        if (order.exchangeSellOrderId) {
          const sellCheck = await fetchExchangeOrderStatus(order, acc, order.exchangeSellOrderId);
          const avgExecPrice = sellCheck.avgPrice || order.targetPrice || px;

          if (sellCheck.status === 'FILLED' || sellCheck.status === 'Filled') {
            completeOrder(order, avgExecPrice, 'REAL EXCHANGE TARGET HIT', onCompleted);
            const msg = `Order Hit / Completed on ${acc.exchange.toUpperCase()} (${acc.label}) @ ${avgExecPrice.toPrecision(6)} (+${order.profitPct}%).`;
            order.lastCheckSummary = msg;
            return { statusLabel: 'Order Hit (Completed)', summary: msg };
          }
          if (sellCheck.status === 'CANCELED' || sellCheck.status === 'CANCELLED') {
            order.state = 'CANCELLED';
            order.closedAt = nowIso;
            const msg = `Exchange par sell order #${order.exchangeSellOrderId} cancel paya gaya.`;
            order.lastCheckSummary = msg;
            addOrderNote(order, msg);
            return { statusLabel: 'Cancelled on Exchange', summary: msg };
          }
        }

        const pl = order.buyPrice ? ((px / order.buyPrice - 1) * 100).toFixed(2) : '0.00';
        const msg = `Holding (${acc.exchange.toUpperCase()} · ${acc.apiKeyMask}): Live ${px.toPrecision(6)} (${pl}%), Auto-Sell @ ${order.targetPrice?.toPrecision(6)} (+${order.targetPct}%).`;
        order.lastCheckSummary = msg;
        addOrderNote(order, `Checked API: Holding (${pl}%)`);
        return { statusLabel: 'Holding (Auto-Sell Active)', summary: msg };
      }

      const msg = `Real API (${acc.exchange.toUpperCase()} · ${acc.apiKeyMask}) checked: Live ${px.toPrecision(6)}, State: ${order.state}.`;
      order.lastCheckSummary = msg;
      return { statusLabel: order.state, summary: msg };
    } catch (err: any) {
      const errMsg = `Exchange API check failed (${acc.label}): ${String(err?.message || err)}`;
      order.lastCheckSummary = errMsg;
      addOrderNote(order, errMsg.slice(0, 100));
      return { statusLabel: 'API Check Error', summary: errMsg };
    }
  }

  // 2. DEMO (PAPER) MODE: Check live price AND historical candles since order start / buy
  const px = await fetchTickerPrice(acc.exchange, order.symbol, acc.testnet);
  order.nowPrice = px;

  if (order.state === 'WAITING') {
    let shouldBuy = false;
    let fillPx = px;

    if (order.entry === 'market') {
      shouldBuy = true;
    } else if (order.entry === 'limit') {
      if (px <= order.limitPrice) {
        shouldBuy = true;
        fillPx = px;
      } else {
        // Also check candles since createdAt in case limit price hit while laptop was off!
        const startMs = Date.parse(order.createdAt) || Date.now() - 3600_000;
        const klines = await fetchKlines(acc.exchange, order.symbol, '5m', 200, startMs);
        const touched = klines.find((k) => k.low <= order.limitPrice);
        if (touched) {
          shouldBuy = true;
          fillPx = order.limitPrice;
        }
      }
    } else if (order.entry === 'signal') {
      const klines = await fetchKlines(acc.exchange, order.symbol, timeframe, 60);
      const r = computeRsi(klines.map((k) => k.close));
      if (r !== null && r < order.rsiBelow) {
        shouldBuy = true;
        fillPx = px;
      }
    }

    if (shouldBuy) {
      order.buyPrice = fillPx;
      order.buyTime = nowIso;
      order.qty = order.perUsdt / fillPx;
      order.state = 'HOLDING';
      order.targetPrice = fillPx * (1 + order.targetPct / 100);
      addOrderNote(order, `DEMO BUY @ ${fillPx.toPrecision(6)} (${order.perUsdt} USDT)`);
    } else {
      const msg = `Waiting (${order.entry === 'limit' ? `Limit ${order.limitPrice}` : `RSI < ${order.rsiBelow}`}): Abhi price ${px.toPrecision(6)}.`;
      order.lastCheckSummary = msg;
      return { statusLabel: 'Waiting', summary: msg };
    }
  }

  if (order.state === 'HOLDING' && order.buyPrice && order.targetPrice) {
    // Check live price AND historical 5m candles since buyTime (or createdAt) in case target hit while PC was off!
    const sinceIso = order.buyTime || order.createdAt;
    const sinceMs = Date.parse(sinceIso) || Date.now() - 3600_000;
    let maxHigh = px;
    let minLow = px;
    try {
      const klines = await fetchKlines(acc.exchange, order.symbol, '5m', 250, sinceMs);
      for (const k of klines) {
        if (k.high > maxHigh) maxHigh = k.high;
        if (k.low < minLow) minLow = k.low;
      }
    } catch {
      // use live price if klines fail
    }

    const stopPrice = order.stopPct > 0 ? order.buyPrice * (1 - order.stopPct / 100) : 0;
    if (stopPrice > 0 && minLow <= stopPrice) {
      completeOrder(order, stopPrice, 'DEMO STOP LOSS HIT', onCompleted);
      const msg = `Demo Stop Loss (${order.stopPct}%) hit @ ${stopPrice.toPrecision(6)} (${order.profitPct}%).`;
      order.lastCheckSummary = msg;
      return { statusLabel: 'Stop Loss Hit', summary: msg };
    }

    if (px >= order.targetPrice || maxHigh >= order.targetPrice) {
      const viaHistory = px < order.targetPrice && maxHigh >= order.targetPrice;
      completeOrder(order, order.targetPrice, 'DEMO TARGET HIT', onCompleted);
      const msg = `Order Hit / Completed! Demo target ${order.targetPct}% (${order.targetPrice.toPrecision(6)})${viaHistory ? ' — laptop off hone ke dauran hit hua!' : ' abhi hit ho gaya!'}`;
      order.lastCheckSummary = msg;
      return { statusLabel: 'Order Hit (Completed)', summary: msg };
    }

    const plPct = ((px / order.buyPrice - 1) * 100).toFixed(2);
    const toTargetPct = ((order.targetPrice / px - 1) * 100).toFixed(2);
    const msg = `Holding (Demo): Current ${px.toPrecision(6)} (${Number(plPct) >= 0 ? '+' : ''}${plPct}%), Target ${order.targetPrice.toPrecision(6)} (${toTargetPct}% door hai).`;
    order.lastCheckSummary = msg;
    addOrderNote(order, `Checked Demo: Holding (${plPct}%)`);
    return { statusLabel: 'Holding', summary: msg };
  }

  return { statusLabel: order.state, summary: order.lastCheckSummary || `Status: ${order.state}` };
}

export function completeOrder(
  order: Order,
  exitPrice: number,
  reason: string,
  onCompleted?: (order: Order, reason: string) => void
): void {
  const nowIso = new Date().toISOString();
  order.exitPrice = exitPrice;
  order.state = 'DONE';
  order.closedAt = nowIso;
  if (order.buyPrice && order.buyPrice > 0) {
    order.profitPct = Number(((exitPrice / order.buyPrice - 1) * 100).toFixed(2));
    order.profitUsdt = Number(((order.perUsdt * order.profitPct) / 100).toFixed(3));
  } else {
    order.profitPct = 0;
    order.profitUsdt = 0;
  }
  addOrderNote(order, `${reason}: exit ${exitPrice.toPrecision(6)} (${order.profitPct}%)`);
  if (onCompleted) {
    onCompleted(order, reason);
  }
}
