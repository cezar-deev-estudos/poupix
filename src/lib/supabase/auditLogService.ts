import { getSupabaseClient } from './client';
import { AuditFinding, AuditReport } from '@/lib/financialAuditor';

export interface AuditLogEntry {
  id: string;
  userId?: string | null;
  periodKey: string;
  source: 'manual' | 'github_actions';
  status: 'ok' | 'warning';
  findingsCount: number;
  totalChecked: number;
  findings: AuditFinding[];
  createdAt: string;
}

export async function fetchRecentAuditLogs(limit: number = 10): Promise<AuditLogEntry[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  try {
    const { data, error } = await (supabase as any)
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];

    return data.map((row: any) => ({
      id: row.id,
      userId: row.user_id ?? null,
      periodKey: row.period_key || '',
      source: row.source === 'github_actions' ? 'github_actions' : 'manual',
      status: row.status === 'warning' ? 'warning' : 'ok',
      findingsCount: Number(row.findings_count) || 0,
      totalChecked: Number(row.total_checked) || 0,
      findings: Array.isArray(row.findings) ? row.findings : [],
      createdAt: row.created_at,
    }));
  } catch {
    return [];
  }
}

export async function saveAuditLog(
  userId: string,
  report: AuditReport,
  source: 'manual' | 'github_actions' = 'manual'
): Promise<AuditLogEntry | null> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return null;

  try {
    const { data, error } = await (supabase as any)
      .from('audit_logs')
      .insert({
        user_id: userId,
        period_key: report.periodKey,
        source,
        status: report.status,
        findings_count: report.findings.length,
        total_checked: report.totalTransactionsChecked,
        findings: report.findings,
      })
      .select()
      .single();

    if (error || !data) return null;

    return {
      id: data.id,
      userId: data.user_id,
      periodKey: data.period_key,
      source: data.source,
      status: data.status,
      findingsCount: Number(data.findings_count) || 0,
      totalChecked: Number(data.total_checked) || 0,
      findings: Array.isArray(data.findings) ? data.findings : [],
      createdAt: data.created_at,
    };
  } catch {
    return null;
  }
}
