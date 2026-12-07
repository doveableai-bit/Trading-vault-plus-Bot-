import React, { useState } from 'react';
import { RefreshCw, Trash2, RotateCcw, XCircle, Check } from 'lucide-react';
import type { Order } from '../types';

interface Props {
  orders: Order[];
  onUpdateTarget: (id: number, pct: number) => Promise<void>;
  onUpdateNow: (id: number) => Promise<void>;
  onCancel: (id: number) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onReorder: (order: Order) => void;
  onBulkOp: (op: 'cancel' | 'target' | 'delete' | 'update-now', ids: number[], targetPct?: number) => Promise<void>;
  onSelectChart: (symbol: string, exchange: Order['exchange']) => void;
}

const fmtDate = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

const fmtDur = (a: string | null, b: string | null) => {
  if (!a || !b) return '—';
  const mins = Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 60000));
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${(mins / 60).toFixed(1)}h`;
  return `${(mins / 1440).toFixed(1)}d`;
};

export const OrdersTables: React.FC<Props> = ({
  orders,
  onUpdateTarget,
  onUpdateNow,
  onCancel,
  onDelete,
  onReorder,
  onBulkOp,
  onSelectChart,
}) => {
  const [selectedOpen, setSelectedOpen] = useState<number[]>([]);
  const [selectedHist, setSelectedHist] = useState<number[]>([]);
  const [bulkPct, setBulkPct] = useState('');
  const [inlinePct, setInlinePct] = useState<Record<number, string>>({});
  const [checkingIds, setCheckingIds] = useState<Record<number, boolean>>({});

  const openOrders = [...orders]
    .filter((o) => o.state === 'WAITING' || o.state === 'HOLDING')
    .reverse();
  const historyOrders = [...orders]
    .filter((o) => o.state === 'DONE' || o.state === 'CANCELLED')
    .reverse();

  const toggleOpen = (id: number) => {
    setSelectedOpen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleHist = (id: number) => {
    setSelectedHist((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleUpdateNow = async (id: number) => {
    setCheckingIds((prev) => ({ ...prev, [id]: true }));
    try {
      await onUpdateNow(id);
    } finally {
      setCheckingIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  return (
    <div className="space-y-6">
      {/* OPEN ORDERS TABLE */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Open Orders <span className="font-mono text-xs text-slate-400 ml-1">({openOrders.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              Real-time saved in bot_data.json · Har order ka Device status aur Update Now check yahan mojood hai
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'all') setSelectedOpen(openOrders.map((o) => o.id));
                else if (v === 'none') setSelectedOpen([]);
                else if (v === 'pcoff') setSelectedOpen(openOrders.filter((o) => o.deviceStatus === 'PC Off').map((o) => o.id));
                e.target.value = '';
              }}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              defaultValue=""
            >
              <option value="" disabled>Select rows…</option>
              <option value="all">Select all</option>
              <option value="pcoff">Only PC Off orders</option>
              <option value="none">Clear selection</option>
            </select>

            <input
              type="number"
              step="any"
              value={bulkPct}
              onChange={(e) => setBulkPct(e.target.value)}
              placeholder="New %"
              className="w-20 bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
            />
            <button
              type="button"
              disabled={!selectedOpen.length || !(Number(bulkPct) > 0)}
              onClick={async () => {
                await onBulkOp('target', selectedOpen, Number(bulkPct));
                setBulkPct('');
              }}
              className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Update Target ({selectedOpen.length})
            </button>
            <button
              type="button"
              disabled={!selectedOpen.length}
              onClick={async () => {
                await onBulkOp('update-now', selectedOpen);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/30 disabled:opacity-40 text-sky-300 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Update Now ({selectedOpen.length})
            </button>
            <button
              type="button"
              disabled={!selectedOpen.length}
              onClick={async () => {
                await onBulkOp('cancel', selectedOpen);
                setSelectedOpen([]);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 disabled:opacity-40 text-rose-300 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Cancel Selected
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1160px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-3 w-8"></th>
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Coin</th>
                <th className="py-2.5 px-3">Exchange & API Key</th>
                <th className="py-2.5 px-3">State</th>
                <th className="py-2.5 px-3 text-right">Buy / USDT</th>
                <th className="py-2.5 px-3 text-right">Target % / Px</th>
                <th className="py-2.5 px-3 text-right">Now / P&L</th>
                <th className="py-2.5 px-3">Device & Update Now</th>
                <th className="py-2.5 px-3">Last Check / Log</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {openOrders.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500">
                    Abhi koi open order nahi hai. Upar "+ New Order" dabayein ya Bot Chat mein likhein.
                  </td>
                </tr>
              ) : (
                openOrders.map((o) => {
                  const plPct =
                    o.buyPrice && o.nowPrice ? ((o.nowPrice / o.buyPrice - 1) * 100) : null;
                  const editVal = inlinePct[o.id] ?? String(o.targetPct);
                  const isChecking = Boolean(checkingIds[o.id]);

                  return (
                    <tr
                      key={o.id}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={selectedOpen.includes(o.id)}
                          onChange={() => toggleOpen(o.id)}
                          className="rounded border-slate-600 bg-[#0b0f14]"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono num text-slate-400">{o.id}</td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => onSelectChart(o.symbol, o.exchange)}
                          className="font-semibold text-slate-100 hover:text-sky-400 transition-colors"
                        >
                          {o.symbol}
                        </button>
                        <div className="text-[11px] text-slate-500">
                          {o.entry} · {o.repeat ? 'repeat' : `${o.seq}/${o.total}`}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-200">
                          {o.exchange.toUpperCase()} · {o.accountLabel}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {o.mode === 'real' ? 'REAL' : 'DEMO'} · {o.apiKeyMask}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-semibold ${
                            o.state === 'HOLDING' ? 'text-sky-400' : 'text-amber-400'
                          }`}
                        >
                          {o.state}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono num">
                        <div className="text-slate-200">
                          {o.buyPrice ? o.buyPrice.toPrecision(6) : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500">{o.perUsdt} USDT</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono num">
                        <div className="text-slate-200">
                          {o.targetPct}% {o.targetPrice ? `(${o.targetPrice.toPrecision(6)})` : ''}
                        </div>
                        <div className="flex items-center justify-end gap-1 mt-1">
                          <input
                            type="number"
                            step="any"
                            value={editVal}
                            onChange={(e) =>
                              setInlinePct((prev) => ({ ...prev, [o.id]: e.target.value }))
                            }
                            className="w-16 bg-[#0b0f14] border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-right text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => onUpdateTarget(o.id, Number(editVal))}
                            className="px-1.5 py-0.5 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded"
                            title="Save target %"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono num">
                        <div className="text-slate-200">
                          {o.nowPrice ? o.nowPrice.toPrecision(6) : '—'}
                        </div>
                        <div
                          className={`text-[11px] font-semibold ${
                            plPct === null
                              ? 'text-slate-500'
                              : plPct >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {plPct === null ? '—' : `${plPct >= 0 ? '+' : ''}${plPct.toFixed(2)}%`}
                        </div>
                      </td>

                      {/* DEVICE & UPDATE NOW COLUMN */}
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div>
                            <div
                              className={`font-semibold ${
                                o.deviceStatus === 'PC Off' ? 'text-amber-400' : 'text-emerald-400'
                              }`}
                            >
                              {o.deviceStatus}
                              {o.offCountDuringOrder > 0 ? ` (${o.offCountDuringOrder}× off)` : ''}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {o.deviceName}
                              {o.lastOffAt ? ` · Off ${fmtDate(o.lastOffAt)}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isChecking}
                            onClick={() => handleUpdateNow(o.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`} />
                            Update Now
                          </button>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 max-w-[260px]">
                        <div className="text-slate-200 truncate" title={o.lastCheckSummary}>
                          {o.lastCheckSummary || o.notes.at(-1) || '—'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          Checked: {fmtDate(o.lastCheckedAt)}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onCancel(o.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded transition-colors whitespace-nowrap shrink-0"
                        >
                          <XCircle className="w-3 h-3" /> Cancel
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

      {/* HISTORY TABLE */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Order History <span className="font-mono text-xs text-slate-400 ml-1">({historyOrders.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              Completed aur Cancelled orders (Delete ya Reorder karne par storage turant update hoti hai)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'all') setSelectedHist(historyOrders.map((o) => o.id));
                else if (v === 'done') setSelectedHist(historyOrders.filter((o) => o.state === 'DONE').map((o) => o.id));
                else if (v === 'cancelled') setSelectedHist(historyOrders.filter((o) => o.state === 'CANCELLED').map((o) => o.id));
                else if (v === 'none') setSelectedHist([]);
                e.target.value = '';
              }}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              defaultValue=""
            >
              <option value="" disabled>Select rows…</option>
              <option value="all">Select all</option>
              <option value="done">Completed only</option>
              <option value="cancelled">Cancelled only</option>
              <option value="none">Clear selection</option>
            </select>
            <button
              type="button"
              disabled={!selectedHist.length}
              onClick={async () => {
                await onBulkOp('delete', selectedHist);
                setSelectedHist([]);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 disabled:opacity-40 text-rose-300 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Selected ({selectedHist.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1120px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-3 w-8"></th>
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Coin</th>
                <th className="py-2.5 px-3">Exchange & Key</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Buy → Exit</th>
                <th className="py-2.5 px-3 text-right">Profit % / USDT</th>
                <th className="py-2.5 px-3">Device Memory</th>
                <th className="py-2.5 px-3">Started / Closed</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {historyOrders.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">
                    Abhi history khali hai.
                  </td>
                </tr>
              ) : (
                historyOrders.map((o) => {
                  const isDone = o.state === 'DONE';
                  return (
                    <tr key={o.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={selectedHist.includes(o.id)}
                          onChange={() => toggleHist(o.id)}
                          className="rounded border-slate-600 bg-[#0b0f14]"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono num text-slate-400">{o.id}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">{o.symbol}</td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-200">{o.exchange.toUpperCase()} · {o.accountLabel}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {o.mode.toUpperCase()} · {o.apiKeyMask}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={isDone ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                          {isDone ? 'Complete' : 'Cancelled'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono num text-slate-300">
                        {o.buyPrice ? o.buyPrice.toPrecision(6) : '—'} →{' '}
                        {o.exitPrice ? o.exitPrice.toPrecision(6) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono num">
                        {isDone && o.profitPct !== null ? (
                          <span className={o.profitPct >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                            {o.profitPct >= 0 ? '+' : ''}{o.profitPct}% ({o.profitUsdt !== null && o.profitUsdt >= 0 ? '+' : ''}{o.profitUsdt} USDT)
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={o.deviceStatus === 'PC Off' ? 'text-amber-400' : 'text-slate-300'}>
                          {o.deviceStatus}
                        </span>
                        <span className="text-slate-500">
                          {o.offCountDuringOrder > 0 ? ` (${o.offCountDuringOrder}× off)` : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                        <div>{fmtDate(o.createdAt)}</div>
                        <div>{fmtDate(o.closedAt)} · {fmtDur(o.createdAt, o.closedAt)}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onReorder(o)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" /> Reorder
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(o.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded transition-colors"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
