import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ORDER_LIST_SELECT, ORDER_SELECT } from "@/lib/api/serviceOrderSelects";
import {
  ORDER_LIST_PAGE_SIZE,
  hasMoreToShow,
  nextVisibleCount,
  visibleSlice,
} from "@/lib/serviceOrders/listPaging";
import {
  displayFromSummary,
  getOrderDisplayStatus,
  summarizeOrderTime,
} from "@/lib/serviceOrders/displayStatus";
import type { TimeSession } from "@/lib/serviceOrders/timeSessions";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("consulta da lista de OS", () => {
  it("lista não traz a imagem da assinatura, só os metadados leves", () => {
    expect(ORDER_LIST_SELECT).not.toContain("signature_data_url");
    for (const column of [
      "service_order_id",
      "signed_by_name",
      "signed_by_role",
      "signature_path",
      "signed_at",
      "revoked_at",
    ]) {
      expect(ORDER_LIST_SELECT).toContain(column);
    }
  });

  it("detalhe continua trazendo a imagem da assinatura", () => {
    expect(ORDER_SELECT).toContain("signature_data_url");
  });

  it("lista e detalhe trazem os mesmos dados da OS fora da assinatura", () => {
    const withoutSignatures = (select: string) => select.slice(0, select.indexOf("signatures:"));
    expect(withoutSignatures(ORDER_LIST_SELECT)).toBe(withoutSignatures(ORDER_SELECT));
    expect(ORDER_LIST_SELECT).toContain("client_units!service_orders_client_unit_id_fkey(id, name, sector, city, state, cnpj");
  });

  it("só listServiceOrders usa a consulta leve", () => {
    const src = read("../api/serviceOrders.functions.ts");
    expect(src.match(/\.select\(ORDER_LIST_SELECT\)/g)).toHaveLength(1);
    const getOrder = src.slice(src.indexOf("export const getServiceOrder"));
    expect(getOrder.slice(0, 400)).toContain(".select(ORDER_SELECT)");
  });
});

describe("PDF baixado pela lista", () => {
  it.each([
    "../../components/ordens/ServiceOrderIslandRow.tsx",
    "../../components/app/ServiceOrderCard.tsx",
  ])("%s busca a OS completa antes de gerar o PDF", (path) => {
    const src = read(path);
    const call = src.indexOf("await downloadServiceOrderReportPdf({");
    expect(call).toBeGreaterThan(-1);
    const before = src.slice(Math.max(0, call - 400), call);
    expect(before).toContain("fetchFullOrder({ data: { id: order.id } })");
    expect(src.slice(call, call + 120)).toContain("order: fullOrder");
  });
});

describe("paginação incremental da lista de OS", () => {
  const items = Array.from({ length: 95 }, (_, i) => i);

  it("mostra 40 por vez e para no total", () => {
    expect(ORDER_LIST_PAGE_SIZE).toBe(40);
    expect(visibleSlice(items, ORDER_LIST_PAGE_SIZE)).toHaveLength(40);
    const second = nextVisibleCount(40, items.length);
    expect(second).toBe(80);
    expect(nextVisibleCount(second, items.length)).toBe(95);
    expect(hasMoreToShow(items.length, 80)).toBe(true);
    expect(hasMoreToShow(items.length, 95)).toBe(false);
  });

  it("lista menor que a página aparece inteira, sem botão", () => {
    expect(visibleSlice([1, 2, 3], ORDER_LIST_PAGE_SIZE)).toEqual([1, 2, 3]);
    expect(hasMoreToShow(3, ORDER_LIST_PAGE_SIZE)).toBe(false);
  });

  it("a tela calcula KPIs e filtros sobre a lista completa e só fatia ao desenhar", () => {
    const src = read("../../routes/_app.ordens.index.tsx");
    expect(src).toContain("computeKpis(periodOrders, financialMap)");
    expect(src).toContain("visibleSlice(filtered, visibleCount)");
    expect(src).toContain("visibleOrders.map(");
    expect(src).not.toContain("filtered.map((order) => (");
  });
});

describe("selo derivado recebido da lista", () => {
  let n = 0;
  const s = (p: Partial<TimeSession>): TimeSession =>
    ({
      id: `s${++n}`,
      service_order_id: "o1",
      technician_id: "t1",
      kind: "work",
      started_at: "2026-10-22T11:00:00Z",
      ended_at: null,
      end_reason: null,
      pause_reason: null,
      ...p,
    }) as TimeSession;

  it.each([
    ["Pausada", [s({ ended_at: "2026-10-22T12:00:00Z", end_reason: "pause", pause_reason: "almoco" })]],
    ["Finalizada pelo técnico", [s({ ended_at: "2026-10-22T12:00:00Z", end_reason: "finish" })]],
    ["Em execução", [s({})]],
  ])("resumo passado por prop dá o mesmo selo %s que o cálculo direto", (label, sessions) => {
    const viaProp = displayFromSummary("running", summarizeOrderTime(sessions));
    const direct = getOrderDisplayStatus({ status: "running" }, sessions);
    expect(viaProp).toEqual(direct);
    expect(viaProp.label.startsWith(label)).toBe(true);
  });

  it("a linha usa o resumo da prop e a lista o repassa", () => {
    const row = read("../../components/ordens/ServiceOrderIslandRow.tsx");
    expect(row).toContain("displayFromSummary(props.order.status, timeSummary)");
    expect(row).toContain("useOrderDisplayStatus(props.order)");
    expect(read("../../routes/_app.ordens.index.tsx")).toContain(
      "timeSummary={timeState?.[order.id] ?? null}",
    );
  });
});

describe("pacote inicial", () => {
  it.each([
    "../../components/app/PushPermissionGate.tsx",
    "../../components/app/NotificationSettings.tsx",
    "../../components/app/PushOptIn.tsx",
  ])("%s só carrega o Firebase sob demanda", (path) => {
    const src = read(path);
    expect(src).not.toMatch(/^import .*@\/lib\/push\/firebaseClient/m);
    expect(src).toContain('await import("@/lib/push/firebaseClient")');
  });

  it("cache padrão não refaz consultas ao voltar para a aba, exceto as de tempo real", () => {
    expect(read("../../router.tsx")).toMatch(/refetchOnWindowFocus: false/);
    expect(read("../../hooks/useServiceOrders.ts")).toMatch(/refetchOnWindowFocus: true/);
    expect(read("../../hooks/useTechnicianNotifications.ts")).toMatch(/refetchOnWindowFocus: true/);
  });
});
