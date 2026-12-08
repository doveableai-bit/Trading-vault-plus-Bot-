import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import type { ExchangeId, Order, OrderMode } from './src/types.ts';
import {
  addChat,
  addOrderNote,
  applyPowerOffEvent,
  getCurrentSession,
  getDb,
  getStorageInfo,
  importDbBackup,
  initStorage,
  markCleanShutdown,
  maskApiKey,
  normalizeMode,
  recordNetworkDown,
  recordNetworkRestored,
  resolveAccount,
  sanitizeAccount,
  saveDbImmediate,
  touchHeartbeat,
  type StoredExchangeAccount,
} from './server/storage.ts';
import {
  cancelRealBuyOrder,
  cancelRealSellOrder,
  computeRsi,
  fetchKlines,
  fetchTickerPrice,
  generateLocalOtherStrategies,
  normalizeSymbol,
  placeRealLimitSell,
  reconcileOrderNow,
  scanMarketsDetailed,
  testAccountConnection,
} from './server/exchange.ts';
import { createOrderFromParams, handleChatMessage } from './server/chat.ts';
import { generateGeminiStrategies } from './server/gemini.ts';

dotenv.config();
initStorage();

const app = express();
app.use(express.json({ limit: '2mb' }));

let pollRunning = false;

function getReqMode(req: express.Request): OrderMode {
  return normalizeMode(req.query.mode || req.body?.mode || req.headers['x-bot-mode']);
}

async function handleOrderCompletion(mode: OrderMode, order: Order, reason: string) {
  addChat(
    mode,
    'bot',
    `${reason.includes('STOP LOSS') ? '⚠️' : '🎉'} [${mode.toUpperCase()}] Order #${order.id} ${order.symbol} (${order.accountLabel}) ${reason}: ${order.profitPct}% (${order.profitUsdt !== null && order.profitUsdt >= 0 ? '+' : ''}${order.profitUsdt} USDT)`,
    true
  );

  if (reason.includes('TARGET HIT') && (order.repeat || order.seq < order.total)) {
    try {
      await createOrderFromParams({
        mode,
        symbol: order.symbol,
        accountId: order.accountId,
        perUsdt: order.perUsdt,
        budgetUsdt: order.budgetUsdt,
        total: order.total,
        seq: order.seq + 1,
        targetPct: order.targetPct,
        stopPct: order.stopPct,
        entry: order.entry,
        timeframe: order.timeframe,
        strategyName: order.strategyName,
        limitPrice: order.limitPrice,
        rsiBelow: order.rsiBelow,
        repeat: order.repeat,
        src: order.src,
      });
    } catch (err: any) {
      addChat(
        mode,
        'bot',
        `⚠️ [${mode.toUpperCase()}] Repeat order #${order.id} next sequence failed: ${String(err?.message || err)}`,
        true
      );
    }
  }
}

async function runPollCycle() {
  if (pollRunning) return;
  pollRunning = true;
  try {
    for (const mode of ['demo', 'real'] as OrderMode[]) {
      const db = getDb(mode);
      touchHeartbeat(mode);
      const active = db.orders.filter((o) => o.state === 'WAITING' || o.state === 'HOLDING');
      for (const order of active) {
        try {
          const acc = resolveAccount(mode, order.accountId, order.exchange);
          await reconcileOrderNow(order, acc, order.timeframe || db.settings.timeframe, (o, r) =>
            handleOrderCompletion(mode, o, r)
          );
        } catch (err: any) {
          addOrderNote(order, `Poll retry: ${String(err?.message || err).slice(0, 90)}`);
        }
      }
      saveDbImmediate(mode);
    }
  } finally {
    pollRunning = false;
  }
}

// ---------- API Routes ----------

app.get('/api/state', (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const activeNetDown = db.networkEvents.some((n) => n.status === 'down');
  res.json({
    mode,
    orders: db.orders,
    accounts: db.accounts.map(sanitizeAccount),
    chat: db.chat.slice(-120),
    watches: db.watches,
    powerSessions: db.powerSessions.slice(-30),
    powerEvents: db.powerEvents.slice(-50),
    networkEvents: db.networkEvents.slice(-50),
    settings: db.settings,
    storageInfo: getStorageInfo(mode),
    currentSession: getCurrentSession(mode),
    networkOnline: !activeNetDown,
  });
});

