'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

type ComandaItem = {
  id: string;
  order_id: string;
  command_batch_id: string | null;
  product_name_snapshot: string;
  quantity: number;
  notes: string | null;
  status: 'comandado' | 'preparado';
  sent_at: string | null;
  prepared_at: string | null;
  table_orders: {
    tables: {
      name: string;
    } | null;
  } | null;
};

type GroupedOrder = {
  order_id: string;
  batch_key: string;
  table_name: string;
  sent_at: string | null;
  items: ComandaItem[];
};

export default function BartenderPage() {
  const supabase = createClient();
  const [tab, setTab] = useState<'pendientes' | 'realizados'>('pendientes');
  const [items, setItems] = useState<ComandaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadComandas() {
    const targetStatus = tab === 'pendientes' ? 'comandado' : 'preparado';
    const orderCol = tab === 'pendientes' ? 'sent_at' : 'prepared_at';
    const asc = tab === 'pendientes';

    const { data, error } = await supabase
      .from('table_order_items')
      .select(
        `
        id,
        order_id,
        command_batch_id,
        product_name_snapshot,
        quantity,
        notes,
        status,
        sent_at,
        prepared_at,
        table_orders (
          tables (
            name
          )
        )
      `
      )
      .eq('status', targetStatus)
      .order(orderCol, { ascending: asc })
      .limit(100);

    if (error) {
      setMsg(`Error cargando pedidos: ${error.message}`);
    } else {
      setItems((data as unknown as ComandaItem[]) || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    void loadComandas();
    const interval = setInterval(() => {
      void loadComandas();
    }, 5000);
    return () => clearInterval(interval);
  }, [tab]);

  // Agrupar por orden/mesa respetando el orden cronológico de llegada
  const grouped: GroupedOrder[] = [];
  const map = new Map<string, GroupedOrder>();

  for (const it of items) {
    // Cada envío del mesero es una comanda independiente, aunque pertenezca
    // a la misma cuenta/mesa. Compatibilidad: sent_at separa tandas antiguas.
    const key = it.command_batch_id || `${it.order_id}:${it.sent_at || it.id}`;
    let group = map.get(key);
    if (!group) {
      group = {
        order_id: it.order_id,
        batch_key: key,
        table_name: it.table_orders?.tables?.name || 'Mesa',
        sent_at: it.sent_at,
        items: [],
      };
      map.set(key, group);
      grouped.push(group);
    }
    group.items.push(it);
  }

  async function markOrderDone(group: GroupedOrder) {
    setBusyId(group.batch_key);
    setMsg(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const ids = group.items.map((i) => i.id);
    const { error } = await supabase
      .from('table_order_items')
      .update({
        status: 'preparado',
        prepared_at: new Date().toISOString(),
        prepared_by: user?.id ?? null,
      })
      .in('id', ids);

    if (error) {
      setMsg(`Error al marcar pedido: ${error.message}`);
    } else {
      setMsg(`Pedido de ${group.table_name} marcado como realizado.`);
      await loadComandas();
    }
    setBusyId(null);
  }

  function formatTime(iso: string | null) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  return (
    <main className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Barra / Bartender</h1>
          <p className="text-sm text-muted">
            Cola de pedidos por orden de llegada (actualiza automáticamente cada 5 s).
          </p>
        </div>
        <Link href="/auditoria/demo" className="btn-quiet min-h-10 text-sm">
          Inventario de demostración
        </Link>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('pendientes')}
          className={`flex-1 py-2.5 rounded-lg font-semibold text-sm border ${
            tab === 'pendientes'
              ? 'bg-amber-500 text-black border-amber-500'
              : 'bg-slate-900 border-slate-700 text-slate-300'
          }`}
        >
          Pendientes ({tab === 'pendientes' ? grouped.length : '•'})
        </button>
        <button
          type="button"
          onClick={() => setTab('realizados')}
          className={`flex-1 py-2.5 rounded-lg font-semibold text-sm border ${
            tab === 'realizados'
              ? 'bg-emerald-500 text-black border-emerald-500'
              : 'bg-slate-900 border-slate-700 text-slate-300'
          }`}
        >
          Historial realizados
        </button>
      </div>

      {msg && (
        <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/40 text-amber-200 text-sm">
          {msg}
        </p>
      )}

      {loading ? (
        <p className="card text-muted text-sm">Cargando pedidos…</p>
      ) : grouped.length === 0 ? (
        <p className="card text-muted text-sm">
          {tab === 'pendientes'
            ? 'No hay pedidos pendientes en barra.'
            : 'Aún no hay pedidos realizados.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {grouped.map((g, idx) => (
            <div
              key={g.batch_key}
              className={`p-5 rounded-xl border-2 space-y-4 ${
                tab === 'pendientes' && idx === 0
                  ? 'bg-slate-900 border-amber-500'
                  : 'bg-slate-900/80 border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <span className="text-xs uppercase tracking-wider text-muted">
                    {tab === 'pendientes' ? `Turno #${idx + 1}` : 'Realizado'}
                  </span>
                  <h2 className="font-display text-2xl font-bold">{g.table_name}</h2>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted">Hora del pedido</p>
                  <p className="font-mono text-lg font-semibold">{formatTime(g.sent_at)}</p>
                </div>
              </div>

              <ul className="space-y-2.5">
                {g.items.map((it) => (
                  <li
                    key={it.id}
                    className="flex items-start justify-between gap-3 bg-slate-800/60 p-3 rounded-lg"
                  >
                    <div>
                      <p className="text-lg font-semibold">
                        {it.quantity}× {it.product_name_snapshot}
                      </p>
                      {it.notes && (
                        <p className="text-sm text-amber-300 mt-0.5">
                          Obs: {it.notes}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              {tab === 'pendientes' && (
                <button
                  type="button"
                  disabled={busyId === g.batch_key}
                  onClick={() => void markOrderDone(g)}
                  className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-black font-bold text-base"
                >
                  {busyId === g.batch_key ? 'Marcando…' : 'Pedido realizado'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
