import React, { useEffect, useState } from 'react';
import { X, KeyRound, Plus } from 'lucide-react';
import type { BotSettings, EntryType, ExchangeAccount, ExchangeId, OrderMode } from '../types';

interface Props {
  open: boolean;
  mode: OrderMode;
  accounts: ExchangeAccount[];
  settings: BotSettings;
  initialSymbol?: string;
  initialExchange?: ExchangeId;
  initialAccountId?: string;
  initialPrice?: number;
  initialPer?: number;
  initialTarget?: number;
  initialStop?: number;
  initialEntry?: EntryType;
  initialTimeframe?: string;
  initialStrategyName?: string;
  initialRepeat?: boolean;
  onClose: () => void;
  onGoToAccounts?: () => void;
  onAddAccount?: (payload: {
    label: string;
    exchange: ExchangeId;
    mode: OrderMode;
    testnet: boolean;
    apiKey: string;
    apiSecret: string;
    passphrase?: string;
    initialBalanceUsdt?: number;
  }) => Promise<ExchangeAccount | null>;
  onSubmit: (payload: {
    symbol: string;
    accountId: string;
    exchange: ExchangeId;
    perUsdt: number;
    budgetUsdt: number;
    total: number;
    targetPct: number;
    stopPct: number;
    entry: EntryType;
    timeframe: string;
    strategyName?: string;
    limitPrice: number;
    rsiBelow: number;
    repeat: boolean;
  }) => Promise<void>;
}

interface MarketSuggestionInfo {
  price: number;
  rsi: number;
  tf: string;
  zone: boolean;
  overbought?: boolean;
  trend?: string;
  volatility15mPct?: number;
  volatility1hPct?: number;
  scalpingSuggestion?: { tf: string; reason: string };
  longTermSuggestion?: { tf: string; reason: string };
}

const TIMEFRAMES = ['5m', '15m', '30m', '1h', '4h', '1d'];
const EXCHANGES: { id: ExchangeId; name: string }[] = [
  { id: 'binance', name: 'Binance' },
  { id: 'bybit', name: 'Bybit' },
  { id: 'okx', name: 'OKX' },
  { id: 'mexc', name: 'MEXC' },
];

