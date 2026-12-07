import { getSupabaseClient } from './client';
import { ensureValidUUID } from './syncService';

export interface ReadOnlyViewer {
  id: string;
  ownerId: string;
  viewerId: string;
  viewerEmail: string;
  isActive: boolean;
  createdAt: string;
}

export async function listReadOnlyViewers(ownerId: string): Promise<ReadOnlyViewer[]> {
  const supabase = getSupabaseClient();
  if (!supabase || !ownerId) return [];

  const { data, error } = await (supabase as any)
    .from('account_viewers')
    .select('id, owner_id, viewer_id, viewer_email, is_active, created_at')
    .eq('owner_id', ensureValidUUID(ownerId))
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(data)) return [];

  return data.map((row: any) => ({
    id: String(row.id),
    ownerId: String(row.owner_id),
    viewerId: String(row.viewer_id),
    viewerEmail: String(row.viewer_email || ''),
    isActive: row.is_active !== false,
    createdAt: String(row.created_at || ''),
  }));
}

export async function addReadOnlyViewerByEmail(
  email: string
): Promise<{ ok: boolean; viewer?: ReadOnlyViewer; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: 'Cliente Supabase indisponível.' };

  const { data, error } = await (supabase as any).rpc('add_readonly_viewer_by_email', {
    p_email: email.trim().toLowerCase(),
  });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Erro ao adicionar acesso somente leitura. Verifique se o SQL foi executado no Supabase.',
    };
  }

  if (!data?.ok) {
    return { ok: false, error: data?.error || 'Não foi possível vincular este e-mail.' };
  }

  const v = data.viewer;
  return {
    ok: true,
    viewer: v
      ? {
          id: String(v.id),
          ownerId: String(v.owner_id),
          viewerId: String(v.viewer_id),
          viewerEmail: String(v.viewer_email || email.trim().toLowerCase()),
          isActive: v.is_active !== false,
          createdAt: String(v.created_at || new Date().toISOString()),
        }
      : undefined,
  };
}

export async function toggleReadOnlyViewer(id: string, isActive: boolean): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await (supabase as any)
    .from('account_viewers')
    .update({ is_active: isActive })
    .eq('id', id);

  return !error;
}

export async function removeReadOnlyViewer(id: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await (supabase as any)
    .from('account_viewers')
    .delete()
    .eq('id', id);

  return !error;
}
