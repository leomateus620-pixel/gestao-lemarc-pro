import { queryOptions, useQuery, useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listAllUnits, listClientsFull } from "@/lib/api/clients.functions";
import { allUnitsQueryOptions, clientsFullQueryOptions } from "@/hooks/useClients";
import { listClients, listServiceOrders, listTechnicians } from "@/lib/api/serviceOrders.functions";
import {
  listServiceOrderFinancialSummaries,
  listTechnicianLaborHistory,
} from "@/lib/api/financials.functions";
import {
  listDashboardTechnicianTime,
  listRunningOrderTimeState,
} from "@/lib/api/timeSessions.functions";
import { displayFromSummary } from "@/lib/serviceOrders/displayStatus";
import type { ServiceOrderStatus, TechnicianLite } from "@/types/serviceOrder";

type Fetcher<T> = () => Promise<T>;
type Result<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

// Fábricas de queryOptions compartilhadas: mesmas chaves e staleTime em todos
// os usos, para as telas dispararem as consultas em paralelo (useSuspenseQueries).
export function serviceOrdersQueryOptions(fetcher: Fetcher<Result<typeof listServiceOrders>>) {
  return queryOptions({
    queryKey: ["service-orders"],
    queryFn: () => fetcher(),
    staleTime: 30_000,
  });
}

export function techniciansQueryOptions(fetcher: Fetcher<unknown>) {
  return queryOptions({
    queryKey: ["technicians"],
    queryFn: () => fetcher() as Promise<TechnicianLite[]>,
    staleTime: 60_000,
  });
}

export function technicianLaborHistoryQueryOptions(
  fetcher: Fetcher<Result<typeof listTechnicianLaborHistory>>,
) {
  return queryOptions({
    queryKey: ["technician-labor-history"],
    queryFn: () => fetcher(),
    staleTime: 30_000,
  });
}

export function serviceOrderFinancialSummariesQueryOptions(
  fetcher: Fetcher<Result<typeof listServiceOrderFinancialSummaries>>,
) {
  return queryOptions({
    queryKey: ["service-order-financial-summaries"],
    queryFn: () => fetcher(),
    staleTime: 30_000,
  });
}

export function useServiceOrdersQuery() {
  const fetcher = useServerFn(listServiceOrders);
  return useSuspenseQuery(serviceOrdersQueryOptions(fetcher));
}

export function useClientsQuery() {
  const fetcher = useServerFn(listClients);
  return useSuspenseQuery(
    queryOptions({
      queryKey: ["clients"],
      queryFn: () => fetcher(),
      staleTime: 60_000,
    }),
  );
}

export function useTechniciansQuery() {
  const fetcher = useServerFn(listTechnicians);
  return useSuspenseQuery(techniciansQueryOptions(fetcher));
}

export function useTechnicianLaborHistoryQuery() {
  const fetcher = useServerFn(listTechnicianLaborHistory);
  return useSuspenseQuery(technicianLaborHistoryQueryOptions(fetcher));
}

export function useServiceOrderFinancialSummariesQuery() {
  const fetcher = useServerFn(listServiceOrderFinancialSummaries);
  return useSuspenseQuery(serviceOrderFinancialSummariesQueryOptions(fetcher));
}

/** /ordens: OS + resumos financeiros + clientes + unidades em paralelo. */
export function useOrdersListData() {
  const ordersFn = useServerFn(listServiceOrders);
  const financialsFn = useServerFn(listServiceOrderFinancialSummaries);
  const clientsFn = useServerFn(listClientsFull);
  const unitsFn = useServerFn(listAllUnits);
  const [orders, financials, clients, units] = useSuspenseQueries({
    queries: [
      serviceOrdersQueryOptions(ordersFn),
      serviceOrderFinancialSummariesQueryOptions(financialsFn),
      clientsFullQueryOptions(clientsFn),
      allUnitsQueryOptions(unitsFn),
    ],
  });
  return {
    orders: orders.data,
    financials: financials.data,
    registeredClients: clients.data,
    registeredUnits: units.data,
  };
}

/** Tela inicial do técnico: OS + técnicos em paralelo. */
export function useOrdersAndTechniciansData() {
  const ordersFn = useServerFn(listServiceOrders);
  const techniciansFn = useServerFn(listTechnicians);
  const [orders, technicians] = useSuspenseQueries({
    queries: [serviceOrdersQueryOptions(ordersFn), techniciansQueryOptions(techniciansFn)],
  });
  return { orders: orders.data, technicians: technicians.data };
}

/** /colaboradores: técnicos + OS + histórico de horas em paralelo. */
export function useCollaboratorsListData() {
  const techniciansFn = useServerFn(listTechnicians);
  const ordersFn = useServerFn(listServiceOrders);
  const historyFn = useServerFn(listTechnicianLaborHistory);
  const [technicians, orders, laborHistory] = useSuspenseQueries({
    queries: [
      techniciansQueryOptions(techniciansFn),
      serviceOrdersQueryOptions(ordersFn),
      technicianLaborHistoryQueryOptions(historyFn),
    ],
  });
  return { technicians: technicians.data, orders: orders.data, laborHistory: laborHistory.data };
}

/** /clientes: clientes + unidades + OS em paralelo. */
export function useClientsListData() {
  const clientsFn = useServerFn(listClientsFull);
  const unitsFn = useServerFn(listAllUnits);
  const ordersFn = useServerFn(listServiceOrders);
  const [clients, units, orders] = useSuspenseQueries({
    queries: [
      clientsFullQueryOptions(clientsFn),
      allUnitsQueryOptions(unitsFn),
      serviceOrdersQueryOptions(ordersFn),
    ],
  });
  return { clients: clients.data, units: units.data, orders: orders.data };
}

/**
 * Tempo dos técnicos das OS recentes do painel. Não bloqueia a tela: enquanto
 * carrega, `data` é undefined e só esse cartão mostra o esqueleto.
 */
export function useDashboardTechnicianTimeQuery(orderIds: string[]) {
  const fetcher = useServerFn(listDashboardTechnicianTime);
  const normalizedOrderIds = Array.from(new Set(orderIds.filter(Boolean))).sort();

  return useQuery({
    queryKey: ["dashboard-technician-time", normalizedOrderIds],
    queryFn: () =>
      normalizedOrderIds.length === 0
        ? Promise.resolve({ sessions: [], laborEntries: [] })
        : fetcher({ data: { orderIds: normalizedOrderIds } }),
    staleTime: 15_000,
  });
}

export const RUNNING_ORDER_TIME_STATE_KEY = ["running-order-time-state"] as const;

/**
 * Estado leve "Em execução x Pausada" das OS running. Não-suspense: se ainda
 * não carregou, os componentes mostram o status gravado (como antes).
 */
export function useRunningOrderTimeStateQuery() {
  const fetcher = useServerFn(listRunningOrderTimeState);
  return useQuery({
    queryKey: RUNNING_ORDER_TIME_STATE_KEY,
    queryFn: () => fetcher(),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

/** Status exibido de uma OS usando o resumo leve (fallback: status gravado). */
export function useOrderDisplayStatus(order: { id: string; status: ServiceOrderStatus }) {
  const { data } = useRunningOrderTimeStateQuery();
  return displayFromSummary(order.status, data?.[order.id]);
}
