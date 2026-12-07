import type { ExchangeId, Order } from '../src/types.ts';
import {
  addChat,
  addOrderNote,
  formatShortTime,
  getCurrentSession,
  getDb,
  resolveAccount,
  saveDbImmediate,
  sanitizeAccount,
} from './storage.ts';
import {
  cancelRealSellOrder,
  computeRsi,
  fetchKlines,
  fetchTickerPrice,
  normalizeSymbol,
  placeRealBuyOrder,
  placeRealLimitSell,
  reconcileOrderNow,
  scanTopMarkets,
} from './exchange.ts';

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
};

const STOP_WORDS = new Set(
  `invest usdt profit trade trades one market limit buy ok okay sir scan coin coins search
kro karo kar karna krna ma mein me ka ki ko se aur and stop loss sl price at for the new aj aaj ajj today each per
pr par ya or jab jb mile milee to inform dena do de hai ha sell take taken order cancel status list help
hi yes han haan point bata batao banao bana dekho dekh name naam tasks task of in on a kitni mujhe mujy
please pls hello issue issues network error device laptop pc off on hua hui huya kab kb last time disconnection
solve memory kitne api key exchange real demo check update now complete holding chart graph kholo show zone`.split(
    /\s+/
  )
);

const HELP_TEXT = `Bot Chat Commands (Roman Urdu + English):
• Diagnostics & Memory:
  - "ajj k orders mein koi issue tu nhi hua?"
  - "koi network error aya tha? kab aya kab solve hua?"
  - "last time device kb off hui? ajj laptop kb on hua?"
  - "order 2 mein kitni bar laptop off hua?"
  - "all memory" / "kon si exchange ki kis api key ka kon sa order"
• Trading & Orders:
  - "SOL invest 7 USDT one trade profit 5%"
  - "BTCUSDT market buy 10 USDT profit 2%"
  - "order 2 ka status" / "order 2 update now"
  - "order 2 profit 3%" / "cancel order 2"
  - "btcusdt zone" / "btcusdt chart kholo" / "scan 20 coins"`;

function isSameLocalDay(iso: string | null | undefined, refDate = new Date()): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

