import React, { useState } from 'react';
import { KeyRound, Plus, Trash2, CheckCircle2, Play, ArrowRightLeft } from 'lucide-react';
import type { ExchangeAccount, ExchangeId, Order, OrderMode } from '../types';

interface Props {
  mode: OrderMode;
  accounts: ExchangeAccount[];
  activeAccountId: string;
  orders: Order[];
  onSelectAccount: (id: string) => void;
  onAddAccount: (payload: {
    label: string;
    exchange: ExchangeId;
    mode: OrderMode;
    testnet: boolean;
    apiKey: string;
    apiSecret: string;
    passphrase?: string;
    initialBalanceUsdt?: number;
  }) => Promise<void>;
  onTestAccount: (id: string) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onStartOrderWithAccount: (accountId: string) => void;
}

export const AccountsManager: React.FC<Props> = ({
  mode,
  accounts,
  activeAccountId,
  orders,
  onSelectAccount,
  onAddAccount,
  onTestAccount,
  onDeleteAccount,
  onStartOrderWithAccount,
}) => {
  const [label, setLabel] = useState('');
  const [exchange, setExchange] = useState<ExchangeId>('binance');
  const [testnet, setTestnet] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [initialBalanceUsdt, setInitialBalanceUsdt] = useState('1000');
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  const isReal = mode === 'real';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onAddAccount({
        label: label.trim() || `${exchange.toUpperCase()} ${isReal ? 'Live Key' : 'Paper'}`,
        exchange,
        mode,
        testnet: isReal ? testnet : false,
        apiKey: isReal ? apiKey.trim() : '',
        apiSecret: isReal ? apiSecret.trim() : '',
        passphrase: isReal ? passphrase.trim() || undefined : undefined,
        initialBalanceUsdt: isReal ? undefined : Number(initialBalanceUsdt) || 1000,
      });
      setLabel('');
      setApiKey('');
      setApiSecret('');
      setPassphrase('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add Demo Account OR Real Exchange API Key Form */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {isReal ? 'Attach Real Exchange API Key' : 'Create Demo Paper Account'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isReal
                ? 'Real Trade backend (real_bot_data.json): Ek ya multiple exchanges (Binance, Bybit, OKX, MEXC) aur unki multiple API keys attach karein. Secrets sirf server par save rehti hain.'
                : 'Demo Trade backend (demo_bot_data.json): Apna naya Demo Paper account banayein aur virtual USDT balance set karein — ye Real data se bilkul alag save hota hai.'}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold border ${
              isReal
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
            }`}
          >
            {isReal ? 'REAL API BACKEND' : 'DEMO PAPER BACKEND'}
          </span>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-xs text-slate-400">
              {isReal ? 'Real Account / Key Label' : 'Demo Account Name'}
            </span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={isReal ? 'e.g. Binance Main Live / Bybit Key 2' : 'e.g. Demo Scalp Wallet 2'}
              className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-xs text-slate-400">Exchange</span>
            <select
              value={exchange}
              onChange={(e) => setExchange(e.target.value as ExchangeId)}
              className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
            >
              <option value="binance">Binance</option>
              <option value="bybit">Bybit</option>
              <option value="okx">OKX</option>
              <option value="mexc">MEXC</option>
            </select>
          </label>

          {!isReal ? (
            <label className="block">
              <span className="text-xs text-slate-400">Starting Paper Balance (USDT)</span>
              <input
                type="number"
                step="any"
                min="10"
                value={initialBalanceUsdt}
                onChange={(e) => setInitialBalanceUsdt(e.target.value)}
                required
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>
          ) : (
            <div className="flex items-end pb-2">
              <span className="text-xs text-amber-300 font-medium">
                Mode locked: Real Live Exchange API
              </span>
            </div>
          )}

          {isReal && (
            <>
              <label className="block">
                <span className="text-xs text-slate-400">API Key</span>
                <input
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Exchange API key"
                  required
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>

              <label className="block">
                <span className="text-xs text-slate-400">API Secret</span>
                <input
                  type="password"
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                  placeholder="Exchange API secret"
                  required
                  className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>

              {exchange === 'okx' ? (
                <label className="block">
                  <span className="text-xs text-slate-400">OKX Passphrase</span>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="OKX passphrase"
                    required
                    className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
                  />
                </label>
              ) : (
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={testnet}
                    onChange={(e) => setTestnet(e.target.checked)}
                    className="rounded border-slate-600 bg-[#0b0f14]"
                  />
                  <span className="text-xs text-slate-300">Use Exchange Testnet / Sandbox</span>
                </label>
              )}
            </>
          )}

          <div className="md:col-span-3 flex justify-end pt-1">
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                isReal ? 'bg-amber-600 hover:bg-amber-500' : 'bg-sky-600 hover:bg-sky-500'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : isReal ? 'Save Real API Key' : 'Create Demo Account'}
            </button>
          </div>
        </form>
      </section>

      {/* Accounts & Switch Account Table */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            {isReal
              ? `Attached Real Exchange API Keys (${accounts.length})`
              : `Demo Paper Accounts (${accounts.length})`}
          </h2>
          <p className="text-xs text-slate-400">
            Active account switch karein — har account aur API key ki apni order memory aur live profit tracking alag save rehti hai
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[980px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-4">Account Label</th>
                <th className="py-2.5 px-3">Exchange</th>
                <th className="py-2.5 px-3">Backend Mode</th>
                <th className="py-2.5 px-3">API Key / Wallet</th>
                <th className="py-2.5 px-3 text-right">Orders Memory</th>
                <th className="py-2.5 px-3 text-right">USDT Balance</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Switch & Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {isReal
                      ? 'Abhi Real Trade backend mein koi Exchange API Key attach nahi hai. Upar form se Binance, Bybit, OKX ya MEXC API Key add karein.'
                      : 'Koi Demo account maujood nahi hai. Upar se naya Demo account banayein.'}
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const accOrders = orders.filter((o) => o.accountId === acc.id);
                  const openCount = accOrders.filter(
                    (o) => o.state === 'WAITING' || o.state === 'HOLDING'
                  ).length;
                  const doneCount = accOrders.filter((o) => o.state === 'DONE').length;
                  const isActive = acc.id === activeAccountId;

                  return (
                    <tr
                      key={acc.id}
                      className={`transition-colors ${
                        isActive ? 'bg-sky-500/10' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-100">
                        <div className="flex items-center gap-2">
                          <KeyRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{acc.label}</span>
                          {isActive && (
                            <span className="text-[10px] font-mono text-emerald-400 border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                              ACTIVE
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-200">
                        {acc.exchange.toUpperCase()}
                        {acc.testnet ? ' (Testnet)' : ''}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`font-semibold ${
                            acc.mode === 'real' ? 'text-amber-300' : 'text-sky-300'
                          }`}
                        >
                          {acc.mode === 'real' ? 'Real API' : 'Demo Paper'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-400">{acc.apiKeyMask}</td>
                      <td className="py-3 px-3 text-right font-mono num text-slate-200">
                        {accOrders.length} total · {openCount} open · {doneCount} done
                      </td>
                      <td className="py-3 px-3 text-right font-mono num text-slate-200">
                        {acc.lastBalanceUsdt !== null ? `${acc.lastBalanceUsdt} USDT` : '—'}
                      </td>
                      <td className="py-3 px-3">
                        {acc.status === 'error' ? (
                          <span className="text-rose-400" title={acc.lastError || ''}>
                            Error: {acc.lastError?.slice(0, 48)}
                          </span>
                        ) : (
                          <span className="text-emerald-400">
                            {acc.status === 'verified' ? 'Verified Live' : 'Ready'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectAccount(acc.id)}
                            disabled={isActive}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 cursor-default'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                            }`}
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                            {isActive ? 'Selected' : 'Switch'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartOrderWithAccount(acc.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-sky-600/20 hover:bg-sky-600/35 text-sky-300 border border-sky-500/35 rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            <Play className="w-3 h-3" /> Trade
                          </button>
                          <button
                            type="button"
                            disabled={testingId === acc.id}
                            onClick={async () => {
                              setTestingId(acc.id);
                              try {
                                await onTestAccount(acc.id);
                              } finally {
                                setTestingId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {testingId === acc.id ? 'Testing...' : 'Test'}
                          </button>
                          {(isReal || accounts.length > 1) && (
                            <button
                              type="button"
                              onClick={() => onDeleteAccount(acc.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded transition-colors"
                              title="Delete Account"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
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
