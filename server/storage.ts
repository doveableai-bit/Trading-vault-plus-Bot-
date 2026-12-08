import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BotSettings,
  ChatMessage,
  ExchangeAccount,
  ExchangeId,
  NetworkEvent,
  Order,
  OrderMode,
  PowerEvent,
  PowerSession,
  WatchItem,
} from '../src/types.ts';

export interface StoredExchangeAccount extends ExchangeAccount {
  apiKey: string;
  apiSecret: string;
  passphrase?: string;
}

export interface PendingChatAction {
  kind: 'entry' | 'price' | 'profit' | 'buy' | 'cancel' | 'watch' | 'api_key_flow';
  symbol?: string;
  accountId?: string;
  perUsdt?: number;
  targetPct?: number;
  stopPct?: number;
  entry?: 'market' | 'limit' | 'signal';
  limitPrice?: number;
  trades?: number;
  orderId?: number;
  held?: boolean;
  // Safe non-secret metadata for chat API key add/change flow
  apiFlow?: {
    action: 'add' | 'update_key' | 'update_secret' | 'update_both';
    step: 'need_account_name' | 'need_credentials' | 'confirm';
    exchange: ExchangeId;
    targetAccountId?: string;
    accountLabel?: string;
    maskedKeyPreview?: string;
    hasNewKey?: boolean;
    hasNewSecret?: boolean;
    hasNewPassphrase?: boolean;
  };
}

