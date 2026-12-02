// Local Supabase Egress & Anomaly Monitor (zero database overhead)

export interface RequestLogEntry {
  id: string;
  timestamp: number;
  resource: string;
  method: string;
  status: number;
  bytes: number;
  durationMs: number;
}

export interface AnomalyAlert {
  id: string;
  timestamp: number;
  severity: 'warning' | 'critical';
  type: 'rate_spike' | 'large_payload' | 'daily_quota' | 'monthly_quota';
  title: string;
  message: string;
  resource?: string;
  dismissed?: boolean;
}

export interface MonitorThresholds {
  dailyWarningMB: number;
  dailyCriticalMB: number;
  monthlyLimitGB: number;
  maxRequestsPerMinute: number;
  singleRequestWarningMB: number;
}

export interface DailyHistoryEntry {
  date: string; // YYYY-MM-DD
  bytes: number;
  requests: number;
}

export interface MonitorSnapshot {
  sessionBytes: number;
  sessionRequests: number;
  todayDate: string;
  todayBytes: number;
  todayRequests: number;
  monthKey: string; // YYYY-MM
  monthBytes: number;
  monthRequests: number;
  requestsLastMinute: number;
  byResource: Record<string, { bytes: number; requests: number; lastSeen: number }>;
  recentRequests: RequestLogEntry[];
  dailyHistory: DailyHistoryEntry[];
  alerts: AnomalyAlert[];
  thresholds: MonitorThresholds;
}

export const MONITOR_STORAGE_KEY = 'poupix_supabase_monitor_v1';

export const DEFAULT_MONITOR_THRESHOLDS: MonitorThresholds = {
  dailyWarningMB: 30,
  dailyCriticalMB: 100,
  monthlyLimitGB: 5,
  maxRequestsPerMinute: 35,
  singleRequestWarningMB: 2,
};

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthKey(): string {
  return getTodayKey().slice(0, 7);
}

export function extractResourceName(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const pathname = parsed.pathname;

    if (pathname.includes('/rest/v1/rpc/')) {
      return `rpc:${pathname.split('/rest/v1/rpc/')[1]}`;
    }
    if (pathname.includes('/rest/v1/')) {
      const table = pathname.split('/rest/v1/')[1].split('/')[0] || 'rest';
      const select = parsed.searchParams.get('select');
      return select && select.length < 30 ? `${table} (${select})` : table;
    }
    if (pathname.includes('/functions/v1/')) {
      return `fn:${pathname.split('/functions/v1/')[1].split('/')[0]}`;
    }
    if (pathname.includes('/auth/v1/')) {
      return `auth:${pathname.split('/auth/v1/')[1].split('/')[0]}`;
    }
    if (pathname.includes('/storage/v1/')) {
      return 'storage';
    }
    return pathname || 'supabase';
  } catch {
    return 'supabase';
  }
}

interface PersistedState {
  todayDate: string;
  todayBytes: number;
  todayRequests: number;
  monthKey: string;
  monthBytes: number;
  monthRequests: number;
  byResource: Record<string, { bytes: number; requests: number; lastSeen: number }>;
  dailyHistory: DailyHistoryEntry[];
  thresholds: MonitorThresholds;
}

export class SupabaseTrafficMonitor {
  private sessionBytes = 0;
  private sessionRequests = 0;
  private recentTimestamps: number[] = [];
  private recentRequests: RequestLogEntry[] = [];
  private alerts: AnomalyAlert[] = [];
  private listeners = new Set<() => void>();
  private lastAlertAt: Record<string, number> = {};
  private persisted: PersistedState;
  private storageKey: string;

  constructor(storageKey: string = MONITOR_STORAGE_KEY) {
    this.storageKey = storageKey;
    this.persisted = this.loadPersisted();
  }

