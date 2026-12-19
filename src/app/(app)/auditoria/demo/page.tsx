'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type ProductRow = { id: string; name: string; stock: number };
type DemoInventory = {
  id: string;
  status: 'borrador' | 'pendiente_revision' | 'aprobado' | 'rechazado';
  notes: string | null;
  created_at: string;
  reviewed_at: string | null;
  created_by: string;
  demo_inventory_items: Array<{
    id: string;
    product_id: string;
    system_qty_snapshot: number;
    physical_qty: number;
    difference: number;
    products: { name: string } | null;
  }>;
};

const STATUS_BADGE: Record<DemoInventory['status'], string> = {
  borrador: 'bg-slate-700 text-slate-200',
  pendiente_revision: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
  aprobado: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
  rechazado: 'bg-red-500/20 text-red-300 border border-red-500/40',
};

const STATUS_LABEL: Record<DemoInventory['status'], string> = {
  borrador: 'Borrador',
  pendiente_revision: 'Pendiente de revisión',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
};

export default function InventarioDemoPage() {
  const supabase = createClient();
  const [role, setRole] = useState<string>('bartender');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [history, setHistory] = useState<DemoInventory[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadAll() {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();
      if (prof?.role) setRole(prof.role);
    }

    const [{ data: prods }, { data: stocks }, { data: demos }] = await Promise.all([
      supabase.from('products').select('id, name').neq('status', 'archivado').order('name'),
      supabase.from('product_stock').select('product_id, stock'),
      supabase
        .from('demo_inventories')
        .select(
          `
          id, status, notes, created_at, reviewed_at, created_by,
          demo_inventory_items (
            id, product_id, system_qty_snapshot, physical_qty, difference,
            products ( name )
          )
        `
        )
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    const stockMap = new Map<string, number>();
    for (const s of stocks || []) {
      stockMap.set(s.product_id, Number(s.stock) || 0);
    }

    setProducts(
      (prods || []).map((p: any) => ({
        id: p.id,
        name: p.name,
        stock: stockMap.get(p.id) ?? 0,
      }))
    );
    setHistory((demos as unknown as DemoInventory[]) || []);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function saveDemo(submitStatus: 'borrador' | 'pendiente_revision') {
    const filled = products.filter(
      (p) => counts[p.id] !== undefined && counts[p.id].trim() !== ''
    );
    if (filled.length === 0) {
      setMsg('Ingresa al menos una cantidad física antes de guardar.');
      return;
    }

    setBusy(true);
    setMsg(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setMsg('Sesión expirada.');
      setBusy(false);
      return;
    }

    const { data: demo, error } = await supabase
      .from('demo_inventories')
      .insert({
        created_by: user.id,
        status: submitStatus,
        notes: notes.trim() || null,
      })
      .select('id')
      .single();

    if (error || !demo) {
      setMsg(`Error creando auditoría: ${error?.message}`);
      setBusy(false);
      return;
    }

    const rows = filled.map((p) => {
      const physical = Number(counts[p.id].replace(',', '.')) || 0;
      const diff = Number((physical - p.stock).toFixed(3));
      return {
        demo_inventory_id: demo.id,
        product_id: p.id,
        system_qty_snapshot: p.stock,
        physical_qty: physical,
        difference: diff,
      };
    });

    const { error: itemsErr } = await supabase.from('demo_inventory_items').insert(rows);
    if (itemsErr) {
      setMsg(`Error guardando ítems: ${itemsErr.message}`);
    } else {
      setCounts({});
      setNotes('');
      setMsg(
        submitStatus === 'pendiente_revision'
          ? 'Inventario de demostración enviado a los socios para revisión.'
          : 'Borrador guardado. El inventario oficial no fue modificado.'
      );
      await loadAll();
    }
    setBusy(false);
  }

  async function reviewDemo(demo: DemoInventory, decision: 'aprobado' | 'rechazado') {
    setBusy(true);
    setMsg(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setBusy(false);
      return;
    }

    if (decision === 'aprobado') {
      // Aplicar solo las diferencias al inventario oficial usando tipo 'ajuste'
      for (const it of demo.demo_inventory_items) {
        const diff = Number(it.difference);
        if (diff === 0) continue;
        await supabase.from('inventory_movements').insert({
          product_id: it.product_id,
          type: 'ajuste',
          quantity: diff,
          reason: `Aprobación inventario demo #${demo.id.slice(0, 8)} (físico: ${it.physical_qty}, sistema: ${it.system_qty_snapshot})`,
          user_id: user.id,
        });
      }
    }

    const { error } = await supabase
      .from('demo_inventories')
      .update({
        status: decision,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', demo.id);

    if (error) {
      setMsg(`Error actualizando estado: ${error.message}`);
    } else {
      setMsg(
        decision === 'aprobado'
          ? 'Inventario aprobado y ajustado en el inventario oficial.'
          : 'Inventario rechazado. El inventario oficial permanece intacto.'
      );
      await loadAll();
    }
    setBusy(false);
  }

  const isSocio = role === 'socio';

  return (
    <main className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Inventarios de demostración</h1>
        <p className="text-sm text-muted">
          Los conteos físicos no modifican el inventario oficial hasta que un socio los apruebe.
        </p>
      </div>

      {msg && (
        <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/40 text-amber-200 text-sm">
          {msg}
        </p>
      )}

      {/* Nuevo conteo */}
      <section className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
        <h2 className="font-semibold">Registrar nuevo conteo físico</h2>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-800 pr-1">
          {products.map((p) => {
            const raw = counts[p.id] ?? '';
            const num = raw.trim() === '' ? null : Number(raw.replace(',', '.'));
            const diff = num !== null && Number.isFinite(num) ? num - p.stock : null;
            return (
              <div key={p.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium truncate">{p.name}</p>
                  <p className="text-xs text-muted">
                    Sistema: {p.stock}
                    {diff !== null && (
                      <span className={diff === 0 ? ' text-emerald-400' : ' text-amber-400'}>
                        {' '}
                        · Dif: {diff > 0 ? `+${diff}` : diff}
                      </span>
                    )}
                  </p>
                </div>
                <input
                  inputMode="decimal"
                  placeholder="Físico"
                  value={raw}
                  onChange={(e) =>
                    setCounts((prev) => ({ ...prev, [p.id]: e.target.value }))
                  }
                  className="w-24 p-2 rounded bg-slate-800 border border-slate-600 text-right"
                />
              </div>
            );
          })}
        </div>

        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Observaciones del conteo (opcional)"
          className="w-full p-2.5 rounded-lg bg-slate-800 border border-slate-600 text-sm"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveDemo('borrador')}
            className="btn-quiet min-h-11 text-sm"
          >
            Guardar borrador
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveDemo('pendiente_revision')}
            className="btn min-h-11 text-sm"
          >
            Enviar a socios
          </button>
        </div>
      </section>

      {/* Historial y aprobación */}
      <section className="space-y-3">
        <h2 className="font-semibold text-lg">Historial de auditorías</h2>
        {history.length === 0 ? (
          <p className="card text-muted text-sm">Aún no hay inventarios de demostración.</p>
        ) : (
          history.map((d) => (
            <div key={d.id} className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    Conteo #{d.id.slice(0, 8)} ·{' '}
                    {new Date(d.created_at).toLocaleString('es-CO')}
                  </p>
                  {d.notes && <p className="text-xs text-muted">{d.notes}</p>}
                </div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_BADGE[d.status]}`}>
                  {STATUS_LABEL[d.status]}
                </span>
              </div>

              <ul className="divide-y divide-slate-800 text-xs">
                {d.demo_inventory_items.map((it) => (
                  <li key={it.id} className="py-1.5 flex justify-between gap-2">
                    <span>{it.products?.name || 'Producto'}</span>
                    <span>
                      Sis: {it.system_qty_snapshot} · Fís: {it.physical_qty} ·{' '}
                      <strong className={Number(it.difference) === 0 ? 'text-emerald-400' : 'text-amber-400'}>
                        Dif: {Number(it.difference) > 0 ? `+${it.difference}` : it.difference}
                      </strong>
                    </span>
                  </li>
                ))}
              </ul>

              {isSocio && d.status === 'pendiente_revision' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void reviewDemo(d, 'rechazado')}
                    className="py-2 rounded-lg bg-red-900/60 hover:bg-red-800 border border-red-500/50 text-red-200 font-semibold text-xs"
                  >
                    Rechazar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void reviewDemo(d, 'aprobado')}
                    className="py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-black font-semibold text-xs"
                  >
                    Aprobar y ajustar stock
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>
    </main>
  );
}