function findCoinInText(text: string): string | null {
  const words = text.toLowerCase().match(/[a-z0-9/]{2,14}/g) || [];
  for (const raw of words) {
    const clean = raw.replace(/\/?usdt$/, '');
    if (!clean || STOP_WORDS.has(raw) || STOP_WORDS.has(clean) || /^\d+$/.test(clean)) continue;
    const sym = ALIAS[clean] || clean.toUpperCase();
    if (sym.length >= 2 && sym.length <= 8) {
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

export async function createOrderFromParams(params: {
  symbol: string;
  accountId?: string;
  exchange?: ExchangeId;
  perUsdt: number;
  budgetUsdt?: number;
  total?: number;
  targetPct: number;
  stopPct?: number;
  entry: 'market' | 'limit' | 'signal';
  limitPrice?: number;
  rsiBelow?: number;
  repeat?: boolean;
  src?: string;
  seq?: number;
}): Promise<Order> {
  const db = getDb();
  const acc = resolveAccount(params.accountId, params.exchange);
  const symbol = normalizeSymbol(params.symbol);
  if (params.perUsdt < 5) throw new Error('Minimum 5 USDT per order required');
  if (params.targetPct <= 0) throw new Error('Target profit % must be above 0');
  if (params.entry === 'limit' && (!params.limitPrice || params.limitPrice <= 0)) {
    throw new Error('Limit price must be above 0');
  }

  const nowIso = new Date().toISOString();
  const livePrice = await fetchTickerPrice(acc.exchange, symbol, acc.testnet).catch(() => null);

  const order: Order = {
    id: db.nextOrderId++,
    symbol,
    accountId: acc.id,
    exchange: acc.exchange,
    accountLabel: acc.label,
    apiKeyMask: acc.apiKeyMask,
    mode: acc.mode,
    state: 'WAITING',
    entry: params.entry,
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
    lastCheckSummary: `Created (${acc.mode.toUpperCase()}) on ${acc.label}`,
    notes: [],
    src: params.src || '',
  };

  addOrderNote(
    order,
    `Created on ${acc.exchange.toUpperCase()} (${acc.label}) · ${acc.mode.toUpperCase()} · ${order.perUsdt} USDT · target ${order.targetPct}%`
  );

  // Immediate market execution
  if (order.entry === 'market' && livePrice) {
    if (acc.mode === 'real') {
      const fill = await placeRealBuyOrder(order, acc);
      order.buyPrice = fill.fillPrice;
      order.buyTime = nowIso;
      order.qty = fill.qty;
      order.exchangeOrderId = fill.exchangeOrderId;
      order.state = 'HOLDING';
      order.targetPrice = fill.fillPrice * (1 + order.targetPct / 100);
      addOrderNote(order, `REAL BUY @ ${fill.fillPrice.toPrecision(6)} (ID ${fill.exchangeOrderId})`);
      order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
    } else {
      order.buyPrice = livePrice;
      order.buyTime = nowIso;
      order.qty = order.perUsdt / livePrice;
      order.state = 'HOLDING';
      order.targetPrice = livePrice * (1 + order.targetPct / 100);
      addOrderNote(order, `DEMO BUY @ ${livePrice.toPrecision(6)}`);
    }
  }

  db.orders.push(order);
  saveDbImmediate();
  return order;
}

function buildTodayDiagnostics(): string {
  const db = getDb();
  const todayOrders = db.orders.filter((o) => isSameLocalDay(o.createdAt) || isSameLocalDay(o.closedAt));
  const todayPower = db.powerEvents.filter((p) => isSameLocalDay(p.offAt) || isSameLocalDay(p.onAt));
  const todaySessions = db.powerSessions.filter((s) => isSameLocalDay(s.startedAt));
  const todayNet = db.networkEvents.filter((n) => isSameLocalDay(n.startedAt));

  const lines: string[] = [];
  lines.push(`📋 Aaj ki Report (${new Date().toLocaleDateString('en-GB')}):`);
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
    lines.push(`• Aaj laptop/bot sab se pehle on hua: ${formatShortTime(todaySessions[0].startedAt)} (latest session: ${formatShortTime(todaySessions.at(-1)!.startedAt)})`);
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

function buildDeviceReport(order?: Order): string {
  const db = getDb();
  const sess = getCurrentSession();
  const lastPower = db.powerEvents.at(-1);
  const todaySessions = db.powerSessions.filter((s) => isSameLocalDay(s.startedAt));

  if (order) {
    const lines = [
      `💻 Order #${order.id} (${order.symbol}) Device & Status:`,
      `• Device: ${order.deviceName} · Status: ${order.deviceStatus}`,
      `• Order lagne ke baad laptop off hua: ${order.offCountDuringOrder} baar`,
      `• Order created: ${formatShortTime(order.createdAt)}`,
    ];
    if (order.lastOffAt) lines.push(`• Last time PC off: ${formatShortTime(order.lastOffAt)}`);
    if (order.lastOnAt) lines.push(`• Last time PC on: ${formatShortTime(order.lastOnAt)}`);
    lines.push(`• Network issues during order: ${order.networkIssuesDuringOrder}`);
    lines.push(`• Exchange & Key: ${order.exchange.toUpperCase()} · ${order.accountLabel} (${order.apiKeyMask}) · ${order.mode.toUpperCase()}`);
    return lines.join('\n');
  }

  const lines = [`💻 Device & Power Memory (${db.settings.deviceName}):`];
  if (todaySessions.length > 0) {
    lines.push(`• Aaj laptop/bot pehli baar on hua: ${formatShortTime(todaySessions[0].startedAt)}`);
    lines.push(`• Current session start: ${sess ? formatShortTime(sess.startedAt) : '—'}`);
  } else if (sess) {
    lines.push(`• Current session start: ${formatShortTime(sess.startedAt)}`);
  }
  if (lastPower) {
    lines.push(`• Last time device off hui: ${formatShortTime(lastPower.offAt)}`);
    lines.push(`• Uske baad device on hui: ${formatShortTime(lastPower.onAt)} (gap ${lastPower.durationSec}s · ${lastPower.reason})`);
    lines.push(`• Total power off/on events recorded: ${db.powerEvents.length}`);
  } else {
    lines.push('• Abhi tak koi unexpected device power-off record nahi hua (PC continuously On hai).');
  }
  return lines.join('\n');
}

function buildNetworkReport(): string {
  const db = getDb();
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

function buildAllMemoryReport(): string {
  const db = getDb();
  const open = db.orders.filter((o) => o.state === 'WAITING' || o.state === 'HOLDING');
  const done = db.orders.filter((o) => o.state === 'DONE');
  const cancelled = db.orders.filter((o) => o.state === 'CANCELLED');
  const totalProfitUsdt = done.reduce((acc, o) => acc + (o.profitUsdt || 0), 0);

  const lines = [
    `🧠 Bot Full Memory Summary:`,
    `• Total Orders: ${db.orders.length} (Open: ${open.length} · Completed: ${done.length} · Cancelled: ${cancelled.length})`,
    `• Realized Profit: ${totalProfitUsdt >= 0 ? '+' : ''}${totalProfitUsdt.toFixed(3)} USDT`,
    `• Power Off Events: ${db.powerEvents.length} · Network Events: ${db.networkEvents.length}`,
    `\n🔑 Exchanges & API Keys (${db.accounts.length}):`,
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

export async function handleChatMessage(text: string): Promise<{ reply: string; chartSym: string | null }> {
  const db = getDb();
  const trimmed = text.trim();
  const t = trimmed.toLowerCase();
  let chartSym: string | null = null;

  addChat('me', trimmed);

  const respond = (reply: string, alert = false) => {
    addChat('bot', reply, alert, chartSym);
    saveDbImmediate();
    return { reply, chartSym };
  };

  try {
    // 0. Pending confirmations
    const pend = db.pending;
    if (pend && pend.kind === 'cancel') {
      if (/\b(yes|haan|han|y|confirm)\b/.test(t)) {
        const ord = db.orders.find((o) => o.id === pend.orderId);
        db.pending = null;
        if (ord && (ord.state === 'WAITING' || ord.state === 'HOLDING')) {
          const acc = resolveAccount(ord.accountId, ord.exchange);
          if (ord.mode === 'real' && ord.state === 'HOLDING') {
            await cancelRealSellOrder(ord, acc);
          }
          ord.state = 'CANCELLED';
          ord.closedAt = new Date().toISOString();
          addOrderNote(ord, 'CANCELLED via chat');
          return respond(`Ok sir ✅ Order #${ord.id} ${ord.symbol} cancel ho gaya.`);
        }
        return respond('Order already closed ya nahi mila.');
      }
      if (/\b(no|nahi|nhi|na)\b/.test(t)) {
        db.pending = null;
        return respond('Ok sir, order cancel nahi kiya.');
      }
    }

    // 1. Help
    if (/^(help|hi|hello|\?)$/i.test(t)) {
      return respond(HELP_TEXT);
    }

    // 2. Specific order queries: status, update now, device off count, target change, cancel
    const ordMatch = t.match(/(?:order\s*(?:no\.?|number|num|#)?|cancel\s*order)\s*#?(\d+)/);
    if (ordMatch) {
      const orderId = Number(ordMatch[1]);
      const ord = db.orders.find((o) => o.id === orderId);
      if (!ord) return respond(`Order #${orderId} memory mein nahi mila.`);

      if (/cancel|band|hata|khatam/.test(t)) {
        if (ord.state !== 'WAITING' && ord.state !== 'HOLDING') {
          return respond(`Order #${ord.id} pehle se ${ord.state} hai.`);
        }
        db.pending = { kind: 'cancel', orderId: ord.id, held: ord.state === 'HOLDING' };
        return respond(`Order #${ord.id} ${ord.symbol} (${ord.state}, ${ord.perUsdt} USDT, ${ord.accountLabel}) cancel karun? "yes" likhein ya "no".`);
      }

      if (/device|laptop|pc|off|on|kitni\s*bar/.test(t)) {
        return respond(buildDeviceReport(ord));
      }

      if (/update|check|now|complete|hit|kaha\s*tk|poncha/.test(t)) {
        const acc = resolveAccount(ord.accountId, ord.exchange);
        const r = await reconcileOrderNow(ord, acc, db.settings.timeframe);
        saveDbImmediate();
        return respond(`🔄 Order #${ord.id} (${ord.symbol} · ${ord.mode.toUpperCase()} · ${ord.accountLabel}):\nStatus: ${r.statusLabel}\n${r.summary}`);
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
        addOrderNote(ord, `Target changed to ${newPct}% via chat`);
        saveDbImmediate();
        return respond(`Ok sir ✅ Order #${ord.id} ${ord.symbol} ka profit target ab ${newPct}% hai.`);
      }

      // General order info
      return respond(
        `Order #${ord.id} ${ord.symbol} [${ord.exchange.toUpperCase()} · ${ord.accountLabel} · ${ord.apiKeyMask} · ${ord.mode.toUpperCase()}]\n` +
          `• State: ${ord.state} | Device: ${ord.deviceStatus} (PC off ${ord.offCountDuringOrder}×)\n` +
          `• Invest: ${ord.perUsdt} USDT | Buy: ${ord.buyPrice ?? '—'} | Target: ${ord.targetPct}% (${ord.targetPrice ? ord.targetPrice.toPrecision(6) : '—'}) | Now: ${ord.nowPrice ?? '—'}\n` +
          `• Last check: ${ord.lastCheckSummary}`
      );
    }

    // 3. Today's orders & issues query
    if (/(ajj|aaj|today).*(order|issue|masla|problem|error|report)|order.*(issue|masla)/.test(t)) {
      return respond(buildTodayDiagnostics());
    }

    // 4. Network error / disconnection history query
    if (/(network|internet|disconnect|disconnection|connection|wifi).*(error|issue|kab|kb|solve|hua|aya|status)?|koi network/.test(t)) {
      return respond(buildNetworkReport());
    }

    // 5. Device / Laptop / PC Off-On timing query
    if (/(device|laptop|pc).*(off|on|kb|kab|last|ajj|aaj|kitni)|last time.*off|kb off|kab off|kb on|kab on/.test(t)) {
      return respond(buildDeviceReport());
    }

    // 6. Multi-exchange / API key / All memory query
    if (/(all memory|memory|api\s*key|kon\s*si\s*exchange|kis\s*exchange|kitne\s*order|accounts?|status|list)/.test(t) && !/invest|\busdt\b/.test(t)) {
      return respond(buildAllMemoryReport());
    }

    // 7. Pending entry/profit/price flows
    const p = parseTradeParams(t);
    if (pend && pend.kind === 'entry' && (p.isMarket || p.isLimit || p.limit)) {
      const entry = p.limit || p.isLimit ? 'limit' : 'market';
      if (p.profit) pend.targetPct = p.profit;
      if (entry === 'limit' && !p.limit) {
        pend.kind = 'price';
        pend.entry = 'limit';
        saveDbImmediate();
        return respond('Limit: kis price par buy karun?');
      }
      if (!pend.targetPct) {
        pend.kind = 'profit';
        pend.entry = entry;
        pend.limitPrice = p.limit || 0;
        saveDbImmediate();
        return respond('Kitne % profit par sell karun? (jaise 2%)');
      }
      const ord = await createOrderFromParams({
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
      return respond(`Ok sir ✅ Order #${ord.id} lag gaya: ${ord.symbol} on ${ord.accountLabel} (${ord.mode.toUpperCase()}), ${ord.perUsdt} USDT, target ${ord.targetPct}%`);
    }

    if (pend && pend.kind === 'price' && /\d/.test(t)) {
      const lim = Number(t.match(/\d+(?:\.\d+)?/)?.[0] || 0);
      if (!pend.targetPct) {
        pend.kind = 'profit';
        pend.limitPrice = lim;
        saveDbImmediate();
        return respond('Kitne % profit par sell karun?');
      }
      const ord = await createOrderFromParams({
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
      return respond(`Ok sir ✅ Limit Order #${ord.id}: ${ord.symbol} @ ${lim}, ${ord.perUsdt} USDT, target ${ord.targetPct}%`);
    }

    if (pend && pend.kind === 'profit' && /\d/.test(t)) {
      const pct = Number(t.match(/\d+(?:\.\d+)?/)?.[0] || db.settings.defaultProfitPct);
      const ord = await createOrderFromParams({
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
      return respond(`Ok sir ✅ Order #${ord.id}: ${ord.symbol} on ${ord.accountLabel}, ${ord.perUsdt} USDT, target ${pct}%`);
    }

    // 8. Chart request
    if (/chart|graph/.test(t)) {
      const coin = findCoinInText(t);
      if (!coin) return respond('Kis coin ka chart kholna hai? Jaise: "BTCUSDT chart kholo"');
      chartSym = coin;
      return respond(`📈 ${coin} ka chart upar load ho gaya hai.`);
    }

    // 9. Buy Zone request
    if (/zone/.test(t)) {
      const coin = findCoinInText(t);
      if (coin) {
        const klines = await fetchKlines('binance', coin, db.settings.timeframe, 100);
        const closes = klines.map((k) => k.close);
        const px = closes.at(-1) || 0;
        const r = computeRsi(closes) ?? 50;
        const sup = Math.min(...klines.slice(-50).map((k) => k.low));
        const inZone = r < 30 || px <= sup * 1.01;
        return respond(
          `${coin} (${db.settings.timeframe}): Price ${px.toPrecision(6)}, RSI ${r.toFixed(1)}, 50-candle Support ${sup.toPrecision(6)}.\n` +
            (inZone ? '✅ Abhi buy zone mein hai.' : '⏳ Abhi buy zone mein nahi hai.')
        );
      }
    }

    // 10. Coin scan
    if (/scan|rsi/.test(t) && !p.per) {
      const topN = Math.min(p.n || 15, 30);
      const rows = await scanTopMarkets(findExchangeInText(t) || 'binance', topN);
      const filtered = p.rsi !== undefined ? rows.filter((r) => r.rsi15m !== null && r.rsi15m <= p.rsi!) : rows.slice(0, 8);
      if (filtered.length === 0) {
        return respond(`Top ${topN} coins scan kiye, RSI ≤ ${p.rsi} wala koi coin nahi mila.`);
      }
      return respond(
        `📊 Market Scan (${filtered.length} shown):\n` +
          filtered
            .slice(0, 10)
            .map((r, idx) => `${idx + 1}. ${r.symbol} · ${r.price.toPrecision(6)} · 15m RSI ${r.rsi15m ?? '—'} · ${r.strategy}`)
            .join('\n')
      );
    }

    // 11. Place order command (e.g., "SOL invest 7 USDT one trade profit 5%")
    const coin = findCoinInText(t);
    if (coin) {
      const exHint = findExchangeInText(t);
      const acc = resolveAccount(undefined, exHint);
      const perUsdt = p.per || db.settings.defaultPerUsdt;
      const targetPct = p.profit;

      if (p.isMarket || p.isLimit || p.limit) {
        if (!targetPct) {
          db.pending = {
            kind: 'profit',
            symbol: coin,
            accountId: acc.id,
            perUsdt,
            stopPct: p.sl || 0,
            entry: p.limit || p.isLimit ? 'limit' : 'market',
            limitPrice: p.limit || 0,
            trades: p.trades || 1,
          };
          saveDbImmediate();
          return respond(`${coin} (${acc.label}): Kitne % profit par sell karun?`);
        }
        const ord = await createOrderFromParams({
          symbol: coin,
          accountId: acc.id,
          perUsdt,
          targetPct,
          stopPct: p.sl || 0,
          entry: p.limit || p.isLimit ? 'limit' : 'market',
          limitPrice: p.limit || 0,
          total: p.trades || 1,
        });
        return respond(`Ok sir ✅ Order #${ord.id}: ${ord.symbol} on ${ord.accountLabel} (${ord.mode.toUpperCase()}), ${ord.perUsdt} USDT, target ${ord.targetPct}%`);
      }

      db.pending = {
        kind: 'entry',
        symbol: coin,
        accountId: acc.id,
        perUsdt,
        targetPct: targetPct ?? db.settings.defaultProfitPct,
        stopPct: p.sl || 0,
        trades: p.trades || 1,
      };
      saveDbImmediate();
      return respond(`${coin} (${acc.label} · ${acc.mode.toUpperCase()}): ${perUsdt} USDT, target ${targetPct ?? db.settings.defaultProfitPct}%. Market par buy karun ya Limit par?`);
    }

    return respond('Samajh nahi aya. Trading ya device/network memory check karne ke liye "help" likhein.');
  } catch (err: any) {
    return respond(`Error: ${String(err?.message || err)}`);
  }
}