  private loadPersisted(): PersistedState {
    const today = getTodayKey();
    const month = getMonthKey();
    const fallback: PersistedState = {
      todayDate: today,
      todayBytes: 0,
      todayRequests: 0,
      monthKey: month,
      monthBytes: 0,
      monthRequests: 0,
      byResource: {},
      dailyHistory: [],
      thresholds: { ...DEFAULT_MONITOR_THRESHOLDS },
    };

    if (typeof window === 'undefined') return fallback;

    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const merged: PersistedState = {
        ...fallback,
        ...parsed,
        thresholds: { ...DEFAULT_MONITOR_THRESHOLDS, ...(parsed.thresholds || {}) },
        byResource: parsed.byResource || {},
        dailyHistory: Array.isArray(parsed.dailyHistory) ? parsed.dailyHistory : [],
      };
      this.rolloverPeriods(merged);
      return merged;
    } catch {
      return fallback;
    }
  }

  private rolloverPeriods(state: PersistedState) {
    const today = getTodayKey();
    const month = getMonthKey();

    if (state.todayDate !== today) {
      if (state.todayBytes > 0 || state.todayRequests > 0) {
        const existingIdx = state.dailyHistory.findIndex((d) => d.date === state.todayDate);
        const entry: DailyHistoryEntry = {
          date: state.todayDate,
          bytes: state.todayBytes,
          requests: state.todayRequests,
        };
        if (existingIdx >= 0) {
          state.dailyHistory[existingIdx] = entry;
        } else {
          state.dailyHistory.push(entry);
        }
        state.dailyHistory = state.dailyHistory.slice(-14);
      }
      state.todayDate = today;
      state.todayBytes = 0;
      state.todayRequests = 0;
    }

    if (state.monthKey !== month) {
      state.monthKey = month;
      state.monthBytes = 0;
      state.monthRequests = 0;
      state.byResource = {};
    }
  }

  private savePersisted() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.persisted));
    } catch {
      // Ignore storage quota errors
    }
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private pushAlert(alert: Omit<AnomalyAlert, 'id' | 'timestamp'>) {
    const now = Date.now();
    const cooldownKey = `${alert.type}:${alert.severity}:${alert.resource || ''}`;
    const cooldownMs = alert.type === 'rate_spike' ? 60_000 : 5 * 60_000;

    if (this.lastAlertAt[cooldownKey] && now - this.lastAlertAt[cooldownKey] < cooldownMs) {
      return;
    }
    this.lastAlertAt[cooldownKey] = now;

    this.alerts = [
      {
        ...alert,
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        dismissed: false,
      },
      ...this.alerts,
    ].slice(0, 20);
  }

  public recordRequest(params: {
    url: string;
    method: string;
    status: number;
    bytes: number;
    durationMs: number;
  }) {
    const now = Date.now();
    this.rolloverPeriods(this.persisted);

    const resource = extractResourceName(params.url);
    const bytes = Math.max(0, Math.round(params.bytes));

    this.sessionBytes += bytes;
    this.sessionRequests += 1;

    this.persisted.todayBytes += bytes;
    this.persisted.todayRequests += 1;
    this.persisted.monthBytes += bytes;
    this.persisted.monthRequests += 1;

    const currentRes = this.persisted.byResource[resource] || { bytes: 0, requests: 0, lastSeen: now };
    this.persisted.byResource[resource] = {
      bytes: currentRes.bytes + bytes,
      requests: currentRes.requests + 1,
      lastSeen: now,
    };

    this.recentTimestamps.push(now);
    this.recentTimestamps = this.recentTimestamps.filter((ts) => now - ts <= 60_000);

    this.recentRequests = [
      {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        resource,
        method: params.method.toUpperCase(),
        status: params.status,
        bytes,
        durationMs: Math.round(params.durationMs),
      },
      ...this.recentRequests,
    ].slice(0, 60);

    this.evaluateAnomalies(resource, bytes);
    this.savePersisted();
    this.emit();
  }

  private evaluateAnomalies(resource: string, singleBytes: number) {
    const t = this.persisted.thresholds;
    const singleMB = singleBytes / (1024 * 1024);
    const todayMB = this.persisted.todayBytes / (1024 * 1024);
    const monthGB = this.persisted.monthBytes / (1024 * 1024 * 1024);

    if (this.recentTimestamps.length >= t.maxRequestsPerMinute) {
      this.pushAlert({
        severity: 'critical',
        type: 'rate_spike',
        resource,
        title: 'Pico anormal de requisições detectado',
        message: `${this.recentTimestamps.length} requisições ao banco no último minuto (limite configurado: ${t.maxRequestsPerMinute}/min). Último alvo: ${resource}.`,
      });
    }

    if (singleMB >= t.singleRequestWarningMB) {
      this.pushAlert({
        severity: 'warning',
        type: 'large_payload',
        resource,
        title: 'Consulta pesada detectada',
        message: `Uma única consulta em "${resource}" transferiu ${singleMB.toFixed(2)} MB (limite: ${t.singleRequestWarningMB} MB).`,
      });
    }

    if (todayMB >= t.dailyCriticalMB) {
      this.pushAlert({
        severity: 'critical',
        type: 'daily_quota',
        title: 'Consumo diário crítico de tráfego',
        message: `Este navegador já trafegou ${todayMB.toFixed(1)} MB hoje (limite crítico: ${t.dailyCriticalMB} MB/dia).`,
      });
    } else if (todayMB >= t.dailyWarningMB) {
      this.pushAlert({
        severity: 'warning',
        type: 'daily_quota',
        title: 'Consumo diário elevado de tráfego',
        message: `Este navegador já trafegou ${todayMB.toFixed(1)} MB hoje (aviso configurado: ${t.dailyWarningMB} MB/dia).`,
      });
    }

    if (monthGB >= t.monthlyLimitGB * 0.75) {
      this.pushAlert({
        severity: 'critical',
        type: 'monthly_quota',
        title: 'Consumo mensal próximo da cota gratuita',
        message: `Tráfego local acumulado no mês atingiu ${monthGB.toFixed(2)} GB de ${t.monthlyLimitGB} GB.`,
      });
    }
  }

  public getSnapshot(): MonitorSnapshot {
    const now = Date.now();
    this.rolloverPeriods(this.persisted);
    this.recentTimestamps = this.recentTimestamps.filter((ts) => now - ts <= 60_000);

    return {
      sessionBytes: this.sessionBytes,
      sessionRequests: this.sessionRequests,
      todayDate: this.persisted.todayDate,
      todayBytes: this.persisted.todayBytes,
      todayRequests: this.persisted.todayRequests,
      monthKey: this.persisted.monthKey,
      monthBytes: this.persisted.monthBytes,
      monthRequests: this.persisted.monthRequests,
      requestsLastMinute: this.recentTimestamps.length,
      byResource: { ...this.persisted.byResource },
      recentRequests: [...this.recentRequests],
      dailyHistory: [...this.persisted.dailyHistory],
      alerts: [...this.alerts],
      thresholds: { ...this.persisted.thresholds },
    };
  }

  public updateThresholds(partial: Partial<MonitorThresholds>) {
    this.persisted.thresholds = {
      ...this.persisted.thresholds,
      ...partial,
    };
    this.savePersisted();
    this.emit();
  }

  public dismissAlert(id: string) {
    this.alerts = this.alerts.map((a) => (a.id === id ? { ...a, dismissed: true } : a));
    this.emit();
  }

  public dismissAllAlerts() {
    this.alerts = this.alerts.map((a) => ({ ...a, dismissed: true }));
    this.emit();
  }

  public resetLocalStats() {
    const today = getTodayKey();
    const month = getMonthKey();
    this.sessionBytes = 0;
    this.sessionRequests = 0;
    this.recentTimestamps = [];
    this.recentRequests = [];
    this.alerts = [];
    this.lastAlertAt = {};
    this.persisted = {
      ...this.persisted,
      todayDate: today,
      todayBytes: 0,
      todayRequests: 0,
      monthKey: month,
      monthBytes: 0,
      monthRequests: 0,
      byResource: {},
      dailyHistory: [],
    };
    this.savePersisted();
    this.emit();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const supabaseMonitor = new SupabaseTrafficMonitor();

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(3)} GB`;
}

export const monitoredSupabaseFetch: typeof fetch = async (input, init) => {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const method =
    init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET') || 'GET';

  const response = await fetch(input, init);
  const durationMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;

  // Measure response size asynchronously without blocking or consuming the caller's stream
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader && !Number.isNaN(Number(contentLengthHeader))) {
    supabaseMonitor.recordRequest({
      url,
      method,
      status: response.status,
      bytes: Number(contentLengthHeader),
      durationMs,
    });
  } else {
    try {
      const cloned = response.clone();
      cloned
        .blob()
        .then((blob) => {
          supabaseMonitor.recordRequest({
            url,
            method,
            status: response.status,
            bytes: blob.size,
            durationMs,
          });
        })
        .catch(() => {
          supabaseMonitor.recordRequest({
            url,
            method,
            status: response.status,
            bytes: 0,
            durationMs,
          });
        });
    } catch {
      supabaseMonitor.recordRequest({
        url,
        method,
        status: response.status,
        bytes: 0,
        durationMs,
      });
    }
  }

  return response;
};
