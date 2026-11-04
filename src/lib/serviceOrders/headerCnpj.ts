import { maskCNPJ } from "@/lib/cnpj";

type OrderLike = { client_unit?: { cnpj?: string | null } | null } | null | undefined;

/** CNPJ shown in the OS header: only the selected unit's CNPJ, never the client's. */
export function getOrderHeaderCnpj(order: OrderLike): string | null {
  const raw = order?.client_unit?.cnpj?.trim();
  if (!raw) return null;
  return `CNPJ ${maskCNPJ(raw)}`;
}
