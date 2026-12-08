import React, { useEffect, useState } from 'react';
import { RefreshCw, Play, Lock, Unlock, Cpu, Sparkles } from 'lucide-react';
import type { ExchangeId, GeminiStrategyRow } from '../types';

interface Props {
  onApplyBot: (row: GeminiStrategyRow) => void;
  onSelectChart: (symbol: string, exchange: ExchangeId) => void;
}

interface LockedStrategyEntry {
  lockedAt: number;
  snapshot: GeminiStrategyRow;
}

type StrategyMode = 'local' | 'gemini';
const LOCK_KEY = 'geminiStrategyLocks.v1';

export const OtherStrategies: React.FC<Props> = ({ onApplyBot, onSelectChart }) => {
  const [mode, setMode] = useState<StrategyMode>('local');
  const [exchange, setExchange] = useState<ExchangeId>('binance');
  const [topN, setTopN] = useState(20);
  const [topMode, setTopMode] = useState<'preset' | 'custom'>('preset');
  const [customTopInput, setCustomTopInput] = useState('100');
  const [signalFilter, setSignalFilter] = useState<'All' | 'BUY NOW' | 'SELL' | 'WATCH' | 'HOLD'>('All');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<GeminiStrategyRow[]>([]);
  const [locked, setLocked] = useState<Record<string, LockedStrategyEntry>>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}');
    } catch {
      return {};
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const saveLocks = (next: Record<string, LockedStrategyEntry>) => {
    setLocked(next);
    try {
      localStorage.setItem(LOCK_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const runAnalysis = async (targetMode: StrategyMode = mode, targetTop: number = topN) => {
    setLoading(true);
    setError(null);
    const endpoint = targetMode === 'gemini' ? '/api/strategies/gemini' : '/api/strategies/other';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exchange, top: targetTop }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Strategy scan failed');
      }
      const incoming: GeminiStrategyRow[] = data.rows || [];
      setRows(incoming);
      setUpdatedAt(data.updatedAt || new Date().toISOString());

      // Refresh any locked rows if present in new scan
      setLocked((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const r of incoming) {
          const k = `${r.strategy}|${r.symbol}`;
          if (next[k]) {
            next[k] = { ...next[k], snapshot: r };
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
      if (targetMode === 'gemini') {
        setRows([]);
      }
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
      runAnalysis(mode, clamped);
    }
  };

  const handleScanClick = () => {
    if (topMode === 'custom') {
      applyCustomTop();
      return;
    }
    runAnalysis(mode, topN);
  };

  useEffect(() => {
    runAnalysis(mode, topN);
  }, [exchange, mode, topN]);

  const q = search.trim().toLowerCase();
  const visibleRows: (GeminiStrategyRow & { lockedOnly?: boolean })[] = rows.filter(
    (r) =>
      (signalFilter === 'All' || r.signal === signalFilter) &&
      (!q ||
        r.symbol.toLowerCase().includes(q) ||
        r.strategy.toLowerCase().includes(q) ||
        (r.strategyScript || '').toLowerCase().includes(q))
  );

  const presentKeys = new Set(visibleRows.map((r) => `${r.strategy}|${r.symbol}`));
  for (const [k, entry] of Object.entries(locked)) {
    if (
      entry?.snapshot &&
      !presentKeys.has(k) &&
      (signalFilter === 'All' || entry.snapshot.signal === signalFilter) &&
      (!q ||
        entry.snapshot.symbol.toLowerCase().includes(q) ||
        entry.snapshot.strategy.toLowerCase().includes(q))
    ) {
      visibleRows.push({ ...entry.snapshot, lockedOnly: true });
      presentKeys.add(k);
    }
  }

  const buyNowCount = rows.filter((r) => r.signal === 'BUY NOW').length;
  const sellCount = rows.filter((r) => r.signal === 'SELL').length;
  const watchCount = rows.filter((r) => r.signal === 'WATCH').length;
  const holdCount = rows.filter((r) => r.signal === 'HOLD').length;

  const toggleLock = (row: GeminiStrategyRow) => {
    const k = `${row.strategy}|${row.symbol}`;
    const next = { ...locked };
    if (next[k]) delete next[k];
    else next[k] = { lockedAt: Date.now(), snapshot: row };
    saveLocks(next);
  };

  return (
    <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
      {/* Header & Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Other Strategies · {mode === 'local' ? 'Without API Key (Live Algorithmic Signals)' : 'Gemini AI Signals (Server API Key)'}
          </h2>
          <p className="text-xs text-slate-400">
            Live coin price, timeframe, RSI aur strategy script/logic · Top {topN} ({rows.length} setups) ·{' '}
            {updatedAt ? `Last updated: ${new Date(updatedAt).toLocaleTimeString()}` : 'Ready'}
          </p>
        </div>

        {/* Two Modes Switch */}
        <div className="inline-flex bg-[#0b0f14] border border-slate-700 rounded-md p-0.5">
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              mode === 'local'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            Without API Key (Live)
          </button>
          <button
            type="button"
            onClick={() => setMode('gemini')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              mode === 'gemini'
                ? 'bg-sky-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Gemini AI (Secrets Key)
          </button>
        </div>
      </div>

      {/* Filters & Signal Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#0e131a] border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => setSignalFilter('All')}
            className={`font-semibold hover:underline ${signalFilter === 'All' ? 'text-sky-300 underline' : 'text-slate-300'}`}
          >
            All: <span className="font-mono">{rows.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('BUY NOW')}
            className={`font-semibold hover:underline ${signalFilter === 'BUY NOW' ? 'text-emerald-300 underline' : 'text-emerald-400'}`}
          >
            BUY NOW: <span className="font-mono">{buyNowCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('WATCH')}
            className={`font-medium hover:underline ${signalFilter === 'WATCH' ? 'text-amber-300 underline' : 'text-amber-400'}`}
          >
            WATCH: <span className="font-mono">{watchCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('HOLD')}
            className={`font-medium hover:underline ${signalFilter === 'HOLD' ? 'text-sky-200 underline' : 'text-sky-300'}`}
          >
            HOLD: <span className="font-mono">{holdCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSignalFilter('SELL')}
            className={`font-medium hover:underline ${signalFilter === 'SELL' ? 'text-rose-300 underline' : 'text-rose-400'}`}
          >
            SELL: <span className="font-mono">{sellCount}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search coin or strategy..."
            className="w-40 bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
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
            <option value="20">Top 20 coins</option>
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
            value={signalFilter}
            onChange={(e) => setSignalFilter(e.target.value as any)}
            className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="All">All Signals</option>
            <option value="BUY NOW">BUY NOW</option>
            <option value="SELL">SELL</option>
            <option value="WATCH">WATCH</option>
            <option value="HOLD">HOLD</option>
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={handleScanClick}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? `Scanning Top ${topN}...` : mode === 'gemini' ? 'Scan Gemini AI' : 'Scan Live Signals'}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/30 text-xs text-rose-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            {mode === 'gemini' ? 'Gemini AI notice: ' : 'Scan notice: '}
            {error}
          </span>
          {mode === 'gemini' && (
            <button
              type="button"
              onClick={() => setMode('local')}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-medium"
            >
              Switch to Without API Key Mode
            </button>
          )}
        </div>
      )}

      {/* Separated Cell Table */}
      <div className="overflow-x-auto max-h-[68vh]">
        <table className="w-full text-left border-collapse min-w-[1340px]">
          <thead className="sticky top-0 z-10 bg-[#0e131a]">
            <tr className="border-b border-slate-700 text-[11px] font-semibold text-slate-300">
              <th className="py-2.5 px-3 border-r border-slate-800">Coin</th>
              <th className="py-2.5 px-3 text-right border-r border-slate-800">Current Price</th>
              <th className="py-2.5 px-3 border-r border-slate-800">Strategy</th>
              <th className="py-2.5 px-3 border-r border-slate-800">Strategy Script / Text</th>
              <th className="py-2.5 px-3 text-center border-r border-slate-800">Timeframe</th>
              <th className="py-2.5 px-3 text-right border-r border-slate-800">RSI</th>
              <th className="py-2.5 px-3 border-r border-slate-800">Trend</th>
              <th className="py-2.5 px-3 border-r border-slate-800">Momentum</th>
              <th className="py-2.5 px-3 border-r border-slate-800">Signal / Stage</th>
              <th className="py-2.5 px-3 border-r border-slate-800">Conditions / Next step</th>
              <th className="py-2.5 px-3 text-center border-r border-slate-800">Lock</th>
              <th className="py-2.5 px-3 text-right">Apply Bot</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 text-xs">
            {loading && visibleRows.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-12 text-center text-slate-400">
                  {mode === 'gemini'
                    ? 'Gemini AI live market data par strategies analyze kar raha hai…'
                    : 'Live exchange data scan karke algorithmic buy/sell signals nikal rahe hain…'}
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-12 text-center text-slate-500">
                  Is filter mein koi coin setup nahi mila. Filter "All" karein ya dubara scan karein.
                </td>
              </tr>
            ) : (
              visibleRows.map((x) => {
                const key = `${x.strategy}|${x.symbol}`;
                const lk = locked[key];
                return (
                  <tr key={key} className="hover:bg-slate-800/40 transition-colors align-top">
                    <td className="py-2.5 px-3 border-r border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => onSelectChart(x.symbol, x.exchange)}
                        className="font-semibold text-slate-100 hover:text-sky-400"
                      >
                        {x.symbol}
                      </button>
                      <div className="text-[11px] font-mono text-slate-500">
                        {x.exchange.toUpperCase()}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono num border-r border-slate-800/80">
                      <div className="text-slate-100 font-semibold">
                        {x.price.toPrecision(6)}
                      </div>
                      {typeof x.chgPct === 'number' && (
                        <div className={`text-[11px] ${x.chgPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {x.chgPct >= 0 ? '+' : ''}{x.chgPct}%
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-3 border-r border-slate-800/80 min-w-[155px]">
                      <div className="font-semibold text-sky-300">{x.strategy}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {x.source === 'gemini' ? 'Gemini AI' : 'Built-in Algo'}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 border-r border-slate-800/80 max-w-[300px]">
                      {x.strategyScript && (
                        <div className="font-mono text-[11px] text-amber-200/95 bg-[#0b0f14] border border-slate-800 rounded px-2 py-1 mb-1 leading-snug">
                          {x.strategyScript}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-300 leading-relaxed">
                        {x.strategyText}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-100 border-r border-slate-800/80">
                      {x.timeframe}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono num text-slate-200 border-r border-slate-800/80">
                      {x.rsi !== null ? x.rsi.toFixed(1) : '—'}
                    </td>

                    <td className="py-2.5 px-3 border-r border-slate-800/80">
                      <span
                        className={
                          x.trend === 'Uptrend'
                            ? 'text-emerald-400'
                            : x.trend === 'Downtrend'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }
                      >
                        {x.trend}
                      </span>
                    </td>

                    <td className="py-2.5 px-3 text-slate-300 max-w-[150px] border-r border-slate-800/80">
                      {x.momentum}
                    </td>

                    <td className="py-2.5 px-3 border-r border-slate-800/80">
                      <div
                        className={`font-bold text-xs ${
                          x.signal === 'BUY NOW'
                            ? 'text-emerald-400'
                            : x.signal === 'SELL'
                            ? 'text-rose-400'
                            : x.signal === 'WATCH'
                            ? 'text-amber-400'
                            : 'text-sky-300'
                        }`}
                      >
                        {x.signal}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{x.stage}</div>
                    </td>

                    <td className="py-2.5 px-3 text-slate-300 max-w-[230px] leading-relaxed border-r border-slate-800/80">
                      <div>{x.conditions}</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-1">
                        TP: {x.suggestedTargetPct}% · SL: {x.suggestedStopPct}%
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center border-r border-slate-800/80">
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
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onApplyBot(x)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 rounded transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3" /> Apply Bot ({x.timeframe})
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
  );
};
