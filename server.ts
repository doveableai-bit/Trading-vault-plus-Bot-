import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import type { ExchangeId, Order } from './src/types.ts';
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
  recordNetworkDown,
  recordNetworkRestored,
  resolveAccount,
  sanitizeAccount,
  saveDbImmediate,
  touchHeartbeat,
  type StoredExchangeAccount,
} from './server/storage.ts';
import {
  cancelRealSellOrder,
  computeRsi,
  fetchKlines,
  fetchTickerPrice,
  normalizeSymbol,
  reconcileOrderNow,
  scanMarketsDetailed,
  testAccountConnection,
} from './server/exchange.ts';
import { createOrderFromParams, handleChatMessage } from './server/chat.ts';

dotenv.config();
initStorage();

const app = express();
app.use(express.json({ limit: '2mb' }));

let pollRunning = false;

async function handleOrderCompletion(order: Order, reason: string) {
  const db = getDb();
  addChat(
    'bot',
    `${reason === 'DEMO STOP LOSS HIT' ? '⚠️' : '🎉'} Order #${order.id} ${order.symbol} (${order.accountLabel} · ${order.mode.toUpperCase()}) ${reason}: ${order.profitPct}% (${order.profitUsdt !== null && order.profitUsdt >= 0 ? '+' : ''}${order.profitUsdt} USDT)`,
    true
  );

  if ((reason.includes('TARGET HIT')) && (order.repeat || order.seq < order.total)) {
    try {
      await createOrderFromParams({
        symbol: order.symbol,
        accountId: order.accountId,
        perUsdt: order.perUsdt,
        budgetUsdt: order.budgetUsdt,
        total: order.total,
        seq: order.seq + 1,
        targetPct: order.targetPct,
        stopPct: order.stopPct,
        entry: order.entry,
        limitPrice: order.limitPrice,
        rsiBelow: order.rsiBelow,
        repeat: order.repeat,
        src: order.src,
      });
    } catch (err: any) {
      addChat('bot', `⚠️ Repeat order #${order.id} next sequence failed: ${String(err?.message || err)}`, true);
    }
  }
}

async function runPollCycle() {
  if (pollRunning) return;
  pollRunning = true;
  try {
    const db = getDb();
    touchHeartbeat();
    const active = db.orders.filter((o) => o.state === 'WAITING' || o.state === 'HOLDING');
    let mutated = false;
    for (const order of active) {
      const acc = resolveAccount(order.accountId, order.exchange);
      try {
        await reconcileOrderNow(order, acc, db.settings.timeframe, handleOrderCompletion);
        mutated = true;
      } catch (err: any) {
        addOrderNote(order, `Poll retry: ${String(err?.message || err).slice(0, 90)}`);
        mutated = true;
      }
    }
    if (mutated) saveDbImmediate();
    else saveDbImmediate();
  } finally {
    pollRunning = false;
  }
}

// ---------- API Routes ----------

app.get('/api/state', (_req, res) => {
  const db = getDb();
  const activeNetDown = db.networkEvents.some((n) => n.status === 'down');
  res.json({
    orders: db.orders,
    accounts: db.accounts.map(sanitizeAccount),
    chat: db.chat.slice(-120),
    watches: db.watches,
    powerSessions: db.powerSessions.slice(-30),
    powerEvents: db.powerEvents.slice(-50),
    networkEvents: db.networkEvents.slice(-50),
    settings: db.settings,
    storageInfo: getStorageInfo(),
    currentSession: getCurrentSession(),
    networkOnline: !activeNetDown,
  });
});

app.post('/api/orders', async (req, res) => {
  try {
    const b = req.body || {};
    const order = await createOrderFromParams({
      symbol: String(b.symbol || 'BTC/USDT'),
      accountId: b.accountId ? String(b.accountId) : undefined,
      exchange: b.exchange as ExchangeId | undefined,
      perUsdt: Number(b.perUsdt || 10),
      budgetUsdt: Number(b.budgetUsdt || b.perUsdt || 10),
      total: Number(b.total || 1),
      targetPct: Number(b.targetPct || 1.5),
      stopPct: Number(b.stopPct || 0),
      entry: (b.entry || 'market') as 'market' | 'limit' | 'signal',
      limitPrice: Number(b.limitPrice || 0),
      rsiBelow: Number(b.rsiBelow || 30),
      repeat: Boolean(b.repeat),
      src: String(b.src || ''),
    });
    addChat(
      'bot',
      `📝 Order #${order.id} lag gaya: ${order.symbol} on ${order.accountLabel} (${order.mode.toUpperCase()}) · ${order.perUsdt} USDT · target ${order.targetPct}%`,
      false
    );
    saveDbImmediate();
    res.json({ ok: true, order });
  } catch (err: any) {
    res.status(400).json({ error: String(err?.message || err) });
  }
});

