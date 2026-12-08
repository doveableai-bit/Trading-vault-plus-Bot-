import { GoogleGenAI, Type } from '@google/genai';
import type { ExchangeId, GeminiStrategyRow } from '../src/types.ts';
import { scanMarketsDetailed } from './exchange.ts';

const VALID_TIMEFRAMES = new Set(['5m', '15m', '30m', '1h', '4h', '1d']);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateGeminiStrategies(
  exchange: ExchangeId = 'binance',
  topN = 20
): Promise<{ rows: GeminiStrategyRow[]; updatedAt: string }> {
  const ai = getGeminiClient();
  const { rows: marketRows } = await scanMarketsDetailed(exchange, topN);

  const validMarket = marketRows.filter((r) => r.price > 0 && r.rsi1h !== null);
  if (validMarket.length === 0) {
    throw new Error('Live exchange candle data unavailable right now for Gemini analysis.');
  }

  const prioritized =
    validMarket.length <= 25
      ? validMarket
      : Array.from(
          new Map(
            [
              ...validMarket.slice(0, 8),
              ...[...validMarket].sort((a, b) => (a.rsi1h ?? 50) - (b.rsi1h ?? 50)).slice(0, 8),
              ...[...validMarket].sort((a, b) => (b.rsi1h ?? 50) - (a.rsi1h ?? 50)).slice(0, 5),
              ...[...validMarket].sort((a, b) => Math.abs(b.chgPct) - Math.abs(a.chgPct)).slice(0, 5),
            ].map((r) => [r.symbol, r])
          ).values()
        ).slice(0, 25);

  const snapshot = prioritized.map((r) => ({
    symbol: r.symbol,
    price: r.price,
    chg24hPct: r.chgPct,
    volUsdt: r.volUsdt,
    rsi15m: r.rsi15m,
    rsi1h: r.rsi1h,
    rsi4h: r.rsi4h,
    rsi1d: r.rsi1d,
    trend: r.trend,
  }));

  const priceMap = new Map(validMarket.map((r) => [r.symbol, r]));

  const prompt = `You are a quantitative crypto spot trading strategist.
Analyze the live ${exchange.toUpperCase()} market snapshot below and generate independent trading strategy signals (distinct from V1/ICT/VSA/Hidden Divergence/OC Gap/Scalp 1/Volume Plus Support — use proven setups such as Mean Reversion RSI, EMA Trend Pullback, Multi-TF Momentum Alignment, Support Bounce, Breakout Retest, Overbought Take-Profit, or Consolidation Range Scalp).

Rules:
1. Only pick coins from the provided market snapshot. Analyze at least 8 to 14 coins covering clear BUY NOW, SELL, WATCH, and HOLD opportunities based on the actual RSI, 24h change, and trend numbers.
2. Choose the optimal timeframe for each setup strictly from: "5m", "15m", "30m", "1h", "4h", "1d".
3. In "strategyScript", write a concise 1-line pseudo-code/rule formula (e.g. "IF RSI(15m) <= 38 AND Trend != Crash -> BUY NOW | TP 1.5% / SL 0.9%").
4. In "strategyText", write 1–2 clear, practical sentences in simple English/Roman-Urdu explaining WHY and ACCORDING TO WHICH STRATEGY we should buy/sell/watch this coin now.
5. Set realistic "suggestedTargetPct" (between 0.8 and 6.0) and "suggestedStopPct" (between 0.5 and 4.0) matching the chosen timeframe (smaller for 5m/15m scalping, larger for 4h/1d swing).

Live market snapshot:
${JSON.stringify(snapshot)}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Return strictly valid JSON matching the schema. Base every signal strictly on the provided live prices and RSI numbers.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            symbol: { type: Type.STRING },
            strategy: { type: Type.STRING },
            strategyScript: { type: Type.STRING },
            strategyText: { type: Type.STRING },
            timeframe: { type: Type.STRING },
            rsi: { type: Type.NUMBER },
            trend: { type: Type.STRING },
            momentum: { type: Type.STRING },
            signal: { type: Type.STRING },
            stage: { type: Type.STRING },
            conditions: { type: Type.STRING },
            suggestedTargetPct: { type: Type.NUMBER },
            suggestedStopPct: { type: Type.NUMBER },
          },
          required: [
            'symbol',
            'strategy',
            'strategyScript',
            'strategyText',
            'timeframe',
            'rsi',
            'trend',
            'momentum',
            'signal',
            'stage',
            'conditions',
            'suggestedTargetPct',
            'suggestedStopPct',
          ],
        },
      },
    },
  });

  const rawText = (response.text ?? '[]').trim();
  const parsed = JSON.parse(rawText) as Array<Record<string, any>>;
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini returned an unexpected response format.');
  }

  const out: GeminiStrategyRow[] = [];
  for (const item of parsed) {
    const market = priceMap.get(String(item.symbol || '').toUpperCase());
    if (!market) continue;

    const tfRaw = String(item.timeframe || '15m').toLowerCase();
    const timeframe = (VALID_TIMEFRAMES.has(tfRaw) ? tfRaw : '15m') as GeminiStrategyRow['timeframe'];

    const sigRaw = String(item.signal || 'WATCH').toUpperCase();
    const signal: GeminiStrategyRow['signal'] =
      sigRaw.includes('BUY')
        ? 'BUY NOW'
        : sigRaw.includes('SELL')
        ? 'SELL'
        : sigRaw.includes('HOLD')
        ? 'HOLD'
        : 'WATCH';

    const trRaw = String(item.trend || market.trend);
    const trend: GeminiStrategyRow['trend'] =
      /up/i.test(trRaw) ? 'Uptrend' : /down/i.test(trRaw) ? 'Downtrend' : 'Consolidation';

    const realRsi =
      timeframe === '5m' || timeframe === '15m'
        ? market.rsi15m
        : timeframe === '4h'
        ? market.rsi4h
        : timeframe === '1d'
        ? market.rsi1d
        : market.rsi1h;

    out.push({
      symbol: market.symbol,
      exchange,
      price: market.price,
      chgPct: market.chgPct,
      strategy: String(item.strategy || 'Gemini Strategy'),
      strategyScript: String(item.strategyScript || `IF ${timeframe} setup matches ${item.strategy || 'rule'} -> ${signal}`),
      strategyText: String(item.strategyText || ''),
      timeframe,
      rsi: realRsi ?? (Number.isFinite(Number(item.rsi)) ? Number(item.rsi) : null),
      trend,
      momentum: String(item.momentum || '—'),
      signal,
      stage: String(item.stage || signal),
      conditions: String(item.conditions || ''),
      suggestedTargetPct: Math.max(0.5, Math.min(20, Number(item.suggestedTargetPct) || 1.5)),
      suggestedStopPct: Math.max(0, Math.min(15, Number(item.suggestedStopPct) || 1.0)),
      source: 'gemini',
    });
  }

  const orderWeight: Record<GeminiStrategyRow['signal'], number> = {
    'BUY NOW': 0,
    WATCH: 1,
    HOLD: 2,
    SELL: 3,
  };
  out.sort((a, b) => orderWeight[a.signal] - orderWeight[b.signal]);

  return { rows: out, updatedAt: new Date().toISOString() };
}

export async function answerTradingGuidanceWithGemini(
  userQuestion: string,
  context: {
    mode: string;
    openOrdersCount: number;
    doneOrdersCount: number;
    accountsSummary: string[];
    marketPreview: Array<{
      symbol: string;
      price: number;
      chgPct?: number;
      strategy: string;
      timeframe: string;
      rsi: number | null;
      signal: string;
      suggestedTargetPct: number;
      suggestedStopPct: number;
    }>;
  }
): Promise<string> {
  const ai = getGeminiClient();

  const prompt = `You are TradeVault Bot's helpful spot crypto trading assistant.
Reply concisely and clearly in the same language style as the user (Roman Urdu + simple English terms).
Use the live data snapshot below to give practical, actionable answers (do NOT invent coin prices or balances not in the snapshot; never mention API secrets or ask for Gemini keys).
When advising on orders or profit targets, always check coin RSI/signal quality first (avoid RSI >= 65 overbought / SELL coins), account for ~0.2% round-trip spot fee, and map recommendations to TradeVault's New Order inputs: Coin, Exchange, Entry (Market/Limit), Timeframe, Per Order (USDT >= 5), Max Budget (USDT), Profit Target (%), Stop Loss (%).

Bot Context:
- Active Mode: ${context.mode.toUpperCase()}
- Open Orders: ${context.openOrdersCount}, Completed: ${context.doneOrdersCount}
- Connected Accounts (labels only): ${context.accountsSummary.join(' | ') || 'None'}
- Live Top Strategy Signals: ${JSON.stringify(context.marketPreview.slice(0, 10))}

User Question: "${userQuestion}"`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Give short, practical bullet-point guidance for spot trading, calculations, budgets, timeframes, and strategy selection based strictly on the provided live snapshot. Plain text only.',
    },
  });

  const reply = (response.text || '').trim();
  if (!reply) throw new Error('Empty Gemini guidance response');
  return reply;
}

