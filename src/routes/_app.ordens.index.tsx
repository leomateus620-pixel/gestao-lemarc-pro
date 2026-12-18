import { useRunningOrderTimeStateQuery } from "@/hooks/useServiceOrders";
import {
  countPausedOrders,
  countTechFinishedOrders,
  inFieldDetail,
  type OrderTimeSummary,
} from "@/lib/serviceOrders/displayStatus";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { Activity, MoreHorizontal, Plus, Search } from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import {
  OperationalFilterBar,
  OperationalPageHeader,
} from "@/components/app/OperationalListChrome";
import { RequireAdmin } from "@/lib/auth/requireAdmin";
import { EmptyState } from "@/components/app/EmptyState";
import { MetricPeriodFilter } from "@/components/dashboard/MetricPeriodFilter";
import { ServiceOrderIslandRow } from "@/components/ordens/ServiceOrderIslandRow";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useOrdersListData } from "@/hooks/useServiceOrders";
import { formatBRL, formatHHmm } from "@/lib/serviceOrders/finance";
import {
  ORDER_LIST_PAGE_SIZE,
  hasMoreToShow,
  nextVisibleCount,
  visibleSlice,
} from "@/lib/serviceOrders/listPaging";
import { filterByPeriod, type Period, type PeriodRange } from "@/lib/serviceOrders/period";
import { isAlert, isIncomplete, statusBucket } from "@/lib/serviceOrders/status";
import { getOrderTechnicians, getServiceOrderWorkedMinutes } from "@/lib/serviceOrders/technicians";
import { getOpenedAt } from "@/lib/serviceOrders/time";
import type { OrderFinancials } from "@/types/financials";
import type { ClientFull, ClientUnit } from "@/types/client";
import {
  serviceTypeLabel,
  type ServiceOrder,
  type ServiceOrderStatus,
  type ServicePriority,
} from "@/types/serviceOrder";

type StatusFilter =
  | "todas"
  | "pendente"
  | "andamento"
  | "pausada"
  | "finalizada_tecnico"
  | "revisao"
  | "concluida"
  | "cancelada";
type PriorityFilter = "todas" | ServicePriority;
type SortMode =
  | "recentes"
  | "status"
  | "prioridade"
  | "cliente"
  | "previsao"
  | "maior-tempo"
  | "maior-valor";

const searchSchema = z.object({
  status: fallback(
    z.enum(["todas", "pendente", "andamento", "pausada", "finalizada_tecnico", "revisao", "concluida", "cancelada"]),
    "todas",
  ).default("todas"),
  priority: fallback(z.enum(["todas", "baixa", "media", "alta", "urgente"]), "todas").default(
    "todas",
  ),
  client: fallback(z.string(), "all").default("all"),
  unit: fallback(z.string(), "all").default("all"),
  technician: fallback(z.string(), "all").default("all"),
  sort: fallback(
    z.enum([
      "recentes",
      "status",
      "prioridade",
      "cliente",
      "previsao",
      "maior-tempo",
      "maior-valor",
    ]),
    "recentes",
  ).default("recentes"),
  period: fallback(z.enum(["day", "week", "month", "custom", "all"]), "all").default("all"),
  from: fallback(z.string(), "").default(""),
  to: fallback(z.string(), "").default(""),
  filtro: fallback(z.enum(["alertas", "incompletas", "none"]), "none").default("none"),
  q: fallback(z.string(), "").default(""),
});

type SearchState = z.infer<typeof searchSchema>;

