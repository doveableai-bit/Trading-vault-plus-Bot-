import crypto from 'node:crypto';
import type { ExchangeId, HtmlStrategyName, Order, OrderMode } from '../src/types.ts';
import {
  addChat,
  addOrderNote,
  formatShortTime,
  getCurrentSession,
  getDb,
  maskApiKey,
  resolveAccount,
  saveDbImmediate,
  sanitizeAccount,
  type StoredExchangeAccount,
} from './storage.ts';
import {
  cancelRealBuyOrder,
  cancelRealSellOrder,
  computeRsi,
  fetchKlines,
  fetchTickerPrice,
  generateLocalOtherStrategies,
  normalizeSymbol,
  placeRealBuyOrder,
  placeRealLimitBuy,
  placeRealLimitSell,
  reconcileOrderNow,
  scanMarketsDetailed,
  scanTopMarkets,
  testAccountConnection,
} from './exchange.ts';
import { answerTradingGuidanceWithGemini, generateGeminiStrategies } from './gemini.ts';

// Held strictly in server RAM during multi-step API key confirmation, never written unmasked to chat logs
const pendingSecretBuffer: Record<
  OrderMode,
  { apiKey?: string; apiSecret?: string; passphrase?: string }
> = {
  demo: {},
  real: {},
};

const KNOWN_COINS = new Set(
  `BTC ETH BNB SOL XRP ADA DOGE AVAX DOT LINK LTC BCH TRX SHIB TON SUI PEPE ARB OP APT
NEAR ATOM UNI FIL ETC XLM HBAR ICP INJ SEI TIA RUNE FET RENDER WLD STRK ENA WIF BONK
FLOKI NOT DOGS JASMY GALA SAND MANA AXS AAVE MKR LDO CRV SNX COMP SUSHI DYDX GMX JUP
PYTH W JTO TNSR BOME ORDI SATS KAS ALGO VET EGLD FTM S THETA EOS XTZ NEO KAVA ZEC
DASH XMR BSV IOTA ONDO PENDLE EIGEN ZRO ZK LAYER BERA TRUMP MELANIA KAITO VIRTUAL
HYPE PENGU MOVE ME USUAL VANA BIO CGPT COOKIE ANIME TAO AR GRT IMX STX MANTA ALT PIXEL
PORTAL ETHFI AEVO SAGA OMNI REZ BB IO LISTA BANANA G CATI HMSTR NEIRO TURBO PEOPLE
MEME CFX ACH ID EDU HOOK HIGH LEVER MAGIC RDNT JOE CAKE TWT SFP 1INCH ENJ CHZ BAT ZRX
OMG QTUM ICX ZIL ONT IOST RVN ONE CELR HOT DENT WIN BTT SUN JST RSR OGN NKN BAND
STORJ SKL ANKR CTSI RLC AUDIO MASK ENS YFI BAL KNC LRC UMA REN OCEAN AGIX WAVES MINA
FLOW ROSE GLMR ASTR APE GMT GST LUNC USTC POL MATIC POLYX PHA PROM SXP COTI DUSK ARPA
BEL DODO ALPHA BAKE BURGER DEGO FORTH LIT SUPER TKO TLM ALICE SLP DAR VOXEL LOKA COMBO
MAV ARK LOOM BOND BNT KSM KDA CKB SCRT OSMO JUNO AKT DYM PAXG XAUT PNUT ACT SHELL
GPS RED PARTI NIL TUT MUBARAK INIT SIGN NXPC HUMA SOPH SPK SAHARA LA ERA TREE PROVE
TOWNS SOMI AIXBT AI16Z`.split(/\s+/)
);

const ALIAS: Record<string, string> = {
  bitcoin: 'BTC',
  ethereum: 'ETH',
  solana: 'SOL',
  ripple: 'XRP',
  cardano: 'ADA',
  dogecoin: 'DOGE',
  polkadot: 'DOT',
  chainlink: 'LINK',
  litecoin: 'LTC',
  stellar: 'XLM',
  avalanche: 'AVAX',
  tron: 'TRX',
  binance: 'BNB',
  bnb: 'BNB',
  sui: 'SUI',
  pepe: 'PEPE',
  ton: 'TON',
  toncoin: 'TON',
  shiba: 'SHIB',
  polygon: 'POL',
  matic: 'POL',
  arbitrum: 'ARB',
  optimism: 'OP',
  aptos: 'APT',
  cosmos: 'ATOM',
  uniswap: 'UNI',
  filecoin: 'FIL',
  hedera: 'HBAR',
  injective: 'INJ',
  celestia: 'TIA',
  starknet: 'STRK',
  worldcoin: 'WLD',
  jupiter: 'JUP',
  bittensor: 'TAO',
};

const STOP_WORDS = new Set(
  `invest usdt profit trade trades one two three four five six seven eight nine ten twenty
thirty forty fifty hundred thousand aik ek market limit buy ok okay sir scan coin coins
search kro karo kar karna krna ma mein me ka ki ko se aur and stop loss sl price at for
the new aj aaj ajj today todays each per pr par ya or jab jb mile milee to inform dena do
de hai ha hain hen hun hu hoon ho tha thi the sell take taken order orders cancel status
list help hi yes han haan hey point bata batao banao bana dekho dekh dekhe dekhee name naam
tasks task of in on a an kitni kitne kine mujhe mujy please pls hello issue issues network
error device laptop pc off on hua hui huya hue huye kab kb last time disconnection solve
memory api key exchange real demo paper check update now complete holding waiting chart
graph kholo show open view load display close hide see watch wait zone other strategy
strategies method ict vsa hidden bullish bearish gap scalp scalping swing volume support
resistance gemini ai rsi timeframe budget calculation calculate compute convert agar if
after baad bad during before until when where what which who whom whose why how kitna
hoga honge hoge milega milegi milta milti guidance advise advice suggest recommend explain
compare plan build create place execute delete remove edit modify clear reset copy paste
account secret passphrase change badal update save attach add lagao rakhna jis jisse ban
bane bany skta skte sktee sakta sakte sakti acha achha accha achi behtar condition
conditions input inputs likho likhu likhoon likha likhna depend investing value values
according chahiye chayee chaheye konsa konsi kon kaun kya kia kiye kiya phlee pehle pahle
lekin lakin magar sirf bas abhi ab is iss us uss in un ye yeh wo woh kahan kaise kesay kese
kyun kyu kyon sath saath best good bad fast slow safe risky high low big small full quick
smart auto manual live spot crypto token pair symbol entry exit rate percent percentage
risk fee fees net gross target amount balance capital fund funds money cash modal form
box button click tap tab table column row filter dollar dollars usd ga ge gi gy nhi nahi
na bi bhi krta krti karta karti karte rha rhi rhe raha rahi rahe jaye jayee jao hota
hoti hote lye liye liya dega degi denge lena lega wese waise phir tab ta ke ky mai main
meri mera mere ap aap tum hm hum apna apni apne uska uski uske iska iski iske koi kuch sab
sub sb my your our his her its their you us them we he she it they can could will would
shall should may might must have has had does did am are was were be been being there
here then than only just also too very much many more most less few little with without
from into onto about around between through under above below tell ask find get give make
put set run start try look track monitor analyze earn switch select choose pick any some
every both all right currently recent next first second`.split(/\s+/)
);

const HELP_TEXT = `Bot Chat Commands (English + Roman Urdu):
• Charts & Coin Stats:
  - "Open BTC chart" / "Show ETHUSDT graph" / "BTC price and RSI"
• Profit Target + Best Coin & Order Input Guide:
  - "Which coin and how much USDT should I invest for 1 USDT profit?"
  - "Ma kis coin ma kitne USDT lagao jis se mujy 1 USDT profit ho, order ma kia input likho?"
• Strategies, Signals & Scans:
  - "Show buy coins in other strategies" / "Other strategies ma buy coin batao"
  - "ICT method buy coins" / "Scalping coins" / "Scan all buy coins"
• Profit Calculation & Order Guidance:
  - "If I invest 10 USDT in BTC at 5% profit, how much will I get?"
  - "What budget, per order USDT and timeframe should I use?"
• Secure API Keys (Auto-Masked in Dots ••••):
  - "Save my Binance API key and secret" / "Change my Binance API key"
• Orders & Diagnostics:
  - "Were there any issues with today's orders?" / "All memory"
  - "Buy SOL 10 USDT market 2% profit" / "Cancel order 2" / "Update order 1 now"`;

function isSameLocalDay(iso: string | null | undefined, refDate = new Date()): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

const AMBIGUOUS_WORD_TICKERS = new Set(
  `ME ONE NOT ID HIGH WIN HOT SUN DENT PEOPLE MEME MAGIC HOOK LIST GAS FUN FOR KEY DATA
DOGS CAT COOKIE BIO MOVE SIGN ERA TREE PROVE TOWNS SHELL RED INIT ACT GPS LAYER SUPER
AUDIO MASK LIT ARK BOND OCEAN FLOW ROSE APE`.split(/\s+/)
);

function findCoinInText(text: string): string | null {
  const rawWords = text.match(/[A-Za-z0-9/]{2,14}/g) || [];

  // Pass 1: Explicit XXXUSDT or XXX/USDT pair
  for (const orig of rawWords) {
    const raw = orig.toLowerCase();
    if (/^[a-z0-9]{2,10}\/?usdt$/.test(raw)) {
      const clean = raw.replace(/\/?usdt$/, '');
      if (clean && !STOP_WORDS.has(clean) && !/^\d+$/.test(clean)) {
        const sym = ALIAS[clean] || clean.toUpperCase();
        return `${sym}/USDT`;
      }
    }
  }

  // Pass 2A: Full coin names (bitcoin, ethereum, solana, etc.)
  for (const orig of rawWords) {
    const clean = orig.toLowerCase().replace(/\/?usdt$/, '');
    if (clean && ALIAS[clean]) return `${ALIAS[clean]}/USDT`;
  }

  // Pass 2B: Known crypto tickers (require uppercase if ticker collides with a common English word like ME, ONE, NOT)
  for (const orig of rawWords) {
    const clean = orig.toLowerCase().replace(/\/?usdt$/, '');
    if (!clean) continue;
    const upper = clean.toUpperCase();
    if (KNOWN_COINS.has(upper)) {
      if (AMBIGUOUS_WORD_TICKERS.has(upper)) {
        const origClean = orig.replace(/\/?usdt$/i, '');
        if (origClean === upper && /[A-Z]/.test(origClean)) {
          return `${upper}/USDT`;
        }
        continue;
      }
      return `${upper}/USDT`;
    }
  }

  // Pass 3: Fallback for obscure/newly listed coins not in STOP_WORDS
  for (const orig of rawWords) {
    const raw = orig.toLowerCase();
    const clean = raw.replace(/\/?usdt$/, '');
    if (!clean || STOP_WORDS.has(raw) || STOP_WORDS.has(clean) || /^\d+$/.test(clean)) continue;
    const sym = clean.toUpperCase();
    if (sym.length >= 2 && sym.length <= 8 && !/\d{3,}/.test(sym)) {
      return `${sym}/USDT`;
    }
  }
  return null;
}

function findExchangeInText(text: string): ExchangeId | undefined {
  const t = text.toLowerCase();
  if (/\bbinance\b/.test(t)) return 'binance';
  if (/\bbybit\b/.test(t)) return 'bybit';
  if (/\bokx\b/.test(t)) return 'okx';
  if (/\bmexc\b/.test(t)) return 'mexc';
  return undefined;
}

