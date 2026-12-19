-- Cada envío al bartender debe ser una comanda independiente,
-- incluso cuando varias tandas pertenecen a la misma cuenta/mesa.
ALTER TABLE public.table_order_items
  ADD COLUMN IF NOT EXISTS command_batch_id uuid;

CREATE INDEX IF NOT EXISTS table_order_items_command_batch_idx
  ON public.table_order_items (command_batch_id, status, sent_at);
