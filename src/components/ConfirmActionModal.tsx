import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';

export interface ConfirmDetailRow {
  label: string;
  value: string;
  tone?: 'default' | 'emerald' | 'rose' | 'amber' | 'sky';
}

export interface ConfirmActionSpec {
  title: string;
  subtitle?: string;
  actionLabel: string;
  confirmButtonText: string;
  tone: 'danger' | 'primary' | 'emerald' | 'amber';
  details: ConfirmDetailRow[];
  onConfirm: () => Promise<void> | void;
}

interface Props {
  spec: ConfirmActionSpec | null;
  onClose: () => void;
}

export const ConfirmActionModal: React.FC<Props> = ({ spec, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!spec) return null;

  const toneValueClass = (tone?: ConfirmDetailRow['tone']) => {
    if (tone === 'emerald') return 'text-emerald-400 font-semibold';
    if (tone === 'rose') return 'text-rose-400 font-semibold';
    if (tone === 'amber') return 'text-amber-300 font-semibold';
    if (tone === 'sky') return 'text-sky-300 font-semibold';
    return 'text-slate-100 font-medium';
  };

  const confirmBtnClass =
    spec.tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-500 text-white'
      : spec.tone === 'emerald'
      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
      : spec.tone === 'amber'
      ? 'bg-amber-600 hover:bg-amber-500 text-white'
      : 'bg-sky-600 hover:bg-sky-500 text-white';

  const handleConfirm = async () => {
    setBusy(true);
    setErr(null);
    try {
      await spec.onConfirm();
      onClose();
    } catch (e: any) {
      setErr(String(e?.message || e || 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md bg-[#121821] border border-slate-700 rounded-lg overflow-hidden shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-start gap-2.5">
            {spec.tone === 'danger' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{spec.title}</h3>
              {spec.subtitle && (
                <p className="text-xs text-slate-400 mt-0.5">{spec.subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-100 rounded"
            aria-label="Close confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {err && (
            <div className="p-2.5 text-xs bg-rose-500/15 border border-rose-500/40 text-rose-300 rounded">
              {err}
            </div>
          )}

          <div className="bg-[#0b0f14] border border-slate-800 rounded-md divide-y divide-slate-800/80">
            {spec.details.map((row, idx) => (
              <div
                key={`${row.label}-${idx}`}
                className="flex items-center justify-between gap-4 px-3.5 py-2 text-xs"
              >
                <span className="text-slate-400 shrink-0">{row.label}</span>
                <span className={`font-mono text-right break-all ${toneValueClass(row.tone)}`}>
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          <div className="px-3 py-2 bg-[#0e131a] border border-slate-800 rounded text-xs flex items-center justify-between">
            <span className="text-slate-400">Action</span>
            <span
              className={`font-semibold ${
                spec.tone === 'danger'
                  ? 'text-rose-400'
                  : spec.tone === 'emerald'
                  ? 'text-emerald-400'
                  : spec.tone === 'amber'
                  ? 'text-amber-300'
                  : 'text-sky-300'
              }`}
            >
              {spec.actionLabel}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirm}
              className={`px-4 py-2 text-xs font-medium disabled:opacity-50 rounded transition-colors ${confirmBtnClass}`}
            >
              {busy ? 'Processing...' : spec.confirmButtonText}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