export const Route = createFileRoute("/_app/ordens/")({
  head: () => ({
    meta: [
      { title: "Ordens de serviço — Gestão Lemarc" },
      {
        name: "description",
        content: "Acompanhe as ordens de serviço da Gestão Lemarc por período, empresa, unidade e técnico.",
      },
      { property: "og:title", content: "Ordens de serviço — Gestão Lemarc" },
      {
        property: "og:description",
        content: "Acompanhe as ordens de serviço da Gestão Lemarc por período, empresa, unidade e técnico.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: zodValidator(searchSchema),
  errorComponent: OrdensError,
  component: () => (
    <RequireAdmin>
      <OrdensPage />
    </RequireAdmin>
  ),
});

const statusRank: Record<ServiceOrderStatus, number> = {
  running: 0,
  transit: 1,
  dispatched: 2,
  pending: 3,
  finished: 4,
  review: 5,
  approved: 6,
  cancelled: 7,
};

const priorityRank: Record<ServicePriority, number> = {
  urgente: 0,
  alta: 1,
  media: 2,
  baixa: 3,
};

function OrdensPage() {
  return (
    <AppShell hideTitle hideAction>
      <Suspense fallback={<OrdensSkeleton />}>
        <OrdensList />
      </Suspense>
    </AppShell>
  );
}

function OrdensList() {
  const { status, priority, client, unit, technician, sort, period, from, to, filtro, q } =
    Route.useSearch();
  const navigate = useNavigate({ from: "/ordens/" });
  // As 4 consultas da tela saem em paralelo (sem cascata).
  const { orders, financials, registeredClients, registeredUnits } = useOrdersListData();
  const periodRange = useMemo<PeriodRange>(
    () => ({ from: from || undefined, to: to || undefined }),
    [from, to],
  );
  const financialMap = useMemo(
    () => new Map(financials.map((item) => [item.service_order_id, item])),
    [financials],
  );
  const periodOrders = useMemo(
    () => filterByPeriod(orders, period as Period, periodRange),
    [orders, period, periodRange],
  );
  const kpis = useMemo(() => computeKpis(periodOrders, financialMap), [financialMap, periodOrders]);
  const options = useMemo(
    () => buildFilterOptions(periodOrders, client, unit, registeredClients, registeredUnits),
    [client, unit, periodOrders, registeredClients, registeredUnits],
  );

  const { data: timeState } = useRunningOrderTimeStateQuery();
  const pausedInPeriod = countPausedOrders(periodOrders, timeState);
  const techFinishedInPeriod = countTechFinishedOrders(periodOrders, timeState);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return periodOrders
      .filter((order) => {
        if (!matchesStatus(order, status as StatusFilter, timeState)) return false;
        if (priority !== "todas" && order.priority !== priority) return false;
        if (!matchesClient(order, client)) return false;
        if (!matchesUnit(order, unit)) return false;
        if (!matchesTechnician(order, technician)) return false;
        if (filtro === "alertas" && !isAlert(order)) return false;
        if (filtro === "incompletas" && !isIncomplete(order)) return false;
        if (needle && !searchHaystack(order).includes(needle)) return false;
        return true;
      })
      .sort((a, b) => compareOrders(a, b, sort as SortMode, financialMap));
  }, [client, financialMap, filtro, periodOrders, priority, q, sort, status, technician, timeState, unit]);

  // Desenha 40 linhas por vez; qualquer mudança de filtro/busca/período/ordem
  // volta ao início. KPIs e contadores usam sempre a lista completa.
  const [visibleCount, setVisibleCount] = useState(ORDER_LIST_PAGE_SIZE);
  useEffect(() => {
    setVisibleCount(ORDER_LIST_PAGE_SIZE);
  }, [status, priority, client, unit, technician, sort, period, from, to, filtro, q]);
  const visibleOrders = useMemo(() => visibleSlice(filtered, visibleCount), [filtered, visibleCount]);

  const setSearch = (patch: Partial<SearchState>) =>
    navigate({ search: (prev: SearchState) => ({ ...prev, ...patch }) });
  const setPeriodWithRange = (next: Period, range?: PeriodRange) =>
    navigate({
      search: (prev: SearchState) => ({
        ...prev,
        period: next,
        from: next === "custom" ? (range?.from ?? prev.from) : "",
        to: next === "custom" ? (range?.to ?? prev.to) : "",
      }),
    });

  const activeFilterCount = [
    status !== "todas",
    priority !== "todas",
    client !== "all",
    unit !== "all",
    technician !== "all",
    period !== "all",
    filtro !== "none",
    sort !== "recentes",
  ].filter(Boolean).length;
  const resetFilters = () =>
    navigate({
      search: {
        status: "todas",
        priority: "todas",
        client: "all",
        unit: "all",
        technician: "all",
        sort: "recentes",
        period: "all",
        from: "",
        to: "",
        filtro: "none",
        q: "",
      },
    });

  const primaryFilters = (
    <>
      <MetricPeriodFilter
        value={period as Period}
        range={periodRange}
        onChange={setPeriodWithRange}
        label="Período"
        variant="inline"
        className="lemarc-period-filter"
      />
      <Select value={status} onChange={(value) => setSearch({ status: value as StatusFilter })}>
        <option value="todas">Status</option>
        <option value="pendente">Pendentes</option>
        <option value="andamento">Em campo</option>
        <option value="pausada">Pausadas</option>
        <option value="finalizada_tecnico">Finalizada pelo técnico</option>
        <option value="revisao">Em revisão</option>
        <option value="concluida">Finalizadas</option>
        <option value="cancelada">Canceladas</option>
      </Select>
      <Select value={client} onChange={(value) => setSearch({ client: value, unit: "all" })}>
        <option value="all">Empresa</option>
        {options.clients.map((item) => (
          <option key={item.value} value={item.value}>{item.label}</option>
        ))}
      </Select>
      <Select value={unit} onChange={(value) => setSearch({ unit: value })}>
        <option value="all">Unidade</option>
        {options.units.map((item) => (
          <option key={item.value} value={item.value}>{item.label}</option>
        ))}
      </Select>
      <Select value={technician} onChange={(value) => setSearch({ technician: value })}>
        <option value="all">Técnico</option>
        {options.technicians.map((item) => (
          <option key={item.value} value={item.value}>{item.label}</option>
        ))}
      </Select>
    </>
  );
  const advancedFilters = (
    <>
      <Select value={priority} onChange={(value) => setSearch({ priority: value as PriorityFilter })}>
        <option value="todas">Prioridade</option>
        <option value="baixa">Baixa</option>
        <option value="media">Média</option>
        <option value="alta">Alta</option>
        <option value="urgente">Urgente</option>
      </Select>
      <Select value={sort} onChange={(value) => setSearch({ sort: value as SortMode })}>
        <option value="recentes">Mais recentes</option>
        <option value="status">Status</option>
        <option value="prioridade">Prioridade</option>
        <option value="cliente">Empresa</option>
        <option value="previsao">Previsão de início</option>
        <option value="maior-tempo">Maior tempo</option>
        <option value="maior-valor">Maior valor</option>
      </Select>
    </>
  );

  return (
    <main className="mx-auto max-w-6xl space-y-3 pb-8 xl:max-w-7xl">
      <OperationalPageHeader
        title="Ordens de serviço"
        action={
          <Link
            to="/ordens/nova"
            className="lemarc-primary-action lemarc-pressable inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-3 font-display text-xs font-bold sm:px-4"
          >
            <Plus size={16} />
            <span>Nova OS</span>
          </Link>
        }
        metrics={[
          { label: "Abertas", value: kpis.open },
          {
            label: "Em campo",
            value: kpis.inField,
            detail: inFieldDetail(kpis.inField, pausedInPeriod, techFinishedInPeriod),
          },
          { label: "Em revisão", value: kpis.review },
          {
            label: "Horas",
            value: formatHHmm(kpis.realMinutes),
            evidence: "Apurado",
            detail: kpis.estimatedMinutes > 0 ? `${formatHHmm(kpis.estimatedMinutes)} estimado` : undefined,
          },
          {
            label: "Valor",
            value: formatBRL(kpis.realValueCents),
            evidence: undefined,
            detail: kpis.estimatedValueCents > 0 ? `${formatBRL(kpis.estimatedValueCents)} estimado` : undefined,
          },
        ]}
      />

      <OperationalFilterBar
        activeCount={activeFilterCount}
        resultLabel={`${filtered.length} ${filtered.length === 1 ? "ordem" : "ordens"} na lista`}
        onReset={resetFilters}
        search={
          <div className="relative min-w-0">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              value={q}
              onChange={(event) => setSearch({ q: event.target.value })}
              placeholder="OS, empresa ou unidade..."
              className="lemarc-form-control h-11 rounded-xl pl-9"
            />
          </div>
        }
        desktopChildren={
          <>
            {primaryFilters}
            <MoreFilters>{advancedFilters}</MoreFilters>
          </>
        }
        desktopSingleLine
      >
        {primaryFilters}
        {advancedFilters}
      </OperationalFilterBar>

      {filtro !== "none" && (
        <section className="flex flex-wrap items-center gap-2 px-1">
          <span className="rounded-full border border-primary/35 bg-primary/10 px-3 py-1 text-[11px] font-bold text-amber-100">
            {filtro === "alertas" ? "Alertas operacionais" : "OS incompletas"}
          </span>
        </section>
      )}

      <section className="space-y-2">
        {filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Nenhuma ordem encontrada para os filtros atuais."
            text="Ajuste a busca operacional ou cadastre uma nova ordem de serviço."
            action={
              <Link
                to="/ordens/nova"
                className="lemarc-primary-action lemarc-pressable inline-flex min-h-10 items-center gap-2 rounded-full px-4 font-display text-[11px] font-black uppercase tracking-[0.1em]"
              >
                <Plus size={15} />
                Nova OS
              </Link>
            }
          />
        ) : (
          <>
            {visibleOrders.map((order) => (
              <ServiceOrderIslandRow
                key={order.id}
                order={order}
                financials={financialMap.get(order.id) ?? null}
                timeSummary={timeState?.[order.id] ?? null}
              />
            ))}
            <div className="flex flex-col items-center gap-2 pt-2">
              <p className="text-[11px] font-semibold text-muted-foreground" aria-live="polite">
                Mostrando {visibleOrders.length} de {filtered.length}
              </p>
              {hasMoreToShow(filtered.length, visibleCount) ? (
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => nextVisibleCount(n, filtered.length))}
                  className="lemarc-pressable inline-flex min-h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] px-5 font-display text-[11px] font-black uppercase tracking-[0.1em] text-foreground hover:bg-white/[0.1]"
                >
                  Carregar mais
                </button>
              ) : null}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function matchesStatus(
  order: ServiceOrder,
  status: StatusFilter,
  timeState?: Record<string, OrderTimeSummary>,
) {
  if (status === "todas") return true;
  if (status === "pausada")
    return order.status === "running" && timeState?.[order.id]?.key === "paused";
  if (status === "finalizada_tecnico")
    return order.status === "running" && timeState?.[order.id]?.key === "tech_finished";
  if (status === "cancelada") return order.status === "cancelled";
  const bucket = statusBucket[order.status];
  if (status === "pendente") return bucket === "pending";
  if (status === "andamento")
    return (
      bucket === "inProgress" &&
      !(order.status === "running" && timeState?.[order.id]?.key === "tech_finished")
    );
  if (status === "revisao") return bucket === "review";
  if (status === "concluida") return bucket === "done";
  return true;
}

function matchesClient(order: ServiceOrder, client: string) {
  if (client === "all") return true;
  if (client === "__none__") return !order.client_id;
  return order.client_id === client;
}

function matchesUnit(order: ServiceOrder, unit: string) {
  if (unit === "all") return true;
  if (unit === "__none__") return !order.client_unit_id;
  return order.client_unit_id === unit;
}

function matchesTechnician(order: ServiceOrder, technician: string) {
  if (technician === "all") return true;
  const technicians = getOrderTechnicians(order);
  if (technician === "__none__") return technicians.length === 0;
  return technicians.some((item) => item.id === technician);
}

function searchHaystack(order: ServiceOrder) {
  const technicians = getOrderTechnicians(order);
  const serviceType =
    order.service_type === "outro" && order.service_type_other
      ? order.service_type_other
      : order.service_type
        ? serviceTypeLabel[order.service_type]
        : "";
  return [
    order.number,
    order.title,
    order.client?.name,
    order.client?.unit,
    order.client_unit?.name,
    order.client_unit?.sector,
    order.client_unit?.city,
    order.client_unit?.state,
    order.requester_name,
    order.location,
    serviceType,
    ...technicians.flatMap((technician) => [technician.full_name, technician.role]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function compareOrders(
  a: ServiceOrder,
  b: ServiceOrder,
  sort: SortMode,
  financialMap: Map<string, OrderFinancials>,
) {
  if (sort === "status") {
    return statusRank[a.status] - statusRank[b.status] || recentSort(a, b);
  }
  if (sort === "prioridade") {
    return priorityValue(a.priority) - priorityValue(b.priority) || recentSort(a, b);
  }
  if (sort === "cliente") {
    return clientName(a).localeCompare(clientName(b), "pt-BR") || recentSort(a, b);
  }
  if (sort === "previsao") {
    return dateValue(a.scheduled_for, true) - dateValue(b.scheduled_for, true) || recentSort(a, b);
  }
  if (sort === "maior-tempo") {
    return (
      orderMinutes(b, financialMap.get(b.id) ?? null) -
      orderMinutes(a, financialMap.get(a.id) ?? null)
    );
  }
  if (sort === "maior-valor") {
    return (
      orderValueCents(b, financialMap.get(b.id) ?? null) -
      orderValueCents(a, financialMap.get(a.id) ?? null)
    );
  }
  return recentSort(a, b);
}

function recentSort(a: ServiceOrder, b: ServiceOrder) {
  return dateValue(getOpenedAt(b)) - dateValue(getOpenedAt(a));
}

function dateValue(value: string | null | undefined, nullsLast = false) {
  if (!value) return nullsLast ? Number.MAX_SAFE_INTEGER : 0;
  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) return nullsLast ? Number.MAX_SAFE_INTEGER : 0;
  return parsed;
}

function priorityValue(priority: ServicePriority | null) {
  return priority ? priorityRank[priority] : 4;
}

function clientName(order: ServiceOrder) {
  return order.client?.name ?? "Sem cliente";
}

function orderMinutes(order: ServiceOrder, financials: OrderFinancials | null) {
  if (financials) return financials.total_labor_minutes;
  return getServiceOrderWorkedMinutes(order).minutes;
}

function orderValueCents(order: ServiceOrder, financials: OrderFinancials | null) {
  if (financials) return financials.grand_total_cents;
  return estimatedLaborCents(order);
}

function estimatedLaborCents(order: ServiceOrder) {
  const worked = getServiceOrderWorkedMinutes(order);
  if (worked.minutes <= 0 || !order.hour_rate || order.hour_rate <= 0) return 0;
  return Math.round((worked.minutes / 60) * order.hour_rate * 100);
}

function computeKpis(orders: ServiceOrder[], financialMap: Map<string, OrderFinancials>) {
  let realMinutes = 0;
  let estimatedMinutes = 0;
  let realValueCents = 0;
  let estimatedValueCents = 0;

  for (const order of orders) {
    const financials = financialMap.get(order.id);
    if (financials) {
      realMinutes += financials.total_labor_minutes;
      realValueCents += financials.grand_total_cents;
      continue;
    }

    const worked = getServiceOrderWorkedMinutes(order);
    if (worked.source === "reported") realMinutes += worked.minutes;
    if (worked.source === "derived") estimatedMinutes += worked.minutes;
    estimatedValueCents += estimatedLaborCents(order);
  }

  return {
    total: orders.length,
    open: orders.filter((order) => !["approved", "cancelled"].includes(order.status)).length,
    inField: orders.filter((order) => statusBucket[order.status] === "inProgress").length,
    review: orders.filter((order) => statusBucket[order.status] === "review").length,
    done: orders.filter((order) => statusBucket[order.status] === "done").length,
    realMinutes,
    estimatedMinutes,
    realValueCents,
    estimatedValueCents,
  };
}

function buildFilterOptions(
  orders: ServiceOrder[],
  selectedClient: string,
  selectedUnit: string,
  registeredClients: ClientFull[],
  registeredUnits: ClientUnit[],
) {
  const clientNameById = new Map(registeredClients.map((c) => [c.id, c.name]));
  const technicians = new Map<string, string>();
  let hasNoClient = false;
  let hasNoUnit = false;
  let hasNoTechnician = false;

  for (const order of orders) {
    if (!order.client_id || !clientNameById.has(order.client_id)) hasNoClient = true;
    if (!order.client_unit_id && (selectedClient === "all" || order.client_id === selectedClient)) {
      hasNoUnit = true;
    }

    const orderTechnicians = getOrderTechnicians(order);
    if (orderTechnicians.length === 0) hasNoTechnician = true;
    for (const technician of orderTechnicians) {
      technicians.set(technician.id, technician.full_name);
    }
  }

  // Empresas e unidades vêm do cadastro (não das OS do período), para que a
  // lista de opções nunca encolha por causa dos outros filtros.
  const clientOptions = registeredClients
    .filter((c) => c.active !== false || c.id === selectedClient)
    .map((c) => ({ value: c.id, label: c.name }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  const unitOptions = registeredUnits
    .filter(
      (u) =>
        (selectedClient === "all" || u.client_id === selectedClient) &&
        (u.active !== false || u.id === selectedUnit),
    )
    .map((u) => ({
      value: u.id,
      label:
        selectedClient === "all"
          ? `${clientNameById.get(u.client_id) ?? "Sem empresa"} · ${u.name}`
          : u.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  const technicianOptions = Array.from(technicians.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));

  if (hasNoClient) clientOptions.push({ value: "__none__", label: "Sem empresa" });
  if (hasNoUnit) unitOptions.push({ value: "__none__", label: "Sem unidade" });
  if (hasNoTechnician) technicianOptions.push({ value: "__none__", label: "Sem técnico" });

  return { clients: clientOptions, units: unitOptions, technicians: technicianOptions };
}

function MoreFilters({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="lemarc-filter-more h-10 shrink-0 gap-1.5 rounded-xl px-3 text-[11px] font-bold"
        >
          <MoreHorizontal size={15} />
          Mais
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 border-white/10 bg-popover p-2">
        <p className="px-2 pb-1 text-[10px] font-black uppercase tracking-[0.14em] text-muted-foreground">
          Refinar lista
        </p>
        <div className="grid gap-2">{children}</div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Select({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="lemarc-filter-control lemarc-form-control h-10 rounded-xl px-3 text-[11px] font-bold text-white"
    >
      {children}
    </select>
  );
}

function OrdensSkeleton() {

  return (
    <main className="mx-auto max-w-6xl space-y-3 pb-8 xl:max-w-7xl">
      <div className="relative h-28 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.045]">
        <div className="lemarc-shimmer absolute inset-0 opacity-25" />
      </div>
      <div className="h-14 rounded-[1.15rem] border border-white/[0.08] bg-white/[0.045]" />
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="relative h-[4.15rem] overflow-hidden rounded-[1.2rem] border border-white/[0.08] bg-white/[0.04]"
        >
          <div className="lemarc-shimmer absolute inset-0 opacity-25" />
        </div>
      ))}
    </main>
  );
}

function OrdensError({ error: rawError }: { error: unknown }) {
  const error = rawError instanceof Error ? rawError : new Error(String(rawError));
  return (
    <AppShell title="Ordens de serviço">
      <div className="lemarc-wizard-card mx-auto max-w-2xl p-6 text-center">
        <Activity className="mx-auto text-primary" size={28} />
        <h1 className="mt-3 font-display text-xl font-black text-white">
          Não foi possível carregar as ordens.
        </h1>
        <p className="mt-2 text-sm font-medium text-slate-300">{error.message}</p>
      </div>
    </AppShell>
  );
}
