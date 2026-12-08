import React, { useEffect, useRef, useState } from 'react';
import { Send, LineChart, Copy, Check } from 'lucide-react';
import type { ChatMessage } from '../types';

interface Props {
  messages: ChatMessage[];
  onSend: (text: string) => Promise<void>;
  onOpenChart: (sym: string) => void;
}

const QUICK_PROMPTS = [
  'Kis coin ma kitne USDT lagao ke 1 USDT profit ho, order input batao',
  'Other strategies ma buy coin batao',
  'Scalping ke liye coin search kro',
  'Aaj ke orders mein koi issue tu nhi hua?',
  'Help',
];

export const BotChat: React.FC<Props> = ({ messages, onSend, onOpenChart }) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const handleCopy = async (key: string, text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(ta);
      }
    }
    setCopiedId(key);
    setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleSubmit = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;
    setSending(true);
    setInput('');
    try {
      await onSend(clean);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col bg-[#121821] border border-slate-800 rounded-lg overflow-hidden h-full">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Bot Memory &amp; Command Chat</h2>
          <p className="text-xs text-slate-400">Trade lagayein, order status check karein, ya device/network history pochein</p>
        </div>
      </div>

      <div
        ref={boxRef}
        className="flex-1 min-h-[260px] max-h-[340px] overflow-y-auto p-3 space-y-2.5 bg-[#0b0f14]"
      >
        {messages.map((m, idx) => {
          const msgKey = `${m.id}-${idx}`;
          const isCopied = copiedId === msgKey;
          return (
            <div
              key={msgKey}
              className={`flex flex-col ${m.who === 'me' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap select-text ${
                  m.who === 'me'
                    ? 'bg-sky-600/25 border border-sky-500/30 text-slate-100'
                    : 'bg-[#151d27] border border-slate-800 text-slate-200'
                }`}
              >
                {m.text}
              </div>
              {m.chartSym && (
                <button
                  type="button"
                  onClick={() => onOpenChart(m.chartSym!)}
                  className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded transition-colors"
                >
                  <LineChart className="w-3.5 h-3.5" /> Open {m.chartSym} Chart
                </button>
              )}
              <div className="mt-0.5 flex items-center gap-2 text-[10px] font-mono text-slate-500">
                <span>
                  {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(msgKey, m.text)}
                  title={m.who === 'me' ? 'Copy prompt' : 'Copy response'}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                    isCopied
                      ? 'text-emerald-400 bg-emerald-500/10'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {isCopied ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                  <span>{isCopied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-3 py-2 border-t border-slate-800/80 bg-[#0e131a] flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => handleSubmit(q)}
            disabled={sending}
            className="px-2 py-1 text-[11px] text-slate-300 bg-slate-800/70 hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit(input);
        }}
        className="flex items-center gap-2 p-3 border-t border-slate-800 bg-[#121821]"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. ICT buy coin batao | 10 USDT BTC 5% profit? | Binance API key save kr do"
          className="flex-1 bg-[#0b0f14] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
};
