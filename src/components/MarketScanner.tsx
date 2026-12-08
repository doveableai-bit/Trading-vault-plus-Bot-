import React, { useEffect, useState } from 'react';
import { RefreshCw, Play, Lock, Unlock } from 'lucide-react';
import type { ExchangeId, HtmlStrategyName, ScannerRow, StrategyMatchRow } from '../types';

interface Props {
  onApplyBot: (
    symbol: string,
    exchange: ExchangeId,
    price: number,
    timeframe?: string,
    strategyName?: string,
    meta?: { signal?: string; rsi?: number | null; trend?: string }
  ) => void;
  onSelectChart: (symbol: string, exchange: ExchangeId) => void;
}

interface LockedEntry {
  lockedAt: number;
  updatedAt: number;
  snapshot: StrategyMatchRow;
}

const STRATEGIES: ('All' | HtmlStrategyName)[] = [
  'All',
  'V1 Method',
  'ICT Method',
  'VSA',
  'Hidden Bullish',
  'Hidden Bearish',
  'OC Gap',
  'Scalp 1',
  'Volume Plus Support',
];

const LOCK_KEY = 'vsaRowLocks.v1';

const strategyTimeframe = (strat: HtmlStrategyName): string => {
  if (strat === 'Hidden Bullish' || strat === 'Hidden Bearish') return '30m';
  if (strat === 'OC Gap') return '4h';
  return '1h';
};

