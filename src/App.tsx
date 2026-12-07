import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Power } from 'lucide-react';
import type { BotStateResponse, ExchangeId, Order } from './types';
import { CandlestickChart } from './components/CandlestickChart';
import { BotChat } from './components/BotChat';
import { OrdersTables } from './components/OrdersTables';
import { MarketScanner } from './components/MarketScanner';
import { AccountsManager } from './components/AccountsManager';
import { DeviceDiagnostics } from './components/DeviceDiagnostics';
import { NewOrderModal } from './components/NewOrderModal';

type TabId = 'orders' | 'scanner' | 'accounts' | 'diagnostics';

export default function App() {
  const [state, setState] = useState<BotStateResponse | null>(null);
  const [tab, setTab] = useState<TabId>('orders');
  const [chartSym, setChartSym] = useState('BTC/USDT');
  const [chartExchange, setChartExchange] = useState<ExchangeId>('binance');
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'warn' | 'err' } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalPrefill, setModalPrefill] = useState<{
    symbol?: string;
    accountId?: string;
    price?: number;
    per?: number;
    target?: number;
    stop?: number;
    entry?: Order['entry'];
    repeat?: boolean;
  }>({});

  const lastAlertChatIdRef = useRef<number>(0);
  const hiddenAtRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, kind: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ text, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data: BotStateResponse = await res.json();
      setState(data);

      // Trigger browser / voice alerts for new bot alerts
      const latestChat = data.chat.at(-1);
      if (latestChat && latestChat.id > lastAlertChatIdRef.current) {
        if (lastAlertChatIdRef.current !== 0 && latestChat.who === 'bot' && latestChat.alert) {
          if (data.settings.browserAlert && window.Notification && Notification.permission === 'granted') {
            new Notification('TradeVault Bot', { body: latestChat.text });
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
    fetchState();
    const timer = setInterval(fetchState, 3500);
    return () => clearInterval(timer);
  }, [fetchState]);

  // Track real browser network offline/online & laptop sleep/visibility gaps
  useEffect(() => {
    const onOffline = () => {
      fetch('/api/network/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'down', error: 'Browser / Laptop internet disconnected' }),
      }).catch(() => {});
      showToast('Network disconnected — event logged in bot memory', 'warn');
    };
    const onOnline = () => {
      fetch('/api/network/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'restored' }),
      })
        .then(() => fetchState())
        .catch(() => {});
      showToast('Network restored', 'ok');
    };
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current) {
        const hiddenSec = Math.round((Date.now() - hiddenAtRef.current) / 1000);
        hiddenAtRef.current = null;
        fetch('/api/device/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientWasHiddenSec: hiddenSec }),
        })
          .then(() => fetchState())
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

  const handleApiAction = async (fn: () => Promise<Response>, okMsg?: string) => {
    const res = await fn();
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      showToast(data.error || 'Operation failed', 'err');
      throw new Error(data.error || 'Operation failed');
    }
    if (okMsg) showToast(okMsg, 'ok');
    await fetchState();
    return data;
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

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => {
              setModalPrefill({ symbol: chartSym });
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New Order
          </button>
        </div>
      </header>

      {/* WORKSPACE SUMMARY TOOLBAR */}
      <div className="border-b border-slate-800/80 bg-[#0e131a] px-6 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-6">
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
              <span className="text-slate-400">Realized P&L: </span>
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
                    fetch('/api/device/simulate-power-cycle', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ durationSec: 120 }),
                    }),
                  'PC Off → Reopen recorded on open orders'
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
            Bot memory aur storage load ho rahi hai…
          </div>
        ) : tab === 'orders' ? (
          <>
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
                    await handleApiAction(() =>
                      fetch('/api/chat', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text }),
                      })
                    );
                  }}
                  onOpenChart={(sym) => {
                    setChartSym(sym);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              </div>
            </div>

            <OrdersTables
              orders={state.orders}
              onUpdateTarget={async (id, pct) => {
                await handleApiAction(
                  () =>
                    fetch(`/api/orders/${id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ targetPct: pct }),
                    }),
                  `Order #${id} target updated to ${pct}%`
                );
              }}
              onUpdateNow={async (id) => {
                const res = await handleApiAction(() =>
                  fetch(`/api/orders/${id}/update-now`, { method: 'POST' })
                );
                showToast(`Order #${id}: ${res.statusLabel} — ${res.summary}`, 'ok');
              }}
              onCancel={async (id) => {
                await handleApiAction(
                  () => fetch(`/api/orders/${id}/cancel`, { method: 'POST' }),
                  `Order #${id} cancelled`
                );
              }}
              onDelete={async (id) => {
                await handleApiAction(
                  () => fetch(`/api/orders/${id}`, { method: 'DELETE' }),
                  `Order #${id} deleted from storage`
                );
              }}
              onReorder={(o) => {
                setModalPrefill({
                  symbol: o.symbol,
                  accountId: o.accountId,
                  per: o.perUsdt,
                  target: o.targetPct,
                  stop: o.stopPct,
                  entry: o.entry,
                  repeat: o.repeat,
                });
                setModalOpen(true);
              }}
              onBulkOp={async (op, ids, targetPct) => {
                const res = await handleApiAction(() =>
                  fetch('/api/orders/bulk', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ op, ids, targetPct }),
                  })
                );
                showToast(`${res.ok} order(s) updated (${op})`, res.errors?.length ? 'warn' : 'ok');
              }}
              onSelectChart={(sym, ex) => {
                setChartSym(sym);
                setChartExchange(ex);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </>
        ) : tab === 'scanner' ? (
          <MarketScanner
            onApplyBot={(symbol, exchange, price) => {
              const matchingAcc = state.accounts.find((a) => a.exchange === exchange);
              setModalPrefill({
                symbol,
                accountId: matchingAcc?.id,
                price,
              });
              setModalOpen(true);
            }}
            onSelectChart={(sym, ex) => {
              setChartSym(sym);
              setChartExchange(ex);
              setTab('orders');
            }}
          />
        ) : tab === 'accounts' ? (
          <AccountsManager
            accounts={state.accounts}
            orders={state.orders}
            onAddAccount={async (payload) => {
              const res = await handleApiAction(
                () =>
                  fetch('/api/accounts', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                  }),
                'Exchange key saved'
              );
              if (res?.test && !res.test.ok) {
                showToast(`Key saved, test warning: ${res.test.message}`, 'warn');
              }
            }}
            onTestAccount={async (id) => {
              const res = await fetch(`/api/accounts/${id}/test`, { method: 'POST' });
              const data = await res.json();
              await fetchState();
              showToast(data.message || 'Test complete', data.ok ? 'ok' : 'warn');
            }}
            onDeleteAccount={async (id) => {
              await handleApiAction(
                () => fetch(`/api/accounts/${id}`, { method: 'DELETE' }),
                'API key removed'
              );
            }}
            onStartOrderWithAccount={(accountId) => {
              setModalPrefill({ symbol: chartSym, accountId });
              setModalOpen(true);
            }}
          />
        ) : (
          <DeviceDiagnostics
            settings={state.settings}
            powerSessions={state.powerSessions}
            powerEvents={state.powerEvents}
            networkEvents={state.networkEvents}
            storageInfo={state.storageInfo}
            onSaveSettings={async (next) => {
              await handleApiAction(
                () =>
                  fetch('/api/settings', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(next),
                  }),
                'Settings saved to local storage'
              );
            }}
            onSimulatePowerCycle={async (durationSec) => {
              await handleApiAction(
                () =>
                  fetch('/api/device/simulate-power-cycle', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ durationSec }),
                  }),
                'Power-off event recorded and open orders marked PC Off'
              );
            }}
            onReportNetwork={async (status) => {
              await handleApiAction(() =>
                fetch('/api/network/report', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    status,
                    error: status === 'down' ? 'Simulated network drop test' : undefined,
                  }),
                })
              );
            }}
            onImportBackup={async (json) => {
              await handleApiAction(
                () =>
                  fetch('/api/backup/import', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(json),
                  }),
                'Backup restored successfully'
              );
            }}
          />
        )}
      </main>

      {state && (
        <NewOrderModal
          open={modalOpen}
          accounts={state.accounts}
          settings={state.settings}
          initialSymbol={modalPrefill.symbol}
          initialAccountId={modalPrefill.accountId}
          initialPrice={modalPrefill.price}
          initialPer={modalPrefill.per}
          initialTarget={modalPrefill.target}
          initialStop={modalPrefill.stop}
          initialEntry={modalPrefill.entry}
          initialRepeat={modalPrefill.repeat}
          onClose={() => setModalOpen(false)}
          onSubmit={async (payload) => {
            const res = await handleApiAction(
              () =>
                fetch('/api/orders', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                }),
              `Order placed on ${payload.symbol}`
            );
            setChartSym(res.order.symbol);
            setChartExchange(res.order.exchange);
          }}
        />
      )}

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
