-- =====================================================================
-- Limpieza ANTES de ejecutar 0002_products_stock.sql
-- Borra solo las tablas creadas por el script externo (Gemini) y sus tipos.
-- NO toca profiles ni audit_log (usuarios e historial se conservan).
-- Los datos de esas tablas se pierden: se vuelven a cargar desde el Excel.
-- =====================================================================
drop table if exists public.stock_counts cascade;
drop table if exists public.inventory_movements cascade;
drop table if exists public.products cascade;
drop table if exists public.categories cascade;

drop type if exists public.unit_type cascade;
drop type if exists public.product_category cascade;
drop type if exists public.stock_unit cascade;
drop type if exists public.product_status cascade;
drop type if exists public.movement_type cascade;