app.patch('/api/orders/:id', (req, res) => {
  const db = getDb();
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
  }
  addOrderNote(order, `Target updated to ${newPct}%`);
  saveDbImmediate();
  res.json({ ok: true, order });
});

app.post('/api/orders/:id/cancel', async (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.state !== 'WAITING' && order.state !== 'HOLDING') {
    return res.status(400).json({ error: 'Order is already closed' });
  }
  const acc = resolveAccount(order.accountId, order.exchange);
  if (order.mode === 'real' && order.state === 'HOLDING') {
    await cancelRealSellOrder(order, acc);
  }
  order.state = 'CANCELLED';
  order.closedAt = new Date().toISOString();
  order.lastCheckSummary = 'Order cancelled by user';
  addOrderNote(order, 'CANCELLED');
  saveDbImmediate();
  res.json({ ok: true, order });
});

app.post('/api/orders/:id/update-now', async (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const acc = resolveAccount(order.accountId, order.exchange);
  try {
    const result = await reconcileOrderNow(order, acc, db.settings.timeframe, handleOrderCompletion);
    saveDbImmediate();
    res.json({ ok: true, order, ...result });
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.delete('/api/orders/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const idx = db.orders.findIndex((o) => o.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Order not found' });
  const order = db.orders[idx];
  if (order.state === 'WAITING' || order.state === 'HOLDING') {
    return res.status(400).json({ error: 'Active order pehle cancel karein phir delete karein' });
  }
  db.orders.splice(idx, 1);
  saveDbImmediate();
  res.json({ ok: true });
});

app.post('/api/orders/bulk', async (req, res) => {
  const db = getDb();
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
        const acc = resolveAccount(order.accountId, order.exchange);
        if (order.mode === 'real' && order.state === 'HOLDING') {
          await cancelRealSellOrder(order, acc);
        }
        order.state = 'CANCELLED';
        order.closedAt = new Date().toISOString();
        addOrderNote(order, 'Bulk CANCELLED');
      } else if (op === 'target') {
        const pct = Number(targetPct);
        if (!Number.isFinite(pct) || pct <= 0) throw new Error('invalid %');
        if (order.state !== 'WAITING' && order.state !== 'HOLDING') throw new Error('already closed');
        order.targetPct = pct;
        if (order.buyPrice) order.targetPrice = order.buyPrice * (1 + pct / 100);
        addOrderNote(order, `Bulk target -> ${pct}%`);
      } else if (op === 'delete') {
        if (order.state === 'WAITING' || order.state === 'HOLDING') throw new Error('cancel active order first');
        db.orders = db.orders.filter((o) => o.id !== id);
      } else if (op === 'update-now') {
        const acc = resolveAccount(order.accountId, order.exchange);
        await reconcileOrderNow(order, acc, db.settings.timeframe, handleOrderCompletion);
      }
      okCount++;
    } catch (err: any) {
      errors.push(`#${id}: ${String(err?.message || err)}`);
    }
  }
  saveDbImmediate();
  res.json({ ok: okCount, errors });
});

// ---------- Exchange Accounts & Multiple API Keys ----------

app.post('/api/accounts', async (req, res) => {
  const db = getDb();
  const b = req.body || {};
  const exchange = (b.exchange || 'binance') as ExchangeId;
  const mode = b.mode === 'real' ? 'real' : 'demo';
  const label = String(b.label || `${exchange.toUpperCase()} ${mode === 'real' ? 'Live Key' : 'Paper'}`).trim();
  const apiKey = String(b.apiKey || '').trim();
  const apiSecret = String(b.apiSecret || '').trim();
  const passphrase = String(b.passphrase || '').trim();
  const testnet = Boolean(b.testnet);

  if (!['binance', 'bybit', 'okx', 'mexc'].includes(exchange)) {
    return res.status(400).json({ error: 'Unsupported exchange' });
  }
  if (mode === 'real' && (!apiKey || !apiSecret)) {
    return res.status(400).json({ error: 'Real mode requires API Key and API Secret' });
  }

  const nowIso = new Date().toISOString();
  const acc: StoredExchangeAccount = {
    id: `acc_${exchange}_${crypto.randomUUID().slice(0, 6)}`,
    label,
    exchange,
    mode,
    testnet,
    apiKey,
    apiSecret,
    passphrase: passphrase || undefined,
    apiKeyMask: maskApiKey(apiKey),
    hasSecret: Boolean(apiSecret),
    createdAt: nowIso,
    lastCheckedAt: null,
    lastError: null,
    status: 'ready',
    lastBalanceUsdt: mode === 'demo' ? 1000 : null,
  };

  db.accounts.push(acc);
  const testRes = await testAccountConnection(acc);
  saveDbImmediate();
  res.json({ ok: true, account: sanitizeAccount(acc), test: testRes });
});

