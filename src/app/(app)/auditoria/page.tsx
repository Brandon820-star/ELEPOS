import { requireSocio } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';

type Row = {
  id: number; occurred_at: string; user_name: string; action: string;
  table_name: string; record_id: string | null;
  old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null;
};

const ACTION: Record<string, string> = { INSERT: 'Creó', UPDATE: 'Editó', DELETE: 'Eliminó', EVENT: 'Evento' };

/** Campos cambiados: { campo: [antes, después] } */
function changes(r: Row): [string, unknown, unknown][] {
  const o = r.old_data ?? {}, n = r.new_data ?? {};
  const keys = Array.from(new Set([...Object.keys(o), ...Object.keys(n)]))
    .filter((k) => k !== 'updated_at');
  if (r.action === 'UPDATE') return keys.filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k])).map((k) => [k, o[k], n[k]]);
  return keys.map((k) => [k, o[k], n[k]]);
}

const show = (v: unknown) => (v === undefined || v === null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export default async function AuditoriaPage() {
  const { supabase } = await requireSocio();
  const { data } = await supabase.from('audit_log').select('*').order('id', { ascending: false }).limit(100);
  const rows = (data ?? []) as Row[];

  return (
    <main className="space-y-4">
      <div>
        <h1 className="font-display text-3xl font-bold">Auditoría</h1>
        <p className="text-sm text-muted">Últimos 100 movimientos. Este historial no se puede editar ni borrar.</p>
      </div>
      {rows.length === 0 && <p className="card text-muted">Todavía no hay registros.</p>}
      {rows.map((r) => (
        <article key={r.id} className="card text-sm">
          <p className="font-medium">
            {r.user_name} · {ACTION[r.action] ?? r.action} · {r.table_name}
          </p>
          <p className="text-muted">{formatDateTime(r.occurred_at)}</p>
          <ul className="mt-2 space-y-1">
            {changes(r).map(([k, a, b]) => (
              <li key={k} className="break-words">
                <span className="text-muted">{k}: </span>
                {r.action === 'UPDATE' && <><span className="text-danger line-through">{show(a)}</span> → </>}
                <span className={r.action === 'DELETE' ? 'text-danger' : 'text-ok'}>{show(r.action === 'DELETE' ? a : b)}</span>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </main>
  );
}
