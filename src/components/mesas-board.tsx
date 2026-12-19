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
  const [newName, setNewName] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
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

    setTables((prev) => [...prev, data as TableItem]);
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
    setTables((prev) => prev.filter((x) => x.id !== t.id));
  }

  async function savePosition(id: string, x: number, y: number) {
    await supabase
      .from('tables')
      .update({ pos_x: Math.max(0, Math.round(x)), pos_y: Math.max(0, Math.round(y)) })
      .eq('id', id);
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex flex-wrap gap-2">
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
        </div>
      )}

      {msg && (
        <p className="p-3 rounded-lg bg-red-900/40 border border-red-500 text-red-200 text-sm">
          {msg}
        </p>
      )}

      {/* Plano de mesas con Drag & Drop */}
      <div
        className="relative w-full min-h-[480px] rounded-xl bg-slate-900/80 border border-slate-700 overflow-hidden select-none"
        onPointerMove={(e) => {
          if (!draggingId) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Math.max(0, Math.min(rect.width - 130, e.clientX - rect.left - offset.x));
          const y = Math.max(0, Math.min(rect.height - 96, e.clientY - rect.top - offset.y));
          setTables((prev) =>
            prev.map((t) => (t.id === draggingId ? { ...t, pos_x: x, pos_y: y } : t))
          );
        }}
        onPointerUp={() => {
          if (!draggingId) return;
          const current = tables.find((t) => t.id === draggingId);
          setDraggingId(null);
          if (current) {
            void savePosition(current.id, current.pos_x, current.pos_y);
          }
        }}
      >
        {tables.length === 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm">
            Aún no hay mesas creadas.
          </p>
        )}

        {tables.map((t) => (
          <div
            key={t.id}
            style={{ left: t.pos_x, top: t.pos_y }}
            onPointerDown={(e) => {
              if (!canManage) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setDraggingId(t.id);
              setOffset({ x: e.clientX - rect.left, y: e.clientY - rect.top });
            }}
            onDoubleClick={() => router.push(`/mesas/${t.id}`)}
            className={`absolute w-[132px] p-3 rounded-xl border-2 shadow-md cursor-grab active:cursor-grabbing ${STATUS_STYLES[t.status]}`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                router.push(`/mesas/${t.id}`);
              }}
              className="w-full text-left"
            >
              <p className="font-bold text-sm truncate">{t.name}</p>
              <p className="text-[11px] opacity-80 mt-0.5">{STATUS_LABELS[t.status]}</p>
            </button>

            {canManage && t.status === 'disponible' && (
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
        ))}
      </div>
    </div>
  );
}