app.post('/api/orders', async (req, res) => {
  const mode = getReqMode(req);
  try {
    const b = req.body || {};
    const order = await createOrderFromParams({
      mode,
      symbol: String(b.symbol || 'BTC/USDT'),
      accountId: b.accountId ? String(b.accountId) : undefined,
      exchange: b.exchange as ExchangeId | undefined,
      perUsdt: Number(b.perUsdt || 10),
      budgetUsdt: Number(b.budgetUsdt || b.perUsdt || 10),
      total: Number(b.total || 1),
      targetPct: Number(b.targetPct || 1.5),
      stopPct: Number(b.stopPct || 0),
      entry: (b.entry || 'market') as 'market' | 'limit' | 'signal',
      timeframe: typeof b.timeframe === 'string' && b.timeframe ? b.timeframe : undefined,
      strategyName: typeof b.strategyName === 'string' && b.strategyName ? b.strategyName : undefined,
      limitPrice: Number(b.limitPrice || 0),
      rsiBelow: Number(b.rsiBelow || 30),
      repeat: Boolean(b.repeat),
      src: String(b.src || ''),
    });
    const sellNote =
      order.state === 'HOLDING' && order.targetPrice
        ? ` · Auto-Sell @ ${order.targetPrice.toPrecision(6)} (+${order.targetPct}%)`
        : ` · target ${order.targetPct}%`;
    addChat(
      mode,
      'bot',
      `📝 [${mode.toUpperCase()} ORDER] #${order.id} lag gaya: ${order.symbol} on ${order.accountLabel} · ${order.perUsdt} USDT${sellNote}`,
      false
    );
    saveDbImmediate(mode);
    res.json({ ok: true, order });
  } catch (err: any) {
    res.status(400).json({ error: String(err?.message || err) });
  }
});

app.patch('/api/orders/:id', async (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const id = Number(req.params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.state !== 'WAITING' && order.state !== 'HOLDING') {
    return res.status(400).json({ error: 'Closed orders cannot be updated' });
  }
  const newPct = Number(req.body?.targetPct);
  if (!Number.isFinite(newPct) || newPct <= 0) {
    return res.status(400).json({ error: 'Valid target % > 0 required' });
  }
  order.targetPct = newPct;
  if (order.buyPrice) {
    order.targetPrice = order.buyPrice * (1 + newPct / 100);
    if (order.mode === 'real' && order.state === 'HOLDING') {
      try {
        const acc = resolveAccount(mode, order.accountId, order.exchange);
        await cancelRealSellOrder(order, acc);
        order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
      } catch (err: any) {
        addOrderNote(order, `Auto-Sell update warning: ${String(err?.message || err).slice(0, 80)}`);
      }
    }
  }
  addOrderNote(order, `Target updated to ${newPct}%`);
  saveDbImmediate(mode);
  res.json({ ok: true, order });
});

app.post('/api/orders/:id/cancel', async (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const id = Number(req.params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.state !== 'WAITING' && order.state !== 'HOLDING') {
    return res.status(400).json({ error: 'Order is already closed' });
  }
  if (order.mode === 'real') {
    try {
      const acc = resolveAccount(mode, order.accountId, order.exchange);
      if (order.state === 'HOLDING') {
        await cancelRealSellOrder(order, acc);
      } else if (order.state === 'WAITING') {
        await cancelRealBuyOrder(order, acc);
      }
    } catch (err: any) {
      addOrderNote(order, `Cancel exchange warning: ${String(err?.message || err).slice(0, 80)}`);
    }
  }
  order.state = 'CANCELLED';
  order.closedAt = new Date().toISOString();
  order.lastCheckSummary = 'Order cancelled by user';
  addOrderNote(order, 'CANCELLED');
  saveDbImmediate(mode);
  res.json({ ok: true, order });
});

