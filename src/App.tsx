import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Power, KeyRound } from 'lucide-react';
import type { BotStateResponse, ExchangeId, Order, OrderMode } from './types';
import { CandlestickChart } from './components/CandlestickChart';
import { BotChat } from './components/BotChat';
import { OrdersTables } from './components/OrdersTables';
import { MarketScanner } from './components/MarketScanner';
import { AccountsManager } from './components/AccountsManager';
import { DeviceDiagnostics } from './components/DeviceDiagnostics';
import { NewOrderModal } from './components/NewOrderModal';
import { OtherStrategies } from './components/OtherStrategies';
import { ConfirmActionModal, type ConfirmActionSpec } from './components/ConfirmActionModal';

type TabId = 'orders' | 'scanner' | 'otherStrategies' | 'accounts' | 'diagnostics';

export default function App() {
  const [botMode, setBotMode] = useState<OrderMode>(() =>
    localStorage.getItem('tradevault.mode') === 'real' ? 'real' : 'demo'
  );
  const [activeAccountId, setActiveAccountId] = useState<string>('');
  const [state, setState] = useState<BotStateResponse | null>(null);
  const [tab, setTab] = useState<TabId>('orders');
  const [chartSym, setChartSym] = useState('BTC/USDT');
  const [chartExchange, setChartExchange] = useState<ExchangeId>('binance');
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'warn' | 'err' } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalPrefill, setModalPrefill] = useState<{
    symbol?: string;
    exchange?: ExchangeId;
    accountId?: string;
    price?: number;
    per?: number;
    target?: number;
    stop?: number;
    entry?: Order['entry'];
    timeframe?: string;
    strategyName?: string;
    repeat?: boolean;
  }>({});
  const [confirmSpec, setConfirmSpec] = useState<ConfirmActionSpec | null>(null);

  const lastAlertChatIdRef = useRef<number>(0);
  const hiddenAtRef = useRef<number | null>(null);
  const botModeRef = useRef<OrderMode>(botMode);
  botModeRef.current = botMode;

  const showToast = useCallback((text: string, kind: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ text, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchState = useCallback(async (targetMode?: OrderMode) => {
    const modeToFetch = targetMode ?? botModeRef.current;
    try {
      const res = await fetch(`/api/state?mode=${modeToFetch}`);
      if (!res.ok) return;
      const data: BotStateResponse = await res.json();
      if (botModeRef.current !== modeToFetch) return;
      setState(data);

      setActiveAccountId((prev) => {
        if (prev && data.accounts.some((a) => a.id === prev)) return prev;
        return data.accounts[0]?.id || '';
      });

      const latestChat = data.chat.at(-1);
      if (latestChat && latestChat.id > lastAlertChatIdRef.current) {
        if (lastAlertChatIdRef.current !== 0 && latestChat.who === 'bot' && latestChat.alert) {
          if (data.settings.browserAlert && window.Notification && Notification.permission === 'granted') {
            new Notification(`TradeVault [${modeToFetch.toUpperCase()}]`, { body: latestChat.text });
          }
          if (data.settings.voiceAlert && window.speechSynthesis) {
            window.speechSynthesis.speak(new SpeechSynthesisUtterance(latestChat.text));
          }
        }
        lastAlertChatIdRef.current = latestChat.id;
      }
    } catch {
      // keep existing state if momentary network blip
    }
  }, []);

  useEffect(() => {
    fetchState(botMode);
    const timer = setInterval(() => fetchState(botMode), 3500);
    return () => clearInterval(timer);
  }, [botMode, fetchState]);

  const switchBotMode = (nextMode: OrderMode) => {
    if (nextMode === botMode) return;
    localStorage.setItem('tradevault.mode', nextMode);
    lastAlertChatIdRef.current = 0;
    setModalOpen(false);
    setConfirmSpec(null);
    setActiveAccountId('');
    setState(null);
    setBotMode(nextMode);
    showToast(
      nextMode === 'real'
        ? 'Switched to Real Trade Backend (real_bot_data.json)'
        : 'Switched to Demo Trade Backend (demo_bot_data.json)',
      nextMode === 'real' ? 'warn' : 'ok'
    );
  };

  // Track real browser network offline/online & laptop sleep/visibility gaps
  useEffect(() => {
    const onOffline = () => {
      const m = botModeRef.current;
      fetch(`/api/network/report?mode=${m}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: m, status: 'down', error: 'Browser / Laptop internet disconnected' }),
      }).catch(() => {});
      showToast(`[${m.toUpperCase()}] Network disconnected — event logged in bot memory`, 'warn');
    };
    const onOnline = () => {
      const m = botModeRef.current;
      fetch(`/api/network/report?mode=${m}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: m, status: 'restored' }),
      })
        .then(() => fetchState(m))
        .catch(() => {});
      showToast(`[${m.toUpperCase()}] Network restored`, 'ok');
    };
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current) {
        const hiddenSec = Math.round((Date.now() - hiddenAtRef.current) / 1000);
        hiddenAtRef.current = null;
        const m = botModeRef.current;
        fetch(`/api/device/heartbeat?mode=${m}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: m, clientWasHiddenSec: hiddenSec }),
        })
          .then(() => fetchState(m))
          .catch(() => {});
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchState, showToast]);

  const activeOrders = (state?.orders || []).filter(
    (o) => o.state === 'WAITING' || o.state === 'HOLDING'
  );
  const doneOrders = (state?.orders || []).filter((o) => o.state === 'DONE');
  const totalProfitUsdt = doneOrders.reduce((acc, o) => acc + (o.profitUsdt || 0), 0);
  const pcOffOrdersCount = activeOrders.filter((o) => o.deviceStatus === 'PC Off').length;
  const activeAccount =
    state?.accounts.find((a) => a.id === activeAccountId) || state?.accounts[0] || null;
  const isReal = botMode === 'real';

  const handleApiAction = async (fn: () => Promise<Response>, okMsg?: string) => {
    const res = await fn();
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      showToast(data.error || 'Operation failed', 'err');
      throw new Error(data.error || 'Operation failed');
    }
    if (okMsg) showToast(okMsg, 'ok');
    await fetchState(botMode);
    return data;
  };

  const openNewOrderForSymbol = (prefill: typeof modalPrefill) => {
    const resolvedExchange =
      prefill.exchange ||
      state?.accounts.find((a) => a.id === prefill.accountId)?.exchange ||
      activeAccount?.exchange ||
      chartExchange;
    setModalPrefill({
      ...prefill,
      exchange: resolvedExchange,
      accountId: prefill.accountId || activeAccountId || state?.accounts[0]?.id,
    });
    setModalOpen(true);
  };

  const resolveAccountForExchange = (exchange: ExchangeId): string | undefined => {
    if (!state?.accounts.length) return undefined;
    if (activeAccount && activeAccount.exchange === exchange) return activeAccount.id;
    return state.accounts.find((a) => a.exchange === exchange)?.id || activeAccount?.id;
  };

  return (
    <div className="min-h-screen bg-[#0b0f14] text-slate-100 flex flex-col">
      {/* TOP BAR CONTRACT: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#0b0f14]/95 backdrop-blur border-b border-slate-800 px-6 py-3.5 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setTab('orders');
          }}
          className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 font-display"
        >
          TradeVault Bot
        </a>

        <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
          {[
            { id: 'orders', label: 'Orders & Memory' },
            { id: 'scanner', label: 'Market Scanner' },
            { id: 'otherStrategies', label: 'Other Strategies' },
            { id: 'accounts', label: 'Accounts & Keys' },
            { id: 'diagnostics', label: 'Device & Network' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as TabId)}
              className={`pb-0.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'border-sky-500 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Trading Backend Mode"
            className="inline-flex items-center bg-[#121821] border border-slate-700 rounded-md p-0.5"
          >
            <button
              type="button"
              onClick={() => switchBotMode('demo')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                botMode === 'demo'
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Demo Trade
            </button>
            <button
              type="button"
              onClick={() => switchBotMode('real')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                botMode === 'real'
                  ? 'bg-amber-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Real Trade
            </button>
          </div>

          <button
            type="button"
            onClick={() => openNewOrderForSymbol({ symbol: chartSym })}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0 ${
              isReal ? 'bg-amber-600 hover:bg-amber-500' : 'bg-sky-600 hover:bg-sky-500'
            }`}
          >
            <Plus className="w-3.5 h-3.5" /> New Order
          </button>
        </div>
      </header>

      {/* WORKSPACE SUMMARY TOOLBAR */}
      <div className="border-b border-slate-800/80 bg-[#0e131a] px-6 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-5">
            <div className="flex items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                  isReal
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                }`}
              >
                {isReal ? 'REAL PANEL' : 'DEMO PANEL'}
              </span>

              {state && state.accounts.length > 0 ? (
                <select
                  aria-label="Switch Active Account"
                  value={activeAccountId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setActiveAccountId(nextId);
                    const chosen = state.accounts.find((a) => a.id === nextId);
                    if (chosen) {
                      setChartExchange(chosen.exchange);
                      showToast(`Active account switched: ${chosen.label}`, 'ok');
                    }
                  }}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-100 max-w-[230px]"
                >
                  {state.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} ({a.exchange.toUpperCase()} · {a.apiKeyMask})
                    </option>
                  ))}
                </select>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab('accounts')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 rounded whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3 h-3" /> Attach Real API Key
                </button>
              )}
            </div>

            <div>
              <span className="text-slate-400">Open Orders: </span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {activeOrders.length}
              </span>
              {pcOffOrdersCount > 0 && (
                <span className="text-amber-400 font-mono ml-1.5">
                  ({pcOffOrdersCount} PC Off)
                </span>
              )}
            </div>

            <div>
              <span className="text-slate-400">Realized P&amp;L: </span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  totalProfitUsdt >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {totalProfitUsdt >= 0 ? '+' : ''}{totalProfitUsdt.toFixed(3)} USDT
              </span>
              <span className="text-slate-500 ml-1">({doneOrders.length} done)</span>
            </div>

            <div>
              <span className="text-slate-400">Device: </span>
              <span className="text-slate-200 font-medium">
                {state?.settings.deviceName || 'Windows Laptop'}
              </span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="font-mono text-slate-300">
                {state?.powerEvents.length || 0} power-off logs
              </span>
            </div>

            <div>
              <span className="text-slate-400">Network: </span>
              <span className={state?.networkOnline === false ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-medium'}>
                {state?.networkOnline === false ? 'Disconnected' : 'Online'}
              </span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="font-mono text-slate-300">
                {state?.networkEvents.length || 0} outages
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleApiAction(
                  () =>
                    fetch(`/api/device/simulate-power-cycle?mode=${botMode}`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ mode: botMode, durationSec: 120 }),
                    }),
                  `[${botMode.toUpperCase()}] PC Off → Reopen recorded on open orders`
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Power className="w-3 h-3" /> Simulate PC Off / On
            </button>
            <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
              Saved: {state?.storageInfo.lastSavedAt ? new Date(state.storageInfo.lastSavedAt).toLocaleTimeString() : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* MAIN CONTENT */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {!state ? (
          <div className="py-16 text-center text-sm text-slate-400">
            {isReal ? 'Real Trade' : 'Demo Trade'} backend aur storage load ho rahi hai…
          </div>
        ) : tab === 'orders' ? (
          <>
            {isReal && state.accounts.length === 0 && (
              <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-amber-200">
                  <strong>Real Trade Panel Active:</strong> Live exchange orders lagane ke liye pehle apni Binance, Bybit, OKX ya MEXC API Key attach karein.
                </div>
                <button
                  type="button"
                  onClick={() => setTab('accounts')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-medium rounded whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Attach Exchange API Key
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7">
                <CandlestickChart
                  symbol={chartSym}
                  exchange={chartExchange}
                  activeOrders={activeOrders}
                  onChangeSymbol={setChartSym}
                  onChangeExchange={setChartExchange}
                />
              </div>
              <div className="lg:col-span-5">
                <BotChat
                  messages={state.chat}
                  onSend={async (text) => {
                    const res = await handleApiAction(() =>
                      fetch(`/api/chat?mode=${botMode}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text, mode: botMode, accountId: activeAccountId }),
                      })
                    );
                    if (res?.openChartNow && res?.chartSym) {
                      setChartSym(res.chartSym);
                      showToast(`📈 ${String(res.chartSym).replace('/', '')} ka chart open ho gaya hai`, 'ok');
                    }
                  }}
                  onOpenChart={(sym) => {
                    const pairLabel = sym.replace('/', '');
                    setChartSym(sym);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                    showToast(`📈 ${pairLabel} ka chart open ho gaya hai`, 'ok');
                  }}
                />
              </div>
            </div>

            <OrdersTables
              mode={botMode}
              orders={state.orders}
              onUpdateTarget={async (id, pct) => {
                const ord = state.orders.find((x) => x.id === id);
                if (!ord) return;
                const entryDesc =
                  ord.entry === 'limit'
                    ? `Limit @ ${ord.limitPrice}`
                    : ord.entry === 'signal'
                    ? `Signal (RSI < ${ord.rsiBelow})`
                    : 'Market';
                setConfirmSpec({
                  title: `Confirm [${ord.mode.toUpperCase()}] Target Update (#${id})`,
                  subtitle: `${ord.mode.toUpperCase()} order profit target update karne se pehle details verify karein.`,
                  actionLabel: 'Update Target Profit %',
                  confirmButtonText: 'Confirm Update Target',
                  tone: 'primary',
                  details: [
                    { label: 'Mode & Account', value: `${ord.mode.toUpperCase()} · ${ord.accountLabel}` },
                    { label: 'Coin', value: `${ord.symbol} (${ord.exchange.toUpperCase()})` },
                    { label: 'Order Type', value: `${entryDesc} · TF ${ord.timeframe || '15m'}` },
                    { label: 'Current Target', value: `${ord.targetPct}%` },
                    { label: 'New Target Profit', value: `+${pct}%`, tone: 'emerald' },
                  ],
                  onConfirm: async () => {
                    await handleApiAction(
                      () =>
                        fetch(`/api/orders/${id}?mode=${botMode}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ mode: botMode, targetPct: pct }),
                        }),
                      `[${botMode.toUpperCase()}] Order #${id} target updated to ${pct}%`
                    );
                  },
                });
              }}
              onUpdateNow={async (id) => {
                const res = await handleApiAction(() =>
                  fetch(`/api/orders/${id}/update-now?mode=${botMode}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: botMode }),
                  })
                );
                showToast(`[${botMode.toUpperCase()}] Order #${id}: ${res.statusLabel} — ${res.summary}`, 'ok');
              }}
              onCancel={async (id) => {
                const ord = state.orders.find((x) => x.id === id);
                if (!ord) return;
                const plPct =
                  ord.buyPrice && ord.nowPrice ? ((ord.nowPrice / ord.buyPrice - 1) * 100).toFixed(2) : null;
                const entryDesc =
                  ord.entry === 'limit'
                    ? `Limit @ ${ord.limitPrice}`
                    : ord.entry === 'signal'
                    ? `Signal (RSI < ${ord.rsiBelow})`
                    : 'Market';
                setConfirmSpec({
                  title: `Confirm Cancel [${ord.mode.toUpperCase()}] Order (#${id})`,
                  subtitle: `Kya aap waqai is ${ord.mode.toUpperCase()} order ko cancel karna chahte hain?`,
                  actionLabel: `Cancel ${ord.mode.toUpperCase()} Order (#${id})`,
                  confirmButtonText: 'Confirm Cancel Order',
                  tone: 'danger',
                  details: [
                    { label: 'Mode & Account', value: `${ord.mode.toUpperCase()} · ${ord.accountLabel}` },
                    { label: 'Coin', value: `${ord.symbol} (${ord.exchange.toUpperCase()})` },
                    { label: 'Order Type', value: `${entryDesc} · TF ${ord.timeframe || '15m'}` },
                    {
                      label: 'Profit / Target',
                      value: `Target +${ord.targetPct}%${plPct !== null ? ` · Now ${Number(plPct) >= 0 ? '+' : ''}${plPct}%` : ''}`,
                      tone: plPct !== null && Number(plPct) >= 0 ? 'emerald' : 'amber',
                    },
                    { label: 'Order Size', value: `${ord.perUsdt} USDT (${ord.state})` },
                  ],
                  onConfirm: async () => {
                    await handleApiAction(
                      () =>
                        fetch(`/api/orders/${id}/cancel?mode=${botMode}`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ mode: botMode }),
                        }),
                      `[${botMode.toUpperCase()}] Order #${id} cancelled`
                    );
                  },
                });
              }}
              onDelete={async (id) => {
                const ord = state.orders.find((x) => x.id === id);
                if (!ord) return;
                const entryDesc =
                  ord.entry === 'limit'
                    ? `Limit @ ${ord.limitPrice}`
                    : ord.entry === 'signal'
                    ? `Signal (RSI < ${ord.rsiBelow})`
                    : 'Market';
                const profitTxt =
                  ord.profitPct !== null
                    ? `${ord.profitPct >= 0 ? '+' : ''}${ord.profitPct}% (${ord.profitUsdt !== null && ord.profitUsdt >= 0 ? '+' : ''}${ord.profitUsdt} USDT)`
                    : `Target +${ord.targetPct}% (Cancelled)`;
                setConfirmSpec({
                  title: `Confirm Delete [${ord.mode.toUpperCase()}] Order (#${id})`,
                  subtitle: `Ye ${ord.mode.toUpperCase()} order storage se permanently delete ho jayega.`,
                  actionLabel: `Delete ${ord.mode.toUpperCase()} Order (#${id})`,
                  confirmButtonText: 'Confirm Delete',
                  tone: 'danger',
                  details: [
                    { label: 'Mode', value: ord.mode.toUpperCase() },
                    { label: 'Coin', value: `${ord.symbol} (${ord.exchange.toUpperCase()})` },
                    { label: 'Order Type', value: `${entryDesc} · TF ${ord.timeframe || '15m'}` },
                    {
                      label: 'Profit',
                      value: profitTxt,
                      tone: ord.profitPct !== null && ord.profitPct >= 0 ? 'emerald' : 'default',
                    },
                    { label: 'Status', value: ord.state === 'DONE' ? 'Complete' : 'Cancelled' },
                  ],
                  onConfirm: async () => {
                    await handleApiAction(
                      () => fetch(`/api/orders/${id}?mode=${botMode}`, { method: 'DELETE' }),
                      `[${botMode.toUpperCase()}] Order #${id} deleted from storage`
                    );
                  },
                });
              }}
              onReorder={(o) => {
                const entryDesc =
                  o.entry === 'limit'
                    ? `Limit @ ${o.limitPrice}`
                    : o.entry === 'signal'
                    ? `Signal (RSI < ${o.rsiBelow})`
                    : 'Market';
                setConfirmSpec({
                  title: `Confirm Reorder [${botMode.toUpperCase()}] (${o.symbol})`,
                  subtitle: 'Confirm karne par pre-filled New Order modal khulega.',
                  actionLabel: `Reorder (#${o.id})`,
                  confirmButtonText: 'Confirm Reorder',
                  tone: 'emerald',
                  details: [
                    { label: 'Backend Mode', value: botMode.toUpperCase() },
                    { label: 'Coin', value: `${o.symbol} (${o.exchange.toUpperCase()})` },
                    { label: 'Order Type', value: `${entryDesc} · TF ${o.timeframe || '15m'}` },
                    {
                      label: 'Target Profit / Past P&L',
                      value: `Target +${o.targetPct}%${o.profitPct !== null ? ` · Past ${o.profitPct >= 0 ? '+' : ''}${o.profitPct}%` : ''}`,
                      tone: 'emerald',
                    },
                    { label: 'Amount', value: `${o.perUsdt} USDT` },
                  ],
                  onConfirm: () => {
                    openNewOrderForSymbol({
                      symbol: o.symbol,
                      exchange: o.exchange,
                      accountId: o.accountId,
                      per: o.perUsdt,
                      target: o.targetPct,
                      stop: o.stopPct,
                      entry: o.entry,
                      timeframe: o.timeframe,
                      strategyName: o.strategyName,
                      repeat: o.repeat,
                    });
                  },
                });
              }}
              onBulkOp={async (op, ids, targetPct) => {
                if (op === 'update-now') {
                  const res = await handleApiAction(() =>
                    fetch(`/api/orders/bulk?mode=${botMode}`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ mode: botMode, op, ids, targetPct }),
                    })
                  );
                  showToast(`[${botMode.toUpperCase()}] ${res.ok} order(s) updated (${op})`, res.errors?.length ? 'warn' : 'ok');
                  return;
                }
                const selectedOrders = state.orders.filter((o) => ids.includes(o.id));
                const coinsSummary =
                  selectedOrders.slice(0, 3).map((o) => o.symbol).join(', ') +
                  (selectedOrders.length > 3 ? ` +${selectedOrders.length - 3} more` : '');
                const actionLabel =
                  op === 'cancel'
                    ? `Bulk Cancel (${ids.length} ${botMode.toUpperCase()} orders)`
                    : op === 'delete'
                    ? `Bulk Delete (${ids.length} ${botMode.toUpperCase()} orders)`
                    : `Bulk Update Target -> +${targetPct}%`;
                setConfirmSpec({
                  title: `Confirm [${botMode.toUpperCase()}] ${op === 'cancel' ? 'Cancel Selected' : op === 'delete' ? 'Delete Selected' : 'Bulk Target Update'}`,
                  subtitle: `${ids.length} selected ${botMode.toUpperCase()} order(s) par action apply hoga.`,
                  actionLabel,
                  confirmButtonText:
                    op === 'cancel'
                      ? `Confirm Cancel (${ids.length})`
                      : op === 'delete'
                      ? `Confirm Delete (${ids.length})`
                      : `Confirm Update (${ids.length})`,
                  tone: op === 'target' ? 'primary' : 'danger',
                  details: [
                    { label: 'Backend Mode', value: botMode.toUpperCase() },
                    { label: 'Coins', value: coinsSummary || `${ids.length} orders` },
                    { label: 'Count', value: `${ids.length} order(s)` },
                    ...(op === 'target'
                      ? [{ label: 'New Target Profit', value: `+${targetPct}%`, tone: 'emerald' as const }]
                      : [
                          {
                            label: 'Order Types',
                            value: Array.from(new Set(selectedOrders.map((o) => o.entry.toUpperCase()))).join(' / ') || 'MARKET',
                          },
                        ]),
                  ],
                  onConfirm: async () => {
                    const res = await handleApiAction(() =>
                      fetch(`/api/orders/bulk?mode=${botMode}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ mode: botMode, op, ids, targetPct }),
                      })
                    );
                    showToast(`[${botMode.toUpperCase()}] ${res.ok} order(s) updated (${op})`, res.errors?.length ? 'warn' : 'ok');
                  },
                });
              }}
              onSelectChart={(sym, ex) => {
                setChartSym(sym);
                setChartExchange(ex);
                window.scrollTo({ top: 0, behavior: 'smooth' });
                showToast(`📈 ${sym.replace('/', '')} (${ex.toUpperCase()}) ka chart open ho gaya hai`, 'ok');
              }}
            />
          </>
        ) : tab === 'scanner' ? (
          <MarketScanner
            onApplyBot={(symbol, exchange, price, timeframe, strategyName, meta) => {
              const matchingAccId = resolveAccountForExchange(exchange);
              const defaultTp = state.settings.defaultProfitPct || 1.5;
              setConfirmSpec({
                title: `Confirm [${botMode.toUpperCase()}] Apply Bot (${symbol})`,
                subtitle: `${botMode.toUpperCase()} backend par order setup karne ke liye details verify karein.`,
                actionLabel: `Apply Bot (${botMode.toUpperCase()})`,
                confirmButtonText: 'Confirm Apply Bot',
                tone: 'emerald',
                details: [
                  { label: 'Backend Mode', value: isReal ? 'REAL TRADE' : 'DEMO TRADE' },
                  { label: 'Coin', value: `${symbol} (${exchange.toUpperCase()})` },
                  { label: 'Current Price', value: price ? price.toPrecision(6) : 'Live Market' },
                  { label: 'Strategy & TF', value: `${strategyName || 'Scanner'} · ${timeframe || state.settings.timeframe}` },
                  {
                    label: 'Signal / RSI',
                    value: `${meta?.signal || 'BUY'}${meta?.rsi !== null && meta?.rsi !== undefined ? ` · RSI ${meta.rsi}` : ''}`,
                    tone: meta?.signal === 'SELL' ? 'rose' : 'emerald',
                  },
                  { label: 'Order Type / Profit', value: `Market / Limit Buy → Auto-Sell +${defaultTp}% TP`, tone: 'sky' },
                ],
                onConfirm: () => {
                  openNewOrderForSymbol({
                    symbol,
                    exchange,
                    accountId: matchingAccId,
                    price,
                    timeframe,
                    strategyName,
                  });
                },
              });
            }}
            onSelectChart={(sym, ex) => {
              setChartSym(sym);
              setChartExchange(ex);
              setTab('orders');
              showToast(`📈 ${sym.replace('/', '')} (${ex.toUpperCase()}) ka chart open ho gaya hai`, 'ok');
            }}
          />
        ) : tab === 'otherStrategies' ? (
          <OtherStrategies
            onApplyBot={(row) => {
              const matchingAccId = resolveAccountForExchange(row.exchange);
              setConfirmSpec({
                title: `Confirm [${botMode.toUpperCase()}] Apply Bot (${row.symbol})`,
                subtitle: `${botMode.toUpperCase()} mode mein is strategy aur timeframe ke mutabiq bot order khulega.`,
                actionLabel: `Apply Bot (${botMode.toUpperCase()})`,
                confirmButtonText: `Confirm Apply Bot (${row.timeframe})`,
                tone: 'emerald',
                details: [
                  { label: 'Backend Mode', value: isReal ? 'REAL TRADE' : 'DEMO TRADE' },
                  { label: 'Coin', value: `${row.symbol} (${row.exchange.toUpperCase()})` },
                  { label: 'Current Price', value: row.price.toPrecision(6) },
                  { label: 'Strategy & TF', value: `${row.strategy} · ${row.timeframe}` },
                  {
                    label: 'Signal & RSI',
                    value: `${row.signal} · RSI ${row.rsi ?? '—'}`,
                    tone: row.signal === 'BUY NOW' ? 'emerald' : row.signal === 'SELL' ? 'rose' : 'amber',
                  },
                  {
                    label: 'Suggested Profit / SL',
                    value: `+${row.suggestedTargetPct}% Auto-Sell TP · -${row.suggestedStopPct}% SL`,
                    tone: 'emerald',
                  },
                ],
                onConfirm: () => {
                  openNewOrderForSymbol({
                    symbol: row.symbol,
                    exchange: row.exchange,
                    accountId: matchingAccId,
                    price: row.price,
                    target: row.suggestedTargetPct,
                    stop: row.suggestedStopPct,
                    timeframe: row.timeframe,
                    strategyName: row.strategy,
                  });
                },
              });
            }}
            onSelectChart={(sym, ex) => {
              setChartSym(sym);
              setChartExchange(ex);
              setTab('orders');
              showToast(`📈 ${sym.replace('/', '')} (${ex.toUpperCase()}) ka chart open ho gaya hai`, 'ok');
            }}
          />
        ) : tab === 'accounts' ? (
          <AccountsManager
            mode={botMode}
            accounts={state.accounts}
            activeAccountId={activeAccountId}
            orders={state.orders}
            onSelectAccount={(id) => {
              setActiveAccountId(id);
              const chosen = state.accounts.find((a) => a.id === id);
              if (chosen) {
                setChartExchange(chosen.exchange);
                showToast(`Active account switched: ${chosen.label}`, 'ok');
              }
            }}
            onAddAccount={async (payload) => {
              const res = await handleApiAction(
                () =>
                  fetch(`/api/accounts?mode=${botMode}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...payload, mode: botMode }),
                  }),
                isReal ? 'Real exchange API key saved' : 'Demo account created'
              );
              if (res?.account?.id) {
                setActiveAccountId(res.account.id);
              }
              if (res?.test && !res.test.ok) {
                showToast(`Key saved, test warning: ${res.test.message}`, 'warn');
              }
            }}
            onTestAccount={async (id) => {
              const res = await fetch(`/api/accounts/${id}/test?mode=${botMode}`, { method: 'POST' });
              const data = await res.json();
              await fetchState(botMode);
              showToast(data.message || 'Test complete', data.ok ? 'ok' : 'warn');
            }}
            onDeleteAccount={async (id) => {
              const acc = state.accounts.find((a) => a.id === id);
              if (!acc) return;
              setConfirmSpec({
                title: `Confirm Delete ${acc.mode.toUpperCase()} Account (${acc.label})`,
                subtitle: 'Is account ko storage se remove karne se pehle verify karein.',
                actionLabel: isReal ? 'Delete Real API Key' : 'Delete Demo Account',
                confirmButtonText: 'Confirm Delete',
                tone: 'danger',
                details: [
                  { label: 'Account', value: acc.label },
                  { label: 'Exchange & Mode', value: `${acc.exchange.toUpperCase()} · ${acc.mode.toUpperCase()}` },
                  { label: 'API Key Mask', value: acc.apiKeyMask },
                ],
                onConfirm: async () => {
                  await handleApiAction(
                    () => fetch(`/api/accounts/${id}?mode=${botMode}`, { method: 'DELETE' }),
                    'Account removed'
                  );
                },
              });
            }}
            onStartOrderWithAccount={(accountId) => {
              setActiveAccountId(accountId);
              openNewOrderForSymbol({ symbol: chartSym, accountId });
            }}
          />
        ) : (
          <DeviceDiagnostics
            mode={botMode}
            settings={state.settings}
            powerSessions={state.powerSessions}
            powerEvents={state.powerEvents}
            networkEvents={state.networkEvents}
            storageInfo={state.storageInfo}
            onSaveSettings={async (next) => {
              await handleApiAction(
                () =>
                  fetch(`/api/settings?mode=${botMode}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...next, mode: botMode }),
                  }),
                `[${botMode.toUpperCase()}] Settings saved to ${botMode}_bot_data.json`
              );
            }}
            onSimulatePowerCycle={async (durationSec) => {
              await handleApiAction(
                () =>
                  fetch(`/api/device/simulate-power-cycle?mode=${botMode}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: botMode, durationSec }),
                  }),
                `[${botMode.toUpperCase()}] Power-off event recorded and open orders marked PC Off`
              );
            }}
            onReportNetwork={async (status) => {
              await handleApiAction(() =>
                fetch(`/api/network/report?mode=${botMode}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    mode: botMode,
                    status,
                    error: status === 'down' ? 'Simulated network drop test' : undefined,
                  }),
                })
              );
            }}
            onImportBackup={async (json) => {
              await handleApiAction(
                () =>
                  fetch(`/api/backup/import?mode=${botMode}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: botMode, data: json }),
                  }),
                `[${botMode.toUpperCase()}] Backup restored successfully`
              );
            }}
          />
        )}
      </main>

      {state && (
        <NewOrderModal
          open={modalOpen}
          mode={botMode}
          accounts={state.accounts}
          settings={state.settings}
          initialSymbol={modalPrefill.symbol}
          initialExchange={modalPrefill.exchange}
          initialAccountId={modalPrefill.accountId}
          initialPrice={modalPrefill.price}
          initialPer={modalPrefill.per}
          initialTarget={modalPrefill.target}
          initialStop={modalPrefill.stop}
          initialEntry={modalPrefill.entry}
          initialTimeframe={modalPrefill.timeframe}
          initialStrategyName={modalPrefill.strategyName}
          initialRepeat={modalPrefill.repeat}
          onClose={() => setModalOpen(false)}
          onGoToAccounts={() => setTab('accounts')}
          onAddAccount={async (payload) => {
            const res = await handleApiAction(
              () =>
                fetch(`/api/accounts?mode=${botMode}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...payload, mode: botMode }),
                }),
              isReal
                ? `${payload.exchange.toUpperCase()} API key saved & ready`
                : `${payload.exchange.toUpperCase()} demo account created`
            );
            if (res?.account?.id) {
              setActiveAccountId(res.account.id);
              setChartExchange(res.account.exchange);
            }
            if (res?.test && !res.test.ok) {
              showToast(`Key saved, test warning: ${res.test.message}`, 'warn');
            }
            return res?.account || null;
          }}
          onSubmit={async (payload) => {
            const res = await handleApiAction(
              () =>
                fetch(`/api/orders?mode=${botMode}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...payload, mode: botMode }),
                }),
              `[${botMode.toUpperCase()} ORDER] Placed on ${payload.symbol}`
            );
            setChartSym(res.order.symbol);
            setChartExchange(res.order.exchange);
          }}
        />
      )}

      <ConfirmActionModal
        spec={confirmSpec}
        onClose={() => setConfirmSpec(null)}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-md px-4 py-2.5 rounded-lg border text-xs shadow-xl ${
            toast.kind === 'err'
              ? 'bg-rose-950 border-rose-500/60 text-rose-100'
              : toast.kind === 'warn'
              ? 'bg-amber-950 border-amber-500/60 text-amber-100'
              : 'bg-emerald-950 border-emerald-500/60 text-emerald-100'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
