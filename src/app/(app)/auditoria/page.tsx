'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type AuditRow = {
  id: string;
  actor_name: string;
  action_summary: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, any>;
  created_at: string;
};

export default function AuditoriaPage() {
  const supabase = createClient();
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('app_audit_logs')
        .select('id, actor_name, action_summary, entity_type, entity_id, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      setLogs((data as AuditRow[]) || []);
      setLoading(false);
    }
    void load();
  }, []);

  return (
    <main className="space-y-4">
      <div>
        <h1 className="font-display text-3xl font-bold">Auditoría</h1>
        <p className="text-sm text-muted">
          Historial de operaciones del establecimiento. Pulsa un registro para ver el detalle técnico.
        </p>
      </div>

      {loading ? (
        <p className="card text-sm text-muted">Cargando registros…</p>
      ) : logs.length === 0 ? (
        <p className="card text-sm text-muted">Aún no hay registros en la bitácora.</p>
      ) : (
        <ul className="divide-y divide-slate-800 bg-slate-900 rounded-xl border border-slate-700">
          {logs.map((l) => {
            const isOpen = expandedId === l.id;
            return (
              <li key={l.id} className="p-3.5 text-sm">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : l.id)}
                  className="w-full text-left flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    <strong className="text-slate-100">{l.actor_name}</strong>{' '}
                    <span className="text-slate-300">{l.action_summary}</span>
                  </span>
                  <span className="text-xs text-muted whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString('es-CO', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </span>
                </button>

                {isOpen && (
                  <pre className="mt-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 overflow-x-auto">
                    {JSON.stringify(
                      {
                        entidad: l.entity_type,
                        id: l.entity_id,
                        detalle: l.metadata,
                      },
                      null,
                      2
                    )}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
