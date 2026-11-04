# CNPJ da unidade no cabeçalho da OS (só exibição)

## Situação atual (conferida no código)
- Cabeçalho do detalhe (`src/routes/_app.ordens.$id.tsx`, linhas ~360–362): campo "Cliente" mostra `order.client.cnpj` formatado com `maskCNPJ`. Campo "Unidade" mostra nome + cidade/UF, sem CNPJ.
- A consulta da OS (`ORDER_SELECT` em `src/lib/api/serviceOrders.functions.ts`, linha 23) **já traz** `client_units.cnpj`, e o tipo `ClientUnitLite` já tem `cnpj`. Não precisa mudar consulta nem servidor.

## Regra exata
Uma função pura nova, `getOrderHeaderCnpj(order)`, em `src/lib/serviceOrders/headerCnpj.ts`:
1. Unidade selecionada com CNPJ → `{ label: "CNPJ", value: maskCNPJ(unit.cnpj), source: "unit" }`.
2. Senão, cliente com CNPJ → `{ label: "CNPJ (cliente)", value: maskCNPJ(client.cnpj), source: "client" }`.
3. Senão → `null` (nada exibido).

CNPJ vazio/só espaços conta como ausente. No cabeçalho, o campo "Cliente" mostra `Nome · {label} {value}`.

## Fallback recomendado: CNPJ do cliente com rótulo "CNPJ (cliente)"
- 47 OS sem unidade + 1 com unidade sem CNPJ: esconder o CNPJ apagaria uma informação que hoje aparece e que o escritório usa para faturar.
- O rótulo diferente evita confundir com o CNPJ da filial, que era o problema relatado.
- Nada some do cadastro nem do banco.

## Lugares que mostram CNPJ/cabeçalho — mudam ou não
| Lugar | Mostra CNPJ hoje? | Muda? |
|---|---|---|
| Cabeçalho do detalhe da OS (computador e celular, mesmo componente) | CNPJ do cliente | **Sim** |
| Lista de OS (ServiceOrderIslandRow, celular e computador), ServiceOrderCard, TechnicianOrderCard | Não mostram CNPJ | Não |
| PDF / impressão / download da OS (`ServiceOrderReportDocument`, usado por `/ordens/$id/imprimir`) | Componente separado. Já mostra os dois: "CNPJ da empresa" (cliente) e "CNPJ da unidade" | **Não** — não usa o mesmo componente e já está correto |
| Relatórios (ReportOrdersTable, ManagerialReportDocument) | Mostram os dois CNPJs separados | Não |
| Cadastro de clientes/unidades | — | Não |

## Arquivos
- `src/lib/serviceOrders/headerCnpj.ts` (novo, puro)
- `src/lib/serviceOrders/headerCnpj.test.ts` (novo)
- `src/routes/_app.ordens.$id.tsx` (só a linha do CNPJ no campo "Cliente")

Sem migration, sem mudança de consulta, permissões ou banco; nenhuma escrita no banco.

## Testes Vitest
- Unidade com CNPJ (fixture #1265): `98248644004780` → "CNPJ 98.248.644/0047-80", fonte unidade, mesmo com cliente tendo CNPJ.
- Unidade sem CNPJ → "CNPJ (cliente) 98.248.644/0001-06".
- OS sem unidade → CNPJ do cliente com rótulo "(cliente)".
- Sem unidade e cliente sem CNPJ → `null`.
- Formatação: só dígitos e já mascarado dão o mesmo resultado; CNPJ vazio/espaços = ausente.

## Riscos
- Baixo: muda uma linha visual. Se uma unidade tiver CNPJ errado no cadastro, ele passa a aparecer no cabeçalho (antes ficava oculto).
- Após "Editar unidade", o cabeçalho atualiza junto com a OS recarregada (mesmo fluxo de hoje).

## Perguntas em aberto
1. Fallback: "CNPJ (cliente)" (recomendado) ou não mostrar nada?
2. O CNPJ deve ficar no campo "Cliente" (como hoje) ou passar para o campo "Unidade"? Proposta: manter em "Cliente" para não mexer no layout.
