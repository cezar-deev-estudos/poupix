import { NextRequest, NextResponse } from 'next/server';

interface ChatHistoryItem {
  role: 'user' | 'model';
  text: string;
}

interface AiAuditorRequestBody {
  question: string;
  history?: ChatHistoryItem[];
  context: {
    mode?: 'all' | 'monthly' | 'annual';
    periodKey: string;
    totalTransactionsChecked?: number;
    accountsSummary?: Array<{ name: string; type: string; balance: number }>;
    yearlySummary?: Array<{
      year: number;
      income: number;
      expense: number;
      investment: number;
      balance: number;
      txCount: number;
    }>;
    monthlySummary?: Array<{
      month: string;
      income: number;
      expense: number;
      investment: number;
      balance: number;
      txCount: number;
    }>;
    categoriesAnnualSummary?: Array<{ name: string; type: string; total: number }>;
    auditStatus: string;
    auditFindings: Array<{ title: string; description: string; amount?: number; date?: string }>;
    transactions?: Array<{
      date: string;
      desc: string;
      amount: number;
      type: string;
      paid: boolean;
      origin: string;
      category: string;
      notes?: string;
    }>;
  };
}

const SYSTEM_INSTRUCTION = `Você é o Agente Investigador Financeiro do Poupix PRO.
Sua missão é ajudar o usuário a investigar divergências de saldo, duplicidades, faturas de cartão de crédito e padrões de gastos/planejamento (tanto no modo Mensal quanto no modo Anual).

Regras obrigatórias:
1. Responda sempre em Português do Brasil (pt-BR), de forma clara, objetiva e estruturada em tópicos Markdown.
2. Use EXCLUSIVAMENTE os números presentes no contexto JSON fornecido. Nunca invente transações ou valores.
3. Classificação estrita de tipos ao analisar gastos/despesas:
   - Considere APENAS itens com type === "expense" como gastos reais.
   - NUNCA inclua receitas (type === "income") ou transferências entre contas (type === "transfer") em rankings ou somas de gastos.
   - NUNCA inclua "Pagamento de Fatura" em rankings ou somas de gastos (pois as compras individuais do cartão já constam no contexto; incluir o pagamento da fatura geraria dupla contagem).
4. Quando mode === "annual" ou mode === "all", use yearlySummary, monthlySummary, categoriesAnnualSummary, accountsSummary e auditFindings para analisar o planejamento geral ou anual, comparar anos, apontar meses no vermelho, maiores categorias e duplicidades encontradas.
5. Quando o usuário informar um saldo real do banco e pedir para achar a diferença:
   - Calcule a diferença exata (Saldo Poupix - Saldo Real).
   - Procure lançamentos individuais ou combinações simples de 2 lançamentos que somem exatamente essa diferença.
   - Aponte data, descrição, conta e valor exato dos itens suspeitos.
6. Destaque valores em reais no formato R$ 1.234,56.
7. Seja direto e prático: diga exatamente qual lançamento ou mês revisar, editar ou excluir.`;

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !apiKey.trim()) {
      return NextResponse.json(
        {
          error:
            'Chave GEMINI_API_KEY não configurada no servidor. Crie uma chave gratuita em aistudio.google.com/apikey, adicione GEMINI_API_KEY=sua_chave no arquivo .env.local (e nas variáveis de ambiente da Vercel) e reinicie o servidor.',
          missingKey: true,
        },
        { status: 400 }
      );
    }

    const body = (await req.json()) as AiAuditorRequestBody;
    const question = (body.question || '').trim();
    if (!question) {
      return NextResponse.json({ error: 'Digite uma pergunta para investigar.' }, { status: 400 });
    }

    const compactContext = JSON.stringify(body.context || {});
    const historyContents = (body.history || []).slice(-6).map(item => ({
      role: item.role === 'model' ? 'model' : 'user',
      parts: [{ text: item.text }],
    }));

    const scopeLabel =
      body.context?.mode === 'all'
        ? 'GERAL (TODOS OS PERÍODOS)'
        : body.context?.mode === 'annual'
        ? 'DO ANO'
        : 'DO MÊS';
    const userPrompt = `CONTEXTO FINANCEIRO ${scopeLabel} (${body.context?.periodKey || 'atual'}):\n${compactContext}\n\nPERGUNTA DO USUÁRIO:\n${question}`;

    const modelName = 'gemini-3.5-flash-lite';
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          ...historyContents,
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1200,
        },
      }),
    });

    const data = await geminiRes.json();

    if (!geminiRes.ok) {
      const apiMsg = data?.error?.message || `Erro HTTP ${geminiRes.status} na API do Gemini.`;
      return NextResponse.json({ error: apiMsg }, { status: geminiRes.status });
    }

    const answerText =
      data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('')?.trim() ||
      'Não foi possível gerar uma resposta. Tente reformular a pergunta.';

    const usage = data?.usageMetadata || {};

    return NextResponse.json({
      answer: answerText,
      usage: {
        promptTokens: Number(usage.promptTokenCount) || 0,
        outputTokens: Number(usage.candidatesTokenCount) || 0,
        totalTokens: Number(usage.totalTokenCount) || 0,
      },
      model: modelName,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro interno ao consultar o Agente de IA.' },
      { status: 500 }
    );
  }
}
