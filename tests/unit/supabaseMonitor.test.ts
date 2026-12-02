import { describe, it, expect, beforeEach } from 'vitest';
import {
  SupabaseTrafficMonitor,
  extractResourceName,
  formatBytes,
} from '@/lib/supabase/supabaseMonitor';

describe('supabaseMonitor - Traffic & Anomaly Engine', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
    }
  });

  it('extracts clean resource labels for REST, RPC, Auth, Functions and Storage URLs', () => {
    expect(extractResourceName('https://abc.supabase.co/rest/v1/transactions?select=*')).toBe(
      'transactions (*)'
    );
    expect(extractResourceName('https://abc.supabase.co/rest/v1/rpc/get_db_usage_stats')).toBe(
      'rpc:get_db_usage_stats'
    );
    expect(extractResourceName('https://abc.supabase.co/auth/v1/token?grant_type=refresh_token')).toBe(
      'auth:token'
    );
    expect(extractResourceName('https://abc.supabase.co/storage/v1/object/receipts/1.jpg')).toBe(
      'storage'
    );
  });

  it('formats byte sizes across B, KB, MB and GB', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB');
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.500 GB');
  });

  it('accumulates session, daily, monthly and per-resource traffic accurately', () => {
    const monitor = new SupabaseTrafficMonitor('test_monitor_acc');

    monitor.recordRequest({
      url: 'https://abc.supabase.co/rest/v1/transactions?select=*',
      method: 'GET',
      status: 200,
      bytes: 102400,
      durationMs: 120,
    });
    monitor.recordRequest({
      url: 'https://abc.supabase.co/rest/v1/rpc/get_db_usage_stats',
      method: 'POST',
      status: 200,
      bytes: 2048,
      durationMs: 85,
    });

    const snap = monitor.getSnapshot();
    expect(snap.sessionRequests).toBe(2);
    expect(snap.sessionBytes).toBe(104448);
    expect(snap.todayRequests).toBe(2);
    expect(snap.monthBytes).toBe(104448);
    expect(snap.byResource['transactions (*)'].bytes).toBe(102400);
    expect(snap.byResource['rpc:get_db_usage_stats'].requests).toBe(1);
    expect(snap.recentRequests[0].resource).toBe('rpc:get_db_usage_stats');
  });

  it('triggers anomaly alerts for large payloads and daily quota thresholds and supports dismissal', () => {
    const monitor = new SupabaseTrafficMonitor('test_monitor_alerts');
    monitor.updateThresholds({
      singleRequestWarningMB: 1,
      dailyWarningMB: 2,
      dailyCriticalMB: 5,
    });

    monitor.recordRequest({
      url: 'https://abc.supabase.co/rest/v1/transactions?select=*',
      method: 'GET',
      status: 200,
      bytes: 2.5 * 1024 * 1024,
      durationMs: 450,
    });

    const snap = monitor.getSnapshot();
    const types = snap.alerts.map((a) => a.type);
    expect(types).toContain('large_payload');
    expect(types).toContain('daily_quota');

    monitor.dismissAllAlerts();
    expect(monitor.getSnapshot().alerts.every((a) => a.dismissed)).toBe(true);

    monitor.resetLocalStats();
    const resetSnap = monitor.getSnapshot();
    expect(resetSnap.sessionBytes).toBe(0);
    expect(resetSnap.todayBytes).toBe(0);
    expect(resetSnap.monthBytes).toBe(0);
    expect(resetSnap.recentRequests).toHaveLength(0);
  });
});