app.post('/api/accounts/:id/test', async (req, res) => {
  const db = getDb();
  const acc = db.accounts.find((a) => a.id === req.params.id);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  const result = await testAccountConnection(acc);
  saveDbImmediate();
  res.json({ account: sanitizeAccount(acc), ...result });
});

app.delete('/api/accounts/:id', (req, res) => {
  const db = getDb();
  if (db.accounts.length <= 1) {
    return res.status(400).json({ error: 'At least one exchange account must remain' });
  }
  const hasOpen = db.orders.some(
    (o) => o.accountId === req.params.id && (o.state === 'WAITING' || o.state === 'HOLDING')
  );
  if (hasOpen) {
    return res.status(400).json({ error: 'Is API key par abhi open orders chal rahe hain. Pehle unhein cancel karein.' });
  }
  db.accounts = db.accounts.filter((a) => a.id !== req.params.id);
  saveDbImmediate();
  res.json({ ok: true });
});

// ---------- Device Lifecycle & Network Diagnostics ----------

app.post('/api/device/heartbeat', (req, res) => {
  const { deviceName, clientWasHiddenSec } = req.body || {};
  touchHeartbeat(typeof deviceName === 'string' ? deviceName : undefined);
  if (typeof clientWasHiddenSec === 'number' && clientWasHiddenSec > 90) {
    const nowIso = new Date().toISOString();
    const offIso = new Date(Date.now() - clientWasHiddenSec * 1000).toISOString();
    applyPowerOffEvent(offIso, nowIso, `Laptop/Browser sleep or offline for ${Math.round(clientWasHiddenSec)}s`);
  }
  saveDbImmediate();
  res.json({ ok: true, currentSession: getCurrentSession() });
});

app.post('/api/device/simulate-power-cycle', (req, res) => {
  const durationSec = Math.max(5, Math.min(3600, Number(req.body?.durationSec || 120)));
  const onAt = new Date().toISOString();
  const offAt = new Date(Date.now() - durationSec * 1000).toISOString();
  const ev = applyPowerOffEvent(offAt, onAt, 'Laptop / PC Off -> Bot Reopened');
  addChat(
    'bot',
    `🔌 Device Off/On Recorded: PC ${new Date(offAt).toLocaleTimeString()} par off hua aur ${new Date(onAt).toLocaleTimeString()} par dubara on hua. ${ev.affectedOrderIds.length} open order(s) par "PC Off" mark ho gaya hai.`,
    true
  );
  saveDbImmediate();
  res.json({ ok: true, event: ev });
});

app.post('/api/network/report', (req, res) => {
  const { status, error } = req.body || {};
  if (status === 'down') {
    recordNetworkDown('client-browser', String(error || 'Client browser network disconnected'));
  } else if (status === 'restored') {
    recordNetworkRestored();
  }
  res.json({ ok: true });
});

// ---------- Chat & Settings & Backup ----------

app.post('/api/chat', async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message text required' });
  const result = await handleChatMessage(text);
  res.json(result);
});

app.post('/api/settings', (req, res) => {
  const db = getDb();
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
  saveDbImmediate();
  res.json({ ok: true, settings: db.settings });
});

app.get('/api/backup/export', (_req, res) => {
  const db = getDb();
  const safeClone = {
    ...db,
    accounts: db.accounts.map(sanitizeAccount),
  };
  res.setHeader('Content-Disposition', 'attachment; filename="tradevault_bot_backup.json"');
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(safeClone, null, 2));
});

app.post('/api/backup/import', (req, res) => {
  try {
    importDbBackup(req.body);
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
    const topN = Math.min(50, Math.max(5, Number(req.query.top || 25)));
    const { rows, strategyRows } = await scanMarketsDetailed(exchange, topN);
    res.json({ exchange, rows, strategyRows, updatedAt: new Date().toISOString() });
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

app.get('/api/market/info', async (req, res) => {
  try {
    const db = getDb();
    const symbol = normalizeSymbol(String(req.query.symbol || 'BTC/USDT'));
    const exchange = (String(req.query.exchange || 'binance')) as ExchangeId;
    const [price, klines] = await Promise.all([
      fetchTickerPrice(exchange, symbol),
      fetchKlines(exchange, symbol, db.settings.timeframe, 100),
    ]);
    const closes = klines.map((k) => k.close);
    const r = computeRsi(closes) ?? 50;
    const sup = Math.min(...klines.slice(-50).map((k) => k.low));
    res.json({
      symbol,
      price,
      rsi: Number(r.toFixed(1)),
      support: sup,
      tf: db.settings.timeframe,
      zone: r < 30 || price <= sup * 1.01,
    });
  } catch (err: any) {
    res.status(502).json({ error: String(err?.message || err) });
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