export interface BotDatabase {
  mode: OrderMode;
  nextOrderId: number;
  nextChatId: number;
  nextWatchId: number;
  accounts: StoredExchangeAccount[];
  orders: Order[];
  chat: ChatMessage[];
  watches: WatchItem[];
  powerSessions: PowerSession[];
  powerEvents: PowerEvent[];
  networkEvents: NetworkEvent[];
  pending: PendingChatAction | null;
  settings: BotSettings;
  lastSavedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LEGACY_DB_FILE = path.join(DATA_DIR, 'bot_data.json');

export const DB_FILES: Record<OrderMode, string> = {
  demo: path.join(DATA_DIR, 'demo_bot_data.json'),
  real: path.join(DATA_DIR, 'real_bot_data.json'),
};

export const BACKUP_FILES: Record<OrderMode, string> = {
  demo: path.join(DATA_DIR, 'demo_bot_data.backup.json'),
  real: path.join(DATA_DIR, 'real_bot_data.backup.json'),
};

const DEFAULT_SETTINGS: BotSettings = {
  deviceName: 'Windows Laptop',
  defaultPerUsdt: 10,
  defaultProfitPct: 1.5,
  timeframe: '15m',
  pollSec: 10,
  browserAlert: true,
  voiceAlert: false,
  ntfyTopic: '',
};

function defaultDemoAccounts(nowIso: string): StoredExchangeAccount[] {
  return [
    {
      id: 'acc_binance_demo',
      label: 'Binance Paper (Default)',
      exchange: 'binance',
      mode: 'demo',
      testnet: false,
      apiKey: '',
      apiSecret: '',
      apiKeyMask: 'PAPER-MODE',
      hasSecret: false,
      createdAt: nowIso,
      lastCheckedAt: nowIso,
      lastError: null,
      status: 'ready',
      lastBalanceUsdt: 1000,
    },
    {
      id: 'acc_bybit_demo',
      label: 'Bybit Paper',
      exchange: 'bybit',
      mode: 'demo',
      testnet: false,
      apiKey: '',
      apiSecret: '',
      apiKeyMask: 'PAPER-MODE',
      hasSecret: false,
      createdAt: nowIso,
      lastCheckedAt: nowIso,
      lastError: null,
      status: 'ready',
      lastBalanceUsdt: 1000,
    },
    {
      id: 'acc_okx_demo',
      label: 'OKX Paper',
      exchange: 'okx',
      mode: 'demo',
      testnet: false,
      apiKey: '',
      apiSecret: '',
      apiKeyMask: 'PAPER-MODE',
      hasSecret: false,
      createdAt: nowIso,
      lastCheckedAt: nowIso,
      lastError: null,
      status: 'ready',
      lastBalanceUsdt: 1000,
    },
    {
      id: 'acc_mexc_demo',
      label: 'MEXC Paper',
      exchange: 'mexc',
      mode: 'demo',
      testnet: false,
      apiKey: '',
      apiSecret: '',
      apiKeyMask: 'PAPER-MODE',
      hasSecret: false,
      createdAt: nowIso,
      lastCheckedAt: nowIso,
      lastError: null,
      status: 'ready',
      lastBalanceUsdt: 1000,
    },
  ];
}

function createEmptyDb(mode: OrderMode): BotDatabase {
  const nowIso = new Date().toISOString();
  return {
    mode,
    nextOrderId: 1,
    nextChatId: 2,
    nextWatchId: 1,
    accounts: mode === 'demo' ? defaultDemoAccounts(nowIso) : [],
    orders: [],
    chat: [
      {
        id: 1,
        who: 'bot',
        text:
          mode === 'demo'
            ? 'Demo Trade Backend ready hai (demo_bot_data.json). Yahan aap paper demo accounts aur demo orders alag save kar sakte hain.'
            : 'Real Trade Backend ready hai (real_bot_data.json). Yahan real Exchange API Keys attach karke live market/limit buy aur auto-sell orders execute kar sakte hain.',
        timestamp: nowIso,
      },
    ],
    watches: [],
    powerSessions: [],
    powerEvents: [],
    networkEvents: [],
    pending: null,
    settings: { ...DEFAULT_SETTINGS },
    lastSavedAt: nowIso,
  };
}

const dbs: Record<OrderMode, BotDatabase> = {
  demo: createEmptyDb('demo'),
  real: createEmptyDb('real'),
};

const currentSessionIds: Record<OrderMode, string | null> = {
  demo: null,
  real: null,
};

const lastDiskSizes: Record<OrderMode, number> = {
  demo: 0,
  real: 0,
};

export function normalizeMode(raw: unknown): OrderMode {
  return raw === 'real' ? 'real' : 'demo';
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return 'PAPER-MODE';
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function sanitizeAccount(a: StoredExchangeAccount): ExchangeAccount {
  return {
    id: a.id,
    label: a.label,
    exchange: a.exchange,
    mode: a.mode,
    testnet: a.testnet,
    apiKeyMask: a.apiKeyMask || maskApiKey(a.apiKey),
    hasSecret: Boolean(a.apiSecret),
    createdAt: a.createdAt,
    lastCheckedAt: a.lastCheckedAt,
    lastError: a.lastError,
    status: a.status,
    lastBalanceUsdt: a.lastBalanceUsdt,
  };
}

export function saveDbImmediate(mode: OrderMode = 'demo'): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = dbs[mode];
  db.lastSavedAt = new Date().toISOString();
  const payload = JSON.stringify(db, null, 2);
  const dbFile = DB_FILES[mode];
  const backupFile = BACKUP_FILES[mode];
  const tmpFile = `${dbFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, payload, 'utf8');
  fs.renameSync(tmpFile, dbFile);
  fs.writeFileSync(backupFile, payload, 'utf8');
  lastDiskSizes[mode] = Buffer.byteLength(payload, 'utf8');
}

function tryReadJson(filePath: string): Partial<BotDatabase> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as Partial<BotDatabase>;
  } catch {
    return null;
  }
}

export function applyPowerOffEvent(
  mode: OrderMode,
  offAtIso: string,
  onAtIso: string,
  reason: string
): PowerEvent {
  const db = dbs[mode];
  const offMs = Date.parse(offAtIso) || Date.now();
  const onMs = Date.parse(onAtIso) || Date.now();
  const durationSec = Math.max(1, Math.round((onMs - offMs) / 1000));
  const affectedOrderIds: number[] = [];

  for (const order of db.orders) {
    if (order.state === 'WAITING' || order.state === 'HOLDING') {
      const createdMs = Date.parse(order.createdAt) || 0;
      if (createdMs <= onMs) {
        order.deviceStatus = 'PC Off';
        order.offCountDuringOrder = (order.offCountDuringOrder || 0) + 1;
        order.lastOffAt = offAtIso;
        order.lastOnAt = onAtIso;
        order.notes = [
          ...order.notes,
          `${formatShortTime(onAtIso)} PC Off detected (off ${formatShortTime(offAtIso)} -> on ${formatShortTime(onAtIso)})`,
        ].slice(-30);
        affectedOrderIds.push(order.id);
      }
    }
  }

  const event: PowerEvent = {
    id: `pwr_${crypto.randomUUID().slice(0, 8)}`,
    deviceName: db.settings.deviceName,
    offAt: offAtIso,
    onAt: onAtIso,
    durationSec,
    reason,
    affectedOrderIds,
  };
  db.powerEvents = [...db.powerEvents, event].slice(-200);
  return event;
}

function hydrateDbFromLoaded(mode: OrderMode, loaded: Partial<BotDatabase> | null): BotDatabase {
  const fresh = createEmptyDb(mode);
  if (!loaded) return fresh;

  const filteredAccounts = Array.isArray(loaded.accounts)
    ? loaded.accounts.filter((a) => a.mode === mode)
    : [];
  const filteredOrders = Array.isArray(loaded.orders)
    ? loaded.orders.filter((o) => o.mode === mode)
    : [];

  const hydrated: BotDatabase = {
    ...fresh,
    ...loaded,
    mode,
    settings: { ...DEFAULT_SETTINGS, ...(loaded.settings || {}) },
    accounts:
      filteredAccounts.length > 0
        ? filteredAccounts
        : mode === 'demo'
        ? fresh.accounts
        : [],
    orders: filteredOrders,
    chat: Array.isArray(loaded.chat) && loaded.chat.length > 0 ? loaded.chat : fresh.chat,
    watches: Array.isArray(loaded.watches) ? loaded.watches : [],
    powerSessions: Array.isArray(loaded.powerSessions) ? loaded.powerSessions : [],
    powerEvents: Array.isArray(loaded.powerEvents) ? loaded.powerEvents : [],
    networkEvents: Array.isArray(loaded.networkEvents) ? loaded.networkEvents : [],
    nextOrderId: Math.max(
      loaded.nextOrderId || 1,
      (filteredOrders.length ? Math.max(0, ...filteredOrders.map((o) => o.id)) : 0) + 1
    ),
    nextChatId: Math.max(
      loaded.nextChatId || 2,
      (Array.isArray(loaded.chat) ? Math.max(0, ...loaded.chat.map((c) => c.id)) : 1) + 1
    ),
    nextWatchId: loaded.nextWatchId || 1,
  };

  const seenChatIds = new Set<number>();
  hydrated.chat = hydrated.chat.map((c) => {
    if (seenChatIds.has(c.id)) {
      const nextId = hydrated.nextChatId++;
      seenChatIds.add(nextId);
      return { ...c, id: nextId };
    }
    seenChatIds.add(c.id);
    return c;
  });

  return hydrated;
}

function initSingleMode(mode: OrderMode, legacyFallback: Partial<BotDatabase> | null): void {
  const loaded = tryReadJson(DB_FILES[mode]) ?? tryReadJson(BACKUP_FILES[mode]) ?? legacyFallback;
  const db = hydrateDbFromLoaded(mode, loaded);
  dbs[mode] = db;

  const nowIso = new Date().toISOString();
  const prevSession = db.powerSessions.at(-1);
  if (prevSession) {
    const prevHbMs = Date.parse(prevSession.lastHeartbeatAt || prevSession.startedAt) || Date.now();
    const gapSec = Math.round((Date.now() - prevHbMs) / 1000);
    if (prevSession.status === 'active' || gapSec > 15) {
      prevSession.status = prevSession.status === 'clean_off' ? 'clean_off' : 'unexpected_off';
      prevSession.endedAt = prevSession.endedAt || prevSession.lastHeartbeatAt || nowIso;
      const ev = applyPowerOffEvent(
        mode,
        prevSession.endedAt,
        nowIso,
        prevSession.status === 'unexpected_off'
          ? 'Laptop / Bot closed unexpectedly while running'
          : 'Laptop / Bot restarted after shutdown'
      );
      if (ev.affectedOrderIds.length > 0) {
        addChat(
          mode,
          'bot',
          `⚠️ [${mode.toUpperCase()}] Device Restart Detect: Laptop/Bot ${formatShortTime(ev.offAt)} par off hua tha aur ${formatShortTime(ev.onAt)} par dubara on hua. ${ev.affectedOrderIds.length} open order(s) (#${ev.affectedOrderIds.join(', #')}) par "PC Off" mark ho gaya hai. "Update Now" dabakar live status check kar sakte hain.`,
          true
        );
      }
    }
  }

  const newSession: PowerSession = {
    id: `sess_${crypto.randomUUID().slice(0, 8)}`,
    deviceName: db.settings.deviceName,
    startedAt: nowIso,
    endedAt: null,
    lastHeartbeatAt: nowIso,
    status: 'active',
  };
  currentSessionIds[mode] = newSession.id;
  db.powerSessions = [...db.powerSessions, newSession].slice(-100);
  saveDbImmediate(mode);
}

