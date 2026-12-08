import { getSupabaseClient } from './client';
import { ensureValidUUID } from './syncService';

export interface CashflowBaselinePoint {
  periodKey: string; // YYYY-MM
  label: string;     // "Jan/27"
  accumulatedBalance: number;
  netFlow: number;
}

export interface CashflowBaseline {
  id: string;
  userId: string;
  year: number;
  title: string;
  points: CashflowBaselinePoint[];
  createdAt: string;
}

export async function fetchCashflowBaselines(userId: string): Promise<CashflowBaseline[]> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return [];

  const { data, error } = await (supabase as any)
    .from('cashflow_baselines')
    .select('id, user_id, year, title, points, created_at')
    .eq('user_id', ensureValidUUID(userId))
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(data)) return [];

  return data.map((row: any) => ({
    id: String(row.id),
    userId: String(row.user_id),
    year: Number(row.year),
    title: String(row.title || ''),
    points: Array.isArray(row.points) ? row.points : [],
    createdAt: String(row.created_at || ''),
  }));
}

export async function saveCashflowBaseline(
  userId: string,
  year: number,
  title: string,
  points: CashflowBaselinePoint[]
): Promise<{ ok: boolean; baseline?: CashflowBaseline; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return { ok: false, error: 'Supabase não conectado.' };

  const { data, error } = await (supabase as any)
    .from('cashflow_baselines')
    .insert({
      user_id: ensureValidUUID(userId),
      year,
      title: title.trim() || `Projeção ${year}`,
      points,
    })
    .select('id, user_id, year, title, points, created_at')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message || 'Erro ao salvar projeção congelada. Verifique se o SQL foi executado no Supabase.',
    };
  }

  return {
    ok: true,
    baseline: {
      id: String(data.id),
      userId: String(data.user_id),
      year: Number(data.year),
      title: String(data.title),
      points: Array.isArray(data.points) ? data.points : [],
      createdAt: String(data.created_at),
    },
  };
}

export async function deleteCashflowBaseline(id: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await (supabase as any)
    .from('cashflow_baselines')
    .delete()
    .eq('id', id);

  return !error;
}
