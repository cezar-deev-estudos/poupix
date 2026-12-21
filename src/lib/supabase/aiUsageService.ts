import { getSupabaseClient } from './client';

export interface AiUsageLogEntry {
  id: string;
  model: string;
  scope: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  createdAt: string;
}

export interface AiUsageSummary {
  todayTokens: number;
  todayRequests: number;
  monthTokens: number;
  monthRequests: number;
  totalTokens: number;
  totalRequests: number;
  totalPromptTokens: number;
  totalOutputTokens: number;
  recentLogs: AiUsageLogEntry[];
}

export async function logAiUsage(params: {
  userId: string;
  model: string;
  scope: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !params.userId) return false;

  try {
    const { error } = await (supabase as any).from('ai_usage_logs').insert({
      user_id: params.userId,
      model: params.model,
      scope: params.scope,
      prompt_tokens: params.promptTokens,
      output_tokens: params.outputTokens,
      total_tokens: params.totalTokens,
    });
    return !error;
  } catch {
    return false;
  }
}

export async function fetchAiUsageSummary(): Promise<AiUsageSummary> {
  const empty: AiUsageSummary = {
    todayTokens: 0,
    todayRequests: 0,
    monthTokens: 0,
    monthRequests: 0,
    totalTokens: 0,
    totalRequests: 0,
    totalPromptTokens: 0,
    totalOutputTokens: 0,
    recentLogs: [],
  };

  const supabase = getSupabaseClient();
  if (!supabase) return empty;

  try {
    const { data, error } = await (supabase as any)
      .from('ai_usage_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error || !Array.isArray(data)) return empty;

    const now = new Date();
    const todayPrefix = now.toISOString().slice(0, 10);
    const monthPrefix = now.toISOString().slice(0, 7);

    let todayTokens = 0;
    let todayRequests = 0;
    let monthTokens = 0;
    let monthRequests = 0;
    let totalTokens = 0;
    let totalPromptTokens = 0;
    let totalOutputTokens = 0;

    const logs: AiUsageLogEntry[] = data.map((row: any) => {
      const prompt = Number(row.prompt_tokens) || 0;
      const output = Number(row.output_tokens) || 0;
      const total = Number(row.total_tokens) || prompt + output;
      const createdAt = String(row.created_at || '');

      totalTokens += total;
      totalPromptTokens += prompt;
      totalOutputTokens += output;

      if (createdAt.startsWith(todayPrefix)) {
        todayTokens += total;
        todayRequests++;
      }
      if (createdAt.startsWith(monthPrefix)) {
        monthTokens += total;
        monthRequests++;
      }

      return {
        id: row.id,
        model: row.model || 'gemini-3.5-flash-lite',
        scope: row.scope || 'all',
        promptTokens: prompt,
        outputTokens: output,
        totalTokens: total,
        createdAt,
      };
    });

    return {
      todayTokens,
      todayRequests,
      monthTokens,
      monthRequests,
      totalTokens,
      totalRequests: logs.length,
      totalPromptTokens,
      totalOutputTokens,
      recentLogs: logs.slice(0, 5),
    };
  } catch {
    return empty;
  }
}
