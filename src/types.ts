export type ExchangeId = 'binance' | 'bybit' | 'okx' | 'mexc';
export type OrderMode = 'demo' | 'real';
export type OrderState = 'WAITING' | 'HOLDING' | 'DONE' | 'CANCELLED';
export type EntryType = 'market' | 'limit' | 'signal';
export type DeviceOrderStatus = 'PC On' | 'PC Off';

export interface ExchangeAccount {
  id: string;
  label: string;
  exchange: ExchangeId;
  mode: OrderMode;
  testnet: boolean;
  apiKeyMask: string;
  hasSecret: boolean;
  createdAt: string;
  lastCheckedAt: string | null;
  lastError: string | null;
  status: 'ready' | 'verified' | 'error';
  lastBalanceUsdt: number | null;
}

export interface PowerSession {
  id: string;
  deviceName: string;
  startedAt: string;
  endedAt: string | null;
  lastHeartbeatAt: string;
  status: 'active' | 'clean_off' | 'unexpected_off';
}

export interface PowerEvent {
  id: string;
  deviceName: string;
  offAt: string;
  onAt: string;
  durationSec: number;
  reason: string;
  affectedOrderIds: number[];
}

export interface NetworkEvent {
  id: string;
  status: 'down' | 'restored';
  startedAt: string;
  resolvedAt: string | null;
  durationSec: number | null;
  error: string;
  endpoint: string;
}

export interface Order {
  id: number;
  symbol: string;
  accountId: string;
  exchange: ExchangeId;
  accountLabel: string;
  apiKeyMask: string;
  mode: OrderMode;
  state: OrderState;
  entry: EntryType;
  timeframe: string;
  strategyName?: string;
  limitPrice: number;
  rsiBelow: number;
  perUsdt: number;
  budgetUsdt: number;
  total: number;
  seq: number;
  repeat: boolean;
  buyPrice: number | null;
  buyTime: string | null;
  qty: number;
  targetPct: number;
  targetPrice: number | null;
  stopPct: number;
  nowPrice: number | null;
  exitPrice: number | null;
  profitPct: number | null;
  profitUsdt: number | null;
  exchangeOrderId: string | null;
  exchangeSellOrderId: string | null;
  deviceName: string;
  deviceStatus: DeviceOrderStatus;
  offCountDuringOrder: number;
  lastOffAt: string | null;
  lastOnAt: string | null;
  networkIssuesDuringOrder: number;
  createdAt: string;
  closedAt: string | null;
  lastCheckedAt: string | null;
  lastCheckSummary: string;
  notes: string[];
  src: string;
}

export interface ChatMessage {
  id: number;
  who: 'me' | 'bot';
  text: string;
  timestamp: string;
  chartSym?: string | null;
  alert?: boolean;
}

export interface WatchItem {
  id: number;
  symbol: string;
  perUsdt: number;
  targetPct: number;
  stopPct: number;
  state: 'WATCHING' | 'ALERTED';
  createdAt: string;
}

export interface BotSettings {
  deviceName: string;
  defaultPerUsdt: number;
  defaultProfitPct: number;
  timeframe: string;
  pollSec: number;
  browserAlert: boolean;
  voiceAlert: boolean;
  ntfyTopic: string;
}

export interface ScannerRow {
  symbol: string;
  exchange: ExchangeId;
  price: number;
  volUsdt: number;
  chgPct: number;
  rsi15m: number | null;
  rsi1h: number | null;
  rsi4h: number | null;
  rsi1d: number | null;
  trend: 'Uptrend' | 'Downtrend' | 'Consolidation';
  strategy: string;
  stage: string;
  signal: 'BUY' | 'SELL' | 'WATCH' | 'NEUTRAL';
}

export type HtmlStrategyName =
  | 'V1 Method'
  | 'ICT Method'
  | 'VSA'
  | 'Hidden Bullish'
  | 'Hidden Bearish'
  | 'OC Gap'
  | 'Scalp 1'
  | 'Volume Plus Support';

export interface StrategyMatchRow {
  symbol: string;
  exchange: ExchangeId;
  price: number;
  strat: HtmlStrategyName;
  tf: string;
  rv: number | null;
  trendLabel: string;
  momentum: string;
  trig: 'BUY' | 'SELL' | 'WATCH' | 'WARNING' | 'WAIT' | 'Pattern monitor';
  stage: string;
  why: string;
  kind: 'live' | 'potential' | 'watch';
}

export interface GeminiStrategyRow {
  symbol: string;
  exchange: ExchangeId;
  price: number;
  chgPct?: number;
  strategy: string;
  strategyScript?: string;
  strategyText: string;
  timeframe: '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
  rsi: number | null;
  trend: 'Uptrend' | 'Downtrend' | 'Consolidation';
  momentum: string;
  signal: 'BUY NOW' | 'SELL' | 'WATCH' | 'HOLD';
  stage: string;
  conditions: string;
  suggestedTargetPct: number;
  suggestedStopPct: number;
  source?: 'local' | 'gemini';
}

export interface BotStateResponse {
  mode: OrderMode;
  orders: Order[];
  accounts: ExchangeAccount[];
  chat: ChatMessage[];
  watches: WatchItem[];
  powerSessions: PowerSession[];
  powerEvents: PowerEvent[];
  networkEvents: NetworkEvent[];
  settings: BotSettings;
  storageInfo: {
    filePath: string;
    lastSavedAt: string;
    sizeBytes: number;
    totalOrdersEver: number;
  };
  currentSession: PowerSession | null;
  networkOnline: boolean;
}
