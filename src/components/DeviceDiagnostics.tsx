import React, { useState } from 'react';
import { Power, WifiOff, Download, Upload, Save } from 'lucide-react';
import type { BotSettings, NetworkEvent, OrderMode, PowerEvent, PowerSession } from '../types';

interface Props {
  mode: OrderMode;
  settings: BotSettings;
  powerSessions: PowerSession[];
  powerEvents: PowerEvent[];
  networkEvents: NetworkEvent[];
  storageInfo: {
    filePath: string;
    lastSavedAt: string;
    sizeBytes: number;
    totalOrdersEver: number;
  };
  onSaveSettings: (next: Partial<BotSettings>) => Promise<void>;
  onSimulatePowerCycle: (durationSec: number) => Promise<void>;
  onReportNetwork: (status: 'down' | 'restored') => Promise<void>;
  onImportBackup: (json: unknown) => Promise<void>;
}

const fmtDate = (iso: string | null) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

export const DeviceDiagnostics: React.FC<Props> = ({
  mode,
  settings,
  powerSessions,
  powerEvents,
  networkEvents,
  storageInfo,
  onSaveSettings,
  onSimulatePowerCycle,
  onReportNetwork,
  onImportBackup,
}) => {
  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [defaultPerUsdt, setDefaultPerUsdt] = useState(String(settings.defaultPerUsdt));
  const [defaultProfitPct, setDefaultProfitPct] = useState(String(settings.defaultProfitPct));
  const [timeframe, setTimeframe] = useState(settings.timeframe);
  const [browserAlert, setBrowserAlert] = useState(settings.browserAlert);
  const [voiceAlert, setVoiceAlert] = useState(settings.voiceAlert);
  const [simSec, setSimSec] = useState(120);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (browserAlert && window.Notification && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    await onSaveSettings({
      deviceName,
      defaultPerUsdt: Number(defaultPerUsdt) || 10,
      defaultProfitPct: Number(defaultProfitPct) || 1.5,
      timeframe,
      browserAlert,
      voiceAlert,
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await onImportBackup(JSON.parse(text));
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Device & Local Storage Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#121821] border border-slate-800 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-100 mb-1">
            Device & Bot Defaults
          </h2>
          <p className="text-xs text-slate-400 mb-4">
            Har order mein aapke device ka naam aur power status auto-save hota hai
          </p>

          <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-slate-400">Device Name (Order Table Column)</span>
              <input
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Scanner Timeframe</span>
              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
              >
                <option value="5m">5m</option>
                <option value="15m">15m</option>
                <option value="30m">30m</option>
                <option value="1h">1h</option>
                <option value="4h">4h</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Default USDT per Trade</span>
              <input
                type="number"
                step="any"
                value={defaultPerUsdt}
                onChange={(e) => setDefaultPerUsdt(e.target.value)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Default Target Profit %</span>
              <input
                type="number"
                step="any"
                value={defaultProfitPct}
                onChange={(e) => setDefaultProfitPct(e.target.value)}
                className="mt-1 w-full bg-[#0b0f14] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-slate-100"
              />
            </label>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-5 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={browserAlert}
                  onChange={(e) => setBrowserAlert(e.target.checked)}
                />
                Browser notifications
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={voiceAlert}
                  onChange={(e) => setVoiceAlert(e.target.checked)}
                />
                Voice alert on target hit
              </label>
            </div>

            <div className="sm:col-span-2 flex justify-end pt-2">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded transition-colors"
              >
                <Save className="w-3.5 h-3.5" /> Save Settings
              </button>
            </div>
          </form>
        </section>

        <section className="bg-[#121821] border border-slate-800 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100 mb-1">
              Local Persistent Storage & Power/Network Test
            </h2>
            <p className="text-xs text-slate-400 mb-4">
              Har create, edit, aur delete operation atomic disk write ke zariye real-time save hota hai
            </p>

            <div className="space-y-2 text-xs bg-[#0b0f14] border border-slate-800 rounded p-3 font-mono">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Storage File:</span>
                <span className="text-slate-200 truncate">{storageInfo.filePath}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Last Atomic Save:</span>
                <span className="text-emerald-400">{fmtDate(storageInfo.lastSavedAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Database Size:</span>
                <span className="text-slate-200">{(storageInfo.sizeBytes / 1024).toFixed(1)} KB ({storageInfo.totalOrdersEver} orders)</span>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={simSec}
                onChange={(e) => setSimSec(Number(e.target.value))}
                className="bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value={60}>Simulate 1 min PC Off</option>
                <option value={120}>Simulate 2 min PC Off</option>
                <option value={600}>Simulate 10 min PC Off</option>
              </select>
              <button
                type="button"
                onClick={() => onSimulatePowerCycle(simSec)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Power className="w-3.5 h-3.5" /> Test Laptop Off → On
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onReportNetwork('down');
                  setTimeout(() => onReportNetwork('restored'), 1500);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <WifiOff className="w-3.5 h-3.5" /> Test Network Drop
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800">
              <a
                href={`/api/backup/export?mode=${mode}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> Download JSON Backup
              </a>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Restore Backup JSON
                <input type="file" accept=".json" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* Power Events Table */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            Laptop / PC Power Off & On History ({powerEvents.length})
          </h2>
          <p className="text-xs text-slate-400">
            Order lagne ke baad PC kab off hua, kitni dair off raha, aur kis waqt dubara on hua
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-4">Device</th>
                <th className="py-2.5 px-3">PC Off Time</th>
                <th className="py-2.5 px-3">PC On Time</th>
                <th className="py-2.5 px-3 text-right">Duration</th>
                <th className="py-2.5 px-3">Open Orders Affected</th>
                <th className="py-2.5 px-4">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {powerEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Abhi tak koi PC Off event record nahi hua. Current session: {powerSessions.at(-1) ? fmtDate(powerSessions.at(-1)!.startedAt) : 'Active'}.
                  </td>
                </tr>
              ) : (
                [...powerEvents].reverse().map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-medium text-slate-200">{ev.deviceName}</td>
                    <td className="py-2.5 px-3 font-mono text-amber-300">{fmtDate(ev.offAt)}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-300">{fmtDate(ev.onAt)}</td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-300">{ev.durationSec}s</td>
                    <td className="py-2.5 px-3 font-mono text-slate-200">
                      {ev.affectedOrderIds.length > 0 ? `#${ev.affectedOrderIds.join(', #')}` : 'None'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400">{ev.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Network Events Table */}
      <section className="bg-[#121821] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            Network Error & Disconnection Log ({networkEvents.length})
          </h2>
          <p className="text-xs text-slate-400">
            Network issue kab aya, kya error tha, aur kab solve hua
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0e131a] text-[11px] font-semibold text-slate-400">
                <th className="py-2.5 px-4">Endpoint</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Issue Started</th>
                <th className="py-2.5 px-3">Solved At</th>
                <th className="py-2.5 px-3 text-right">Duration</th>
                <th className="py-2.5 px-4">Error Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {networkEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Koi network error record nahi hua. Sab exchanges connected hain.
                  </td>
                </tr>
              ) : (
                [...networkEvents].reverse().map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono text-slate-200">{ev.endpoint}</td>
                    <td className="py-2.5 px-3">
                      <span className={ev.status === 'down' ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                        {ev.status === 'down' ? 'Disconnected' : 'Resolved'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-rose-300">{fmtDate(ev.startedAt)}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-300">{fmtDate(ev.resolvedAt)}</td>
                    <td className="py-2.5 px-3 text-right font-mono num text-slate-300">
                      {ev.durationSec !== null ? `${ev.durationSec}s` : 'Ongoing'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400">{ev.error}</td>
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
