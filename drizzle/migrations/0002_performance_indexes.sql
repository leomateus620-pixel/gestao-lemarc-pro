CREATE INDEX IF NOT EXISTS service_order_time_sessions_technician_id_idx ON public.service_order_time_sessions (technician_id);
CREATE INDEX IF NOT EXISTS service_order_time_sessions_kind_order_started_idx ON public.service_order_time_sessions (kind, service_order_id, started_at);
CREATE INDEX IF NOT EXISTS service_order_attachments_technician_id_idx ON public.service_order_attachments (technician_id);
CREATE INDEX IF NOT EXISTS notification_delivery_log_service_order_id_idx ON public.notification_delivery_log (service_order_id);
CREATE INDEX IF NOT EXISTS service_order_team_requests_service_order_id_idx ON public.service_order_team_requests (service_order_id);