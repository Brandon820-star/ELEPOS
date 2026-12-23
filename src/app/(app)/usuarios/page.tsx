import { requireSocio, type Profile } from '@/lib/auth';
import { DEFAULT_PERMISSIONS_BY_ROLE, PERMISSION_KEYS, PERMISSION_LABELS, type UserPermissions } from '@/lib/permissions';
import { createUser, setUserActive, setUserRole, resetPassword, setPermissions } from './actions';

const ROLES = [['bartender', 'Bartender'], ['mesero', 'Mesero'], ['cajero', 'Cajero'], ['socio', 'Socio']];

function Checks({ values }: { values: Partial<UserPermissions> }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {PERMISSION_KEYS.map((key) => (
        <label key={key} className="flex items-start gap-2 text-sm">
          <input type="checkbox" name={`perm_${key}`} defaultChecked={Boolean(values[key])} className="mt-1" />
          <span>{PERMISSION_LABELS[key].label}
            <span className="block text-xs text-muted">{PERMISSION_LABELS[key].desc}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

export default async function UsuariosPage({
  searchParams,
}: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { supabase, user } = await requireSocio();
  const { error, ok } = await searchParams;
  const { data } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, active, permissions')
    .order('active', { ascending: false })
    .order('full_name');
  const users = (data ?? []) as Profile[];

  return (
    <main className="space-y-6">
      <h1 className="font-display text-3xl font-bold">Usuarios</h1>
      {error && <p role="alert" className="notice-error">{error}</p>}
      {ok && <p role="status" className="notice-ok">{ok}</p>}

      <section className="card">
        <h2 className="mb-3 font-display text-lg font-semibold">Crear usuario</h2>
        <form action={createUser} className="space-y-3">
          <div><label className="label" htmlFor="full_name">Nombre</label>
            <input id="full_name" name="full_name" required className="input" /></div>
          <div><label className="label" htmlFor="email">Correo</label>
            <input id="email" name="email" type="email" required className="input" /></div>
          <div><label className="label" htmlFor="password">Contraseña inicial (mínimo 8)</label>
            <input id="password" name="password" type="text" minLength={8} required autoComplete="off" className="input" /></div>
          <div><label className="label" htmlFor="role">Rol</label>
            <select id="role" name="role" defaultValue="bartender" className="input">
              {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></div>
          <details>
            <summary className="cursor-pointer text-sm text-muted">Elegir permisos</summary>
            <div className="mt-2 space-y-2">
              <label className="flex gap-2 text-sm font-semibold">
                <input type="checkbox" name="custom_perms" value="true" />
                Usar estas casillas (si no, se aplican las del rol)
              </label>
              <Checks values={DEFAULT_PERMISSIONS_BY_ROLE.bartender} />
            </div>
          </details>
          <button className="btn w-full">Crear usuario</button>
        </form>
      </section>

      <section className="space-y-3">
        {users.map((u) => (
          <article key={u.id} className="card space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{u.full_name}{u.id === user.id && <span className="text-muted"> (tú)</span>}</p>
                <p className="text-sm text-muted">{u.email}</p>
              </div>
              <span className={`rounded-full border px-2 py-0.5 text-xs ${u.active ? 'border-ok/60 text-ok' : 'border-line text-muted'}`}>
                {u.active ? 'Activo' : 'Desactivado'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <form action={setUserRole} className="flex gap-2">
                <input type="hidden" name="id" value={u.id} />
                <select name="role" defaultValue={u.role} aria-label={`Rol de ${u.full_name}`} className="input min-h-10 w-auto py-0 text-sm">
                  {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <button className="btn-quiet">Cambiar rol</button>
              </form>
              <form action={setUserActive}>
                <input type="hidden" name="id" value={u.id} />
                <input type="hidden" name="active" value={String(!u.active)} />
                <button className={u.active ? 'btn-danger' : 'btn-quiet'}>{u.active ? 'Desactivar' : 'Activar'}</button>
              </form>
            </div>
            {u.role !== 'socio' && (
              <details>
                <summary className="cursor-pointer text-sm text-muted">Permisos</summary>
                <form action={setPermissions} className="mt-2 space-y-2">
                  <input type="hidden" name="id" value={u.id} />
                  <Checks values={u.permissions ?? {}} />
                  <button className="btn-quiet">Guardar permisos</button>
                </form>
              </details>
            )}
            <details>
              <summary className="cursor-pointer text-sm text-muted">Restablecer contraseña</summary>
              <form action={resetPassword} className="mt-2 flex gap-2">
                <input type="hidden" name="id" value={u.id} />
                <input name="password" type="text" minLength={8} required autoComplete="off"
                  aria-label={`Nueva contraseña de ${u.full_name}`} placeholder="Nueva contraseña" className="input min-h-10 text-sm" />
                <button className="btn-quiet">Guardar</button>
              </form>
            </details>
          </article>
        ))}
      </section>
    </main>
  );
}
