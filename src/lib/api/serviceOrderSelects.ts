/**
 * Colunas das consultas de OS. Arquivo puro (sem servidor) para poder ser
 * testado: a LISTA nunca traz a imagem da assinatura (base64, ~56 kB por OS);
 * só o detalhe (getServiceOrder e retornos de escrita) traz.
 */
const ORDER_BASE_SELECT = `
  id, number, title, description, client_id, technician_id,
  service_type, service_type_other, priority, status, location, requester_name, scheduled_for, client_unit_id,
  opened_at, started_at, finished_at, approved_at, closed_at,
  hour_rate, worked_minutes, created_by, created_at, updated_at,
  signature_waiver_reason, signature_waived_by, signature_waived_at,
  execution_report, execution_report_updated_by, execution_report_updated_at,
  client:clients!service_orders_client_id_fkey(id, name, unit, cnpj),
  technician:technicians!service_orders_technician_id_fkey(id, full_name, role, hourly_rate_cents, user_id),
  client_unit:client_units!service_orders_client_unit_id_fkey(id, name, sector, city, state, cnpj, distance_km_from_base, default_displacement_rate_cents, default_displacement_type),
  assigned_technicians:service_order_technicians!service_order_technicians_service_order_id_fkey(
    is_primary, role, assigned_at,
    technician:technicians!service_order_technicians_technician_id_fkey(id, full_name, role, hourly_rate_cents, user_id)
  ),
`;

/** Detalhe da OS: inclui a imagem da assinatura (signature_data_url). */
export const ORDER_SELECT = `${ORDER_BASE_SELECT}  signatures:service_order_signatures(
    id, service_order_id, signed_by_name, signed_by_role,
    signature_data_url, signature_path, signed_at, collected_by,
    signature_hash, user_agent, geo_lat, geo_lng, revoked_at
  )
`;

/** Listagens: só os metadados leves da assinatura (selos e checagens). */
export const ORDER_LIST_SELECT = `${ORDER_BASE_SELECT}  signatures:service_order_signatures(
    id, service_order_id, signed_by_name, signed_by_role,
    signature_path, signed_at, revoked_at
  )
`;
