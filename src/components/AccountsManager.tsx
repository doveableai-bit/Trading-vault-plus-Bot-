import React, { useState } from 'react';
import { KeyRound, Plus, Trash2, CheckCircle2, Play } from 'lucide-react';
import type { ExchangeAccount, ExchangeId, Order, OrderMode } from '../types';

interface Props {
  accounts: ExchangeAccount[];
  orders: Order[];
  onAddAccount: (payload: {
    label: string;
    exchange: ExchangeId;
    mode: OrderMode;
    testnet: boolean;
    apiKey: string;
    apiSecret: string;
    passphrase?: string;
  }) => Promise<void>;
  onTestAccount: (id: string) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onStartOrderWithAccount: (accountId: string) => void;
}

export const AccountsManager: React.FC<Props> = ({
  accounts,
  orders,
  onAddAccount,
  onTestAccount,
  onDeleteAccount,
  onStartOrderWithAccount,
}) => {
  const [label, setLabel] = useState('');
  const [exchange, setExchange] = useState<ExchangeId>('binance');
  const [mode, setMode] = useState<OrderMode>('real');
  const [testnet, setTestnet] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onAddAccount({
        label: label.trim() || `${exchange.toUpperCase()} ${mode === 'real' ? 'Live Key' : 'Paper'}`,
        exchange,
        mode,
        testnet,
        apiKey: apiKey.trim(),
        apiSecret: apiSecret.trim(),
        passphrase: passphrase.trim() || undefined,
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
      {/* Add Exchange / API Key Form */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-100">
            Add Exchange Account or Additional API Key
          </h2>
          <p className="text-xs text-slate-400">
            Ek hi exchange ki multiple API keys (e.g. Binance Key 1, Binance Key 2) ya alag-alag exchanges (Bybit, OKX, MEXC) add karein. Secrets sirf server memory mein save rehti hain.
          </p>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-xs text-slate-400">Account / Key Label</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Binance Main Key / Bybit Scalp 2"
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

          <label className="block">
            <span className="text-xs text-slate-400">Trading Mode</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as OrderMode)}
              className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
            >
              <option value="real">Real (Live Exchange API)</option>
              <option value="demo">Demo (Paper Simulation)</option>
            </select>
          </label>

          {mode === 'real' && (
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Exchange Key
            </button>
          </div>
        </form>
      </section>

      {/* Accounts & Per-Key Order Memory Table */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            Connected Exchanges & Per-Key Order Memory ({accounts.length})
          </h2>
          <p className="text-xs text-slate-400">
            Bot ko har exchange aur har API key ke total orders, open orders, aur profit ki mukammal memory yaad rehti hai
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[960px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-4">Account Label</th>
                <th className="py-2.5 px-3">Exchange</th>
                <th className="py-2.5 px-3">Mode</th>
                <th className="py-2.5 px-3">API Key</th>
                <th className="py-2.5 px-3 text-right">Orders Memory</th>
                <th className="py-2.5 px-3 text-right">USDT Balance</th>
                <th className="py-2.5 px-3">Connection Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {accounts.map((acc) => {
                const accOrders = orders.filter((o) => o.accountId === acc.id);
                const openCount = accOrders.filter(
                  (o) => o.state === 'WAITING' || o.state === 'HOLDING'
                ).length;
                const doneCount = accOrders.filter((o) => o.state === 'DONE').length;

                return (
                  <tr key={acc.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-semibold text-slate-100 flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{acc.label}</span>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-200">
                      {acc.exchange.toUpperCase()}
                      {acc.testnet ? ' (Testnet)' : ''}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`font-semibold ${
                          acc.mode === 'real' ? 'text-sky-400' : 'text-slate-300'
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
                        {accounts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteAccount(acc.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded transition-colors"
                            title="Delete API Key"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
