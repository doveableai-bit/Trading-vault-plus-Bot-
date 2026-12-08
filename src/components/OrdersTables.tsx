import React, { useState } from 'react';
import { RefreshCw, Trash2, RotateCcw, XCircle, Check } from 'lucide-react';
import type { Order, OrderMode } from '../types';

interface Props {
  mode: OrderMode;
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
  mode,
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
  const [exchangeFilter, setExchangeFilter] = useState<'all' | Order['exchange']>('all');

  const visibleOrders =
    exchangeFilter === 'all' ? orders : orders.filter((o) => o.exchange === exchangeFilter);

  const byOldestFirst = (a: Order, b: Order) =>
    Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id;

  const openOrders = visibleOrders
    .filter((o) => o.state === 'WAITING' || o.state === 'HOLDING')
    .sort(byOldestFirst);
  const historyOrders = visibleOrders
    .filter((o) => o.state === 'DONE' || o.state === 'CANCELLED')
    .sort(byOldestFirst);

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
              {mode === 'real' ? 'Real Open Orders' : 'Demo Open Orders'}{' '}
              <span className="font-mono text-xs text-slate-400 ml-1">({openOrders.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              Real-time saved in {mode}_bot_data.json · Buy fill hote hi Auto-Sell limit target par lagta hai aur Buy Status &amp; Profit ek hi column mein show hota hai
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter Orders by Exchange"
              value={exchangeFilter}
              onChange={(e) => setExchangeFilter(e.target.value as 'all' | Order['exchange'])}
              className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Exchanges ({orders.length})</option>
              <option value="binance">Binance</option>
              <option value="bybit">Bybit</option>
              <option value="okx">OKX</option>
              <option value="mexc">MEXC</option>
            </select>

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
          <table className="w-full text-left border-collapse min-w-[1140px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-3 w-8"></th>
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Coin</th>
                <th className="py-2.5 px-3">Exchange &amp; API Key</th>
                <th className="py-2.5 px-3">State</th>
                <th className="py-2.5 px-3">Buy Status &amp; Profit</th>
                <th className="py-2.5 px-3">Device &amp; Update Now</th>
                <th className="py-2.5 px-3">Last Check / Log</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {openOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Abhi {mode === 'real' ? 'Real' : 'Demo'} backend mein koi open order nahi hai. Upar &quot;+ New Order&quot; dabayein ya Bot Chat mein likhein.
                  </td>
                </tr>
              ) : (
                openOrders.map((o) => {
                  const hasBuy = Boolean(o.buyPrice && o.buyPrice > 0);
                  const hasNow = Boolean(o.nowPrice && o.nowPrice > 0);
                  const plPct =
                    hasBuy && hasNow ? ((o.nowPrice! / o.buyPrice!) - 1) * 100 : null;
                  const plUsdt = plPct !== null ? (o.perUsdt * plPct) / 100 : null;
                  const isPriceUp = hasBuy && hasNow ? o.nowPrice! >= o.buyPrice! : false;
                  const limitGapPct =
                    !hasBuy && o.entry === 'limit' && hasNow && o.limitPrice > 0
                      ? ((o.nowPrice! / o.limitPrice) - 1) * 100
                      : null;
                  const editVal = inlinePct[o.id] ?? String(o.targetPct);
                  const isChecking = Boolean(checkingIds[o.id]);

                  const buyKindLabel =
                    o.entry === 'limit'
                      ? 'Limit Buy'
                      : o.entry === 'signal'
                      ? 'Signal Buy'
                      : 'Market Buy';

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
                          {o.entry} · TF {o.timeframe || '15m'} · {o.repeat ? 'repeat' : `${o.seq}/${o.total}`}
                        </div>
                        {o.strategyName && (
                          <div className="text-[11px] text-sky-300/90 truncate max-w-[150px]" title={o.strategyName}>
                            {o.strategyName}
                          </div>
                        )}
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
                            o.state === 'HOLDING' ? 'text-sky-400' : 'text-yellow-400'
                          }`}
                        >
                          {o.state}
                        </span>
                      </td>

                      {/* UNIFIED BUY STATUS & PROFIT COLUMN */}
                      <td className="py-2.5 px-3 font-mono num">
                        <div className="text-slate-100">
                          {hasBuy ? (
                            <>
                              <span className="text-slate-100 font-semibold">
                                {buyKindLabel} @ {o.buyPrice!.toPrecision(6)}
                              </span>
                              <span className="text-slate-400"> · {o.perUsdt} USDT</span>
                            </>
                          ) : o.entry === 'limit' ? (
                            <>
                              <span className="text-yellow-400 font-semibold">
                                Waiting Limit @ {o.limitPrice}
                              </span>
                              <span className="text-slate-400"> · {o.perUsdt} USDT</span>
                            </>
                          ) : o.entry === 'signal' ? (
                            <>
                              <span className="text-yellow-400 font-semibold">
                                Waiting Signal (RSI &lt; {o.rsiBelow})
                              </span>
                              <span className="text-slate-400"> · {o.perUsdt} USDT</span>
                            </>
                          ) : (
                            <>
                              <span className="text-yellow-400 font-semibold">
                                Market Buy Pending
                              </span>
                              <span className="text-slate-400"> · {o.perUsdt} USDT</span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          <span className="text-slate-300">
                            Auto-Sell +{o.targetPct}%{o.targetPrice ? ` @ ${o.targetPrice.toPrecision(6)}` : ''}
                          </span>
                          {o.exchangeSellOrderId && (
                            <span className="text-sky-400">(API Sell Active)</span>
                          )}
                          <input
                            type="number"
                            step="any"
                            value={editVal}
                            onChange={(e) =>
                              setInlinePct((prev) => ({ ...prev, [o.id]: e.target.value }))
                            }
                            className="w-14 bg-[#0b0f14] border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-right text-slate-100"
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

                        <div className="text-[11px] mt-1">
                          {plPct !== null && plUsdt !== null ? (
                            <>
                              <span className="text-slate-400">
                                Live {o.nowPrice!.toPrecision(6)}
                              </span>
                              <span className="text-slate-600 mx-1.5">·</span>
                              <span
                                className={`font-bold ${
                                  isPriceUp ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {isPriceUp ? '+' : '-'}
                                {Math.abs(plPct).toFixed(2)}% ({isPriceUp ? '+' : '-'}
                                {Math.abs(plUsdt).toFixed(2)} USDT)
                              </span>
                            </>
                          ) : (
                            <span className="text-yellow-400 font-semibold">
                              Live {hasNow ? o.nowPrice!.toPrecision(6) : '—'}
                              {limitGapPct !== null
                                ? ` · ${limitGapPct >= 0 ? '+' : ''}${limitGapPct.toFixed(2)}% vs Limit (Waiting Hit)`
                                : ' · Waiting Buy Fill'}
                            </span>
                          )}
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

                      <td className="py-2.5 px-3 max-w-[240px]">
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
              {mode === 'real' ? 'Real Order History' : 'Demo Order History'}{' '}
              <span className="font-mono text-xs text-slate-400 ml-1">({historyOrders.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              Completed aur Cancelled orders (Delete ya Reorder karne par {mode}_bot_data.json turant update hoti hai)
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
          <table className="w-full text-left border-collapse min-w-[1080px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-3 w-8"></th>
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Coin</th>
                <th className="py-2.5 px-3">Exchange &amp; Key</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Buy &amp; Profit Summary</th>
                <th className="py-2.5 px-3">Device Memory</th>
                <th className="py-2.5 px-3">Started / Closed</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {historyOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Abhi {mode === 'real' ? 'Real' : 'Demo'} history khali hai.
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
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-100">{o.symbol}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          TF {o.timeframe || '15m'}{o.strategyName ? ` · ${o.strategyName}` : ''}
                        </div>
                      </td>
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

                      {/* UNIFIED BUY & PROFIT SUMMARY COLUMN */}
                      <td className="py-2.5 px-3 font-mono num">
                        <div className="text-slate-200">
                          {o.buyPrice ? `Buy ${o.buyPrice.toPrecision(6)}` : 'Not Filled'} →{' '}
                          {o.exitPrice ? `Sell ${o.exitPrice.toPrecision(6)}` : '—'}
                          <span className="text-slate-500"> · {o.perUsdt} USDT</span>
                        </div>
                        <div className="text-[11px] mt-0.5">
                          {isDone && o.profitPct !== null ? (
                            <span
                              className={
                                o.profitPct >= 0
                                  ? 'text-emerald-400 font-semibold'
                                  : 'text-rose-400 font-semibold'
                              }
                            >
                              Profit: {o.profitPct >= 0 ? '+' : ''}
                              {o.profitPct}% ({o.profitUsdt !== null && o.profitUsdt >= 0 ? '+' : ''}
                              {o.profitUsdt} USDT)
                            </span>
                          ) : (
                            <span className="text-slate-500">Target was +{o.targetPct}% · Cancelled</span>
                          )}
                        </div>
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
