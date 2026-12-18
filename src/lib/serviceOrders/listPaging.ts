/** Paginação incremental da lista de OS (só no cliente, só para desenhar menos linhas). */
export const ORDER_LIST_PAGE_SIZE = 40;

/** Quantas linhas mostrar depois de um "Carregar mais". */
export function nextVisibleCount(current: number, total: number, pageSize = ORDER_LIST_PAGE_SIZE) {
  return Math.min(Math.max(current, 0) + pageSize, Math.max(total, 0));
}

/** Fatia visível; KPIs, filtros e ordenação continuam sobre a lista completa. */
export function visibleSlice<T>(items: readonly T[], visibleCount: number): T[] {
  return items.slice(0, Math.max(visibleCount, 0));
}

export function hasMoreToShow(total: number, visibleCount: number) {
  return visibleCount < total;
}
