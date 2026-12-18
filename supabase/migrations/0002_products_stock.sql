-- =====================================================================
-- 0002 · Productos, costos, movimientos de stock e importación (Fase 2)
-- =====================================================================

create type public.product_category as enum ('licores', 'frutas_organicos', 'preparados', 'mecato', 'insumos');
create type public.stock_unit       as enum ('botella', 'unidad', 'ml', 'g', 'kg');
create type public.product_status   as enum ('activo', 'archivado', 'pendiente_revision');
create type public.movement_type    as enum ('inicial', 'compra', 'descuento', 'ajuste', 'reversion');

-- ---------- Productos -----------------------------------------------
create table public.products (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) > 0),
  category        public.product_category not null,
  stock_unit      public.stock_unit not null,
  min_stock       numeric(14,3) not null default 0 check (min_stock >= 0),
  purchase_unit   text,                                   -- ej. "caja", "canasta"
  purchase_factor numeric(14,3) not null default 1 check (purchase_factor > 0), -- unidades de stock por unidad de compra
  status          public.product_status not null default 'activo',
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index products_name_unique on public.products (lower(trim(name)));

create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

-- Costos aparte: el bartender nunca puede leerlos.
create table public.product_costs (
  product_id uuid primary key references public.products (id) on delete restrict,
  last_cost  numeric(14,2) not null check (last_cost >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

-- ---------- Movimientos de inventario (solo se agregan) -------------
create table public.inventory_movements (
  id          bigint generated always as identity primary key,
  product_id  uuid not null references public.products (id) on delete restrict,
  type        public.movement_type not null,
  quantity    numeric(14,3) not null check (quantity <> 0),  -- con signo
  reason      text,
  receipt_id  uuid,                                           -- se enlaza a la factura en la Fase 4
  reverses_id bigint references public.inventory_movements (id),
  user_id     uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint mov_sign check (
    (type in ('inicial', 'compra') and quantity > 0) or
    (type = 'descuento' and quantity < 0) or
    type in ('ajuste', 'reversion')
  ),
  constraint mov_reason check (
    type not in ('descuento', 'ajuste', 'reversion') or length(trim(coalesce(reason, ''))) > 0
  ),
  constraint mov_reversion check ((type = 'reversion') = (reverses_id is not null))
);
create index mov_product_idx on public.inventory_movements (product_id, created_at desc);

create or replace function public.block_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'Este registro es inmutable: corrige con un nuevo movimiento' using errcode = '42501';
end $$;

create trigger mov_no_mutation before update or delete on public.inventory_movements
  for each row execute function public.block_mutation();
create trigger mov_no_truncate before truncate on public.inventory_movements
  for each statement execute function public.block_mutation();

-- El stock nunca puede quedar negativo.
create or replace function public.check_stock_not_negative()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_total numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.product_id::text, 0));
  select coalesce(sum(quantity), 0) into v_total
    from public.inventory_movements where product_id = new.product_id;
  if v_total + new.quantity < 0 then
    raise exception 'Stock insuficiente: hay %, se intenta descontar %', v_total, -new.quantity
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger mov_check_stock before insert on public.inventory_movements
  for each row execute function public.check_stock_not_negative();

-- Stock actual = suma de movimientos (respeta RLS de quien consulta).
create view public.product_stock with (security_invoker = true) as
  select product_id, sum(quantity)::numeric as stock
  from public.inventory_movements
  group by product_id;

-- ---------- Auditoría ----------------------------------------------
select public.attach_audit('public.products');
select public.attach_audit('public.product_costs');
select public.attach_audit('public.inventory_movements');

-- ---------- RLS y permisos -----------------------------------------
revoke all on public.products, public.product_costs, public.inventory_movements, public.product_stock
  from public, anon, authenticated;

alter table public.products enable row level security;
alter table public.product_costs enable row level security;
alter table public.inventory_movements enable row level security;

grant select, insert, update on public.products to authenticated;
create policy "products_select" on public.products for select to authenticated
  using (public.is_socio() or (public.is_active_user() and status <> 'archivado'));
create policy "products_insert_socio" on public.products for insert to authenticated
  with check (public.is_socio());
create policy "products_update_socio" on public.products for update to authenticated
  using (public.is_socio()) with check (public.is_socio());

grant select, insert, update on public.product_costs to authenticated;
create policy "costs_socio" on public.product_costs for all to authenticated
  using (public.is_socio()) with check (public.is_socio());

grant select, insert on public.inventory_movements to authenticated;
grant select on public.product_stock to authenticated;
create policy "mov_select" on public.inventory_movements for select to authenticated
  using (public.is_active_user());
-- Socio: ajustes, descuentos y stock inicial. Bartender: solo descuentos con motivo.
-- Las compras y reversiones se crean únicamente desde funciones del servidor (Fase 4).
create policy "mov_insert" on public.inventory_movements for insert to authenticated
  with check (
    user_id = auth.uid() and (
      (public.is_socio() and type in ('inicial', 'descuento', 'ajuste')) or
      (public.is_active_user() and type = 'descuento')
    )
  );

-- ---------- Alta e importación atómica de productos ----------------
-- p_rows: [{name, category, stock_unit, min_stock, purchase_unit, purchase_factor, initial_stock}]
-- Devuelve los ids creados. Si una fila falla, no se guarda ninguna.
create or replace function public.import_products(p_rows jsonb)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  r       jsonb;
  v_id    uuid;
  v_ids   uuid[] := '{}';
  v_stock numeric;
begin
  if not public.is_socio() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      insert into public.products (name, category, stock_unit, min_stock, purchase_unit, purchase_factor)
      values (
        trim(r ->> 'name'),
        (r ->> 'category')::public.product_category,
        (r ->> 'stock_unit')::public.stock_unit,
        coalesce((r ->> 'min_stock')::numeric, 0),
        nullif(trim(coalesce(r ->> 'purchase_unit', '')), ''),
        coalesce((r ->> 'purchase_factor')::numeric, 1)
      ) returning id into v_id;
    exception when unique_violation then
      raise exception 'Producto repetido: %', trim(r ->> 'name') using errcode = '23505';
    end;

    v_stock := coalesce((r ->> 'initial_stock')::numeric, 0);
    if v_stock > 0 then
      insert into public.inventory_movements (product_id, type, quantity, reason)
      values (v_id, 'inicial', v_stock, 'Stock inicial');
    end if;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end $$;

revoke execute on function public.import_products(jsonb) from public, anon;
grant  execute on function public.import_products(jsonb) to authenticated;
