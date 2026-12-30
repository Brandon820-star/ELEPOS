'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export type TableItem = {
  id: string;
  name: string;
  customer_name: string | null;
  pos_x: number;
  pos_y: number;
  status: 'disponible' | 'ocupada' | 'pendiente_cobro';
  active_order_id: string | null;
};

const STYLES = {
  disponible: 'border-emerald-500 bg-emerald-950/40 text-emerald-200',
  ocupada: 'border-amber-500 bg-amber-950/40 text-amber-200',
  pendiente_cobro: 'border-red-500 bg-red-950/40 text-red-200',
};
const LABELS = { disponible: 'Disponible', ocupada: 'Ocupada', pendiente_cobro: 'Pendiente de cobro' };
const BTN = 'px-4 py-2.5 rounded-lg font-semibold text-sm';

export function MesasBoard({ initialTables, canManage }: { initialTables: TableItem[]; canManage: boolean }) {
  const router = useRouter();
  const supabase = createClient();
  const [tables, setTables] = useState(initialTables);
  const [snapshot, setSnapshot] = useState(initialTables);
  const [editing, setEditing] = useState(false);
  const [newName, setNewName] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => setTables(initialTables), [initialTables]);
  useEffect(() => router.refresh(), [router]);

  async function createTable() {
    const name = newName.trim() || `Mesa ${tables.length + 1}`;
    setMsg('Creando mesa…');
    const pos = 20 + ((tables.length * 30) % 240);
    const { data, error } = await supabase
      .from('tables')
      .insert({ name, pos_x: pos, pos_y: pos, status: 'disponible' })
      .select('id, name, customer_name, pos_x, pos_y, status, active_order_id')
      .single();
    if (error) return setMsg(`Error creando mesa: ${error.message}`);
    setTables((prev) => [...prev, data as TableItem]);
    setNewName('');
    setMsg(`"${name}" creada.`);
  }

  async function deleteTable(t: TableItem) {
    const { error } = await supabase.from('tables').update({ is_active: false }).eq('id', t.id);
    if (error) return setMsg(`Error eliminando mesa: ${error.message}`);
    setTables((prev) => prev.filter((x) => x.id !== t.id));
  }

  async function setCustomer(t: TableItem) {
    const value = window.prompt('Nombre del cliente (vacío para quitarlo):', t.customer_name ?? '');
    if (value === null) return;
    const customer_name = value.trim() || null;
    const { error } = await supabase.from('tables').update({ customer_name }).eq('id', t.id);
    if (error) return setMsg(`Error guardando nombre: ${error.message}`);
    setTables((prev) => prev.map((x) => (x.id === t.id ? { ...x, customer_name } : x)));
  }

  async function saveLayout() {
    setSaving(true);
    const results = await Promise.all(
      tables.map((t) =>
        supabase.from('tables').update({ pos_x: Math.round(t.pos_x), pos_y: Math.round(t.pos_y) }).eq('id', t.id)
      )
    );
    const failed = results.find((r) => r.error);
    setMsg(failed?.error ? `Error guardando: ${failed.error.message}` : 'Distribución guardada.');
    if (!failed) setEditing(false);
    setSaving(false);
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nombre o número de mesa"
            className="flex-1 min-w-[200px] p-2.5 rounded-lg bg-slate-900 border border-slate-700 text-base"
          />
          <button type="button" onClick={createTable} className={`${BTN} bg-amber-500 text-black`}>
            + Crear mesa
          </button>
          {!editing ? (
            <button type="button" onClick={() => { setSnapshot(tables); setEditing(true); setMsg(null); }}
              className={`${BTN} bg-slate-800 border border-slate-600 max-sm:hidden`}>
              Editar distribución
            </button>
          ) : (
            <>
              <button type="button" disabled={saving} onClick={saveLayout} className={`${BTN} bg-emerald-500 text-black`}>
                {saving ? 'Guardando…' : 'Guardar distribución'}
              </button>
              <button type="button" onClick={() => { setTables(snapshot); setEditing(false); }}
                className={`${BTN} border border-red-500/50 text-red-200`}>
                Cancelar
              </button>
            </>
          )}
          {/* En celular, para poder eliminar mesas */}
          {!editing && (
            <button type="button" onClick={() => { setSnapshot(tables); setEditing(true); setMsg(null); }}
              className={`${BTN} border border-slate-600 sm:hidden`}>
              Eliminar mesas
            </button>
          )}
        </div>
      )}
      {msg && <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/50 text-amber-200 text-sm">{msg}</p>}

      <div
        className={`relative w-full min-h-[480px] rounded-xl bg-slate-900/80 border overflow-auto select-none max-sm:grid max-sm:grid-cols-2 max-sm:content-start max-sm:gap-2 max-sm:p-2 ${
          editing ? 'border-amber-500/70 sm:touch-none' : 'border-slate-700'
        }`}
        onPointerMove={(e) => {
          if (!editing || !dragId) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Math.max(0, Math.min(rect.width - 132, e.clientX - rect.left - offset.x));
          const y = Math.max(0, Math.min(rect.height - 96, e.clientY - rect.top - offset.y));
          setTables((prev) => prev.map((t) => (t.id === dragId ? { ...t, pos_x: x, pos_y: y } : t)));
        }}
        onPointerUp={() => setDragId(null)}
        onPointerLeave={() => setDragId(null)}
      >
        {tables.map((t) => (
          <div
            key={t.id}
            style={{ left: t.pos_x, top: t.pos_y }}
            onClick={() => !editing && router.push(`/mesas/${t.id}`)}
            onPointerDown={(e) => {
              if (!editing || window.innerWidth < 640) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setDragId(t.id);
              setOffset({ x: e.clientX - rect.left, y: e.clientY - rect.top });
            }}
            className={`absolute max-sm:static w-[132px] max-sm:w-auto p-3 rounded-xl border-2 ${STYLES[t.status]} ${
              editing ? 'cursor-grab' : 'cursor-pointer'
            }`}
          >
            <p className="font-bold text-sm truncate">{t.customer_name || t.name}</p>
            <p className="text-[11px] opacity-80">
              {t.customer_name ? `${t.name} · ` : ''}{LABELS[t.status]}
            </p>
            {!editing && (
              <button type="button" onClick={(e) => { e.stopPropagation(); void setCustomer(t); }}
                className="mt-2 text-xs underline">
                👤 Cliente
              </button>
            )}
            {canManage && editing && t.status === 'disponible' && (
              <button type="button" onClick={() => void deleteTable(t)} className="mt-2 text-xs text-red-300 underline">
                Eliminar
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