function parseTradeParams(text: string) {
  const t = text.toLowerCase();
  const res: {
    per?: number;
    profit?: number;
    sl?: number;
    n?: number;
    trades?: number;
    limit?: number;
    rsi?: number;
    isMarket: boolean;
    isLimit: boolean;
  } = {
    isMarket: /\bmarket\b/.test(t),
    isLimit: /\blimit\b/.test(t),
  };

  const slM = t.match(/(?:stop\s*loss|stop|sl)\s*(\d+(?:\.\d+)?)/);
  if (slM) res.sl = Number(slM[1]);

  const perM = t.match(/(\d+(?:\.\d+)?)\s*usdt|invest\s*(\d+(?:\.\d+)?)/);
  if (perM) res.per = Number(perM[1] || perM[2]);

  const pctM = t.match(/(\d+(?:\.\d+)?)\s*%|profit\s*(\d+(?:\.\d+)?)/);
  if (pctM) res.profit = Number(pctM[1] || pctM[2]);

  const nM = t.match(/(\d+)\s*coins?/);
  if (nM) res.n = Number(nM[1]);

  const trM = t.match(/(\d+|one)\s*trades?/);
  if (trM) res.trades = trM[1] === 'one' ? 1 : Number(trM[1]);

  const limM = t.match(/\b(?:limit|price|at)\s*(\d+(?:\.\d+)?)|@\s*(\d+(?:\.\d+)?)/);
  if (limM) res.limit = Number(limM[1] || limM[2]);

  const rsiM = t.match(/rsi\s*(?:below|under|<=|<|=)?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*rsi/);
  if (rsiM) res.rsi = Number(rsiM[1] || rsiM[2]);

  return res;
}

function redactCredentialsInText(rawText: string, forceMaskLongTokens = false): string {
  let out = rawText;
  out = out.replace(
    /((?:api[\s_-]?key|api_key|key)\s*[:=]\s*|api[\s_-]?key\s+)([A-Za-z0-9_\-]{6,})/gi,
    (_m, p1, val) => `${p1}${maskApiKey(val)}`
  );
  out = out.replace(
    /((?:api[\s_-]?secret|secret[\s_-]?key|secret)\s*[:=]\s*|secret\s+)([A-Za-z0-9_\-]{6,})/gi,
    (_m, p1) => `${p1}••••••••••••`
  );
  out = out.replace(
    /((?:passphrase)\s*[:=]\s*|passphrase\s+)(\S{3,})/gi,
    (_m, p1) => `${p1}••••••••`
  );
  if (forceMaskLongTokens) {
    out = out.replace(/\b[A-Za-z0-9_\-]{16,}\b/g, (tok) => `••••${tok.slice(-4)}`);
  } else {
    out = out.replace(/\b[A-Za-z0-9_\-]{24,}\b/g, (tok) => `${tok.slice(0, 3)}••••${tok.slice(-3)}`);
  }
  return out;
}