export const MarketScanner: React.FC<Props> = ({ onApplyBot, onSelectChart }) => {
  const [exchange, setExchange] = useState<ExchangeId>('binance');
  const [topN, setTopN] = useState(25);
  const [topMode, setTopMode] = useState<'preset' | 'custom'>('preset');
  const [customTopInput, setCustomTopInput] = useState('100');
  const [strategyFilter, setStrategyFilter] = useState<'All' | HtmlStrategyName>('All');
  const [signalFilter, setSignalFilter] = useState<
    'All' | 'BUY' | 'SELL' | 'WAIT' | 'WATCH' | 'WARNING' | 'Pattern monitor'
  >('All');
  const [search, setSearch] = useState('');

  // RSI Scanner filters
  const [rsiMode, setRsiMode] = useState<'auto' | 'custom'>('auto');
  const [rsiMin, setRsiMin] = useState('30');
  const [rsiMax, setRsiMax] = useState('40');
  const [statusFilter, setStatusFilter] = useState<'any' | 'Consolidation' | 'Uptrend' | 'Downtrend'>('any');
  const [rsiSignalFilter, setRsiSignalFilter] = useState<'All' | 'BUY' | 'SELL' | 'WATCH' | 'NEUTRAL'>('All');

  const [rsiRows, setRsiRows] = useState<ScannerRow[]>([]);
  const [strategyRows, setStrategyRows] = useState<StrategyMatchRow[]>([]);
  const [locked, setLocked] = useState<Record<string, LockedEntry>>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}');
    } catch {
      return {};
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const saveLocks = (next: Record<string, LockedEntry>) => {
    setLocked(next);
    try {
      localStorage.setItem(LOCK_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const runScan = async (targetTop = topN) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/market/scan?exchange=${exchange}&top=${targetTop}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Scan failed');
      const incomingRsi: ScannerRow[] = data.rows || [];
      const incomingStrat: StrategyMatchRow[] = data.strategyRows || [];
      setRsiRows(incomingRsi);
      setStrategyRows(incomingStrat);
      setUpdatedAt(data.updatedAt);

      // Update locked snapshots if present in latest scan
      setLocked((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const row of incomingStrat) {
          const k = `${row.strat}|${row.symbol}`;
          if (next[k]) {
            next[k] = { ...next[k], updatedAt: Date.now(), snapshot: row };
            changed = true;
          }
        }
        if (changed) {
          try {
            localStorage.setItem(LOCK_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
        }
        return changed ? next : prev;
      });
    } catch (err: any) {
      setError(String(err?.message || err));
    } finally {
      setLoading(false);
    }
  };

  const applyCustomTop = () => {
    const parsed = Math.round(Number(customTopInput));
    const clamped = Math.min(1000, Math.max(5, Number.isFinite(parsed) ? parsed : topN));
    setCustomTopInput(String(clamped));
    if (clamped !== topN) {
      setTopN(clamped);
    } else {
      runScan(clamped);
    }
  };

  const handleScanNow = () => {
    if (topMode === 'custom') {
      applyCustomTop();
      return;
    }
    runScan(topN);
  };

  useEffect(() => {
    runScan(topN);
  }, [exchange, topN]);

  // Merge live strategy matches + locked-only rows matching filter
  const q = search.trim().toLowerCase();
  const baseStrategyRows: (StrategyMatchRow & { lockedOnly?: boolean })[] = strategyRows.filter(
    (x) =>
      (strategyFilter === 'All' || x.strat === strategyFilter) &&
      (!q || x.symbol.toLowerCase().includes(q))
  );
  const presentKeys = new Set(baseStrategyRows.map((x) => `${x.strat}|${x.symbol}`));
  for (const [k, entry] of Object.entries(locked)) {
    if (
      entry?.snapshot &&
      !presentKeys.has(k) &&
      (strategyFilter === 'All' || entry.snapshot.strat === strategyFilter) &&
      (!q || entry.snapshot.symbol.toLowerCase().includes(q))
    ) {
      baseStrategyRows.push({ ...entry.snapshot, lockedOnly: true });
      presentKeys.add(k);
    }
  }

  const buyCount = baseStrategyRows.filter((x) => x.trig === 'BUY').length;
  const sellCount = baseStrategyRows.filter((x) => x.trig === 'SELL').length;
  const waitCount = baseStrategyRows.filter((x) => x.trig === 'WAIT').length;
  const watchCount = baseStrategyRows.filter((x) => x.trig === 'WATCH').length;

  const visibleStrategyRows = baseStrategyRows.filter(
    (x) => signalFilter === 'All' || x.trig === signalFilter
  );

  const toggleLock = (row: StrategyMatchRow) => {
    const k = `${row.strat}|${row.symbol}`;
    const next = { ...locked };
    if (next[k]) {
      delete next[k];
    } else {
      next[k] = { lockedAt: Date.now(), updatedAt: Date.now(), snapshot: row };
    }
    saveLocks(next);
  };

  // RSI Table Filtering
  const lo = Number(rsiMin) || 0;
  const hi = Number(rsiMax) || 100;
  const [minR, maxR] = lo <= hi ? [lo, hi] : [hi, lo];
  const visibleRsiRows = rsiRows.filter((r) => {
    if (q && !r.symbol.toLowerCase().includes(q)) return false;
    if (statusFilter !== 'any' && r.trend !== statusFilter) return false;
    if (rsiSignalFilter !== 'All' && r.signal !== rsiSignalFilter) return false;
    if (rsiMode === 'custom') {
      const refRsi = r.rsi1h ?? r.rsi15m;
      if (refRsi === null || refRsi < minR || refRsi > maxR) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* 1. LIVE STRATEGY SCANNER (EXACT 8 HTML STRATEGIES) */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Live Strategy Scanner · V1 / ICT / VSA / Divergence / OC Gap / Scalp 1 / Volume Plus Support
            </h2>
            <p className="text-xs text-slate-400">
              Har coin ko all 8 HTML strategies ke liye alag evaluate kiya jata hai · Top {topN} ({rsiRows.length} loaded) ·{' '}
              {updatedAt ? `Last scan: ${new Date(updatedAt).toLocaleTimeString()}` : 'Scanning...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search coin..."
              className="w-32 bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
            />
            <select
              value={exchange}
              onChange={(e) => setExchange(e.target.value as ExchangeId)}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="binance">Binance</option>
              <option value="bybit">Bybit</option>
              <option value="okx">OKX</option>
              <option value="mexc">MEXC</option>
            </select>
            <select
              value={topMode === 'custom' ? 'custom' : String(topN)}
              onChange={(e) => {
                if (e.target.value === 'custom') {
                  setTopMode('custom');
                  setCustomTopInput(String(topN));
                } else {
                  setTopMode('preset');
                  setTopN(Number(e.target.value));
                }
              }}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="15">Top 15 coins</option>
              <option value="25">Top 25 coins</option>
              <option value="50">Top 50 coins</option>
              <option value="100">Top 100 coins</option>
              <option value="200">Top 200 coins</option>
              <option value="500">Top 500 coins</option>
              <option value="1000">Top 1000 coins</option>
              <option value="custom">Custom count...</option>
            </select>
            {topMode === 'custom' && (
              <div className="inline-flex items-center gap-1 bg-[#0b0f14] border border-sky-500/40 rounded px-1.5 py-0.5">
                <input
                  type="number"
                  min={5}
                  max={1000}
                  value={customTopInput}
                  onChange={(e) => setCustomTopInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyCustomTop();
                    }
                  }}
                  placeholder="5-1000"
                  title="Custom coin count (5 to 1000)"
                  className="w-16 bg-transparent px-1 py-1 text-xs font-mono text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={applyCustomTop}
                  disabled={loading}
                  className="px-2 py-0.5 text-[11px] font-medium bg-sky-600/80 hover:bg-sky-500 disabled:opacity-50 text-white rounded"
                >
                  Set
                </button>
              </div>
            )}
            <select
              value={strategyFilter}
              onChange={(e) => setStrategyFilter(e.target.value as 'All' | HtmlStrategyName)}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              {STRATEGIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={signalFilter}
              onChange={(e) => setSignalFilter(e.target.value as any)}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="All">All Signals</option>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="WAIT">WAIT</option>
              <option value="WATCH">WATCH</option>
              <option value="WARNING">WARNING</option>
              <option value="Pattern monitor">Pattern monitor</option>
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={handleScanNow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? `Scanning Top ${topN}...` : 'Scan Now'}
            </button>
          </div>
        </div>

        {/* Signal Quick Filter Bar */}
        <div className="flex flex-wrap items-center gap-4 px-4 py-2 bg-[#0e131a] border-b border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setSignalFilter('All')}
            className={`font-semibold hover:underline ${signalFilter === 'All' ? 'text-sky-300 underline' : 'text-slate-300'}`}
          >
            All: <span className="font-mono">{baseStrategyRows.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('BUY')}
            className={`font-semibold hover:underline ${signalFilter === 'BUY' ? 'text-emerald-300 underline' : 'text-emerald-400'}`}
          >
            BUY: <span className="font-mono">{buyCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('SELL')}
            className={`font-medium hover:underline ${signalFilter === 'SELL' ? 'text-rose-300 underline' : 'text-rose-400'}`}
          >
            SELL: <span className="font-mono">{sellCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('WAIT')}
            className={`font-medium hover:underline ${signalFilter === 'WAIT' ? 'text-amber-300 underline' : 'text-amber-400'}`}
          >
            WAIT: <span className="font-mono">{waitCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('WATCH')}
            className={`font-medium hover:underline ${signalFilter === 'WATCH' ? 'text-amber-200 underline' : 'text-amber-300'}`}
          >
            WATCH: <span className="font-mono">{watchCount}</span>
          </button>
        </div>

        {error && (
          <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/30 text-xs text-rose-300">
            Scanner network notice: {error}
          </div>
        )}

        <div className="overflow-x-auto max-h-[55vh]">
          <table className="w-full text-left border-collapse min-w-[1120px]">
            <thead className="sticky top-0 z-10 bg-[#0e131a]">
              <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-3">Coin</th>
                <th className="py-2.5 px-3">Strategy</th>
                <th className="py-2.5 px-3">Timeframe</th>
                <th className="py-2.5 px-3 text-right">RSI</th>
                <th className="py-2.5 px-3">Trend</th>
                <th className="py-2.5 px-3">Momentum</th>
                <th className="py-2.5 px-3">Signal / Stage</th>
                <th className="py-2.5 px-3">Conditions / Next step</th>
                <th className="py-2.5 px-3">Lock</th>
                <th className="py-2.5 px-3 text-right">Bot</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {loading && visibleStrategyRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400">
                    All 8 strategies scan ho rahi hain…
                  </td>
                </tr>
              ) : visibleStrategyRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    Is scan mein "{strategyFilter}" strategy ka koi matching setup nahi mila. (Filter "All" par set karein ya Top coins barhayein.)
                  </td>
                </tr>
              ) : (
                visibleStrategyRows.map((x) => {
                  const key = `${x.strat}|${x.symbol}`;
                  const lk = locked[key];
                  return (
                    <tr key={key} className="hover:bg-slate-800/40 transition-colors align-top">
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => onSelectChart(x.symbol, x.exchange)}
                          className="font-semibold text-slate-100 hover:text-sky-400"
                        >
                          {x.symbol}
                        </button>
                        <div className="text-[11px] font-mono text-slate-400">
                          {x.price.toPrecision(6)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-200">{x.strat}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-300">{x.tf}</td>
                      <td className="py-2.5 px-3 text-right font-mono num text-slate-200">
                        {x.rv !== null ? x.rv.toFixed(1) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">{x.trendLabel}</td>
                      <td className="py-2.5 px-3 text-slate-300 max-w-[180px]">{x.momentum}</td>
                      <td className="py-2.5 px-3">
                        <div
                          className={`font-medium ${
                            x.kind === 'live'
                              ? 'text-emerald-400'
                              : x.kind === 'potential'
                              ? 'text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {x.stage}
                        </div>
                        <div
                          className={`font-bold text-[11px] mt-0.5 ${
                            x.trig === 'BUY'
                              ? 'text-emerald-400'
                              : x.trig === 'SELL' || x.trig === 'WARNING'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {x.trig}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 max-w-[300px] leading-relaxed">
                        {x.why}
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => toggleLock(x)}
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                            lk
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {lk ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          {lk ? 'Locked' : 'Lock'}
                        </button>
                        {lk && (
                          <div className="text-[10px] font-mono text-slate-500 mt-1">
                            {new Date(lk.lockedAt).toLocaleTimeString()}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onApplyBot(
                              x.symbol,
                              x.exchange,
                              x.price,
                              strategyTimeframe(x.strat),
                              x.strat,
                              { signal: x.trig, rsi: x.rv, trend: x.trendLabel }
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 rounded transition-colors whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3" /> Apply Bot
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. MULTI-TIMEFRAME RSI LIVE SCANNER */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Multi-Timeframe RSI Scanner ({visibleRsiRows.length})
            </h2>
            <p className="text-xs text-slate-400">
              15m, 1H, 4H, 1D RSI + Market Status (Consolidation / Uptrend / Downtrend)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={rsiMode}
              onChange={(e) => setRsiMode(e.target.value as 'auto' | 'custom')}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="auto">RSI Auto (all)</option>
              <option value="custom">Custom RSI Range</option>
            </select>
            {rsiMode === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={rsiMin}
                  onChange={(e) => setRsiMin(e.target.value)}
                  className="w-16 bg-[#0b0f14] border border-slate-700 rounded px-2 py-1.5 text-xs font-mono text-slate-100"
                  placeholder="From"
                />
                <span className="text-xs text-slate-500">to</span>
                <input
                  type="number"
                  value={rsiMax}
                  onChange={(e) => setRsiMax(e.target.value)}
                  className="w-16 bg-[#0b0f14] border border-slate-700 rounded px-2 py-1.5 text-xs font-mono text-slate-100"
                  placeholder="To"
                />
              </div>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="any">Any status</option>
              <option value="Consolidation">Consolidation</option>
              <option value="Uptrend">Uptrend</option>
              <option value="Downtrend">Downtrend</option>
            </select>
            <select
              value={rsiSignalFilter}
              onChange={(e) => setRsiSignalFilter(e.target.value as any)}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="All">All Signals</option>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="WATCH">WATCH</option>
              <option value="NEUTRAL">NEUTRAL</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[45vh]">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead className="sticky top-0 z-10 bg-[#0e131a]">
              <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-3">Coin</th>
                <th className="py-2.5 px-3 text-right">Price</th>
                <th className="py-2.5 px-3 text-right">24h %</th>
                <th className="py-2.5 px-3 text-right">15m RSI</th>
                <th className="py-2.5 px-3 text-right">1H RSI</th>
                <th className="py-2.5 px-3 text-right">4H RSI</th>
                <th className="py-2.5 px-3 text-right">1D RSI</th>
                <th className="py-2.5 px-3">Market Status</th>
                <th className="py-2.5 px-3">Signal</th>
                <th className="py-2.5 px-3 text-right">Bot</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {visibleRsiRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">
                    Is filter mein koi coin nahi mila.
                  </td>
                </tr>
              ) : (
                visibleRsiRows.map((r) => (
                  <tr key={r.symbol} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => onSelectChart(r.symbol, r.exchange)}
                        className="font-semibold text-slate-100 hover:text-sky-400"
                      >
                        {r.symbol}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-200">
                      {r.price.toPrecision(6)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono num ${
                        r.chgPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {r.chgPct >= 0 ? '+' : ''}{r.chgPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-200">{r.rsi15m ?? '—'}</td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-200">{r.rsi1h ?? '—'}</td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-200">{r.rsi4h ?? '—'}</td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-200">{r.rsi1d ?? '—'}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          r.trend === 'Uptrend'
                            ? 'text-emerald-400'
                            : r.trend === 'Downtrend'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }
                      >
                        {r.trend}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-bold ${
                          r.signal === 'BUY'
                            ? 'text-emerald-400'
                            : r.signal === 'SELL'
                            ? 'text-rose-400'
                            : r.signal === 'WATCH'
                            ? 'text-amber-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {r.signal}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onApplyBot(
                            r.symbol,
                            r.exchange,
                            r.price,
                            rsiMode === 'custom' ? '1h' : '15m',
                            'RSI Scanner',
                            {
                              signal: r.signal,
                              rsi: rsiMode === 'custom' ? r.rsi1h ?? r.rsi15m : r.rsi15m,
                              trend: r.trend,
                            }
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 rounded transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3" /> Apply Bot
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