export function initStorage(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const hasSplitFiles = fs.existsSync(DB_FILES.demo) || fs.existsSync(DB_FILES.real);
  const legacy = !hasSplitFiles ? tryReadJson(LEGACY_DB_FILE) : null;

  initSingleMode('demo', legacy);
  initSingleMode('real', legacy);
}

export function getDb(mode: OrderMode = 'demo'): BotDatabase {
  return dbs[mode];
}

export function getCurrentSession(mode: OrderMode = 'demo'): PowerSession | null {
  const db = dbs[mode];
  return db.powerSessions.find((s) => s.id === currentSessionIds[mode]) || db.powerSessions.at(-1) || null;
}

export function touchHeartbeat(mode: OrderMode = 'demo', deviceName?: string): void {
  const db = dbs[mode];
  const nowIso = new Date().toISOString();
  if (deviceName && deviceName.trim()) {
    db.settings.deviceName = deviceName.trim().slice(0, 48);
  }
  const sess = getCurrentSession(mode);
  if (sess && sess.status === 'active') {
    const prevMs = Date.parse(sess.lastHeartbeatAt) || Date.now();
    const gapSec = Math.round((Date.now() - prevMs) / 1000);
    if (gapSec > 60) {
      applyPowerOffEvent(mode, sess.lastHeartbeatAt, nowIso, 'Laptop sleep / hibernation gap detected');
    }
    sess.lastHeartbeatAt = nowIso;
    sess.deviceName = db.settings.deviceName;
  }
}

