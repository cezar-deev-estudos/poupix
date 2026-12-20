---
trigger: always_on
---

# GEMINI.md - Poupix PRO Directives

> Este arquivo define o protocolo de atuação do agente no Poupix PRO.

---

## 🛑 REGRAS DE OURO & PROTOCOLO MANDATÓRIO

1. **AUTORIZAÇÃO DE PLANO ÚNICA, CHECKLIST DE ETAPAS & EXECUÇÃO 100% AUTÔNOMA (MODO TURBO)**:
   - O assistente deve apresentar o plano e os arquivos a serem modificados antes de iniciar a implementação.
   - **Checklist Interativo Obrigatório**: Imediatamente após a aprovação do plano, o assistente DEVE OBRIGATORIAMENTE emitir o checklist de etapas interativo (`update_steps`) com títulos claros, atualizando em tempo real cada fase (`in_progress` -> `done`).
   - **APÓS APROVAÇÃO DO PLANO PELO USUÁRIO, O ASSISTENTE DEVE EXECUTAR TUDO ATÉ O FINAL DE FORMA 100% AUTÔNOMA, SEM PARAR PARA FAZER PERGUNTAS, PEDIR AUTORIZAÇÃO INTERMEDIÁRIA OU CONFIRMAÇÃO DE LEITURA/EDIÇÃO.**
   - Fica terminantemente proibido interromper a implementação com perguntas desnecessárias. Faça o trabalho de ponta a ponta, rode os testes (`npm run test`), valide o build (`npm run build`) e apresente o resultado concluído.

2. **PROIBIÇÃO ESTRITA DE COMMITS E PUSHES/DEPLOY AUTOMÁTICOS**:
   - **NUNCA FAZER `git commit`, `git push` OU MERGE EM `main`/`develop` AUTOMATICAMENTE**.
   - O assistente deve apenas implementar no código local, testar (`npm run test`) e validar o build (`npm run build`).
   - Apresentar o resultado final ao usuário e **AGUARDAR AUTORIZAÇÃO EXPRESSA E INDIVIDUAL** caso o usuário queira que seja feito o commit ou o deploy.

3. **PERSISTÊNCIA OBRIGATÓRIA EM TABELAS/CAMPOS DO SUPABASE (REGRA DE OURO)**:
   - **TUDO DEVE SER ARMAZENADO EM TABELAS OU COLUNAS REAIS NO SUPABASE**. Não use nenhuma outra forma (nem apenas `localStorage`, nem metadados improvisados).
   - **Geração Obrigatória de SQL para o Usuário**: Se o assistente não tiver acesso direto para executar DDL (criar tabelas ou campos no Supabase), **DEVE OBRIGATORIAMENTE GERAR O SCRIPT SQL COMPLETO** (com tabelas, tipos, foreign keys, índices e políticas de RLS) e fornecer para o usuário rodar no SQL Editor do Supabase.
   - O código da aplicação deve interagir diretamente com essas tabelas/colunas reais no banco de dados.

4. **VERIFICAÇÃO PRÉVIA DE DEPLOY EM PRODUÇÃO (REGRA DE OURO)**:
   - Sempre que o usuário reportar qualquer problema, inconsistência ou comportamento anômalo em ambiente publicado (ex: link Vercel), o assistente DEVE OBRIGATORIAMENTE verificar antes se as últimas correções ou alterações locais já foram commitadas e enviadas para deploy em produção (`git status`, commits pendentes) para esclarecer de imediato se o problema em questão já foi solucionado localmente e aguarda apenas o deploy.

5. **BLINDAGEM ANTI-LOOP INFINITO & PROTEÇÃO DE COTAS (REGRA DE OURO)**:
   - Todo fluxo de sincronização contínua com Supabase ou bancos na nuvem DEVE possuir três travas obrigatórias:
     a) **Circuit Breaker (Disjuntor)**: Limitar a taxa máxima de requisições de sincronização por minuto (ex: máx 15 req/min). Se ultrapassar, interromper o envio automático temporariamente para não estourar cotas.
     b) **Bloqueio de Eco do Realtime**: Ao realizar mutação local, silenciar e descartar eventos recebidos via WebSocket/Realtime (`postgres_changes`) por pelo menos 15 segundos para impedir loops infinitos de ping-pong (enviar ➔ banco avisar ➔ app baixar tudo ➔ reenviar).
     c) **Throttle de Leitura**: Manter intervalo mínimo prudente (mínimo de 30 a 45 segundos) entre buscas completas automáticas do banco, permitindo bypass apenas em cliques manuais explícitos do usuário ("Baixar da Nuvem").

6. **PROTEÇÃO ANTI-HIBERNAÇÃO DO SUPABASE (KEEP-ALIVE OBRIGATÓRIO)**:
   - Em todo projeto com Supabase (plano gratuito), é **obrigatório** ter configurado o workflow do GitHub Actions `.github/workflows/supabase-keep-alive.yml` agendado via cron (ex: 3 vezes por semana) para pingar o banco e zerar o contador de inatividade de 7 dias, garantindo que o banco nunca seja pausado.

7. **No Native Dialogs**:
   - Nunca usar `window.alert()`, `window.confirm()` ou `window.prompt()`. Usar modais customizados do app.

8. **Sincronização Obsidian**:
   - Manter a base de conhecimento `knowledge_obsidian/poupix/` sempre atualizada.

9. **FEEDBACK TÉCNICO DUAL OBRIGATÓRIO & TRILHA DE APRENDIZADO (REGRA MASTER)**:
   - Sempre que desenvolver uma funcionalidade ou corrigir um problema, incluir ao final da resposta **dois blocos separados** (com espaçamento visual claro entre eles) e estruturados em **tópicos/bolinhas** (nunca texto corrido em bloco único), usando terminologia atual de mercado:
     - **### Feedback Engenheiro de Software**: tópicos com o conceito técnico/arquitetural aplicado; caso não haja contexto relevante, informar brevemente que não existe contexto.
     - **### Feedback Engenheiro de IA**: tópicos com o conceito de IA aplicado ou paralelo com engenharia de IA; caso não haja contexto relevante, informar brevemente que não existe contexto.
   - **Catálogo de Aprendizado (Obsidian)**: sempre que um conceito **novo** (ainda não listado) aparecer nesses feedbacks, registrar o título e 1 linha curta nos arquivos separados (sem duplicar títulos já existentes):
     - `c:\CSC_Dev\Projetos-Ativos\knowledge_obsidian\poupix\Trilha - Engenharia de Software.md`
     - `c:\CSC_Dev\Projetos-Ativos\knowledge_obsidian\poupix\Trilha - Engenharia de IA.md`