app.post('/api/orders/:id/update-now', async (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const id = Number(req.params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  try {
    const acc = resolveAccount(mode, order.accountId, order.exchange);
    const result = await reconcileOrderNow(order, acc, order.timeframe || db.settings.timeframe, (o, r) =>
      handleOrderCompletion(mode, o, r)
    );
    saveDbImmediate(mode);
    res.json({ ok: true, order, ...result });
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.delete('/api/orders/:id', (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const id = Number(req.params.id);
  const idx = db.orders.findIndex((o) => o.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Order not found' });
  const order = db.orders[idx];
  if (order.state === 'WAITING' || order.state === 'HOLDING') {
    return res.status(400).json({ error: 'Active order pehle cancel karein phir delete karein' });
  }
  db.orders.splice(idx, 1);
  saveDbImmediate(mode);
  res.json({ ok: true });
});

app.post('/api/orders/bulk', async (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const { op, ids, targetPct } = req.body || {};
  if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
  let okCount = 0;
  const errors: string[] = [];

  for (const rawId of ids) {
    const id = Number(rawId);
    const order = db.orders.find((o) => o.id === id);
    if (!order) {
      errors.push(`#${id}: not found`);
      continue;
    }
    try {
      if (op === 'cancel') {
        if (order.state !== 'WAITING' && order.state !== 'HOLDING') throw new Error('already closed');
        if (order.mode === 'real') {
          const acc = resolveAccount(mode, order.accountId, order.exchange);
          if (order.state === 'HOLDING') {
            await cancelRealSellOrder(order, acc);
          } else if (order.state === 'WAITING') {
            await cancelRealBuyOrder(order, acc);
          }
        }
        order.state = 'CANCELLED';
        order.closedAt = new Date().toISOString();
        addOrderNote(order, 'Bulk CANCELLED');
      } else if (op === 'target') {
        const pct = Number(targetPct);
        if (!Number.isFinite(pct) || pct <= 0) throw new Error('invalid %');
        if (order.state !== 'WAITING' && order.state !== 'HOLDING') throw new Error('already closed');
        order.targetPct = pct;
        if (order.buyPrice) {
          order.targetPrice = order.buyPrice * (1 + pct / 100);
          if (order.mode === 'real' && order.state === 'HOLDING') {
            const acc = resolveAccount(mode, order.accountId, order.exchange);
            await cancelRealSellOrder(order, acc);
            order.exchangeSellOrderId = await placeRealLimitSell(order, acc);
          }
        }
        addOrderNote(order, `Bulk target -> ${pct}%`);
      } else if (op === 'delete') {
        if (order.state === 'WAITING' || order.state === 'HOLDING') throw new Error('cancel active order first');
        db.orders = db.orders.filter((o) => o.id !== id);
      } else if (op === 'update-now') {
        const acc = resolveAccount(mode, order.accountId, order.exchange);
        await reconcileOrderNow(order, acc, order.timeframe || db.settings.timeframe, (o, r) =>
          handleOrderCompletion(mode, o, r)
        );
      }
      okCount++;
    } catch (err: any) {
      errors.push(`#${id}: ${String(err?.message || err)}`);
    }
  }
  saveDbImmediate(mode);
  res.json({ ok: okCount, errors });
});

// ---------- Exchange Accounts & Multiple API Keys (Mode-Scoped) ----------

app.post('/api/accounts', async (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const b = req.body || {};
  const exchange = (b.exchange || 'binance') as ExchangeId;
  const label = String(b.label || `${exchange.toUpperCase()} ${mode === 'real' ? 'Live Key' : 'Paper'}`).trim();
  const apiKey = mode === 'real' ? String(b.apiKey || '').trim() : '';
  const apiSecret = mode === 'real' ? String(b.apiSecret || '').trim() : '';
  const passphrase = mode === 'real' ? String(b.passphrase || '').trim() : '';
  const testnet = mode === 'real' ? Boolean(b.testnet) : false;
  const initialBalanceUsdt = Number(b.initialBalanceUsdt);

  if (!['binance', 'bybit', 'okx', 'mexc'].includes(exchange)) {
    return res.status(400).json({ error: 'Unsupported exchange' });
  }
  if (mode === 'real' && (!apiKey || !apiSecret)) {
    return res.status(400).json({ error: 'Real mode requires API Key and API Secret' });
  }
  if (mode === 'real' && exchange === 'okx' && !passphrase) {
    return res.status(400).json({ error: 'OKX Real API requires Passphrase' });
  }

  const nowIso = new Date().toISOString();
  const acc: StoredExchangeAccount = {
    id: `acc_${mode}_${exchange}_${crypto.randomUUID().slice(0, 6)}`,
    label,
    exchange,
    mode,
    testnet,
    apiKey,
    apiSecret,
    passphrase: passphrase || undefined,
    apiKeyMask: mode === 'demo' ? 'PAPER-MODE' : maskApiKey(apiKey),
    hasSecret: mode === 'real' && Boolean(apiSecret),
    createdAt: nowIso,
    lastCheckedAt: null,
    lastError: null,
    status: 'ready',
    lastBalanceUsdt:
      mode === 'demo'
        ? Number.isFinite(initialBalanceUsdt) && initialBalanceUsdt > 0
          ? initialBalanceUsdt
          : 1000
        : null,
  };

  db.accounts.push(acc);
  const testRes = await testAccountConnection(acc);
  addChat(
    mode,
    'bot',
    `🔑 [${mode.toUpperCase()}] Account added: ${acc.label} (${acc.exchange.toUpperCase()} · ${acc.apiKeyMask})`,
    false
  );
  saveDbImmediate(mode);
  res.json({ ok: true, account: sanitizeAccount(acc), test: testRes });
});

app.post('/api/accounts/:id/test', async (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const acc = db.accounts.find((a) => a.id === req.params.id);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  const result = await testAccountConnection(acc);
  saveDbImmediate(mode);
  res.json({ account: sanitizeAccount(acc), ...result });
});

app.delete('/api/accounts/:id', (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  if (mode === 'demo' && db.accounts.length <= 1) {
    return res.status(400).json({ error: 'Demo mode mein kam az kam ek demo account rehna zaroori hai' });
  }
  const hasOpen = db.orders.some(
    (o) => o.accountId === req.params.id && (o.state === 'WAITING' || o.state === 'HOLDING')
  );
  if (hasOpen) {
    return res.status(400).json({ error: 'Is account par abhi open orders chal rahe hain. Pehle unhein cancel karein.' });
  }
  db.accounts = db.accounts.filter((a) => a.id !== req.params.id);
  saveDbImmediate(mode);
  res.json({ ok: true });
});

// ---------- Device Lifecycle & Network Diagnostics ----------

app.post('/api/device/heartbeat', (req, res) => {
  const mode = getReqMode(req);
  const { deviceName, clientWasHiddenSec } = req.body || {};
  touchHeartbeat(mode, typeof deviceName === 'string' ? deviceName : undefined);
  if (typeof clientWasHiddenSec === 'number' && clientWasHiddenSec > 90) {
    const nowIso = new Date().toISOString();
    const offIso = new Date(Date.now() - clientWasHiddenSec * 1000).toISOString();
    applyPowerOffEvent(mode, offIso, nowIso, `Laptop/Browser sleep or offline for ${Math.round(clientWasHiddenSec)}s`);
  }
  saveDbImmediate(mode);
  res.json({ ok: true, currentSession: getCurrentSession(mode) });
});

app.post('/api/device/simulate-power-cycle', (req, res) => {
  const mode = getReqMode(req);
  const durationSec = Math.max(5, Math.min(3600, Number(req.body?.durationSec || 120)));
  const onAt = new Date().toISOString();
  const offAt = new Date(Date.now() - durationSec * 1000).toISOString();
  const ev = applyPowerOffEvent(mode, offAt, onAt, 'Laptop / PC Off -> Bot Reopened');
  addChat(
    mode,
    'bot',
    `🔌 [${mode.toUpperCase()}] Device Off/On Recorded: PC ${new Date(offAt).toLocaleTimeString()} par off hua aur ${new Date(onAt).toLocaleTimeString()} par dubara on hua. ${ev.affectedOrderIds.length} open order(s) par "PC Off" mark ho gaya hai.`,
    true
  );
  saveDbImmediate(mode);
  res.json({ ok: true, event: ev });
});

app.post('/api/network/report', (req, res) => {
  const mode = getReqMode(req);
  const { status, error } = req.body || {};
  if (status === 'down') {
    recordNetworkDown('client-browser', String(error || 'Client browser network disconnected'), mode);
  } else if (status === 'restored') {
    recordNetworkRestored(mode);
  }
  res.json({ ok: true });
});

// ---------- Chat & Settings & Backup ----------

app.post('/api/chat', async (req, res) => {
  const mode = getReqMode(req);
  const text = String(req.body?.text || '').trim();
  const accountId = req.body?.accountId ? String(req.body.accountId) : undefined;
  if (!text) return res.status(400).json({ error: 'Message text required' });
  const result = await handleChatMessage(text, mode, accountId);
  res.json(result);
});

app.post('/api/settings', (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const b = req.body || {};
  if (typeof b.deviceName === 'string' && b.deviceName.trim()) {
    db.settings.deviceName = b.deviceName.trim().slice(0, 48);
  }
  if (Number(b.defaultPerUsdt) >= 5) db.settings.defaultPerUsdt = Number(b.defaultPerUsdt);
  if (Number(b.defaultProfitPct) > 0) db.settings.defaultProfitPct = Number(b.defaultProfitPct);
  if (typeof b.timeframe === 'string') db.settings.timeframe = b.timeframe;
  if (typeof b.browserAlert === 'boolean') db.settings.browserAlert = b.browserAlert;
  if (typeof b.voiceAlert === 'boolean') db.settings.voiceAlert = b.voiceAlert;
  if (typeof b.ntfyTopic === 'string') db.settings.ntfyTopic = b.ntfyTopic.trim();
  saveDbImmediate(mode);
  res.json({ ok: true, settings: db.settings });
});

app.get('/api/backup/export', (req, res) => {
  const mode = getReqMode(req);
  const db = getDb(mode);
  const safeClone = {
    ...db,
    accounts: db.accounts.map(sanitizeAccount),
  };
  res.setHeader('Content-Disposition', `attachment; filename="tradevault_${mode}_backup.json"`);
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(safeClone, null, 2));
});

app.post('/api/backup/import', (req, res) => {
  const mode = getReqMode(req);
  try {
    importDbBackup(mode, req.body?.data ?? req.body);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: String(err?.message || err) });
  }
});

// ---------- Market Data Proxy (Scanner + Candlestick Chart) ----------

app.get('/api/market/klines', async (req, res) => {
  try {
    const symbol = normalizeSymbol(String(req.query.symbol || 'BTC/USDT'));
    const exchange = (String(req.query.exchange || 'binance')) as ExchangeId;
    const interval = String(req.query.interval || '15m');
    const limit = Math.min(300, Math.max(20, Number(req.query.limit || 120)));
    const candles = await fetchKlines(exchange, symbol, interval, limit);
    res.json({ symbol, exchange, interval, candles });
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

app.get('/api/market/scan', async (req, res) => {
  try {
    const exchange = (String(req.query.exchange || 'binance')) as ExchangeId;
    const topN = Math.min(1000, Math.max(5, Math.round(Number(req.query.top || 25))));
    const { rows, strategyRows } = await scanMarketsDetailed(exchange, topN);
    res.json({ exchange, topN, rows, strategyRows, updatedAt: new Date().toISOString() });
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

app.get('/api/market/info', async (req, res) => {
  try {
    const mode = getReqMode(req);
    const db = getDb(mode);
    const symbol = normalizeSymbol(String(req.query.symbol || 'BTC/USDT'));
    const exchange = (String(req.query.exchange || 'binance')) as ExchangeId;
    const tf = String(req.query.tf || db.settings.timeframe || '15m');
    const targetPct = Number(req.query.targetPct || 1.5);

    const [price, klines, k15, k1h] = await Promise.all([
      fetchTickerPrice(exchange, symbol),
      fetchKlines(exchange, symbol, tf, 100),
      fetchKlines(exchange, symbol, '15m', 40).catch(() => []),
      fetchKlines(exchange, symbol, '1h', 40).catch(() => []),
    ]);

    const closes = klines.map((k) => k.close);
    const r = computeRsi(closes) ?? 50;
    const sup = Math.min(...klines.slice(-50).map((k) => k.low));

    const avgRangePct = (arr: typeof klines) => {
      const sub = arr.slice(-20);
      if (!sub.length) return 0;
      return (
        sub.reduce((acc, c) => acc + (c.open > 0 ? ((c.high - c.low) / c.open) * 100 : 0), 0) /
        sub.length
      );
    };
    const vol15m = avgRangePct(k15.length ? k15 : klines);
    const vol1h = avgRangePct(k1h.length ? k1h : klines);

    const last20 = (k1h.length ? k1h : klines).slice(-20);
    let trend = 'Consolidation';
    if (last20.length >= 10) {
      const slope = (last20.at(-1)!.close - last20[0].close) / last20[0].close;
      if (slope > 0.015) trend = 'Uptrend';
      else if (slope < -0.015) trend = 'Downtrend';
    }

    const scalpTf = vol15m >= 0.45 && targetPct <= 1.5 ? '5m' : '15m';
    const scalpReason =
      vol15m < 0.25
        ? `Volatility kam hai (${vol15m.toFixed(2)}%/15m); ${scalpTf} par chote target (0.8–1%) rakhein.`
        : `Volatility ${vol15m.toFixed(2)}%/15m hai (${trend}); 10s poll aur spot fees ke liye ${scalpTf} safe scalping balance deta hai.`;

    const longTf = targetPct >= 4 || vol1h < 0.5 ? '1d' : '4h';
    const longReason =
      trend === 'Uptrend'
        ? `${trend} strong hai (avg ${vol1h.toFixed(2)}%/1h); noise se bachne aur ${targetPct}%+ target ke liye ${longTf} behtar hai.`
        : `Market ${trend} mein hai; ${longTf} swing/long hold par false dips kam milte hain.`;

    const zone = r < 35 || (r < 60 && price <= sup * 1.01);

    res.json({
      symbol,
      price,
      rsi: Number(r.toFixed(1)),
      support: sup,
      tf,
      zone,
      overbought: r >= 65,
      trend,
      volatility15mPct: Number(vol15m.toFixed(2)),
      volatility1hPct: Number(vol1h.toFixed(2)),
      scalpingSuggestion: { tf: scalpTf, reason: scalpReason },
      longTermSuggestion: { tf: longTf, reason: longReason },
    });
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

app.post('/api/strategies/other', async (req, res) => {
  try {
    const exchange = (String(req.body?.exchange || 'binance')) as ExchangeId;
    const topN = Math.min(1000, Math.max(5, Math.round(Number(req.body?.top || 20))));
    const result = await generateLocalOtherStrategies(exchange, topN);
    res.json({ exchange, topN, ...result });
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

app.post('/api/strategies/gemini', async (req, res) => {
  try {
    const exchange = (String(req.body?.exchange || 'binance')) as ExchangeId;
    const topN = Math.min(1000, Math.max(5, Math.round(Number(req.body?.top || 20))));
    const result = await generateGeminiStrategies(exchange, topN);
    res.json({ exchange, topN, ...result });
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// ---------- Vite Dev / Static Prod Server ----------

async function start() {
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`TradeVault Bot running on http://0.0.0.0:${PORT}`);
  });

  // Start background polling every 10s
  setInterval(() => {
    runPollCycle().catch((err) => console.error('Poll error:', err));
  }, 10_000);

  const shutdown = () => {
    markCleanShutdown();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