export const NewOrderModal: React.FC<Props> = ({
  open,
  mode,
  accounts,
  settings,
  initialSymbol = 'BTC/USDT',
  initialExchange,
  initialAccountId,
  initialPrice,
  initialPer,
  initialTarget,
  initialStop,
  initialEntry = 'market',
  initialTimeframe,
  initialStrategyName,
  initialRepeat = false,
  onClose,
  onGoToAccounts,
  onAddAccount,
  onSubmit,
}) => {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [selectedExchange, setSelectedExchange] = useState<ExchangeId>(
    initialExchange ||
      accounts.find((a) => a.id === initialAccountId)?.exchange ||
      accounts[0]?.exchange ||
      'binance'
  );
  const [accountId, setAccountId] = useState(initialAccountId || accounts[0]?.id || '');
  const [perUsdt, setPerUsdt] = useState(String(initialPer ?? settings.defaultPerUsdt));
  const [budgetUsdt, setBudgetUsdt] = useState(String((initialPer ?? settings.defaultPerUsdt) * 2));
  const [total, setTotal] = useState('1');
  const [targetPct, setTargetPct] = useState(String(initialTarget ?? settings.defaultProfitPct));
  const [stopPct, setStopPct] = useState(initialStop ? String(initialStop) : '');
  const [entry, setEntry] = useState<EntryType>(initialEntry);
  const [timeframe, setTimeframe] = useState(initialTimeframe || settings.timeframe || '15m');
  const [limitPrice, setLimitPrice] = useState(initialPrice ? String(initialPrice) : '');
  const [rsiBelow, setRsiBelow] = useState('30');
  const [repeat, setRepeat] = useState(initialRepeat);
  const [zoneInfo, setZoneInfo] = useState<string>('Buy zone aur timeframe check ho raha hai...');
  const [marketInfo, setMarketInfo] = useState<MarketSuggestionInfo | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline quick API key / demo account add inside modal
  const [showQuickAddKey, setShowQuickAddKey] = useState(false);
  const [quickLabel, setQuickLabel] = useState('');
  const [quickApiKey, setQuickApiKey] = useState('');
  const [quickApiSecret, setQuickApiSecret] = useState('');
  const [quickPassphrase, setQuickPassphrase] = useState('');
  const [quickTestnet, setQuickTestnet] = useState(false);
  const [savingKey, setSavingKey] = useState(false);

  const isReal = mode === 'real';
  const matchingAccounts = accounts.filter((a) => a.exchange === selectedExchange);
  const selectedAcc =
    matchingAccounts.find((a) => a.id === accountId) || matchingAccounts[0] || null;
  const missingKeyForExchange = matchingAccounts.length === 0;

  useEffect(() => {
    if (!open) return;
    const initAcc = accounts.find((a) => a.id === initialAccountId);
    const ex: ExchangeId =
      initialExchange || initAcc?.exchange || accounts[0]?.exchange || 'binance';
    const exAccounts = accounts.filter((a) => a.exchange === ex);
    const chosenAccId =
      (initAcc && initAcc.exchange === ex ? initAcc.id : exAccounts[0]?.id) || '';

    setSymbol(initialSymbol);
    setSelectedExchange(ex);
    setAccountId(chosenAccId);
    setPerUsdt(String(initialPer ?? settings.defaultPerUsdt));
    setBudgetUsdt(String((initialPer ?? settings.defaultPerUsdt) * 2));
    setTargetPct(String(initialTarget ?? settings.defaultProfitPct));
    setStopPct(initialStop ? String(initialStop) : '');
    setEntry(initialEntry);
    setTimeframe(initialTimeframe || settings.timeframe || '15m');
    setLimitPrice(initialPrice ? String(initialPrice) : '');
    setRepeat(initialRepeat);
    setConfirmStep(false);
    setError(null);
    setShowQuickAddKey(false);
    setQuickLabel('');
    setQuickApiKey('');
    setQuickApiSecret('');
    setQuickPassphrase('');
    setQuickTestnet(false);
  }, [
    open,
    initialSymbol,
    initialExchange,
    initialAccountId,
    initialPrice,
    initialPer,
    initialTarget,
    initialStop,
    initialEntry,
    initialTimeframe,
    initialRepeat,
  ]);

  // Keep accountId synced whenever selectedExchange or accounts list changes
  useEffect(() => {
    if (!open) return;
    const exAccounts = accounts.filter((a) => a.exchange === selectedExchange);
    if (!exAccounts.some((a) => a.id === accountId)) {
      setAccountId(exAccounts[0]?.id || '');
    }
  }, [open, selectedExchange, accounts, accountId]);

  useEffect(() => {
    if (!open || !symbol.trim()) return;
    setZoneInfo('Buy zone aur volatility check ho raha hai...');
    fetch(
      `/api/market/info?mode=${mode}&symbol=${encodeURIComponent(symbol)}&exchange=${selectedExchange}&tf=${encodeURIComponent(timeframe)}&targetPct=${encodeURIComponent(targetPct || '1.5')}`
    )
      .then((r) => r.json())
      .then((d) => {
        if (d.error) {
          setMarketInfo(null);
          setZoneInfo(`Price check unavailable (${d.error})`);
        } else {
          setMarketInfo(d);
          const statusTxt = d.overbought
            ? 'Overbought (Buy zone nahi)'
            : d.zone
            ? 'Buy zone mein hai'
            : 'Abhi buy zone mein nahi';
          setZoneInfo(
            `Live ${Number(d.price).toPrecision(6)} · RSI ${d.rsi} (${d.tf}) · ${d.trend || ''} · ${statusTxt}`
          );
          if (!limitPrice && entry === 'limit') setLimitPrice(String(d.price));
        }
      })
      .catch(() => {
        setMarketInfo(null);
        setZoneInfo('Zone check unavailable');
      });
  }, [open, mode, symbol, selectedExchange, timeframe, targetPct]);

  if (!open) return null;

  const handleSaveInlineKey = async (): Promise<ExchangeAccount | null> => {
    if (!onAddAccount) return null;
    if (isReal) {
      if (!quickApiKey.trim() || !quickApiSecret.trim()) {
        setError(`${selectedExchange.toUpperCase()} ki API Key aur API Secret dono darj karein.`);
        return null;
      }
      if (selectedExchange === 'okx' && !quickPassphrase.trim()) {
        setError('OKX Real API ke liye Passphrase zaroori hai.');
        return null;
      }
    }
    setSavingKey(true);
    setError(null);
    try {
      const created = await onAddAccount({
        label:
          quickLabel.trim() ||
          `${selectedExchange.toUpperCase()} ${isReal ? 'Live Key' : 'Paper'}`,
        exchange: selectedExchange,
        mode,
        testnet: isReal ? quickTestnet : false,
        apiKey: isReal ? quickApiKey.trim() : '',
        apiSecret: isReal ? quickApiSecret.trim() : '',
        passphrase: isReal ? quickPassphrase.trim() || undefined : undefined,
        initialBalanceUsdt: isReal ? undefined : 1000,
      });
      if (created) {
        setAccountId(created.id);
        setShowQuickAddKey(false);
        setQuickLabel('');
        setQuickApiKey('');
        setQuickApiSecret('');
        setQuickPassphrase('');
      }
      return created;
    } catch (err: any) {
      setError(String(err?.message || err));
      return null;
    } finally {
      setSavingKey(false);
    }
  };

  const handleReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedAcc) {
      // If user typed API key & secret directly and clicked Review, save & attach first!
      if (
        isReal &&
        onAddAccount &&
        quickApiKey.trim() &&
        quickApiSecret.trim() &&
        (selectedExchange !== 'okx' || quickPassphrase.trim())
      ) {
        const created = await handleSaveInlineKey();
        if (!created) return;
      } else {
        setError(
          isReal
            ? `${selectedExchange.toUpperCase()} ki API key add nahi hai. Neeche API Key & Secret darj karke save karein, ya Accounts & Keys page se add karein.`
            : `${selectedExchange.toUpperCase()} ke liye Demo account create karein.`
        );
        return;
      }
    }
    setConfirmStep(true);
  };

  const handleConfirmExecute = async () => {
    const resolvedAccountId = selectedAcc?.id || accountId;
    if (!resolvedAccountId) {
      setError(`Please select or save a ${selectedExchange.toUpperCase()} account first.`);
      setConfirmStep(false);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        symbol,
        accountId: resolvedAccountId,
        exchange: selectedExchange,
        perUsdt: Number(perUsdt),
        budgetUsdt: Number(budgetUsdt) || Number(perUsdt),
        total: Math.max(1, Number(total) || 1),
        targetPct: Number(targetPct),
        stopPct: Number(stopPct) || 0,
        entry,
        timeframe,
        strategyName: initialStrategyName,
        limitPrice: Number(limitPrice) || 0,
        rsiBelow: Number(rsiBelow) || 30,
        repeat,
      });
      onClose();
    } catch (err: any) {
      setError(String(err?.message || err));
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl bg-[#121821] border border-slate-700 rounded-lg overflow-hidden shadow-2xl my-4">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-slate-100">
                {confirmStep
                  ? `Confirm ${isReal ? 'REAL' : 'DEMO'} Order Execution`
                  : `Place ${isReal ? 'Real Live' : 'Demo Paper'} Order`}
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                  isReal
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                }`}
              >
                {isReal ? 'REAL TRADE' : 'DEMO TRADE'}
              </span>
            </div>
            <p className={`text-xs mt-0.5 ${marketInfo?.overbought ? 'text-amber-300' : 'text-slate-400'}`}>
              {zoneInfo}
            </p>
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

        {confirmStep ? (
          <div className="p-5 space-y-4">
            {error && (
              <div className="p-2.5 text-xs bg-rose-500/15 border border-rose-500/40 text-rose-300 rounded">
                {error}
              </div>
            )}

            <div className="bg-[#0b0f14] border border-slate-800 rounded-md divide-y divide-slate-800/80 text-xs">
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Trading Backend</span>
                <span
                  className={`font-mono font-semibold ${
                    isReal ? 'text-amber-300' : 'text-sky-300'
                  }`}
                >
                  {isReal ? 'REAL ORDER (Live Exchange API)' : 'DEMO ORDER (Paper Simulation)'}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Coin</span>
                <span className="font-mono font-semibold text-slate-100">{symbol.toUpperCase()}</span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Exchange &amp; Account</span>
                <span className="font-mono text-slate-200">
                  {selectedExchange.toUpperCase()} · {selectedAcc?.label} ({selectedAcc?.apiKeyMask})
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Buy Order Type</span>
                <span className="font-mono font-semibold text-sky-300">
                  {entry === 'market'
                    ? 'MARKET (Immediate Buy)'
                    : entry === 'limit'
                    ? `LIMIT Buy @ ${limitPrice}`
                    : `SIGNAL Buy (RSI < ${rsiBelow})`}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Target Profit &amp; Auto-Sell</span>
                <span className="font-mono font-semibold text-emerald-400">
                  +{targetPct}% Auto-Sell Limit · {Number(stopPct) > 0 ? `-${stopPct}% SL` : 'SL Off'}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Timeframe &amp; Strategy</span>
                <span className="font-mono text-slate-200">
                  {timeframe}{initialStrategyName ? ` · ${initialStrategyName}` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2">
                <span className="text-slate-400">Amount &amp; Repeat</span>
                <span className="font-mono text-slate-200">
                  {perUsdt} USDT × {total} · {repeat ? 'Auto Repeat' : 'Single'}
                </span>
              </div>
            </div>

            <div
              className={`p-2.5 text-xs rounded border ${
                isReal
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
              }`}
            >
              <strong>Execution Flow:</strong>{' '}
              {entry === 'market'
                ? `Bot abhi Market Buy execute karega aur Buy fill hote hi +${targetPct}% profit par Auto Limit Sell order laga dega.`
                : entry === 'limit'
                ? `Bot abhi Limit Buy @ ${limitPrice} place karega, aur jaise hi Buy fill hoga +${targetPct}% par Auto Limit Sell lag jayega.`
                : `Signal match hone par Market Buy execute hoga aur phir +${targetPct}% par Auto Limit Sell lagega.`}
            </div>

            <div className="px-3 py-2 bg-[#0e131a] border border-slate-800 rounded text-xs flex items-center justify-between">
              <span className="text-slate-400">Action</span>
              <span className="font-semibold text-emerald-400">
                Execute {isReal ? 'Real Live' : 'Demo Paper'} Order
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmStep(false)}
                className="px-4 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded"
              >
                Back &amp; Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmExecute}
                className={`px-4 py-2 text-xs font-medium text-white rounded disabled:opacity-50 ${
                  isReal ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {submitting
                  ? 'Executing...'
                  : `Confirm & Place ${isReal ? 'REAL' : 'DEMO'} Order`}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleReview} className="p-5 space-y-4">
            {error && (
              <div className="p-2.5 text-xs bg-rose-500/15 border border-rose-500/40 text-rose-300 rounded">
                {error}
              </div>
            )}

            {initialStrategyName && (
              <div className="p-2.5 text-xs bg-sky-500/10 border border-sky-500/30 text-sky-200 rounded">
                Strategy Applied: <strong>{initialStrategyName}</strong> · Bot is strategy ke timeframe (
                <span className="font-mono">{timeframe}</span>) ko follow karega.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Exchange Switch Dropdown */}
              <label className="block">
                <span className="text-xs text-slate-400">Select Exchange</span>
                <select
                  value={selectedExchange}
                  onChange={(e) => {
                    const nextEx = e.target.value as ExchangeId;
                    setSelectedExchange(nextEx);
                    setError(null);
                  }}
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-medium text-slate-100"
                >
                  {EXCHANGES.map((ex) => {
                    const count = accounts.filter((a) => a.exchange === ex.id).length;
                    return (
                      <option key={ex.id} value={ex.id}>
                        {ex.name} ({count > 0 ? `${count} ${isReal ? 'API Key' : 'Account'}` : 'No Key Added'})
                      </option>
                    );
                  })}
                </select>
              </label>

              {/* Account / API Key Dropdown for Selected Exchange */}
              <div className="block">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">
                    {isReal ? 'API Key Account' : 'Demo Account'}
                  </span>
                  {onAddAccount && !missingKeyForExchange && (
                    <button
                      type="button"
                      onClick={() => setShowQuickAddKey((v) => !v)}
                      className="text-[11px] text-sky-400 hover:text-sky-300"
                    >
                      {showQuickAddKey ? 'Hide add key' : `+ Add ${selectedExchange.toUpperCase()} key`}
                    </button>
                  )}
                </div>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  disabled={missingKeyForExchange}
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100 disabled:opacity-60"
                >
                  {missingKeyForExchange ? (
                    <option value="">
                      {selectedExchange.toUpperCase()} — {isReal ? 'API Key Not Added' : 'No Demo Account'}
                    </option>
                  ) : (
                    matchingAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} ({a.apiKeyMask})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Suggestion + Inline API Key Form when selected exchange has NO key added (or user toggles + Add) */}
              {(missingKeyForExchange || showQuickAddKey) && (
                <div className="sm:col-span-2 p-3.5 rounded-md bg-amber-500/10 border border-amber-500/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-amber-200 font-semibold flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      {missingKeyForExchange
                        ? `${selectedExchange.toUpperCase()} API Key Not Added — Yahan add karein ya Accounts & Keys page par jayein`
                        : `Add Additional ${selectedExchange.toUpperCase()} ${isReal ? 'API Key' : 'Demo Account'}`}
                    </div>
                    {onGoToAccounts && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onGoToAccounts();
                        }}
                        className="text-[11px] underline text-amber-300 hover:text-amber-200"
                      >
                        Open Accounts &amp; Keys Page
                      </button>
                    )}
                  </div>

                  {isReal ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <label className="block">
                        <span className="text-[11px] text-slate-300">Key Label (Optional)</span>
                        <input
                          value={quickLabel}
                          onChange={(e) => setQuickLabel(e.target.value)}
                          placeholder={`${selectedExchange.toUpperCase()} Live Key`}
                          className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
                        />
                      </label>

                      {selectedExchange === 'okx' ? (
                        <label className="block">
                          <span className="text-[11px] text-slate-300">OKX Passphrase</span>
                          <input
                            type="password"
                            value={quickPassphrase}
                            onChange={(e) => setQuickPassphrase(e.target.value)}
                            placeholder="OKX passphrase"
                            className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
                          />
                        </label>
                      ) : (
                        <label className="flex items-center gap-2 pt-5 cursor-pointer text-slate-300">
                          <input
                            type="checkbox"
                            checked={quickTestnet}
                            onChange={(e) => setQuickTestnet(e.target.checked)}
                            className="rounded border-slate-600 bg-[#0b0f14]"
                          />
                          <span className="text-[11px]">Use Exchange Testnet</span>
                        </label>
                      )}

                      <label className="block">
                        <span className="text-[11px] text-slate-300">API Key</span>
                        <input
                          value={quickApiKey}
                          onChange={(e) => setQuickApiKey(e.target.value)}
                          placeholder={`Paste ${selectedExchange.toUpperCase()} API Key`}
                          className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[11px] text-slate-300">API Secret</span>
                        <input
                          type="password"
                          value={quickApiSecret}
                          onChange={(e) => setQuickApiSecret(e.target.value)}
                          placeholder={`Paste ${selectedExchange.toUpperCase()} API Secret`}
                          className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
                        />
                      </label>

                      <div className="sm:col-span-2 flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-400">
                          Save karte hi ye key Accounts &amp; Keys page par bhi save ho jayegi.
                        </span>
                        <button
                          type="button"
                          disabled={savingKey}
                          onClick={handleSaveInlineKey}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {savingKey ? 'Saving Key...' : `Save ${selectedExchange.toUpperCase()} API Key`}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-300">
                        Is exchange ke liye demo paper account abhi nahi hai — ek click mein create karein.
                      </span>
                      <button
                        type="button"
                        disabled={savingKey}
                        onClick={handleSaveInlineKey}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {savingKey ? 'Creating...' : `Create ${selectedExchange.toUpperCase()} Demo Account`}
                      </button>
                    </div>
                  )}
                </div>
              )}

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
                <span className="text-xs text-slate-400">Bot Timeframe</span>
                <select
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value)}
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
                >
                  {TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </label>

              {/* Live Scalping & Long-Term Timeframe Suggestions */}
              {marketInfo?.scalpingSuggestion && marketInfo?.longTermSuggestion && (
                <div className="sm:col-span-2 bg-[#0b0f14] border border-slate-800 rounded p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>Live Timeframe Suggestions (Volatility + Trend + Target % + 10s Poll/Fees)</span>
                    <span className="font-mono text-slate-300">
                      15m Avg Move: {marketInfo.volatility15mPct}% · 1h: {marketInfo.volatility1hPct}%
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTimeframe(marketInfo.scalpingSuggestion!.tf)}
                      className={`text-left p-2 rounded border transition-colors ${
                        timeframe === marketInfo.scalpingSuggestion.tf
                          ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                          : 'bg-[#121821] border-slate-800 hover:border-slate-700 text-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold">
                        Scalping: Select {marketInfo.scalpingSuggestion.tf}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {marketInfo.scalpingSuggestion.reason}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeframe(marketInfo.longTermSuggestion!.tf)}
                      className={`text-left p-2 rounded border transition-colors ${
                        timeframe === marketInfo.longTermSuggestion.tf
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                          : 'bg-[#121821] border-slate-800 hover:border-slate-700 text-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold">
                        Long Term: Select {marketInfo.longTermSuggestion.tf}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {marketInfo.longTermSuggestion.reason}
                      </div>
                    </button>
                  </div>
                </div>
              )}

              <label className="block">
                <span className="text-xs text-slate-400">Buy Entry Type</span>
                <select
                  value={entry}
                  onChange={(e) => setEntry(e.target.value as EntryType)}
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                >
                  <option value="market">Market (Immediate Buy → Auto Sell)</option>
                  <option value="limit">Limit Price (Fill → Auto Sell)</option>
                  <option value="signal">Signal (RSI Dip Buy → Auto Sell)</option>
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
                <span className="text-xs text-slate-400">Auto-Sell Target Profit %</span>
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

              <label className="block">
                <span className="text-xs text-slate-400">Max Budget (USDT)</span>
                <input
                  type="number"
                  step="any"
                  value={budgetUsdt}
                  onChange={(e) => setBudgetUsdt(e.target.value)}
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
                  <span className="text-xs text-slate-400">Buy when RSI ({timeframe}) falls below</span>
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
                disabled={submitting || savingKey}
                className={`px-4 py-2 text-xs font-medium text-white rounded disabled:opacity-50 ${
                  isReal ? 'bg-amber-600 hover:bg-amber-500' : 'bg-sky-600 hover:bg-sky-500'
                }`}
              >
                {savingKey ? 'Saving Key...' : `Review ${isReal ? 'Real' : 'Demo'} Order`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
