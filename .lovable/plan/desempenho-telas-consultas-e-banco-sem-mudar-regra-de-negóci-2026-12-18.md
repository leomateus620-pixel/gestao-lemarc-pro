# Desempenho: telas, consultas e banco (sem mudar regra de negócio)

## Situação atual (conferida no código e no banco, só leitura)
- `listServiceOrders` usa o mesmo `ORDER_SELECT` de `getServiceOrder`, incluindo `signature_data_url` (`src/lib/api/serviceOrders.functions.ts`, l.14–33 e 180–189).
- `new QueryClient()` sem `defaultOptions` (`src/router.tsx`, l.6).
- Consultas em série confirmadas em `/ordens` (4 + 1), `/dashboard`, `/colaboradores`, `/clientes` e `/ordens/$id/imprimir` (3, duplicadas em dois componentes).
- `listServiceOrderFinancialSummaries` faz `select("*")`; a lista só lê `service_order_id`, `total_labor_minutes` e `grand_total_cents`.
- Cada `ServiceOrderIslandRow` chama `useOrderDisplayStatus`; `OrdensList` renderiza todas as linhas.
- Nenhum dos 5 índices pedidos existe hoje (consulta em `pg_indexes`).

## Dois achados que mudam o escopo proposto
1. **PDF baixado pela lista usa a OS da lista.** `ServiceOrderIslandRow.tsx` (l.858–869) e `ServiceOrderCard.tsx` (l.333–346) passam o `order` da listagem para `downloadServiceOrderReportPdf`, que desenha `signature_data_url`. Só tirar a imagem da lista faria o PDF baixado pela lista sair **sem assinatura**. O plano corrige isso (item 1).
2. **Firebase entra no pacote inicial por três arquivos.** Além de `PushPermissionGate`, `NotificationSettings` (montado em `AppShell.tsx`, l.154) e `PushOptIn` importam `firebaseClient` de forma estática. Mudar só o `PushPermissionGate` não tira o Firebase do pacote inicial; o plano cobre os três (item 6).

## 1. Lista de OS sem a imagem da assinatura (P0)
- `serviceOrders.functions.ts`: novo `ORDER_LIST_SELECT`, igual ao `ORDER_SELECT` exceto o bloco de assinaturas, que fica com `id, service_order_id, signed_by_name, signed_by_role, signature_path, signed_at, revoked_at`. Usado só em `listServiceOrders`. `normalize` continua o mesmo; `signature.signature_data_url` vem `null` na lista (o tipo já aceita `null`).
- `getServiceOrder`, criação, edição e demais retornos seguem com `ORDER_SELECT` completo.
- Download de PDF pela lista (`useOrderPdfDownload` em `ServiceOrderIslandRow.tsx` e `OrderPdfButton` em `ServiceOrderCard.tsx`): antes de gerar, buscar a OS completa com `getServiceOrder` (em paralelo com financeiro e materiais que já são buscados ali) e usar essa OS no PDF. Resultado do PDF idêntico ao de hoje.
- `SignatureBlock`, `FinalizeServiceOrderDialog` e a tela de impressão já usam a OS do detalhe (`getServiceOrder`): não mudam.

## 2. Consultas em paralelo (P0)
- `src/hooks/useServiceOrders.ts` e `src/hooks/useClients.ts`: extrair fábricas de `queryOptions` (mesmas chaves e `staleTime` de hoje) e manter os hooks atuais como atalhos, para não quebrar outros usos.
- Novos hooks agregadores com `useSuspenseQueries`:
  - `/ordens`: OS + resumos financeiros + clientes + unidades (4 em paralelo); `useRunningOrderTimeStateQuery` já é não-bloqueante e continua assim.
  - `/dashboard` técnico: OS + técnicos em paralelo (notificações continuam não-bloqueantes).
  - `/dashboard` admin: OS bloqueante; tempo dos técnicos das OS recentes vira `useQuery` com esqueleto só nesse cartão. KPIs e cartões aparecem antes.
  - `/colaboradores`: técnicos + OS + histórico de horas em paralelo.
  - `/clientes`: clientes + unidades + OS em paralelo.
  - `/ordens/$id/imprimir`: OS + financeiro + anexos de materiais em paralelo, num hook único usado pelos dois componentes da rota (`PrintActions` e o documento).
- Resumo financeiro continua exigindo admin no servidor; onde hoje a consulta só roda para admin, o paralelo preserva a mesma condição.

## 3. Cache padrão (P1)
- `src/router.tsx`: `defaultOptions.queries = { staleTime: 30_000, gcTime: 5 * 60_000, refetchOnWindowFocus: false }`.
- Continuam atualizando ao voltar para a aba (já declarado ou passa a ser declarado):
  - `useRunningOrderTimeStateQuery` (já explícito, mais intervalo de 30 s);
  - `order-time-sessions` em `ServiceOrderTimeControl.tsx` e `_app.ordens.$id.tsx` (já explícitos);
  - `useTechnicianNotifications.ts` — hoje depende do padrão; passo a declarar `refetchOnWindowFocus: true` para o técnico não deixar de ver "Uma OS foi vinculada a você" ao reabrir o app.