function extractCredentialsFromText(rawText: string): {
  apiKey?: string;
  apiSecret?: string;
  passphrase?: string;
  accountLabel?: string;
  exchange?: ExchangeId;
} {
  const exchange = findExchangeInText(rawText);
  let apiKey: string | undefined;
  let apiSecret: string | undefined;
  let passphrase: string | undefined;
  let accountLabel: string | undefined;

  const keyM = rawText.match(
    /(?:api[\s_-]?key|key)\s*(?::|=|is|hai|ha)?\s*([A-Za-z0-9_\-]{12,})/i
  );
  if (keyM) apiKey = keyM[1].trim();

  const secM = rawText.match(
    /(?:api[\s_-]?secret|secret[\s_-]?key|secret)\s*(?::|=|is|hai|ha)?\s*([A-Za-z0-9_\-]{12,})/i
  );
  if (secM) apiSecret = secM[1].trim();

  const passM = rawText.match(/passphrase\s*(?::|=|is|hai|ha)?\s*(\S{3,})/i);
  if (passM) passphrase = passM[1].trim();

  const lblM = rawText.match(
    /(?:account\s*name|account\s*label|label|naam|name)\s*(?::|=|is|hai|ha)?\s*["']?([A-Za-z0-9 _\-]{2,36})["']?(?:,|\n|$)/i
  );
  if (lblM) {
    const candidate = lblM[1].trim();
    if (!/^(api|secret|key|change|save|kia|kya)$/i.test(candidate)) {
      accountLabel = candidate;
    }
  }

  // Fallback: raw long tokens if user pasted "key secret" without labels
  const longTokens = rawText.match(/\b[A-Za-z0-9_\-]{16,}\b/g) || [];
  if (!apiKey && !apiSecret && longTokens.length >= 2) {
    apiKey = longTokens[0];
    apiSecret = longTokens[1];
  } else if (!apiKey && !apiSecret && longTokens.length === 1) {
    if (/secret/i.test(rawText) && !/api[\s_-]?key/i.test(rawText)) {
      apiSecret = longTokens[0];
    } else {
      apiKey = longTokens[0];
    }
  }

  return { apiKey, apiSecret, passphrase, accountLabel, exchange };
}

function matchRealAccounts(exchange: ExchangeId | undefined, rawText: string): StoredExchangeAccount[] {
  const realDb = getDb('real');
  const pool = exchange
    ? realDb.accounts.filter((a) => a.exchange === exchange)
    : realDb.accounts;
  const lower = rawText.toLowerCase();
  const exactByLabel = pool.filter((a) => lower.includes(a.label.toLowerCase()));
  return exactByLabel.length > 0 ? exactByLabel : pool;
}

export async function createOrderFromParams(params: {
  mode?: OrderMode;
  symbol: string;
  accountId?: string;
  exchange?: ExchangeId;
  perUsdt: number;
  budgetUsdt?: number;
  total?: number;
  targetPct: number;
  stopPct?: number;
  entry: 'market' | 'limit' | 'signal';
  timeframe?: string;
  strategyName?: string;
  limitPrice?: number;
  rsiBelow?: number;
  repeat?: boolean;
  src?: string;
  seq?: number;
}): Promise<Order> {
  const mode: OrderMode = params.mode === 'real' ? 'real' : 'demo';
  const db = getDb(mode);
  const acc = resolveAccount(mode, params.accountId, params.exchange);
  const symbol = normalizeSymbol(params.symbol);
  if (params.perUsdt < 5) throw new Error('Minimum 5 USDT per order required');
  if (params.targetPct <= 0) throw new Error('Target profit % must be above 0');
  if (params.entry === 'limit' && (!params.limitPrice || params.limitPrice <= 0)) {
    throw new Error('Limit price must be above 0');
  }

  const nowIso = new Date().toISOString();
  const livePrice = await fetchTickerPrice(acc.exchange, symbol, acc.testnet).catch(() => null);

  const orderTimeframe = params.timeframe || db.settings.timeframe || '15m';
  const order: Order = {
    id: db.nextOrderId++,
    symbol,
    accountId: acc.id,
    exchange: acc.exchange,
    accountLabel: acc.label,
    apiKeyMask: acc.apiKeyMask,
    mode,
    state: 'WAITING',
    entry: params.entry,
    timeframe: orderTimeframe,
    strategyName: params.strategyName,
    limitPrice: params.limitPrice || 0,
    rsiBelow: params.rsiBelow || 30,
    perUsdt: params.perUsdt,
    budgetUsdt: params.budgetUsdt || params.perUsdt,
    total: Math.max(1, params.total || 1),
    seq: params.seq || 1,
    repeat: Boolean(params.repeat),
    buyPrice: null,
    buyTime: null,
    qty: 0,
    targetPct: params.targetPct,
    targetPrice: null,
    stopPct: params.stopPct || 0,
    nowPrice: livePrice,
    exitPrice: null,
    profitPct: null,
    profitUsdt: null,
    exchangeOrderId: null,
    exchangeSellOrderId: null,
    deviceName: db.settings.deviceName,
    deviceStatus: 'PC On',
    offCountDuringOrder: 0,
    lastOffAt: null,
    lastOnAt: null,
    networkIssuesDuringOrder: 0,
    createdAt: nowIso,
    closedAt: null,
    lastCheckedAt: nowIso,
    lastCheckSummary: `Created (${mode.toUpperCase()}) on ${acc.label} · TF ${orderTimeframe}`,
    notes: [],
    src: params.src || '',
  };

  addOrderNote(
    order,
    `Created on ${acc.exchange.toUpperCase()} (${acc.label}) · ${mode.toUpperCase()} · TF ${orderTimeframe}${order.strategyName ? ` · ${order.strategyName}` : ''} · ${order.perUsdt} USDT · target ${order.targetPct}%`
  );

  // Immediate market execution + auto limit sell placement
  if (order.entry === 'market' && livePrice) {
    if (mode === 'real') {
      const fill = await placeRealBuyOrder(order, acc);
      order.buyPrice = fill.fillPrice;
      order.buyTime = nowIso;
      order.qty = fill.qty;
      order.exchangeOrderId = fill.exchangeOrderId;
      order.state = 'HOLDING';
      order.targetPrice = fill.fillPrice * (1 + order.targetPct / 100);
      addOrderNote(order, `REAL BUY @ ${fill.fillPrice.toPrecision(6)} (ID ${fill.exchangeOrderId})`);
      order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
      if (order.exchangeSellOrderId) {
        addOrderNote(
          order,
          `Auto-Sell Limit placed @ ${order.targetPrice.toPrecision(6)} (+${order.targetPct}%, ID ${order.exchangeSellOrderId})`
        );
      }
    } else {
      order.buyPrice = livePrice;
      order.buyTime = nowIso;
      order.qty = order.perUsdt / livePrice;
      order.state = 'HOLDING';
      order.targetPrice = livePrice * (1 + order.targetPct / 100);
      addOrderNote(
        order,
        `DEMO BUY @ ${livePrice.toPrecision(6)} -> Auto-Sell @ ${order.targetPrice.toPrecision(6)} (+${order.targetPct}%)`
      );
    }
  } else if (order.entry === 'limit' && mode === 'real') {
    const buyOrderId = await placeRealLimitBuy(order, acc);
    order.exchangeOrderId = buyOrderId;
    addOrderNote(
      order,
      `REAL LIMIT BUY placed @ ${order.limitPrice} (ID ${buyOrderId}); Auto-Sell (+${order.targetPct}%) fill hone par lagega`
    );
  }

  db.orders.push(order);
  saveDbImmediate(mode);
  return order;
}

function buildTodayDiagnostics(mode: OrderMode): string {
  const db = getDb(mode);
  const todayOrders = db.orders.filter((o) => isSameLocalDay(o.createdAt) || isSameLocalDay(o.closedAt));
  const todayPower = db.powerEvents.filter((p) => isSameLocalDay(p.offAt) || isSameLocalDay(p.onAt));
  const todaySessions = db.powerSessions.filter((s) => isSameLocalDay(s.startedAt));
  const todayNet = db.networkEvents.filter((n) => isSameLocalDay(n.startedAt));

  const lines: string[] = [];
  lines.push(`📋 Aaj ki ${mode.toUpperCase()} Report (${new Date().toLocaleDateString('en-GB')}):`);
  lines.push(
    `• Aaj ke orders: ${todayOrders.length} (${todayOrders.filter((o) => o.state === 'DONE').length} completed, ${todayOrders.filter((o) => o.state === 'HOLDING' || o.state === 'WAITING').length} open, ${todayOrders.filter((o) => o.state === 'CANCELLED').length} cancelled)`
  );

  if (todayPower.length === 0) {
    lines.push('• Device / PC status: Aaj laptop/PC off hone ka koi issue record nahi hua.');
  } else {
    lines.push(`• ⚠️ Device / PC off events aaj: ${todayPower.length} baar`);
    for (const p of todayPower.slice(-5)) {
      lines.push(
        `  - Off: ${formatShortTime(p.offAt)} -> On: ${formatShortTime(p.onAt)} (${p.durationSec}s) · Open orders affected: ${p.affectedOrderIds.length ? '#' + p.affectedOrderIds.join(', #') : 'none'}`
      );
    }
  }

  if (todaySessions.length > 0) {
    lines.push(
      `• Aaj laptop/bot sab se pehle on hua: ${formatShortTime(todaySessions[0].startedAt)} (latest session: ${formatShortTime(todaySessions.at(-1)!.startedAt)})`
    );
  }

  if (todayNet.length === 0) {
    lines.push('• Network status: Aaj koi network error ya disconnection nahi aya.');
  } else {
    lines.push(`• ⚠️ Network errors aaj: ${todayNet.length}`);
    for (const n of todayNet.slice(-5)) {
      lines.push(
        `  - Down: ${formatShortTime(n.startedAt)} | ${n.resolvedAt ? `Solve: ${formatShortTime(n.resolvedAt)} (${n.durationSec}s)` : 'Abhi tak down'} | ${n.error}`
      );
    }
  }

  if (todayOrders.length > 0) {
    lines.push('\nAaj ke orders ki detail:');
    for (const o of todayOrders.slice(-8)) {
      lines.push(
        `• #${o.id} ${o.symbol} [${o.exchange.toUpperCase()} · ${o.accountLabel} · ${o.mode.toUpperCase()}] — ${o.state} | Device: ${o.deviceStatus} (off ${o.offCountDuringOrder}×) | Net errors: ${o.networkIssuesDuringOrder}`
      );
    }
  }
  return lines.join('\n');
}

function buildDeviceReport(mode: OrderMode, order?: Order): string {
  const db = getDb(mode);
  const sess = getCurrentSession(mode);
  const lastPower = db.powerEvents.at(-1);
  const todaySessions = db.powerSessions.filter((s) => isSameLocalDay(s.startedAt));

  if (order) {
    const lines = [
      `💻 Order #${order.id} (${order.symbol} · ${mode.toUpperCase()}) Device & Status:`,
      `• Device: ${order.deviceName} · Status: ${order.deviceStatus}`,
      `• Order lagne ke baad laptop off hua: ${order.offCountDuringOrder} baar`,
      `• Order created: ${formatShortTime(order.createdAt)}`,
    ];
    if (order.lastOffAt) lines.push(`• Last time PC off: ${formatShortTime(order.lastOffAt)}`);
    if (order.lastOnAt) lines.push(`• Last time PC on: ${formatShortTime(order.lastOnAt)}`);
    lines.push(`• Network issues during order: ${order.networkIssuesDuringOrder}`);
    lines.push(
      `• Exchange & Key: ${order.exchange.toUpperCase()} · ${order.accountLabel} (${order.apiKeyMask}) · ${order.mode.toUpperCase()}`
    );
    return lines.join('\n');
  }

  const lines = [`💻 Device & Power Memory (${db.settings.deviceName} · ${mode.toUpperCase()}):`];
  if (todaySessions.length > 0) {
    lines.push(`• Aaj laptop/bot pehli baar on hua: ${formatShortTime(todaySessions[0].startedAt)}`);
    lines.push(`• Current session start: ${sess ? formatShortTime(sess.startedAt) : '—'}`);
  } else if (sess) {
    lines.push(`• Current session start: ${formatShortTime(sess.startedAt)}`);
  }
  if (lastPower) {
    lines.push(`• Last time device off hui: ${formatShortTime(lastPower.offAt)}`);
    lines.push(
      `• Uske baad device on hui: ${formatShortTime(lastPower.onAt)} (gap ${lastPower.durationSec}s · ${lastPower.reason})`
    );
    lines.push(`• Total power off/on events recorded: ${db.powerEvents.length}`);
  } else {
    lines.push('• Abhi tak koi unexpected device power-off record nahi hua (PC continuously On hai).');
  }
  return lines.join('\n');
}

function buildNetworkReport(mode: OrderMode): string {
  const db = getDb(mode);
  if (db.networkEvents.length === 0) {
    return '🌐 Network Status: Koi network error ya disconnection abhi tak record nahi hua. Connection stable hai.';
  }
  const activeDown = db.networkEvents.find((n) => n.status === 'down');
  const lines = [
    `🌐 Network History (Total ${db.networkEvents.length} events · Current: ${activeDown ? '⚠️ DISCONNECTED' : '✅ ONLINE'}):`,
  ];
  for (const n of db.networkEvents.slice(-8).reverse()) {
    lines.push(
      `• [${n.endpoint}] Issue aya: ${formatShortTime(n.startedAt)} | ${
        n.resolvedAt
          ? `Solve hua: ${formatShortTime(n.resolvedAt)} (${n.durationSec}s baad)`
          : 'Abhi bhi down hai'
      } | Reason: ${n.error}`
    );
  }
  return lines.join('\n');
}

function buildAllMemoryReport(mode: OrderMode): string {
  const db = getDb(mode);
  const open = db.orders.filter((o) => o.state === 'WAITING' || o.state === 'HOLDING');
  const done = db.orders.filter((o) => o.state === 'DONE');
  const cancelled = db.orders.filter((o) => o.state === 'CANCELLED');
  const totalProfitUsdt = done.reduce((acc, o) => acc + (o.profitUsdt || 0), 0);

  const lines = [
    `🧠 ${mode.toUpperCase()} Backend Full Memory Summary:`,
    `• Total Orders: ${db.orders.length} (Open: ${open.length} · Completed: ${done.length} · Cancelled: ${cancelled.length})`,
    `• Realized Profit: ${totalProfitUsdt >= 0 ? '+' : ''}${totalProfitUsdt.toFixed(3)} USDT`,
    `• Power Off Events: ${db.powerEvents.length} · Network Events: ${db.networkEvents.length}`,
    `\n🔑 Exchanges & Accounts (${db.accounts.length}):`,
  ];

  for (const rawAcc of db.accounts) {
    const acc = sanitizeAccount(rawAcc);
    const accOrders = db.orders.filter((o) => o.accountId === acc.id);
    const accOpen = accOrders.filter((o) => o.state === 'WAITING' || o.state === 'HOLDING');
    const accDone = accOrders.filter((o) => o.state === 'DONE');
    const symList = accOrders.slice(-6).map((o) => `#${o.id} ${o.symbol}(${o.state})`).join(', ');
    lines.push(
      `• ${acc.label} [${acc.exchange.toUpperCase()} · ${acc.mode.toUpperCase()} · Key ${acc.apiKeyMask}]: ${accOrders.length} orders (Open ${accOpen.length}, Done ${accDone.length})${symList ? ` -> ${symList}` : ''}`
    );
  }
  return lines.join('\n');
}

function detectHtmlStrategyFilter(t: string): HtmlStrategyName | null {
  if (/\bv1\b|v1\s*method/.test(t)) return 'V1 Method';
  if (/\bict\b|ict\s*method/.test(t)) return 'ICT Method';
  if (/\bvsa\b/.test(t)) return 'VSA';
  if (/hidden\s*bullish/.test(t)) return 'Hidden Bullish';
  if (/hidden\s*bearish/.test(t)) return 'Hidden Bearish';
  if (/\boc\s*gap\b|oc\s*method/.test(t)) return 'OC Gap';
  if (/scalp\s*1/.test(t)) return 'Scalp 1';
  if (/volume\s*plus/.test(t)) return 'Volume Plus Support';
  return null;
}

export async function handleChatMessage(
  text: string,
  mode: OrderMode = 'demo',
  activeAccountId?: string
): Promise<{ reply: string; chartSym: string | null; openChartNow?: boolean }> {
  const db = getDb(mode);
  const trimmed = text.trim();
  const t = trimmed.toLowerCase();
  let chartSym: string | null = null;
  let openChartNow = false;

  const isApiFlowActive = db.pending?.kind === 'api_key_flow';
  const containsCredWords = /(api[\s_-]?key|api[\s_-]?secret|secret|passphrase)/i.test(trimmed);
  const safeUserText =
    isApiFlowActive || containsCredWords
      ? redactCredentialsInText(trimmed, isApiFlowActive)
      : trimmed;

  addChat(mode, 'me', safeUserText);

  const respond = (reply: string, alert = false) => {
    addChat(mode, 'bot', reply, alert, chartSym);
    saveDbImmediate(mode);
    return { reply, chartSym, openChartNow };
  };

  try {
    // 0A. Pending cancel order confirmation
    const pend = db.pending;
    if (pend && pend.kind === 'cancel') {
      if (/\b(yes|haan|han|y|confirm)\b/.test(t)) {
        const ord = db.orders.find((o) => o.id === pend.orderId);
        db.pending = null;
        if (ord && (ord.state === 'WAITING' || ord.state === 'HOLDING')) {
          const acc = resolveAccount(mode, ord.accountId, ord.exchange);
          if (ord.mode === 'real') {
            if (ord.state === 'HOLDING') await cancelRealSellOrder(ord, acc);
            else if (ord.state === 'WAITING') await cancelRealBuyOrder(ord, acc);
          }
          ord.state = 'CANCELLED';
          ord.closedAt = new Date().toISOString();
          addOrderNote(ord, 'CANCELLED via chat');
          return respond(`Ok sir ✅ [${mode.toUpperCase()}] Order #${ord.id} ${ord.symbol} cancel ho gaya.`);
        }
        return respond('Order already closed ya nahi mila.');
      }
      if (/\b(no|nahi|nhi|na)\b/.test(t)) {
        db.pending = null;
        return respond('Ok sir, order cancel nahi kiya.');
      }
    }

    // 0B. Pending secure API Key Add/Change multi-step flow (Always operates on REAL accounts, other accounts untouched)
    if (pend && pend.kind === 'api_key_flow' && pend.apiFlow) {
      const flow = pend.apiFlow;

      if (/^(cancel|no|nahi|nhi|na|choro|skip)$/i.test(t)) {
        db.pending = null;
        pendingSecretBuffer[mode] = {};
        return respond('Ok sir, API key change/save cancel kar diya gaya. Kisi bhi account par koi tabdeeli nahi ki gayi.');
      }

      if (flow.step === 'confirm') {
        if (/^(yes|haan|han|y|ok|okay|confirm|save)$/i.test(t)) {
          const realDb = getDb('real');
          const creds = pendingSecretBuffer[mode];
          let targetAcc: StoredExchangeAccount | undefined;

          if (flow.action === 'add') {
            if (!creds.apiKey || !creds.apiSecret) {
              db.pending = null;
              pendingSecretBuffer[mode] = {};
              return respond('Session expire ho gayi. Dobara account name aur API key/secret likhein.');
            }
            const nowIso = new Date().toISOString();
            targetAcc = {
              id: `acc_real_${flow.exchange}_${crypto.randomUUID().slice(0, 6)}`,
              label: flow.accountLabel || `${flow.exchange.toUpperCase()} Live Key`,
              exchange: flow.exchange,
              mode: 'real',
              testnet: false,
              apiKey: creds.apiKey,
              apiSecret: creds.apiSecret,
              passphrase: creds.passphrase,
              apiKeyMask: maskApiKey(creds.apiKey),
              hasSecret: true,
              createdAt: nowIso,
              lastCheckedAt: null,
              lastError: null,
              status: 'ready',
              lastBalanceUsdt: null,
            };
            realDb.accounts.push(targetAcc);
          } else {
            targetAcc = realDb.accounts.find((a) => a.id === flow.targetAccountId);
            if (!targetAcc) {
              db.pending = null;
              pendingSecretBuffer[mode] = {};
              return respond('Target account nahi mila. Koi change nahi hua.');
            }
            if (creds.apiKey) {
              targetAcc.apiKey = creds.apiKey;
              targetAcc.apiKeyMask = maskApiKey(creds.apiKey);
            }
            if (creds.apiSecret) {
              targetAcc.apiSecret = creds.apiSecret;
              targetAcc.hasSecret = true;
            }
            if (creds.passphrase) {
              targetAcc.passphrase = creds.passphrase;
            }
          }

          db.pending = null;
          pendingSecretBuffer[mode] = {};
          const testRes = await testAccountConnection(targetAcc);
          saveDbImmediate('real');
          if (mode !== 'real') saveDbImmediate(mode);

          return respond(
            `✅ Real Account "${targetAcc.label}" [${targetAcc.exchange.toUpperCase()}] update/save ho gaya!\n` +
              `• API Key: ${targetAcc.apiKeyMask} | Secret: ••••••••\n` +
              `• Verification: ${testRes.ok ? testRes.message : `Saved (Note: ${testRes.message})`}\n` +
              `• Ye Real Accounts & Keys page par bhi save ho gaya hai aur baaki tamam accounts bilkul safe & unchanged hain.`
          );
        }
        return respond('Save karne ke liye "yes" likhein, ya cancel karne ke liye "no" likhein.');
      }

      if (flow.step === 'need_account_name') {
        const realDb = getDb('real');
        const extracted = extractCredentialsFromText(trimmed);
        if (extracted.apiKey) pendingSecretBuffer[mode].apiKey = extracted.apiKey;
        if (extracted.apiSecret) pendingSecretBuffer[mode].apiSecret = extracted.apiSecret;
        if (extracted.passphrase) pendingSecretBuffer[mode].passphrase = extracted.passphrase;

        const cleanName =
          extracted.accountLabel ||
          trimmed
            .replace(/(?:api[\s_-]?key|secret|passphrase).*$/gi, '')
            .trim()
            .slice(0, 36);

        if (!cleanName || cleanName.length < 2) {
          return respond('Meherbani karke account ka valid naam likhein (jaise: Binance Main).');
        }

        const existing = realDb.accounts.find(
          (a) => a.exchange === flow.exchange && a.label.toLowerCase() === cleanName.toLowerCase()
        );

        if (flow.action === 'add' && !existing) {
          flow.accountLabel = cleanName;
        } else if (existing) {
          flow.targetAccountId = existing.id;
          flow.accountLabel = existing.label;
          if (flow.action === 'add') flow.action = 'update_both';
        } else {
          return respond(
            `"${cleanName}" naam ka koi ${flow.exchange.toUpperCase()} account nahi mila. Maujooda accounts: ${
              realDb.accounts
                .filter((a) => a.exchange === flow.exchange)
                .map((a) => `"${a.label}"`)
                .join(', ') || 'None'
            }`
          );
        }

        const creds = pendingSecretBuffer[mode];
        const needKey = (flow.action === 'add' || flow.action === 'update_key' || flow.action === 'update_both') && !creds.apiKey;
        const needSec = (flow.action === 'add' || flow.action === 'update_secret' || flow.action === 'update_both') && !creds.apiSecret;
        const needPass = flow.exchange === 'okx' && flow.action === 'add' && !creds.passphrase;

        if (!needKey && !needSec && !needPass) {
          flow.step = 'confirm';
          flow.hasNewKey = Boolean(creds.apiKey);
          flow.hasNewSecret = Boolean(creds.apiSecret);
          flow.hasNewPassphrase = Boolean(creds.passphrase);
          flow.maskedKeyPreview = creds.apiKey ? maskApiKey(creds.apiKey) : undefined;
          saveDbImmediate(mode);
          return respond(
            `🔐 Confirmation Required [${flow.exchange.toUpperCase()} · Account: "${flow.accountLabel}"]:\n` +
              (creds.apiKey ? `• New API Key: ${maskApiKey(creds.apiKey)}\n` : '') +
              (creds.apiSecret ? `• New API Secret: •••••••••••• (masked)\n` : '') +
              (creds.passphrase ? `• New OKX Passphrase: ••••••••\n` : '') +
              `Sirf isi "${flow.accountLabel}" account par save/update hoga (baaki accounts safe rahenge). Confirm karne ke liye "yes" likhein ya "no".`
          );
        }

        flow.step = 'need_credentials';
        saveDbImmediate(mode);
        return respond(
          `Account "${flow.accountLabel}" [${flow.exchange.toUpperCase()}] select ho gaya.\n` +
            `Ab likhein:\n` +
            (needKey ? `• api key: <aapki key>\n` : '') +
            (needSec ? `• secret: <aapka secret>\n` : '') +
            (needPass ? `• passphrase: <okx passphrase>\n` : '') +
            `(Chat mein dots •••• mein show hoga, raw key expose nahi hogi).`
        );
      }

      if (flow.step === 'need_credentials') {
        const extracted = extractCredentialsFromText(trimmed);
        if (extracted.apiKey) pendingSecretBuffer[mode].apiKey = extracted.apiKey;
        if (extracted.apiSecret) pendingSecretBuffer[mode].apiSecret = extracted.apiSecret;
        if (extracted.passphrase) pendingSecretBuffer[mode].passphrase = extracted.passphrase;

        const creds = pendingSecretBuffer[mode];
        const needKey = (flow.action === 'add' || flow.action === 'update_key' || flow.action === 'update_both') && !creds.apiKey;
        const needSec = (flow.action === 'add' || flow.action === 'update_secret' || flow.action === 'update_both') && !creds.apiSecret;
        const needPass = flow.exchange === 'okx' && flow.action === 'add' && !creds.passphrase;

        if (needKey || needSec || needPass) {
          saveDbImmediate(mode);
          return respond(
            `Abhi mazeed detail chahiye (${flow.accountLabel}):\n` +
              (needKey ? `• api key: <aapki key>\n` : '') +
              (needSec ? `• secret: <aapka secret>\n` : '') +
              (needPass ? `• passphrase: <okx passphrase>\n` : '')
          );
        }

        flow.step = 'confirm';
        flow.hasNewKey = Boolean(creds.apiKey);
        flow.hasNewSecret = Boolean(creds.apiSecret);
        flow.hasNewPassphrase = Boolean(creds.passphrase);
        flow.maskedKeyPreview = creds.apiKey ? maskApiKey(creds.apiKey) : undefined;
        saveDbImmediate(mode);
        return respond(
          `🔐 Confirmation Required [${flow.exchange.toUpperCase()} · Account: "${flow.accountLabel}"]:\n` +
            (creds.apiKey ? `• New API Key: ${maskApiKey(creds.apiKey)}\n` : '') +
            (creds.apiSecret ? `• New API Secret: •••••••••••• (masked)\n` : '') +
            (creds.passphrase ? `• New OKX Passphrase: ••••••••\n` : '') +
            `Sirf isi "${flow.accountLabel}" account par apply hoga; doosre accounts mix ya damage nahi honge. Confirm karein: "yes" ya "no"?`
        );
      }
    }

    // 1. Help
    if (/^(help|hi|hello|\?)$/i.test(t)) {
      return respond(HELP_TEXT);
    }

    // 2. API Key & Secret Add / Change / Update Commands in Chat (Multi-account safe & masked)
    const wantsCredWrite =
      /(api[\s_-]?key|secret|passphrase)/.test(t) &&
      /(save|add|attach|lagao|laga\s*do|change|update|badal|badlo|modify|rakh|new|de\s*kr|de\s*kar|use\s*kro|trade\s*ma)/.test(t);

    if (wantsCredWrite) {
      const creds = extractCredentialsFromText(trimmed);
      const ex: ExchangeId = creds.exchange || 'binance';
      const isChangeIntent = /(change|update|badal|badlo|modify|replace)/.test(t);
      const wantsSecretOnly =
        isChangeIntent && /secret/.test(t) && !/api[\s_-]?key|\bkey\b/.test(t);
      const wantsKeyOnly =
        isChangeIntent && /(api[\s_-]?key|\bkey\b)/.test(t) && !/secret/.test(t);

      const action: 'add' | 'update_key' | 'update_secret' | 'update_both' = isChangeIntent
        ? wantsSecretOnly
          ? 'update_secret'
          : wantsKeyOnly
          ? 'update_key'
          : 'update_both'
        : 'add';

      pendingSecretBuffer[mode] = {
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
        passphrase: creds.passphrase,
      };

      const realDb = getDb('real');
      const exchangePool = realDb.accounts.filter((a) => a.exchange === ex);

      if (action === 'add') {
        if (!creds.accountLabel) {
          db.pending = {
            kind: 'api_key_flow',
            apiFlow: {
              action: 'add',
              step: 'need_account_name',
              exchange: ex,
            },
          };
          saveDbImmediate(mode);
          const existingHint =
            exchangePool.length > 0
              ? `\nMaujooda ${ex.toUpperCase()} accounts: ${exchangePool.map((a) => `"${a.label}"`).join(', ')} (naya naam dein ta ke purana account mix na ho).`
              : '';
          return respond(
            `🔑 ${ex.toUpperCase()} ki API Key & Secret save karne ke liye pehle batayein:\n` +
              `1) Account ka naam kya rakhna hai? (e.g. "${ex.toUpperCase()} Main")\n` +
              (creds.apiKey && creds.apiSecret
                ? `API Key (${maskApiKey(creds.apiKey)}) & Secret (••••) temporarily masked hain.`
                : `2) Sath mein API Key aur API Secret bhi likh dein (chat mein dots •••• mein show hogi).`) +
              existingHint
          );
        }

        const dup = exchangePool.find(
          (a) => a.label.toLowerCase() === creds.accountLabel!.toLowerCase()
        );
        if (dup) {
          db.pending = {
            kind: 'api_key_flow',
            apiFlow: {
              action: 'update_both',
              step: creds.apiKey && creds.apiSecret ? 'confirm' : 'need_credentials',
              exchange: ex,
              targetAccountId: dup.id,
              accountLabel: dup.label,
              maskedKeyPreview: creds.apiKey ? maskApiKey(creds.apiKey) : undefined,
              hasNewKey: Boolean(creds.apiKey),
              hasNewSecret: Boolean(creds.apiSecret),
            },
          };
          saveDbImmediate(mode);
          if (creds.apiKey && creds.apiSecret) {
            return respond(
              `⚠️ "${dup.label}" [${ex.toUpperCase()}] account pehle se maujood hai. Kya main is account ki API Key (${maskApiKey(creds.apiKey)}) aur Secret (••••) update kar doon? Confirm: "yes" ya "no".`
            );
          }
          return respond(
            `"${dup.label}" [${ex.toUpperCase()}] ke liye nayi API Key aur Secret likhein (dots •••• mein save hogi).`
          );
        }

        if (creds.apiKey && creds.apiSecret && (ex !== 'okx' || creds.passphrase)) {
          db.pending = {
            kind: 'api_key_flow',
            apiFlow: {
              action: 'add',
              step: 'confirm',
              exchange: ex,
              accountLabel: creds.accountLabel,
              maskedKeyPreview: maskApiKey(creds.apiKey),
              hasNewKey: true,
              hasNewSecret: true,
              hasNewPassphrase: Boolean(creds.passphrase),
            },
          };
          saveDbImmediate(mode);
          return respond(
            `🔐 Confirmation Required [${ex.toUpperCase()} · Account: "${creds.accountLabel}"]:\n` +
              `• API Key: ${maskApiKey(creds.apiKey)}\n` +
              `• API Secret: ••••••••••••\n` +
              `Confirm karein save karne ke liye: "yes" ya "no"?`
          );
        }

        db.pending = {
          kind: 'api_key_flow',
          apiFlow: {
            action: 'add',
            step: 'need_credentials',
            exchange: ex,
            accountLabel: creds.accountLabel,
          },
        };
        saveDbImmediate(mode);
        return respond(
          `Account "${creds.accountLabel}" [${ex.toUpperCase()}] ke liye API Key aur Secret likhein:\n` +
            `Example: "api key: YOUR_KEY, secret: YOUR_SECRET"${ex === 'okx' ? ', passphrase: YOUR_PASS' : ''}\n` +
            `(Chat mein dots •••• mein show hoga).`
        );
      }

      // Change / update existing account key or secret
      if (exchangePool.length === 0) {
        db.pending = {
          kind: 'api_key_flow',
          apiFlow: {
            action: 'add',
            step: 'need_account_name',
            exchange: ex,
          },
        };
        saveDbImmediate(mode);
        return respond(
          `${ex.toUpperCase()} ka abhi koi Real account maujood nahi hai. Naya account banane ke liye Account Name (aur API Key + Secret) likhein.`
        );
      }

      const matched = matchRealAccounts(ex, trimmed);
      if (matched.length > 1 || (exchangePool.length > 1 && matched.length === exchangePool.length && !creds.accountLabel)) {
        db.pending = {
          kind: 'api_key_flow',
          apiFlow: {
            action,
            step: 'need_account_name',
            exchange: ex,
          },
        };
        saveDbImmediate(mode);
        return respond(
          `🔐 Aapke paas ${ex.toUpperCase()} ke multiple accounts hain (${exchangePool.map((a) => `"${a.label}" [${a.apiKeyMask}]`).join(', ')}).\n` +
            `Ta ke kisi doosre account ki credentials mix ya kharab na hon, pehle exact Account Name likhein (aur sath nayi ${
              action === 'update_secret' ? 'Secret' : action === 'update_key' ? 'API Key' : 'API Key & Secret'
            } de sakte hain).`
        );
      }

      const targetAcc = matched[0];
      const needKey = (action === 'update_key' || action === 'update_both') && !creds.apiKey;
      const needSec = (action === 'update_secret' || action === 'update_both') && !creds.apiSecret;

      if (!needKey && !needSec) {
        db.pending = {
          kind: 'api_key_flow',
          apiFlow: {
            action,
            step: 'confirm',
            exchange: ex,
            targetAccountId: targetAcc.id,
            accountLabel: targetAcc.label,
            maskedKeyPreview: creds.apiKey ? maskApiKey(creds.apiKey) : undefined,
            hasNewKey: Boolean(creds.apiKey),
            hasNewSecret: Boolean(creds.apiSecret),
          },
        };
        saveDbImmediate(mode);
        return respond(
          `🔐 Confirmation Required [${ex.toUpperCase()} · Account: "${targetAcc.label}"]:\n` +
            (creds.apiKey ? `• New API Key: ${maskApiKey(creds.apiKey)}\n` : '') +
            (creds.apiSecret ? `• New API Secret: ••••••••••••\n` : '') +
            `Sirf "${targetAcc.label}" update hoga; baaki accounts untouched rahenge. Confirm: "yes" ya "no"?`
        );
      }

      db.pending = {
        kind: 'api_key_flow',
        apiFlow: {
          action,
          step: 'need_credentials',
          exchange: ex,
          targetAccountId: targetAcc.id,
          accountLabel: targetAcc.label,
        },
      };
      saveDbImmediate(mode);
      return respond(
        `Account "${targetAcc.label}" [${ex.toUpperCase()} · Current Key: ${targetAcc.apiKeyMask}] select hua.\n` +
          `Meherbani karke nayi ${
            action === 'update_secret'
              ? 'API Secret (e.g. secret: YOUR_SECRET)'
              : action === 'update_key'
              ? 'API Key (e.g. api key: YOUR_KEY)'
              : 'API Key aur Secret'
          } likhein (chat mein dots •••• mein show hogi).`
      );
    }

    // 3. Specific order queries: status, update now, device off count, target change, cancel
    const ordMatch = t.match(/(?:order\s*(?:no\.?|number|num|#)?|cancel\s*order)\s*#?(\d+)/);
    if (ordMatch) {
      const orderId = Number(ordMatch[1]);
      const ord = db.orders.find((o) => o.id === orderId);
      if (!ord) return respond(`${mode.toUpperCase()} backend mein Order #${orderId} nahi mila.`);

      if (/cancel|band|hata|khatam/.test(t)) {
        if (ord.state !== 'WAITING' && ord.state !== 'HOLDING') {
          return respond(`Order #${ord.id} pehle se ${ord.state} hai.`);
        }
        db.pending = { kind: 'cancel', orderId: ord.id, held: ord.state === 'HOLDING' };
        return respond(
          `[${mode.toUpperCase()}] Order #${ord.id} ${ord.symbol} (${ord.state}, ${ord.perUsdt} USDT, ${ord.accountLabel}) cancel karun? "yes" likhein ya "no".`
        );
      }

      if (/device|laptop|pc|off|on|kitni\s*bar/.test(t)) {
        return respond(buildDeviceReport(mode, ord));
      }

      if (/update|check|now|complete|hit|kaha\s*tk|poncha/.test(t)) {
        const acc = resolveAccount(mode, ord.accountId, ord.exchange);
        const r = await reconcileOrderNow(ord, acc, db.settings.timeframe);
        saveDbImmediate(mode);
        return respond(
          `🔄 Order #${ord.id} (${ord.symbol} · ${ord.mode.toUpperCase()} · ${ord.accountLabel}):\nStatus: ${r.statusLabel}\n${r.summary}`
        );
      }

      const pctM = t.match(/(\d+(?:\.\d+)?)\s*%/);
      if (pctM && /profit|target|set|change|update/.test(t)) {
        const newPct = Number(pctM[1]);
        if (newPct <= 0) return respond('Target % 0 se zyada hona chahiye.');
        if (ord.state !== 'WAITING' && ord.state !== 'HOLDING') {
          return respond(`Order #${ord.id} close ho chuka hai, target change nahi ho sakta.`);
        }
        ord.targetPct = newPct;
        if (ord.buyPrice) ord.targetPrice = ord.buyPrice * (1 + newPct / 100);
        if (ord.mode === 'real' && ord.state === 'HOLDING' && ord.targetPrice) {
          const acc = resolveAccount(mode, ord.accountId, ord.exchange);
          await cancelRealSellOrder(ord, acc);
          ord.exchangeSellOrderId = await placeRealLimitSell(ord, acc);
        }
        addOrderNote(ord, `Target changed to ${newPct}% via chat`);
        saveDbImmediate(mode);
        return respond(
          `Ok sir ✅ [${mode.toUpperCase()}] Order #${ord.id} ${ord.symbol} ka profit target ab ${newPct}% hai.`
        );
      }

      return respond(
        `Order #${ord.id} ${ord.symbol} [${ord.exchange.toUpperCase()} · ${ord.accountLabel} · ${ord.apiKeyMask} · ${ord.mode.toUpperCase()}]\n` +
          `• State: ${ord.state} | Device: ${ord.deviceStatus} (PC off ${ord.offCountDuringOrder}×)\n` +
          `• Invest: ${ord.perUsdt} USDT | Buy: ${ord.buyPrice ?? '—'} | Target: ${ord.targetPct}% (${ord.targetPrice ? ord.targetPrice.toPrecision(6) : '—'}) | Now: ${ord.nowPrice ?? '—'}\n` +
          `• Last check: ${ord.lastCheckSummary}`
      );
    }

    // 4. Today's orders & issues query
    if (/(ajj|aaj|today'?s?).*(order|issue|masla|problem|error|report)|order.*(issue|masla|problem)/.test(t)) {
      return respond(buildTodayDiagnostics(mode));
    }

    // 5. Network error / disconnection history query
    if (
      /(network|internet|disconnect|disconnection|connection|wifi).*(error|issue|kab|kb|solve|hua|aya|status)?|koi network/.test(
        t
      )
    ) {
      return respond(buildNetworkReport(mode));
    }

    // 6. Device / Laptop / PC Off-On timing query
    if (
      /(device|laptop|pc).*(off|on|kb|kab|last|ajj|aaj|kitni)|last time.*off|kb off|kab off|kb on|kab on/.test(
        t
      )
    ) {
      return respond(buildDeviceReport(mode));
    }

    // 7. Multi-exchange / API key / All memory query (read-only)
    if (
      /(all memory|memory|kon\s*si\s*exchange|kis\s*exchange|kitne\s*order|accounts?|kitni\s*api\s*key)/.test(t) &&
      !/invest|\busdt\b/.test(t)
    ) {
      return respond(buildAllMemoryReport(mode));
    }

    // 8. Pending trade parameter flows (entry / limit price / profit %)
    const p = parseTradeParams(t);
    if (pend && pend.kind === 'entry' && (p.isMarket || p.isLimit || p.limit)) {
      const entry = p.limit || p.isLimit ? 'limit' : 'market';
      if (p.profit) pend.targetPct = p.profit;
      if (entry === 'limit' && !p.limit) {
        pend.kind = 'price';
        pend.entry = 'limit';
        saveDbImmediate(mode);
        return respond('Limit: kis price par buy karun?');
      }
      if (!pend.targetPct) {
        pend.kind = 'profit';
        pend.entry = entry;
        pend.limitPrice = p.limit || 0;
        saveDbImmediate(mode);
        return respond('Kitne % profit par sell karun? (jaise 2%)');
      }
      const ord = await createOrderFromParams({
        mode,
        symbol: pend.symbol!,
        accountId: pend.accountId,
        perUsdt: pend.perUsdt || db.settings.defaultPerUsdt,
        targetPct: pend.targetPct,
        stopPct: pend.stopPct || 0,
        entry,
        limitPrice: p.limit || 0,
        total: pend.trades || 1,
      });
      db.pending = null;
      return respond(
        `Ok sir ✅ [${mode.toUpperCase()}] Order #${ord.id} lag gaya: ${ord.symbol} on ${ord.accountLabel}, ${ord.perUsdt} USDT, target ${ord.targetPct}%`
      );
    }

    if (pend && pend.kind === 'price' && /\d/.test(t)) {
      const lim = Number(t.match(/\d+(?:\.\d+)?/)?.[0] || 0);
      if (!pend.targetPct) {
        pend.kind = 'profit';
        pend.limitPrice = lim;
        saveDbImmediate(mode);
        return respond('Kitne % profit par sell karun?');
      }
      const ord = await createOrderFromParams({
        mode,
        symbol: pend.symbol!,
        accountId: pend.accountId,
        perUsdt: pend.perUsdt || db.settings.defaultPerUsdt,
        targetPct: pend.targetPct,
        stopPct: pend.stopPct || 0,
        entry: 'limit',
        limitPrice: lim,
        total: pend.trades || 1,
      });
      db.pending = null;
      return respond(
        `Ok sir ✅ [${mode.toUpperCase()}] Limit Order #${ord.id}: ${ord.symbol} @ ${lim}, ${ord.perUsdt} USDT, target ${ord.targetPct}%`
      );
    }

    if (pend && pend.kind === 'profit' && /\d/.test(t)) {
      const pct = Number(t.match(/\d+(?:\.\d+)?/)?.[0] || db.settings.defaultProfitPct);
      const ord = await createOrderFromParams({
        mode,
        symbol: pend.symbol!,
        accountId: pend.accountId,
        perUsdt: pend.perUsdt || db.settings.defaultPerUsdt,
        targetPct: pct,
        stopPct: pend.stopPct || 0,
        entry: pend.entry || 'market',
        limitPrice: pend.limitPrice || 0,
        total: pend.trades || 1,
      });
      db.pending = null;
      return respond(
        `Ok sir ✅ [${mode.toUpperCase()}] Order #${ord.id}: ${ord.symbol} on ${ord.accountLabel}, ${ord.perUsdt} USDT, target ${pct}%`
      );
    }

    // 9. Chart request (English + Roman Urdu)
    if (/chart|graph/.test(t)) {
      const coin = findCoinInText(t);
      if (!coin) return respond('Which coin chart should I open? Example: "Open BTC chart" or "BTCUSDT chart kholo"');
      chartSym = coin;
      openChartNow = true;
      return respond(`📈 ${coin} ka chart upar load ho gaya hai (${coin.replace('/', '')} chart opened).`);
    }

    // 10A. Profit-Target Coin Advisor & Order Input Calculator
    // Handles both Roman Urdu & English: "Which coin and how much USDT should I invest for 1 USDT profit?"
    const wordNumMap: Record<string, number> = {
      one: 1,
      aik: 1,
      ek: 1,
      two: 2,
      do: 2,
      three: 3,
      teen: 3,
      five: 5,
      paanch: 5,
      ten: 10,
      das: 10,
      twenty: 20,
      bees: 20,
      fifty: 50,
      hundred: 100,
    };
    const parseTokenNumber = (tok?: string): number | null => {
      if (!tok) return null;
      const lower = tok.toLowerCase();
      if (wordNumMap[lower] !== undefined) return wordNumMap[lower];
      const num = Number(lower);
      return Number.isFinite(num) && num > 0 ? num : null;
    };

    const targetUsdtProfitMatch =
      t.match(/(\d+(?:\.\d+)?|one|aik|ek|two|three|five|ten)\s*(?:usdt|\$)\s*(?:ka\s*)?profit/) ||
      t.match(/profit\s*(?:of|=|:)?\s*(\d+(?:\.\d+)?|one|aik|ek|two|three|five|ten)\s*(?:usdt|\$)/) ||
      t.match(/(?:mujy|mujhe|mjhe|make|earn|get)\s*(\d+(?:\.\d+)?|one|aik|ek|two|three|five|ten)\s*(?:usdt|\$)\s*(?:ban|mile|ho|chahiye|chayee|profit)?/);

    const asksWhichCoinInvest =
      /(kis\s*coin|konsa\s*coin|kon\s*sa\s*coin|which\s*coin|what\s*coin|best\s*coin|coin\s*buying\s*condition|coin\s*acha|buying\s*condition|good\s*to\s*buy)/.test(t) &&
      /(invest|lagao|lagaon|profit|usdt|input|likho|buy)/.test(t);
    const asksOrderInput =
      /(order\s*ma\s*ki[ay]\s*input|input\s*likho|what\s*inputs?|order\s*form)/.test(t);
    const asksMultiInvestCompare =
      /(5\s*ya\s*10|10\s*ya\s*20|20\s*ya\s*100|kitne\s*usdt\s*lagao|kine\s*usdt\s*lagao|how\s*much\s*usdt\s*should\s*i\s*invest)/.test(t);

    if (targetUsdtProfitMatch || asksWhichCoinInvest || asksOrderInput || asksMultiInvestCompare) {
      const exHint = findExchangeInText(t) || 'binance';
      const requestedProfitUsdt =
        parseTokenNumber(targetUsdtProfitMatch?.[1]) ?? 1;
      const explicitCoin = findCoinInText(t);

      // Step 1: Live market + strategy scan FIRST so bot checks real buying conditions & coin quality
      const [{ rows: scanRows, strategyRows }, { rows: otherRows }] = await Promise.all([
        scanMarketsDetailed(exHint, 35),
        generateLocalOtherStrategies(exHint, 35),
      ]);

      interface CoinCandidate {
        symbol: string;
        price: number;
        volUsdt: number;
        chgPct: number;
        rsi15m: number | null;
        rsi1h: number | null;
        trend: string;
        strategy: string;
        timeframe: string;
        signal: string;
        suggestedTargetPct: number;
        suggestedStopPct: number;
        qualityStatus: 'BUY_READY' | 'WATCH_DIP' | 'AVOID';
        conditionReason: string;
        score: number;
      }

      const otherBySymbol = new Map(otherRows.map((r) => [r.symbol, r]));
      const htmlBuysBySymbol = new Map<string, typeof strategyRows[0]>();
      for (const s of strategyRows) {
        if (s.trig === 'BUY' && !htmlBuysBySymbol.has(s.symbol)) {
          htmlBuysBySymbol.set(s.symbol, s);
        }
      }

      const STABLE_OR_PEGGED =
        /^(USDC|FDUSD|TUSD|USDP|BUSD|DAI|USDE|USD1|USDD|USDG|USDS|U|EUR|EURI|BFUSD|RWUSD|RLUSD|PYUSD|XUSD|AEUR|PAXG)\/USDT$/i;

      const candidates: CoinCandidate[] = scanRows
        .filter((r) => r.price > 0 && !STABLE_OR_PEGGED.test(r.symbol))
        .map((r) => {
          const other = otherBySymbol.get(r.symbol);
          const htmlBuy = htmlBuysBySymbol.get(r.symbol);
          const refRsi = other?.rsi ?? r.rsi1h ?? r.rsi15m;
          const sig = htmlBuy ? 'BUY' : other?.signal || r.signal;
          const strat = htmlBuy ? htmlBuy.strat : other?.strategy || r.strategy;
          const tf = htmlBuy ? htmlBuy.tf : other?.timeframe || '15m';
          const tp = other?.suggestedTargetPct ?? (tf === '5m' ? 1.2 : tf === '15m' ? 1.8 : 2.5);
          const sl = other?.suggestedStopPct ?? 1.5;

          const isOverbought =
            (refRsi !== null && refRsi >= 65) ||
            (r.rsi15m !== null && r.rsi15m >= 65) ||
            (r.rsi1h !== null && r.rsi1h >= 65);
          const isSell = sig === 'SELL';
          const isBuySig = sig === 'BUY NOW' || sig === 'BUY';
          const isHealthyRsi = refRsi !== null && refRsi <= 55;
          const isOversold = refRsi !== null && refRsi <= 38;

          let qualityStatus: CoinCandidate['qualityStatus'] = 'WATCH_DIP';
          let conditionReason = '';
          let score = 0;

          if (isSell || isOverbought) {
            qualityStatus = 'AVOID';
            conditionReason = isOverbought
              ? `Overbought (RSI ${refRsi?.toFixed(1)}) — abhi buy risk high`
              : `SELL signal active — buy condition nahi hai`;
            score = -100;
          } else if (isBuySig && isHealthyRsi) {
            qualityStatus = 'BUY_READY';
            conditionReason = isOversold
              ? `Strong Buy Zone (RSI ${refRsi?.toFixed(1)} oversold + ${r.trend})`
              : `Active BUY Setup (${strat}, RSI ${refRsi?.toFixed(1)}, ${r.trend})`;
            score = 100 + (55 - (refRsi ?? 45)) + (r.trend === 'Uptrend' ? 15 : 5);
          } else if (isOversold && r.trend !== 'Downtrend') {
            qualityStatus = 'BUY_READY';
            conditionReason = `Good Dip Buy Zone (RSI ${refRsi?.toFixed(1)}, ${r.trend})`;
            score = 80 + (45 - (refRsi ?? 35));
          } else {
            qualityStatus = 'WATCH_DIP';
            conditionReason = `Watch / Limit Dip (RSI ${refRsi?.toFixed(1) ?? '—'}, ${r.trend})`;
            score = 30 + (refRsi !== null ? Math.max(0, 55 - refRsi) * 0.5 : 0);
          }

          // Liquidity quality bonus for top-volume coins
          if (r.volUsdt >= 50_000_000) score += 12;
          else if (r.volUsdt >= 10_000_000) score += 6;

          return {
            symbol: r.symbol,
            price: r.price,
            volUsdt: r.volUsdt,
            chgPct: r.chgPct,
            rsi15m: r.rsi15m,
            rsi1h: r.rsi1h,
            trend: r.trend,
            strategy: strat,
            timeframe: tf,
            signal: sig,
            suggestedTargetPct: tp,
            suggestedStopPct: sl,
            qualityStatus,
            conditionReason,
            score,
          };
        })
        .sort((a, b) => b.score - a.score);

      const buyReadyCoins = candidates.filter((c) => c.qualityStatus === 'BUY_READY');
      const watchCoins = candidates.filter((c) => c.qualityStatus === 'WATCH_DIP');
      const avoidCoins = candidates.filter((c) => c.qualityStatus === 'AVOID');
      const topPicks = (buyReadyCoins.length > 0 ? buyReadyCoins : watchCoins).slice(0, 4);

      if (topPicks.length === 0) {
        return respond(
          `${exHint.toUpperCase()} par abhi koi coin achi buying condition mein nahi mila (zyada tar coins Overbought ya Downtrend mein hain). Market thora cool hone dein phir scan karein.`
        );
      }

      const best = explicitCoin
        ? candidates.find((c) => c.symbol === explicitCoin) || topPicks[0]
        : topPicks[0];
      chartSym = best.symbol;

      // Step 2: Calculate Investment Tiers (5 / 10 / 20 / 50 / 100 USDT) with ~0.2% round-trip fee
      const feePct = 0.2;
      const calcTierLine = (invest: number) => {
        const reqPct = (requestedProfitUsdt / invest) * 100 + feePct;
        const netAt1 = invest * 0.01 - invest * (feePct / 100);
        const netAt5 = invest * 0.05 - invest * (feePct / 100);
        const realistic =
          reqPct <= 2.5
            ? '✅ Fast & Safe (Scalp/Intraday)'
            : reqPct <= 6
            ? '👍 Moderate (1h/4h Swing)'
            : '⚠️ High % Target (Slow/Risky)';
        return `• ${invest} USDT invest -> ${requestedProfitUsdt} USDT net profit ke liye +${reqPct.toFixed(2)}% chahiye (${realistic}) | @1%: +${netAt1.toFixed(2)} USDT, @5%: +${netAt5.toFixed(2)} USDT`;
      };

      // Pick the most realistic investment & target % aligned with user's profit goal + best coin's timeframe
      const userGivenInvest = p.per && p.per >= 5 ? p.per : null;
      const idealInvest =
        userGivenInvest ??
        (requestedProfitUsdt <= 1 ? 50 : Math.min(500, Math.max(20, Math.ceil((requestedProfitUsdt * 100) / Math.max(1.2, best.suggestedTargetPct) / 10) * 10)));
      const exactTargetPct = Number(((requestedProfitUsdt / idealInvest) * 100 + feePct).toFixed(2));
      const suggestedEntryType = best.qualityStatus === 'BUY_READY' ? 'Market' : 'Limit';
      const suggestedLimitPx = Number((best.price * 0.992).toPrecision(6));
      const recommendedTf =
        exactTargetPct <= 1.6 ? '15m' : exactTargetPct <= 3.5 ? '1h' : '4h';

      const coinListLines = topPicks
        .map(
          (c, i) =>
            `${i + 1}. ${c.symbol} · Price: ${c.price.toPrecision(6)} · [${c.signal}] · ${c.strategy} (TF ${c.timeframe}) · RSI(15m ${c.rsi15m ?? '—'} / 1h ${c.rsi1h ?? '—'}) · ${c.conditionReason}`
        )
        .join('\n');

      const avoidNote =
        avoidCoins.length > 0
          ? `\n⛔ Avoid Abhi (Buy condition nahi): ${avoidCoins
              .slice(0, 3)
              .map((a) => `${a.symbol} (RSI ${a.rsi1h ?? a.rsi15m ?? '—'})`)
              .join(', ')}`
          : '';

      const explicitCheckNote =
        explicitCoin && candidates.find((c) => c.symbol === explicitCoin)?.qualityStatus === 'AVOID'
          ? `\n⚠️ Note: Aapne ${explicitCoin} poocha, lekin is waqt wo ${candidates.find((c) => c.symbol === explicitCoin)!.conditionReason} mein hai — isliye upar #1 safe coin recommend kiya hai.`
          : '';

      return respond(
        `🎯 ${requestedProfitUsdt} USDT Profit Plan — Live Coin Check & Order Inputs (${exHint.toUpperCase()} · ${mode.toUpperCase()}):\n\n` +
          `1) Pehle Live Buy Condition Check (${buyReadyCoins.length > 0 ? 'Achi Buying Condition Wale Coins' : 'Abhi Strict BUY Kam Hain — Watch/Limit Dip Coins'}):\n` +
          `${coinListLines}${avoidNote}${explicitCheckNote}\n\n` +
          `2) Kitne USDT Invest Par ${requestedProfitUsdt} USDT Profit Banega (incl. ~0.2% spot fee):\n` +
          `${[10, 20, 50, 100].map(calcTierLine).join('\n')}\n` +
          `• Note: 5 USDT par +1% = +0.04 USDT, +5% = +0.24 USDT (${requestedProfitUsdt} USDT profit ke liye +${((requestedProfitUsdt / 5) * 100 + feePct).toFixed(1)}% chahiye jo risky hai).\n\n` +
          `3) New Order Form mein yeh exact inputs likhein (Best Pick: ${best.symbol}):\n` +
          `• Coin / Symbol: ${best.symbol}\n` +
          `• Exchange: ${exHint.toUpperCase()}\n` +
          `• Entry Type: ${suggestedEntryType}${suggestedEntryType === 'Limit' ? ` (Limit Price: ${suggestedLimitPx})` : ' (Buy Now)'}\n` +
          `• Timeframe: ${recommendedTf}\n` +
          `• Per Order (USDT): ${idealInvest}\n` +
          `• Max Budget (USDT): ${idealInvest} (ya ${idealInvest * 2} agar 2 orders chahiye)\n` +
          `• Profit Target (%): ${exactTargetPct}\n` +
          `• Stop Loss (%): ${best.suggestedStopPct}\n` +
          `• Expected Net Profit: ~+${requestedProfitUsdt.toFixed(2)} USDT\n\n` +
          `Direct bot se order lagane ke liye likhein: "${best.symbol.replace('/USDT', '')} invest ${idealInvest} USDT ${suggestedEntryType.toLowerCase()}${suggestedEntryType === 'Limit' ? ` ${suggestedLimitPx}` : ''} profit ${exactTargetPct}%"`
      );
    }

    // 10. Profit Calculation Questions (English + Roman Urdu)
    const isCalcQuestion =
      ((/(agar|if|after|baad|bad|calculate|calculation|hisab|how\s*much)/.test(t) &&
        /(kitne|kine|kitna|how\s*much|total|honge|hoge|milega|mile|profit|usdt|get|make|have|return)/.test(t)) ||
        /(kitne|kine|kitna)\s*usdt\s*(honge|hoge|mile|banenge)/.test(t)) &&
      (p.per !== undefined || p.profit !== undefined);

    if (isCalcQuestion) {
      const exHint = findExchangeInText(t) || 'binance';
      const coin = findCoinInText(t);
      const invest = p.per || db.settings.defaultPerUsdt;
      const pct = p.profit || db.settings.defaultProfitPct;
      const grossProfit = (invest * pct) / 100;
      const grossTotal = invest + grossProfit;
      const estFee = invest * 0.002; // ~0.1% buy + 0.1% sell spot fee
      const netProfit = grossProfit - estFee;
      const netTotal = grossTotal - estFee;

      let coinBlock = '';
      if (coin) {
        const [px, k15, k1h] = await Promise.all([
          fetchTickerPrice(exHint, coin).catch(() => null),
          fetchKlines(exHint, coin, '15m', 60).catch(() => []),
          fetchKlines(exHint, coin, '1h', 60).catch(() => []),
        ]);
        if (px) {
          const qty = invest / px;
          const targetPx = px * (1 + pct / 100);
          const r15 = computeRsi(k15.map((k) => k.close));
          const r1h = computeRsi(k1h.map((k) => k.close));
          const refRsi = r1h ?? r15;
          const buyCond =
            refRsi === null
              ? 'Live RSI unavailable'
              : refRsi >= 65
              ? `⚠️ Overbought (RSI ${refRsi.toFixed(1)}) — abhi buy condition risk high`
              : refRsi <= 40
              ? `✅ Strong Buy Zone (RSI ${refRsi.toFixed(1)})`
              : `⏳ Watch/Neutral (RSI ${refRsi.toFixed(1)})`;
          chartSym = coin;
          coinBlock =
            `\n• ${coin} Live Price (${exHint.toUpperCase()}): ${px.toPrecision(6)}\n` +
            `• Coin Condition: ${buyCond}\n` +
            `• Approx Quantity: ${qty.toPrecision(5)} ${coin.replace('/USDT', '')}\n` +
            `• +${pct}% Target Sell Price: ${targetPx.toPrecision(6)}`;
        }
      }

      return respond(
        `🧮 Profit Calculation (${invest} USDT @ +${pct}%):\n` +
          `• Invest Amount: ${invest.toFixed(2)} USDT\n` +
          `• Gross Profit (+${pct}%): +${grossProfit.toFixed(3)} USDT\n` +
          `• Net Profit (~0.2% fee ke baad): ${netProfit >= 0 ? '+' : ''}${netProfit.toFixed(3)} USDT\n` +
          `• Total After Target Hit (Net): ~${netTotal.toFixed(3)} USDT` +
          coinBlock
      );
    }

    // 11. Order Guidance (Budget, Per Order USDT, Timeframe, Best Strategy Now — English + Roman Urdu)
    const isGuidanceQuestion =
      /(budget|per\s*order|kitni\s*usdt.*likho|timeframe\s*(k(ia|ya)|should)|achi\s*(si\s*)?strategy|guidance|mashwara|(suggest|recommend).*(strategy|timeframe|budget)|(best|good)\s*strategy)/.test(
        t
      );

    if (isGuidanceQuestion) {
      const exHint = findExchangeInText(t) || 'binance';
      const acc = db.accounts.find((a) => a.id === activeAccountId) || db.accounts[0];
      const bal = acc?.lastBalanceUsdt ?? 100;
      const recPer = Math.max(5, Math.min(50, Math.round(bal * 0.15)));
      const recBudget = Math.max(recPer * 2, Math.round(bal * 0.45));
      const { rows: otherRows } = await generateLocalOtherStrategies(exHint, 15);
      const topBuys = otherRows.filter((r) => r.signal === 'BUY NOW').slice(0, 3);

      const topLines =
        topBuys.length > 0
          ? topBuys
              .map(
                (r, idx) =>
                  `${idx + 1}. ${r.symbol} (${r.price.toPrecision(6)}) · ${r.strategy} · TF ${r.timeframe} · RSI ${r.rsi ?? '—'} · TP +${r.suggestedTargetPct}% / SL -${r.suggestedStopPct}%`
              )
              .join('\n')
          : otherRows
              .slice(0, 3)
              .map(
                (r, idx) =>
                  `${idx + 1}. ${r.symbol} (${r.signal}) · ${r.strategy} · TF ${r.timeframe} · RSI ${r.rsi ?? '—'}`
              )
              .join('\n');

      return respond(
        `🧭 Order Setup Guidance (${exHint.toUpperCase()} · ${mode.toUpperCase()}):\n` +
          `1. Per Order USDT & Max Budget:\n` +
          `   • Exchange minimum 5 USDT hai. Safe rule: capital ka 10%–15% Per Order rakhein aur Max Budget 2–3 orders ke barabar.\n` +
          `   • Aapke ${bal} USDT balance par suggested: Per Order = ${recPer} USDT, Max Budget = ${recBudget} USDT.\n` +
          `2. Timeframe Choice:\n` +
          `   • Fast Scalping (0.8%–1.5% TP): 5m ya 15m\n` +
          `   • Balanced Intraday (1.5%–3% TP): 15m ya 1h\n` +
          `   • Swing / Long Hold (3%–6% TP): 4h ya 1d\n` +
          `3. Abhi ke Best Live Setups:\n${topLines}\n` +
          `\nOrder lagane ke liye likhein: "SOL invest ${recPer} USDT market profit 1.5%"`
      );
    }

    // 12. Strategy-Based Coin Scans & Buy/Sell Lists (English + Roman Urdu)
    const specificHtmlStrat = detectHtmlStrategyFilter(t);
    const asksOtherStrat = /other\s*strateg/.test(t);
    const asksGeminiStrat = /gemini.*strateg|ai\s*strateg/.test(t);
    const asksScalping = /scalp(ing)?/.test(t) && !/scalp\s*1/.test(t);
    const asksBuyList =
      /\bbuy\b/.test(t) &&
      /(coin|list|bata|batao|show|scan|search|konsa|kon\s*sa|according|find|give|get|suggest|recommend|which|best|top|any)/.test(
        t
      );
    const asksSellList =
      /\bsell\b/.test(t) &&
      /(coin|list|bata|batao|show|scan|search|konsa|kon\s*sa|according|find|give|get|suggest|recommend|which|best|top|any)/.test(
        t
      );
    const asksGeneralStratScan =
      (specificHtmlStrat || asksOtherStrat || asksGeminiStrat || asksScalping || asksBuyList || asksSellList) &&
      !p.per;

    if (asksGeneralStratScan) {
      const exHint = findExchangeInText(t) || 'binance';

      if (asksGeminiStrat) {
        try {
          const { rows } = await generateGeminiStrategies(exHint, 20);
          const filtered = asksBuyList
            ? rows.filter((r) => r.signal === 'BUY NOW')
            : asksSellList
            ? rows.filter((r) => r.signal === 'SELL')
            : rows;
          if (!filtered.length) return respond(`Gemini Strategies mein abhi matching coin nahi mila.`);
          return respond(
            `✨ Gemini AI Strategy Coins (${exHint.toUpperCase()} · ${filtered.length} found):\n` +
              filtered
                .slice(0, 10)
                .map(
                  (r, i) =>
                    `${i + 1}. ${r.symbol} · ${r.price.toPrecision(6)} · [${r.signal}] · ${r.strategy} · TF ${r.timeframe} · RSI ${r.rsi ?? '—'} · TP +${r.suggestedTargetPct}%`
                )
                .join('\n')
          );
        } catch {
          // fall through smoothly to local Other Strategies engine if GEMINI_API_KEY not set
        }
      }

      if (asksOtherStrat || asksScalping) {
        const { rows } = await generateLocalOtherStrategies(exHint, 20);
        let filtered = rows;
        if (asksScalping) {
          filtered = rows.filter(
            (r) =>
              (r.timeframe === '5m' || r.timeframe === '15m' || r.timeframe === '30m') &&
              (r.signal === 'BUY NOW' || r.signal === 'WATCH')
          );
          if (!filtered.length) filtered = rows.filter((r) => r.signal === 'BUY NOW');
        } else if (asksBuyList) {
          filtered = rows.filter((r) => r.signal === 'BUY NOW');
        } else if (asksSellList) {
          filtered = rows.filter((r) => r.signal === 'SELL');
        }

        if (!filtered.length) {
          return respond(
            `Other Strategies (${exHint.toUpperCase()}) mein abhi koi ${
              asksSellList ? 'SELL' : 'BUY NOW'
            } coin nahi mila. Top WATCH coins:\n` +
              rows
                .slice(0, 5)
                .map(
                  (r, i) =>
                    `${i + 1}. ${r.symbol} · ${r.price.toPrecision(6)} · [${r.signal}] · ${r.strategy} · TF ${r.timeframe} · RSI ${r.rsi ?? '—'}`
                )
                .join('\n')
          );
        }

        return respond(
          `📊 ${asksScalping ? 'Scalping Coins' : 'Other Strategies'} (${exHint.toUpperCase()} · ${filtered.length} coins):\n` +
            filtered
              .slice(0, 10)
              .map(
                (r, i) =>
                  `${i + 1}. ${r.symbol} · ${r.price.toPrecision(6)} · [${r.signal}] · ${r.strategy} · TF ${r.timeframe} · RSI ${r.rsi ?? '—'} · TP +${r.suggestedTargetPct}% / SL -${r.suggestedStopPct}%`
              )
              .join('\n') +
            `\n\nOrder lagane ke liye likhein: "COIN invest 10 USDT market profit 1.5%"`
        );
      }

      if (specificHtmlStrat) {
        const { strategyRows } = await scanMarketsDetailed(exHint, 20);
        let matches = strategyRows.filter((r) => r.strat === specificHtmlStrat);
        if (asksBuyList) matches = matches.filter((r) => r.trig === 'BUY');
        else if (asksSellList) matches = matches.filter((r) => r.trig === 'SELL');

        if (!matches.length) {
          return respond(
            `${specificHtmlStrat} (${exHint.toUpperCase()}) par abhi top 20 coins mein koi direct ${
              asksBuyList ? 'BUY' : asksSellList ? 'SELL' : ''
            } setup match nahi hua.`
          );
        }
        return respond(
          `🎯 ${specificHtmlStrat} Results (${exHint.toUpperCase()} · ${matches.length} found):\n` +
            matches
              .slice(0, 10)
              .map(
                (m, i) =>
                  `${i + 1}. ${m.symbol} · ${m.price.toPrecision(6)} · [${m.trig}] · TF ${m.tf} · RSI ${m.rv ?? '—'} · ${m.stage}`
              )
              .join('\n')
        );
      }

      // All Buy / Sell coins combined across My Strategies + Other Strategies
      const [{ strategyRows }, { rows: otherRows }] = await Promise.all([
        scanMarketsDetailed(exHint, 20),
        generateLocalOtherStrategies(exHint, 20),
      ]);

      const targetTag = asksSellList ? 'SELL' : 'BUY';
      const htmlMatched = strategyRows
        .filter((s) => s.trig === targetTag)
        .map((s) => ({
          symbol: s.symbol,
          price: s.price,
          strategy: s.strat,
          tf: s.tf,
          rsi: s.rv,
          signal: s.trig,
          extra: s.stage,
        }));
      const otherMatched = otherRows
        .filter((r) => (targetTag === 'SELL' ? r.signal === 'SELL' : r.signal === 'BUY NOW'))
        .map((r) => ({
          symbol: r.symbol,
          price: r.price,
          strategy: `${r.strategy} (Other)`,
          tf: r.timeframe,
          rsi: r.rsi,
          signal: r.signal,
          extra: `TP +${r.suggestedTargetPct}%`,
        }));

      const combined = [...otherMatched, ...htmlMatched];
      if (!combined.length) {
        return respond(
          `Top 20 coins (${exHint.toUpperCase()}) scan kiye, abhi koi strict ${targetTag} signal active nahi hai. Top WATCH setups:\n` +
            otherRows
              .slice(0, 5)
              .map(
                (r, i) =>
                  `${i + 1}. ${r.symbol} · ${r.price.toPrecision(6)} · [${r.signal}] · ${r.strategy} · TF ${r.timeframe} · RSI ${r.rsi ?? '—'}`
              )
              .join('\n')
        );
      }

      return respond(
        `🔍 All ${targetTag} Coins Scan (${exHint.toUpperCase()} · ${combined.length} found):\n` +
          combined
            .slice(0, 12)
            .map(
              (c, i) =>
                `${i + 1}. ${c.symbol} · ${c.price.toPrecision(6)} · [${c.signal}] · ${c.strategy} · TF ${c.tf} · RSI ${c.rsi ?? '—'} · ${c.extra}`
            )
            .join('\n')
      );
    }

    // 13. Buy Zone request
    if (/zone/.test(t)) {
      const coin = findCoinInText(t);
      if (coin) {
        const exHint = findExchangeInText(t) || 'binance';
        const klines = await fetchKlines(exHint, coin, db.settings.timeframe, 100);
        const closes = klines.map((k) => k.close);
        const px = closes.at(-1) || 0;
        const r = computeRsi(closes) ?? 50;
        const sup = Math.min(...klines.slice(-50).map((k) => k.low));
        const inZone = r < 35 || (r < 60 && px <= sup * 1.01);
        chartSym = coin;
        return respond(
          `${coin} (${db.settings.timeframe} · ${exHint.toUpperCase()}): Price ${px.toPrecision(6)}, RSI ${r.toFixed(1)}, 50-candle Support ${sup.toPrecision(6)}.\n` +
            (r >= 65
              ? '⚠️ Overbought zone (Buy zone nahi hai).'
              : inZone
              ? '✅ Abhi buy zone mein hai.'
              : '⏳ Abhi buy zone mein nahi hai.')
        );
      }
    }

    // 14. Coin Info / Multi-TF RSI / Strategy Lookup Question (English + Roman Urdu)
    const queryCoin = findCoinInText(t);
    const hasTradeOrderAction =
      /\b(invest|buy|trade|order|laga|lagao|place|execute)\b/.test(t) &&
      !/(\bkia\b|\bkya\b|\bbatao\b|\bbata\b|\bcheck\b|\brsi\b|\bprice\b|\bstrateg|\bwhat\b|\bwhich\b|\bhow\b|\btell\b|\bshould\b|\bgood\b|\bsignal\b|\bstatus\b|\binfo\b|\?)/.test(
        t
      );

    if (queryCoin && !hasTradeOrderAction && !p.isMarket && !p.isLimit && !p.per) {
      const exHint = findExchangeInText(t) || 'binance';
      const [px, k15, k1h, k4h, k1d] = await Promise.all([
        fetchTickerPrice(exHint, queryCoin),
        fetchKlines(exHint, queryCoin, '15m', 60),
        fetchKlines(exHint, queryCoin, '1h', 60),
        fetchKlines(exHint, queryCoin, '4h', 60),
        fetchKlines(exHint, queryCoin, '1d', 60),
      ]);
      const r15 = computeRsi(k15.map((k) => k.close));
      const r1h = computeRsi(k1h.map((k) => k.close));
      const r4h = computeRsi(k4h.map((k) => k.close));
      const r1d = computeRsi(k1d.map((k) => k.close));
      chartSym = queryCoin;
      return respond(
        `📈 ${queryCoin} (${exHint.toUpperCase()}) Live Table Stats:\n` +
          `• Current Price: ${px.toPrecision(6)}\n` +
          `• RSI: 15m=${r15 ? r15.toFixed(1) : '—'} | 1h=${r1h ? r1h.toFixed(1) : '—'} | 4h=${r4h ? r4h.toFixed(1) : '—'} | 1d=${r1d ? r1d.toFixed(1) : '—'}\n` +
          `• Summary: ${
            r15 !== null && r15 <= 35
              ? '15m Oversold (Scalp Buy zone)'
              : r15 !== null && r15 >= 65
              ? '15m Overbought (Caution / Profit book)'
              : 'Neutral / Watch range'
          }`
      );
    }

    // 15. General Market Scan (no specific coin)
    if (/scan|rsi/.test(t) && !p.per && !queryCoin) {
      const exHint = findExchangeInText(t) || 'binance';
      const topN = Math.min(p.n || 15, 30);
      const rows = await scanTopMarkets(exHint, topN);
      const filtered =
        p.rsi !== undefined ? rows.filter((r) => r.rsi15m !== null && r.rsi15m <= p.rsi!) : rows.slice(0, 8);
      if (filtered.length === 0) {
        return respond(`Top ${topN} coins scan kiye, RSI ≤ ${p.rsi} wala koi coin nahi mila.`);
      }
      return respond(
        `📊 Market Scan (${exHint.toUpperCase()} · ${filtered.length} shown):\n` +
          filtered
            .slice(0, 10)
            .map(
              (r, idx) =>
                `${idx + 1}. ${r.symbol} · ${r.price.toPrecision(6)} · 15m RSI ${r.rsi15m ?? '—'} · 1h RSI ${r.rsi1h ?? '—'} · ${r.strategy}`
            )
            .join('\n')
      );
    }

    // 16. Place order command (e.g., "SOL invest 7 USDT one trade profit 5%")
    if (queryCoin && (hasTradeOrderAction || p.isMarket || p.isLimit || p.limit || p.per)) {
      const exHint = findExchangeInText(t);
      const acc = resolveAccount(mode, activeAccountId, exHint);
      const perUsdt = p.per || db.settings.defaultPerUsdt;
      const targetPct = p.profit;

      if (p.isMarket || p.isLimit || p.limit) {
        if (!targetPct) {
          db.pending = {
            kind: 'profit',
            symbol: queryCoin,
            accountId: acc.id,
            perUsdt,
            stopPct: p.sl || 0,
            entry: p.limit || p.isLimit ? 'limit' : 'market',
            limitPrice: p.limit || 0,
            trades: p.trades || 1,
          };
          saveDbImmediate(mode);
          return respond(`[${mode.toUpperCase()}] ${queryCoin} (${acc.label}): Kitne % profit par sell karun?`);
        }
        const ord = await createOrderFromParams({
          mode,
          symbol: queryCoin,
          accountId: acc.id,
          perUsdt,
          targetPct,
          stopPct: p.sl || 0,
          entry: p.limit || p.isLimit ? 'limit' : 'market',
          limitPrice: p.limit || 0,
          total: p.trades || 1,
        });
        return respond(
          `Ok sir ✅ [${mode.toUpperCase()}] Order #${ord.id}: ${ord.symbol} on ${ord.accountLabel}, ${ord.perUsdt} USDT, target ${ord.targetPct}%`
        );
      }

      db.pending = {
        kind: 'entry',
        symbol: queryCoin,
        accountId: acc.id,
        perUsdt,
        targetPct: targetPct ?? db.settings.defaultProfitPct,
        stopPct: p.sl || 0,
        trades: p.trades || 1,
      };
      saveDbImmediate(mode);
      return respond(
        `[${mode.toUpperCase()}] ${queryCoin} (${acc.label}): ${perUsdt} USDT, target ${targetPct ?? db.settings.defaultProfitPct}%. Market par buy karun ya Limit par?`
      );
    }

    // 17. Smart natural-language guidance fallback (Gemini with live sanitized market context, or concise local fallback)
    try {
      const { rows: marketPreview } = await generateLocalOtherStrategies('binance', 12);
      const reply = await answerTradingGuidanceWithGemini(trimmed, {
        mode,
        openOrdersCount: db.orders.filter((o) => o.state === 'WAITING' || o.state === 'HOLDING').length,
        doneOrdersCount: db.orders.filter((o) => o.state === 'DONE').length,
        accountsSummary: db.accounts.map((a) => `${a.label} (${a.exchange.toUpperCase()})`),
        marketPreview: marketPreview.map((r) => ({
          symbol: r.symbol,
          price: r.price,
          chgPct: r.chgPct,
          strategy: r.strategy,
          timeframe: r.timeframe,
          rsi: r.rsi,
          signal: r.signal,
          suggestedTargetPct: r.suggestedTargetPct,
          suggestedStopPct: r.suggestedStopPct,
        })),
      });
      return respond(reply);
    } catch {
      return respond(
        'Main aapki strategy scan, coin RSI, profit calculation, budget guidance, order lagane aur secure API key save/change karne mein madad kar sakta hoon. Misalein dekhne ke liye "help" likhein.'
      );
    }
  } catch (err: any) {
    return respond(`Error: ${String(err?.message || err)}`);
  }
}
