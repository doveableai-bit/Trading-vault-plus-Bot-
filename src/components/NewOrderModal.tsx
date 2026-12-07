import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { BotSettings, EntryType, ExchangeAccount } from '../types';

interface Props {
  open: boolean;
  accounts: ExchangeAccount[];
  settings: BotSettings;
  initialSymbol?: string;
  initialAccountId?: string;
  initialPrice?: number;
  initialPer?: number;
  initialTarget?: number;
  initialStop?: number;
  initialEntry?: EntryType;
  initialRepeat?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    symbol: string;
    accountId: string;
    perUsdt: number;
    budgetUsdt: number;
    total: number;
    targetPct: number;
    stopPct: number;
    entry: EntryType;
    limitPrice: number;
    rsiBelow: number;
    repeat: boolean;
  }) => Promise<void>;
}

export const NewOrderModal: React.FC<Props> = ({
  open,
  accounts,
  settings,
  initialSymbol = 'BTC/USDT',
  initialAccountId,
  initialPrice,
  initialPer,
  initialTarget,
  initialStop,
  initialEntry = 'market',
  initialRepeat = false,
  onClose,
  onSubmit,
}) => {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [accountId, setAccountId] = useState(initialAccountId || accounts[0]?.id || '');
  const [perUsdt, setPerUsdt] = useState(String(initialPer ?? settings.defaultPerUsdt));
  const [budgetUsdt, setBudgetUsdt] = useState(String((initialPer ?? settings.defaultPerUsdt) * 2));
  const [total, setTotal] = useState('1');
  const [targetPct, setTargetPct] = useState(String(initialTarget ?? settings.defaultProfitPct));
  const [stopPct, setStopPct] = useState(initialStop ? String(initialStop) : '');
  const [entry, setEntry] = useState<EntryType>(initialEntry);
  const [limitPrice, setLimitPrice] = useState(initialPrice ? String(initialPrice) : '');
  const [rsiBelow, setRsiBelow] = useState('30');
  const [repeat, setRepeat] = useState(initialRepeat);
  const [zoneInfo, setZoneInfo] = useState<string>('Buy zone check ho raha hai...');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSymbol(initialSymbol);
    setAccountId(initialAccountId || accounts[0]?.id || '');
    setPerUsdt(String(initialPer ?? settings.defaultPerUsdt));
    setBudgetUsdt(String((initialPer ?? settings.defaultPerUsdt) * 2));
    setTargetPct(String(initialTarget ?? settings.defaultProfitPct));
    setStopPct(initialStop ? String(initialStop) : '');
    setEntry(initialEntry);
    setLimitPrice(initialPrice ? String(initialPrice) : '');
    setRepeat(initialRepeat);
    setError(null);
  }, [open, initialSymbol, initialAccountId, initialPrice, initialPer, initialTarget, initialStop, initialEntry, initialRepeat]);

  useEffect(() => {
    if (!open || !symbol.trim()) return;
    const acc = accounts.find((a) => a.id === accountId) || accounts[0];
    setZoneInfo('Buy zone check ho raha hai...');
    fetch(`/api/market/info?symbol=${encodeURIComponent(symbol)}&exchange=${acc?.exchange || 'binance'}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setZoneInfo(`Price check unavailable (${d.error})`);
        else {
          setZoneInfo(
            `Live ${Number(d.price).toPrecision(6)} · RSI ${d.rsi} (${d.tf}) · ${
              d.zone ? 'Buy zone mein hai' : 'Abhi buy zone mein nahi'
            }`
          );
          if (!limitPrice && entry === 'limit') setLimitPrice(String(d.price));
        }
      })
      .catch(() => setZoneInfo('Zone check unavailable'));
  }, [open, symbol, accountId]);

  if (!open) return null;

  const selectedAcc = accounts.find((a) => a.id === accountId) || accounts[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        symbol,
        accountId,
        perUsdt: Number(perUsdt),
        budgetUsdt: Number(budgetUsdt) || Number(perUsdt),
        total: Math.max(1, Number(total) || 1),
        targetPct: Number(targetPct),
        stopPct: Number(stopPct) || 0,
        entry,
        limitPrice: Number(limitPrice) || 0,
        rsiBelow: Number(rsiBelow) || 30,
        repeat,
      });
      onClose();
    } catch (err: any) {
      setError(String(err?.message || err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#121821] border border-slate-700 rounded-lg overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Place Bot Order</h3>
            <p className="text-xs text-slate-400">{zoneInfo}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-100 rounded"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 text-xs bg-rose-500/15 border border-rose-500/40 text-rose-300 rounded">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block sm:col-span-2">
              <span className="text-xs text-slate-400">Exchange & API Key Account</span>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} — {a.exchange.toUpperCase()} ({a.mode === 'real' ? 'REAL API' : 'DEMO PAPER'} · {a.apiKeyMask})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Coin Pair</span>
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                required
                placeholder="BTC/USDT"
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Entry Type</span>
              <select
                value={entry}
                onChange={(e) => setEntry(e.target.value as EntryType)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
              >
                <option value="market">Market (Immediate)</option>
                <option value="limit">Limit Price</option>
                <option value="signal">Signal (Wait for RSI Dip)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">USDT per Order (min 5)</span>
              <input
                type="number"
                step="any"
                min="5"
                value={perUsdt}
                onChange={(e) => setPerUsdt(e.target.value)}
                required
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Target Profit %</span>
              <input
                type="number"
                step="any"
                min="0.1"
                value={targetPct}
                onChange={(e) => setTargetPct(e.target.value)}
                required
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Stop Loss % (0 = Off)</span>
              <input
                type="number"
                step="any"
                value={stopPct}
                onChange={(e) => setStopPct(e.target.value)}
                placeholder="0"
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Sequential Orders Count</span>
              <input
                type="number"
                min="1"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            {entry === 'limit' && (
              <label className="block sm:col-span-2">
                <span className="text-xs text-slate-400">Limit Buy Price</span>
                <input
                  type="number"
                  step="any"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  required
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>
            )}

            {entry === 'signal' && (
              <label className="block sm:col-span-2">
                <span className="text-xs text-slate-400">Buy when RSI falls below</span>
                <input
                  type="number"
                  value={rsiBelow}
                  onChange={(e) => setRsiBelow(e.target.value)}
                  required
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={repeat}
              onChange={(e) => setRepeat(e.target.checked)}
            />
            Repeat automatically after target hit
          </label>

          {selectedAcc?.mode === 'real' && (
            <div className="p-2.5 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded">
              Real API Mode selected ({selectedAcc.label}). Ye real exchange par order lagayega.
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded"
            >
              {submitting ? 'Placing Order...' : 'Start Bot Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
