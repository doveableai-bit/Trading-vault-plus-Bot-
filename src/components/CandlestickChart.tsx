import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, RefreshCw, Eraser } from 'lucide-react';
import type { ExchangeId, Order } from '../types';

interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface Props {
  symbol: string;
  exchange: ExchangeId;
  activeOrders: Order[];
  onChangeSymbol: (sym: string) => void;
  onChangeExchange: (ex: ExchangeId) => void;
}

const QUICK_COINS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT', 'DOGE/USDT', 'ADA/USDT'];
const INTERVALS = [
  { v: '15m', l: '15m' },
  { v: '30m', l: '30m' },
  { v: '1h', l: '1H' },
  { v: '4h', l: '4H' },
  { v: '1d', l: '1D' },
];

export const CandlestickChart: React.FC<Props> = ({
  symbol,
  exchange,
  activeOrders,
  onChangeSymbol,
  onChangeExchange,
}) => {
  const [interval, setIntervalState] = useState('15m');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(symbol);
  const [customLines, setCustomLines] = useState<number[]>([]);
  const [hoverCandle, setHoverCandle] = useState<Candle | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setSearchInput(symbol);
  }, [symbol]);

  const loadCandles = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/market/klines?symbol=${encodeURIComponent(symbol)}&exchange=${exchange}&interval=${interval}&limit=100`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load candles');
      setCandles(data.candles || []);
    } catch (err: any) {
      setError(String(err?.message || err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCandles();
    const timer = setInterval(loadCandles, 20000);
    return () => clearInterval(timer);
  }, [symbol, exchange, interval]);

  const symbolOrders = activeOrders.filter(
    (o) => o.symbol.toUpperCase() === symbol.toUpperCase()
  );

  // Draw crisp high-DPI candlestick chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    const padRight = 72;
    const padTop = 16;
    const padBottom = 26;
    const plotW = w - padRight;
    const plotH = h - padTop - padBottom;

    ctx.fillStyle = '#0f141b';
    ctx.fillRect(0, 0, w, h);

    let minP = Math.min(...candles.map((c) => c.low));
    let maxP = Math.max(...candles.map((c) => c.high));

    for (const o of symbolOrders) {
      if (o.buyPrice) {
        minP = Math.min(minP, o.buyPrice);
        maxP = Math.max(maxP, o.buyPrice);
      }
      if (o.targetPrice) {
        minP = Math.min(minP, o.targetPrice);
        maxP = Math.max(maxP, o.targetPrice);
      }
    }
    const range = Math.max(maxP - minP, maxP * 0.002);
    minP -= range * 0.08;
    maxP += range * 0.08;

    const yOf = (p: number) => padTop + ((maxP - p) / (maxP - minP)) * plotH;

    // Grid lines
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#64748b';
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (plotH / 4) * i;
      const pVal = maxP - ((maxP - minP) / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();
      ctx.fillText(pVal.toPrecision(6), plotW + 6, y + 4);
    }

    // Candles
    const step = plotW / candles.length;
    const bodyW = Math.max(2, step * 0.62);

    candles.forEach((c, idx) => {
      const xCenter = idx * step + step / 2;
      const isUp = c.close >= c.open;
      const color = isUp ? '#10b981' : '#ef4444';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;

      // Wick
      ctx.beginPath();
      ctx.moveTo(xCenter, yOf(c.high));
      ctx.lineTo(xCenter, yOf(c.low));
      ctx.stroke();

      // Body
      const yOpen = yOf(c.open);
      const yClose = yOf(c.close);
      const top = Math.min(yOpen, yClose);
      const height = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillRect(xCenter - bodyW / 2, top, bodyW, height);
    });

    // Order Buy & Target Price Overlays
    const drawLine = (price: number, color: string, label: string, dashed = false) => {
      const y = yOf(price);
      if (y < padTop || y > h - padBottom) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(plotW + 2, y - 9, padRight - 4, 18);
      ctx.fillStyle = '#0b0f14';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(label, plotW + 6, y + 3);
      ctx.restore();
    };

    for (const o of symbolOrders) {
      if (o.buyPrice) drawLine(o.buyPrice, '#38bdf8', `B#${o.id}`, true);
      if (o.targetPrice) drawLine(o.targetPrice, '#10b981', `T#${o.id}`, true);
    }

    for (const lp of customLines) {
      drawLine(lp, '#f59e0b', lp.toPrecision(5), true);
    }

    // Current Price Line
    const lastClose = candles.at(-1)?.close;
    if (lastClose) {
      drawLine(lastClose, '#e2e8f0', lastClose.toPrecision(6), false);
    }

    // Bottom Time Labels
    ctx.fillStyle = '#64748b';
    ctx.font = '10px "JetBrains Mono", monospace';
    const marks = [0, Math.floor(candles.length / 2), candles.length - 1];
    for (const idx of marks) {
      const c = candles[idx];
      if (!c) continue;
      const d = new Date(c.time * 1000);
      const txt = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
      ctx.fillText(txt, Math.min(plotW - 36, idx * step + 4), h - 8);
    }
  }, [candles, symbolOrders, customLines]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const padTop = 16;
    const padBottom = 26;
    const plotH = rect.height - padTop - padBottom;
    if (y < padTop || y > rect.height - padBottom) return;

    let minP = Math.min(...candles.map((c) => c.low));
    let maxP = Math.max(...candles.map((c) => c.high));
    const range = Math.max(maxP - minP, maxP * 0.002);
    minP -= range * 0.08;
    maxP += range * 0.08;

    const price = maxP - ((y - padTop) / plotH) * (maxP - minP);
    setCustomLines((prev) => [...prev, price]);
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const plotW = rect.width - 72;
    const x = e.clientX - rect.left;
    if (x < 0 || x > plotW) {
      setHoverCandle(null);
      return;
    }
    const idx = Math.min(candles.length - 1, Math.max(0, Math.floor((x / plotW) * candles.length)));
    setHoverCandle(candles[idx]);
  };

  const tvSym = `${exchange.toUpperCase()}:${symbol.replace('/', '')}`;
  const lastCandle = hoverCandle || candles.at(-1);

  return (
    <div className="flex flex-col bg-[#121821] border border-slate-800 rounded-lg overflow-hidden h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchInput.trim()) {
                const norm = searchInput.trim().toUpperCase();
                onChangeSymbol(norm.includes('/') ? norm : `${norm.replace(/USDT$/, '')}/USDT`);
              }
            }}
            className="flex items-center gap-1.5"
          >
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="BTC/USDT"
              className="w-32 bg-[#0b0f14] border border-slate-700 rounded px-2.5 py-1.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Load
            </button>
          </form>

          <select
            value={exchange}
            onChange={(e) => onChangeExchange(e.target.value as ExchangeId)}
            className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="binance">Binance</option>
            <option value="bybit">Bybit</option>
            <option value="okx">OKX</option>
            <option value="mexc">MEXC</option>
          </select>

          <div className="flex items-center gap-0.5 bg-[#0b0f14] p-0.5 rounded border border-slate-800">
            {INTERVALS.map((iv) => (
              <button
                key={iv.v}
                type="button"
                onClick={() => setIntervalState(iv.v)}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  interval === iv.v
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {iv.l}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {customLines.length > 0 && (
            <button
              type="button"
              onClick={() => setCustomLines([])}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-800/80 hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Eraser className="w-3.5 h-3.5" /> Clear lines
            </button>
          )}
          <button
            type="button"
            onClick={loadCandles}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-800/80 hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <a
            href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSym)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-sky-400 hover:text-sky-300 border border-slate-700 rounded transition-colors whitespace-nowrap shrink-0"
          >
            TradingView <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Quick coin strip + OHLC readouts */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-800/70 bg-[#0e131a] text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {QUICK_COINS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onChangeSymbol(c)}
              className={`px-2 py-0.5 rounded font-mono transition-colors whitespace-nowrap shrink-0 ${
                symbol === c ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {c.replace('/USDT', '')}
            </button>
          ))}
        </div>
        {lastCandle && (
          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-400">
            <span>O {lastCandle.open.toPrecision(6)}</span>
            <span>H {lastCandle.high.toPrecision(6)}</span>
            <span>L {lastCandle.low.toPrecision(6)}</span>
            <span className={lastCandle.close >= lastCandle.open ? 'text-emerald-400' : 'text-rose-400'}>
              C {lastCandle.close.toPrecision(6)}
            </span>
          </div>
        )}
      </div>

      <div className="relative flex-1 min-h-[300px] bg-[#0f141b]">
        {error ? (
          <div className="flex flex-col items-center justify-center h-full p-6 text-center">
            <p className="text-sm text-rose-400 mb-2">Chart data load nahi ho saka: {error}</p>
            <button
              type="button"
              onClick={loadCandles}
              className="px-3 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded"
            >
              Retry
            </button>
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            onMouseMove={handleCanvasMove}
            onMouseLeave={() => setHoverCandle(null)}
            className="w-full h-full cursor-crosshair block"
            title="Click chart to draw horizontal price line"
          />
        )}
      </div>
      <div className="px-4 py-1.5 border-t border-slate-800/70 text-[11px] text-slate-500 flex justify-between">
        <span>Chart par click karein horizontal line draw karne ke liye</span>
        <span className="font-mono">{exchange.toUpperCase()} · {symbol} · {interval}</span>
      </div>
    </div>
  );
};