export function markCleanShutdown(): void {
  const nowIso = new Date().toISOString();
  for (const mode of ['demo', 'real'] as OrderMode[]) {
    const sess = getCurrentSession(mode);
    if (sess && sess.status === 'active') {
      sess.status = 'clean_off';
      sess.endedAt = nowIso;
      sess.lastHeartbeatAt = nowIso;
    }
    try {
      saveDbImmediate(mode);
    } catch {
      // ignore on exit
    }
  }
}

export function recordNetworkDown(endpoint: string, errorMsg: string, targetMode?: OrderMode): void {
  const modes: OrderMode[] = targetMode ? [targetMode] : ['demo', 'real'];
  const nowIso = new Date().toISOString();
  for (const mode of modes) {
    const db = dbs[mode];
    const openEv = db.networkEvents.find((n) => n.status === 'down');
    if (openEv) continue;
    const ev: NetworkEvent = {
      id: `net_${crypto.randomUUID().slice(0, 8)}`,
      status: 'down',
      startedAt: nowIso,
      resolvedAt: null,
      durationSec: null,
      error: errorMsg.slice(0, 180),
      endpoint,
    };
    db.networkEvents = [...db.networkEvents, ev].slice(-200);
    for (const order of db.orders) {
      if (order.state === 'WAITING' || order.state === 'HOLDING') {
        order.networkIssuesDuringOrder = (order.networkIssuesDuringOrder || 0) + 1;
        order.notes = [
          ...order.notes,
          `${formatShortTime(nowIso)} Network error: ${errorMsg.slice(0, 80)}`,
        ].slice(-30);
      }
    }
    saveDbImmediate(mode);
  }
}