- Consultas com `staleTime: 0` explícito (finalização, revisão de horas) ficam como estão.
- Não toca em timeouts de login, sessão de 30 dias nem checagem de versão.

## 4. Lista de OS mais leve (P1)
- `ServiceOrderIslandRow`: nova prop opcional `timeSummary`. Com a prop, usa `displayFromSummary(order.status, timeSummary)`; sem ela, mantém `useOrderDisplayStatus` (uso isolado). A variável `displayStatus` e o repasse a `OrderStatusCluster` nos blocos desktop e celular ficam iguais (o teste de contrato do bloco celular continua valendo).
- Para não chamar hook de forma condicional: separar em um componente interno que recebe `displayStatus` pronto e um invólucro fino que resolve prop ou hook.
- `OrdensList`: passa `timeState?.[order.id]` para cada linha; mostra 40 linhas e botão "Carregar mais" (+40), com contador "Mostrando X de Y". KPIs, busca, filtros, ordenação, "Em campo" e contadores continuam sobre a lista completa. Ao mudar filtro, busca ou período, volta para 40.

## 5. Resumo financeiro enxuto (P1)
- `financials.functions.ts`, `listServiceOrderFinancialSummaries`: trocar `select("*")` pelas colunas que `normalizeFinancials` lê (sem `created_at`/`updated_at`). Mantém o formato `OrderFinancials`, então nenhum consumidor muda. Ganho pequeno; o maior ganho da tela vem dos itens 1, 2 e 4.

## 6. Firebase fora do pacote inicial (P2)
- `PushPermissionGate.tsx`, `NotificationSettings.tsx`, `PushOptIn.tsx`: trocar o import estático por `await import("@/lib/push/firebaseClient")` dentro das funções que ativam o push (permissão já concedida no carregamento, ou toque do usuário). `pushStatus.ts` (sem Firebase) continua estático.
- Comportamento igual: ativação silenciosa quando já concedido, janelas e sino inalterados.

## 7. Migration só de índices (P2)
Uma migration, apenas `CREATE INDEX IF NOT EXISTS`:
- `service_order_time_sessions (technician_id)`
- `service_order_time_sessions (kind, service_order_id, started_at)`
- `service_order_attachments (technician_id)`
- `notification_delivery_log (service_order_id)`
- `service_order_team_requests (service_order_id)`

Tabelas pequenas (centenas de linhas): criação instantânea, sem bloqueio perceptível. Sem dados de teste, sem comando destrutivo.

**RLS fica fora desta entrega (recomendação).** Trocar `auth.uid()` por `(select auth.uid())` exige `ALTER POLICY` em dezenas de regras de acesso (clientes, unidades, financeiro, horas, anexos, push). Não é aditivo e qualquer erro de transcrição muda permissão. Com tabelas deste tamanho o ganho é marginal. Proponho tratar em etapa própria, com comparação regra a regra, se você quiser.

## O que não muda
Permissões (admin/operador/técnico), selo "Finalizada pelo técnico" e "Pausada" (desktop e celular), CNPJ da unidade no cabeçalho, ações de equipe e cronômetros, apuração e valores, notificações, conteúdo do PDF/impressão, login e sessão. Nenhuma escrita de dados no banco.

## Testes e validação
- Vitest novos:
  - contrato do `ORDER_LIST_SELECT`: não contém `signature_data_url`, contém os campos leves; `ORDER_SELECT` continua contendo a imagem;
  - contrato do download pela lista: os dois botões buscam a OS completa antes de gerar o PDF;
  - paginação pura (`visibleSlice`/reset ao mudar filtro) e KPIs calculados sobre a lista completa;
  - `ServiceOrderIslandRow` com `timeSummary` → mesmos rótulos ("Pausada", "Finalizada pelo técnico") que pelo hook;
  - contrato: nenhum import estático de `firebaseClient` nos três componentes.
- Testes existentes (217/218; a falha antiga de Leitos Aramados é separada), typecheck e build de produção.
- Conferência na tela de pré-visualização, só leitura: tamanho da resposta da lista antes/depois, ordem das requisições nas 5 rotas, selo nos dois layouts, PDF baixado pela lista com assinatura.

## Riscos
- PDF pela lista ganha uma busca extra (uma OS) antes de gerar: alguns décimos de segundo, em troca de ~16 MB a menos em cada abertura de lista.
- Com `refetchOnWindowFocus: false`, listas abertas podem ficar até 30 s+ defasadas ao voltar para a aba; os selos de execução continuam atualizando (30 s e foco). Ações do app já invalidam as listas.
- "Carregar mais" muda o hábito de rolar a lista inteira; a busca e os filtros continuam encontrando qualquer OS.
- Algum outro consumidor de `["service-orders"]` que leia a imagem: procurei e só os dois downloads usam; os testes de contrato protegem.

## Perguntas em aberto
1. RLS: confirma deixar fora desta entrega (recomendado) ou quer incluir mesmo assim?
2. Paginação: 40 por vez com "Carregar mais" está bom, ou prefere outro número?
