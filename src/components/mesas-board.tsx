'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export type TableItem = {
  id: string;
  name: string;
  pos_x: number;
  pos_y: number;
  status: 'disponible' | 'ocupada' | 'pendiente_cobro';
  active_order_id: string | null;
};

const STATUS_STYLES: Record<TableItem['status'], string> = {
  disponible: 'border-emerald-500 bg-emerald-950/40 text-emerald-200',
  ocupada: 'border-amber-500 bg-amber-950/40 text-amber-200',
  pendiente_cobro: 'border-red-500 bg-red-950/40 text-red-200',
};

const STATUS_LABELS: Record<TableItem['status'], string> = {
  disponible: 'Disponible',
  ocupada: 'Ocupada',
  pendiente_cobro: 'Pendiente de cobro',
};

export function MesasBoard({
  initialTables,
  canManage,
}: {
  initialTables: TableItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [tables, setTables] = useState<TableItem[]>(initialTables);
  const [savedSnapshot, setSavedSnapshot] = useState<TableItem[]>(initialTables);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [newName, setNewName] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [savingLayout, setSavingLayout] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function createTable() {
    const clean = newName.trim();
    if (!clean) return;
    setMsg(null);

    const { data, error } = await supabase
      .from('tables')
      .insert({
        name: clean,
        pos_x: 20 + ((tables.length * 30) % 240),
        pos_y: 20 + ((tables.length * 30) % 240),
        status: 'disponible',
      })
      .select('id, name, pos_x, pos_y, status, active_order_id')
      .single();

    if (error) {
      setMsg(`Error creando mesa: ${error.message}`);
      return;
    }

    const updated = [...tables, data as TableItem];
    setTables(updated);
    setSavedSnapshot(updated);
    setNewName('');
  }

  async function deleteTable(t: TableItem) {
    if (t.status !== 'disponible' || t.active_order_id) {
      setMsg(`No se puede eliminar "${t.name}" porque tiene una cuenta activa.`);
      return;
    }
    const { error } = await supabase
      .from('tables')
      .update({ is_active: false })
      .eq('id', t.id);

    if (error) {
      setMsg(`Error eliminando mesa: ${error.message}`);
      return;
    }
    const updated = tables.filter((x) => x.id !== t.id);
    setTables(updated);
    setSavedSnapshot(updated);
    if (selectedId === t.id) setSelectedId(null);
  }

  function startEditLayout() {
    setSavedSnapshot(tables.map((t) => ({ ...t })));
    setIsEditingLayout(true);
    setMsg(null);
  }

  function cancelEditLayout() {
    setTables(savedSnapshot.map((t) => ({ ...t })));
    setDraggingId(null);
    setIsEditingLayout(false);
    setMsg('Cambios de distribución cancelados.');
  }

  async function saveEditLayout() {
    setSavingLayout(true);
    setMsg(null);
    try {
      for (const t of tables) {
        const { error } = await supabase
          .from('tables')
          .update({
            pos_x: Math.max(0, Math.round(t.pos_x)),
            pos_y: Math.max(0, Math.round(t.pos_y)),
          })
          .eq('id', t.id);
        if (error) throw error;
      }
      setSavedSnapshot(tables.map((t) => ({ ...t })));
      setIsEditingLayout(false);
      setMsg('Distribución de mesas guardada.');
    } catch (err: any) {
      setMsg(`Error guardando distribución: ${err?.message}`);
    } finally {
      setSavingLayout(false);
    }
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nombre o número (ej. Mesa 1, Barra 2)"
            className="flex-1 min-w-[200px] p-2.5 rounded-lg bg-slate-900 border border-slate-700 text-sm"
          />
          <button
            type="button"
            onClick={createTable}
            className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold text-sm"
          >
            + Crear mesa
          </button>

          {!isEditingLayout ? (
            <button
              type="button"
              onClick={startEditLayout}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold text-sm"
            >
              Editar distribución
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={savingLayout}
                onClick={saveEditLayout}
                className="px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-black font-semibold text-sm"
              >
                {savingLayout ? 'Guardando…' : 'Guardar distribución'}
              </button>
              <button
                type="button"
                onClick={cancelEditLayout}
                className="px-4 py-2.5 rounded-lg bg-red-900/50 hover:bg-red-800/60 border border-red-500/50 text-red-200 font-semibold text-sm"
              >
                Cancelar
              </button>
            </>
          )}
        </div>
      )}

      {isEditingLayout && (
        <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/40 rounded-lg px-3 py-2">
          Modo edición activo: arrastra las mesas para organizar el plano y pulsa «Guardar distribución».
        </p>
      )}

      {msg && (
        <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/50 text-amber-200 text-sm">
          {msg}
        </p>
      )}

      {/* Plano de mesas */}
      <div
        className={`relative w-full min-h-[480px] rounded-xl bg-slate-900/80 border overflow-hidden select-none ${
          isEditingLayout ? 'border-amber-500/70' : 'border-slate-700'
        }`}
        onPointerMove={(e) => {
          if (!isEditingLayout || !draggingId) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Math.max(0, Math.min(rect.width - 132, e.clientX - rect.left - offset.x));
          const y = Math.max(0, Math.min(rect.height - 96, e.clientY - rect.top - offset.y));
          setTables((prev) =>
            prev.map((t) => (t.id === draggingId ? { ...t, pos_x: x, pos_y: y } : t))
          );
        }}
        onPointerUp={() => setDraggingId(null)}
        onPointerLeave={() => setDraggingId(null)}
      >
        {tables.length === 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm">
            Aún no hay mesas creadas.
          </p>
        )}

        {tables.map((t) => {
          const isSelected = selectedId === t.id;
          return (
            <div
              key={t.id}
              style={{ left: t.pos_x, top: t.pos_y }}
              onClick={() => setSelectedId(t.id)}
              onDoubleClick={() => {
                if (isEditingLayout) return;
                router.push(`/mesas/${t.id}`);
              }}
              onPointerDown={(e) => {
                if (!isEditingLayout) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setDraggingId(t.id);
                setOffset({ x: e.clientX - rect.left, y: e.clientY - rect.top });
              }}
              className={`absolute w-[132px] p-3 rounded-xl border-2 shadow-md transition-shadow ${
                STATUS_STYLES[t.status]
              } ${
                isSelected ? 'ring-2 ring-white/80' : ''
              } ${
                isEditingLayout ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
              }`}
            >
              <p className="font-bold text-sm truncate">{t.name}</p>
              <p className="text-[11px] opacity-80 mt-0.5">{STATUS_LABELS[t.status]}</p>

              {canManage && isEditingLayout && t.status === 'disponible' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteTable(t);
                  }}
                  className="mt-2 text-[10px] text-red-300 hover:text-red-100 underline"
                >
                  Eliminar
                </button>
              )}
            </div>
          );
        })}
      </div>

      {!isEditingLayout && (
        <p className="text-xs text-slate-400">
          Un clic selecciona la mesa. Doble clic abre su cuenta.
        </p>
      )}
    </div>
  );
}