export function recordNetworkRestored(targetMode?: OrderMode): void {
  const modes: OrderMode[] = targetMode ? [targetMode] : ['demo', 'real'];
  const nowIso = new Date().toISOString();
  for (const mode of modes) {
    const db = dbs[mode];
    const openEv = db.networkEvents.find((n) => n.status === 'down');
    if (!openEv) continue;
    const startMs = Date.parse(openEv.startedAt) || Date.now();
    openEv.status = 'restored';
    openEv.resolvedAt = nowIso;
    openEv.durationSec = Math.max(1, Math.round((Date.now() - startMs) / 1000));
    for (const order of db.orders) {
      if (order.state === 'WAITING' || order.state === 'HOLDING') {
        order.notes = [
          ...order.notes,
          `${formatShortTime(nowIso)} Network restored (${openEv.durationSec}s outage)`,
        ].slice(-30);
      }
    }
    saveDbImmediate(mode);
  }
}

export function addChat(
  mode: OrderMode,
  who: 'me' | 'bot',
  text: string,
  alert = false,
  chartSym: string | null = null
): ChatMessage {
  const db = dbs[mode];
  const msg: ChatMessage = {
    id: db.nextChatId++,
    who,
    text,
    timestamp: new Date().toISOString(),
    chartSym,
    alert,
  };
  db.chat = [...db.chat, msg].slice(-250);
  return msg;
}

export function addOrderNote(order: Order, message: string): void {
  const stamp = formatShortTime(new Date().toISOString());
  order.notes = [...order.notes, `${stamp} ${message}`].slice(-30);
}

export function getStorageInfo(mode: OrderMode = 'demo') {
  const db = dbs[mode];
  const dbFile = DB_FILES[mode];
  if (!lastDiskSizes[mode] && fs.existsSync(dbFile)) {
    lastDiskSizes[mode] = fs.statSync(dbFile).size;
  }
  return {
    filePath: dbFile,
    lastSavedAt: db.lastSavedAt,
    sizeBytes: lastDiskSizes[mode],
    totalOrdersEver: db.orders.length,
  };
}

export function resolveAccount(
  mode: OrderMode,
  accountId?: string,
  exchange?: ExchangeId
): StoredExchangeAccount {
  const db = dbs[mode];
  if (accountId) {
    const found = db.accounts.find((a) => a.id === accountId && a.mode === mode);
    if (found) return found;
  }
  if (exchange) {
    const found = db.accounts.find((a) => a.exchange === exchange && a.mode === mode);
    if (found) return found;
  }
  if (db.accounts.length > 0) return db.accounts[0];
  throw new Error(
    mode === 'real'
      ? 'Real Trade mode mein abhi koi Exchange API Key attach nahi hai. Pehle "Accounts & Keys" mein Real Exchange API Key add karein.'
      : 'Demo mode mein koi demo account maujood nahi hai.'
  );
}

export function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function importDbBackup(mode: OrderMode, rawJson: unknown): void {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Invalid backup JSON');
  }
  const parsed = rawJson as Partial<BotDatabase>;
  if (!Array.isArray(parsed.orders) || !Array.isArray(parsed.accounts)) {
    throw new Error('Backup file must contain orders and accounts arrays');
  }
  dbs[mode] = hydrateDbFromLoaded(mode, parsed);
  saveDbImmediate(mode);
}
