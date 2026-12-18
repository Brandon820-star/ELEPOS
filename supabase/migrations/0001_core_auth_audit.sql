-- =====================================================================
-- 0001 · Perfiles, roles, auditoría inmutable y RLS  (Fases 0-1)
-- Ejecutar en Supabase → SQL Editor, o con `supabase db push`.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Roles y perfiles ----------------------------------------
create type public.user_role as enum ('socio', 'bartender');

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete restrict,
  email      text not null,
  full_name  text not null check (length(trim(full_name)) > 0),
  role       public.user_role not null default 'bartender',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------- Funciones auxiliares de permisos ------------------------
-- SECURITY DEFINER para evitar recursión de RLS al consultar profiles.
create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$$;

create or replace function public.is_socio()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role = 'socio'
  )
$$;

-- ---------- Auditoría inmutable -------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  user_id     uuid,
  user_name   text not null,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE', 'EVENT')),
  table_name  text not null,
  record_id   text,
  old_data    jsonb,
  new_data    jsonb,
  prev_hash   text,
  row_hash    text not null
);

create index audit_log_occurred_idx on public.audit_log (occurred_at desc);
create index audit_log_user_idx     on public.audit_log (user_id);
create index audit_log_table_idx    on public.audit_log (table_name, record_id);

-- Escritura central: encadena cada registro con el anterior (hash).
create or replace function public.audit_write(
  p_action text, p_table text, p_record text, p_old jsonb, p_new jsonb
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := auth.uid();
  v_name text;
  v_prev text;
  v_time timestamptz := clock_timestamp();
begin
  -- Serializa para que la cadena de hashes sea consistente.
  perform pg_advisory_xact_lock(727001);

  select full_name into v_name from public.profiles where id = v_uid;
  v_name := coalesce(v_name, case when v_uid is null then 'sistema' else 'desconocido' end);

  select row_hash into v_prev from public.audit_log order by id desc limit 1;

  insert into public.audit_log
    (occurred_at, user_id, user_name, action, table_name, record_id, old_data, new_data, prev_hash, row_hash)
  values (
    v_time, v_uid, v_name, p_action, p_table, p_record, p_old, p_new, v_prev,
    encode(extensions.digest(
      concat_ws('|', coalesce(v_prev, ''), v_time::text, coalesce(v_uid::text, ''),
                p_action, p_table, coalesce(p_record, ''),
                coalesce(p_old::text, ''), coalesce(p_new::text, '')),
      'sha256'), 'hex')
  );
end $$;

-- Trigger genérico: se adjunta a cualquier tabla con attach_audit().
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  -- Ignora actualizaciones que no cambian nada.
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;

  perform public.audit_write(tg_op, tg_table_name, coalesce(v_new, v_old) ->> 'id', v_old, v_new);
  return coalesce(new, old);
end $$;

-- Uso en fases siguientes:  select public.attach_audit('public.products');
create or replace function public.attach_audit(p_table regclass)
returns void language plpgsql as $$
begin
  execute format('drop trigger if exists zz_audit on %s', p_table);
  execute format(
    'create trigger zz_audit after insert or update or delete on %s
       for each row execute function public.audit_trigger()', p_table);
end $$;

-- Eventos manuales (ej. cambio de contraseña), atribuidos al usuario en sesión.
create or replace function public.log_event(p_table text, p_record text, p_detail jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active_user() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  perform public.audit_write('EVENT', p_table, p_record, null, p_detail);
end $$;

-- Bloqueo de UPDATE / DELETE / TRUNCATE sobre el log, incluso para el dueño.
create or replace function public.audit_block_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_log es inmutable' using errcode = '42501';
end $$;

create trigger audit_log_no_row_mutation
  before update or delete on public.audit_log
  for each row execute function public.audit_block_mutation();

create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_block_mutation();

-- Verifica la cadena de hashes. Devuelve el primer id alterado, o null si está íntegra.
create or replace function public.verify_audit_chain()
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare
  r record;
  v_prev text := null;
begin
  if not public.is_socio() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  for r in select * from public.audit_log order by id loop
    if r.prev_hash is distinct from v_prev
       or r.row_hash <> encode(extensions.digest(
            concat_ws('|', coalesce(v_prev, ''), r.occurred_at::text, coalesce(r.user_id::text, ''),
                      r.action, r.table_name, coalesce(r.record_id, ''),
                      coalesce(r.old_data::text, ''), coalesce(r.new_data::text, '')),
            'sha256'), 'hex')
    then
      return r.id;
    end if;
    v_prev := r.row_hash;
  end loop;
  return null;
end $$;

-- Permisos: la app solo puede LEER el log.
revoke all on public.audit_log from public, anon, authenticated;
grant select on public.audit_log to authenticated;

alter table public.audit_log enable row level security;
create policy "audit_select_socio" on public.audit_log
  for select to authenticated using (public.is_socio());

-- ---------- Auditoría y reglas de profiles --------------------------
select public.attach_audit('public.profiles');

-- Siempre debe quedar al menos un socio activo.
create or replace function public.guard_last_socio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'socio' and old.active
     and (new.role <> 'socio' or not new.active)
     and not exists (
       select 1 from public.profiles
       where role = 'socio' and active and id <> old.id)
  then
    raise exception 'Debe quedar al menos un socio activo';
  end if;
  return new;
end $$;

create trigger profiles_guard_last_socio
  before update on public.profiles
  for each row execute function public.guard_last_socio();

-- RLS de profiles
alter table public.profiles enable row level security;

create policy "profiles_select_self_or_socio" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_socio());

create policy "profiles_update_socio" on public.profiles
  for update to authenticated
  using (public.is_socio()) with check (public.is_socio());

revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, role, active) on public.profiles to authenticated;

-- Alta de perfil: solo un socio, llamada desde el servidor tras crear la cuenta de acceso.
create or replace function public.create_profile(
  p_id uuid, p_email text, p_full_name text, p_role public.user_role
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_socio() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  insert into public.profiles (id, email, full_name, role)
  values (p_id, lower(trim(p_email)), trim(p_full_name), p_role);
end $$;

revoke execute on function public.create_profile(uuid, text, text, public.user_role) from public, anon;
grant  execute on function public.create_profile(uuid, text, text, public.user_role) to authenticated;
revoke execute on function public.log_event(text, text, jsonb) from public, anon;
grant  execute on function public.log_event(text, text, jsonb) to authenticated;
revoke execute on function public.verify_audit_chain() from public, anon;
grant  execute on function public.verify_audit_chain() to authenticated;
revoke execute on function public.audit_write(text, text, text, jsonb, jsonb) from public, anon, authenticated;
