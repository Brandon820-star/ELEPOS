-- =====================================================================
-- 0003 · Compatibilidad de roles y precio de venta
-- Migración aditiva: no elimina ni reinicia datos existentes.
-- Requiere que 0001 y 0002 ya se hayan aplicado.
-- =====================================================================

alter type public.user_role add value if not exists 'mesero';
alter type public.user_role add value if not exists 'cajero';

alter table public.products
  add column if not exists sale_price numeric(14,2) not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_sale_price_nonnegative'
  ) then
    alter table public.products
      add constraint products_sale_price_nonnegative check (sale_price >= 0);
  end if;
end $$;
