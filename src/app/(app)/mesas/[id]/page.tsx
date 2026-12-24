'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { hasPermission, type UserPermissions } from '@/lib/permissions';

type ProductOpt = {
  id: string;
  name: string;
  sale_price: number;
  category: string;
};

type OrderItem = {
  id: string;
  product_id: string;
  product_name_snapshot: string;
  unit_price_snapshot: number;
  quantity: number;
  notes: string | null;
  status: 'borrador' | 'comandado' | 'preparado' | 'eliminado';
};

type PayMethod = 'efectivo' | 'transferencia' | 'tarjeta' | 'qr' | 'credito';

const METHOD_LABELS: Record<PayMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  qr: 'QR',
  credito: 'Crédito',
};

export default function MesaDetallePage() {
  const { id: tableId } = useParams<{ id: string }>();
  const supabase = createClient();
  const router = useRouter();
  const saving = useRef(false);

  const [tableName, setTableName] = useState('');
  const [canCharge, setCanCharge] = useState(false);
  const [canVoidWithPin, setCanVoidWithPin] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);

  // Filtros columna izquierda
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('todas');
  const [itemNotes, setItemNotes] = useState('');

  // Servicio y precuenta
  const [servicePct, setServicePct] = useState<number>(10);
  const [showCheckout, setShowCheckout] = useState(false);
  const [payments, setPayments] = useState<Record<PayMethod, string>>({
    efectivo: '',
    transferencia: '',
    tarjeta: '',
    qr: '',
    credito: '',
  });
  const [customerName, setCustomerName] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, active, permissions')
        .eq('id', user.id)
        .maybeSingle();

      const typed = profile as {
        role: string;
        active: boolean;
        permissions: Partial<UserPermissions> | null;
      } | null;

      setCanCharge(hasPermission(typed, 'cobrar_mesas'));
      setCanVoidWithPin(hasPermission(typed, 'anular_con_pin'));
    } else {
      setCanCharge(false);
      setCanVoidWithPin(false);
    }

    const [{ data: t }, { data: prods }] = await Promise.all([
      supabase
        .from('tables')
        .select('id, name, active_order_id')
        .eq('id', tableId)
        .single(),
      supabase
        .from('products')
        .select('id, name, sale_price, category')
        .neq('status', 'archivado')
        .neq('kind', 'ingrediente')
        .order('name'),
    ]);

    if (t) {
      setTableName(t.name);
      setOrderId(t.active_order_id);
      if (t.active_order_id) {
        const { data: orderItems } = await supabase
          .from('table_order_items')
          .select('*')
          .eq('order_id', t.active_order_id)
          .neq('status', 'eliminado')
          .order('created_at', { ascending: true });
        setItems((orderItems as OrderItem[]) || []);
      } else {
        setItems([]);
      }
    }

    setProducts(
      (prods || []).map((p: any) => ({
        id: p.id,
        name: p.name,
        sale_price: Number(p.sale_price) || 0,
        category: String(p.category || 'general'),
      }))
    );
  }

  useEffect(() => {
    void loadAll();
  }, [tableId]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) set.add(p.category);
    return ['todas', ...Array.from(set).sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'todas' && p.category !== selectedCategory) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, search, selectedCategory]);

  async function ensureOpenOrder(): Promise<string | null> {
    if (orderId) return orderId;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data: newOrder, error } = await supabase
      .from('table_orders')
      .insert({ table_id: tableId, status: 'abierta', opened_by: user?.id ?? null })
      .select('id')
      .single();

    if (error || !newOrder) {
      setMsg(error?.message || 'No se pudo abrir la cuenta.');
      return null;
    }

    await supabase
      .from('tables')
      .update({ status: 'ocupada', active_order_id: newOrder.id })
      .eq('id', tableId);

    setOrderId(newOrder.id);
    return newOrder.id;
  }

  async function changeQty(item: OrderItem, delta: number) {
    if (saving.current) return;
    saving.current = true;
    const next = Number(item.quantity) + delta;
    const { error } = await supabase
      .from('table_order_items')
      .update(next > 0 ? { quantity: next } : { status: 'eliminado' })
      .eq('id', item.id)
      .eq('status', 'borrador');
    if (error) setMsg(error.message);
    await loadAll();
    saving.current = false;
  }

  async function addProduct(prod: ProductOpt, qty = 1) {
    const note = itemNotes.trim() || null;
    const same = items.find(
      (it) => it.status === 'borrador' && it.product_id === prod.id && (it.notes || null) === note
    );
    if (same) {
      await changeQty(same, qty);
      setItemNotes('');
      return;
    }
    if (saving.current) return;
    saving.current = true;
    setMsg(null);
    const activeId = await ensureOpenOrder();
    if (activeId) {
      const { error } = await supabase.from('table_order_items').insert({
        order_id: activeId,
        product_id: prod.id,
        product_name_snapshot: prod.name,
        unit_price_snapshot: prod.sale_price,
        quantity: qty,
        notes: note,
        status: 'borrador',
      });
      if (error) setMsg(error.message);
      else setItemNotes('');
      await loadAll();
    }
    saving.current = false;
  }

  async function sendToBartender() {
    if (!orderId) return;
    setMsg(null);
    const { error } = await supabase
      .from('table_order_items')
      .update({
        status: 'comandado',
        sent_at: new Date().toISOString(),
        command_batch_id: crypto.randomUUID(),
      })
      .eq('order_id', orderId)
      .eq('status', 'borrador');

    if (error) {
      setMsg(error.message);
      return;
    }
    setMsg('Pedido enviado al bartender.');
    await loadAll();
  }

  async function removeDraftItem(itemId: string) {
    await supabase.from('table_order_items').update({ status: 'eliminado' }).eq('id', itemId);
    await loadAll();
  }

  async function voidCommandedItem(itemId: string) {
    const pin = window.prompt('Ingresa la clave de gerencia para eliminar este producto comandado:');
    if (!pin) return;
    const reason = window.prompt('Motivo de la eliminación (opcional):') || 'Anulación desde mesa';

    setMsg(null);
    const res = await fetch('/api/mesas/void-item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, pin, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || 'No se pudo eliminar el producto.');
      return;
    }
    setMsg('Producto eliminado con autorización de gerencia.');
    await loadAll();
  }

  const subtotal = items.reduce(
    (acc, it) => acc + Number(it.unit_price_snapshot) * Number(it.quantity),
    0
  );
  const serviceAmount = Math.round(subtotal * (servicePct / 100));
  const total = subtotal + serviceAmount;
  const hasDraft = items.some((it) => it.status === 'borrador');

  const paymentList = (Object.keys(METHOD_LABELS) as PayMethod[])
    .map((m) => ({
      method: m,
      amount: Math.round(Number((payments[m] || '').replace(',', '.')) || 0),
    }))
    .filter((p) => p.amount > 0);

  const sumPayments = paymentList.reduce((acc, p) => acc + p.amount, 0);
  const remaining = total - sumPayments;
  const creditAmount = paymentList
    .filter((p) => p.method === 'credito')
    .reduce((acc, p) => acc + p.amount, 0);

  function fillAllWith(method: PayMethod) {
    setPayments({
      efectivo: '',
      transferencia: '',
      tarjeta: '',
      qr: '',
      credito: '',
      [method]: String(total),
    });
  }

  function openCheckoutPanel() {
    setShowCheckout(true);
    if (total > 0) {
      fillAllWith('efectivo');
    }
  }

  async function finalizeSale() {
    if (!orderId) return;
    if (total > 0 && Math.abs(sumPayments - total) > 1) {
      setMsg(
        `La suma de los pagos ($${sumPayments.toLocaleString('es-CO')}) debe ser igual al total ($${total.toLocaleString('es-CO')}).`
      );
      return;
    }
    if (creditAmount > 0 && !customerName.trim()) {
      setMsg('Ingresa el nombre del cliente para registrar el crédito.');
      return;
    }

    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/mesas/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          servicePercent: servicePct,
          payments: paymentList,
          customerName: customerName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al cobrar');
      router.push('/mesas');
      router.refresh();
      return;

      setMsg(`Venta finalizada. Total: $${Number(data.total).toLocaleString('es-CO')}`);
      setShowCheckout(false);
      setCustomerName('');
      setPayments({ efectivo: '', transferencia: '', tarjeta: '', qr: '', credito: '' });
      await loadAll();
    } catch (err: any) {
      setMsg(err?.message || 'Error al finalizar venta.');
    } finally {
      setBusy(false);
    }
  }

  const grouped = Object.values(
    items.reduce<Record<string, { name: string; qty: number; price: number }>>((acc, it) => {
      const key = it.product_id + '|' + it.unit_price_snapshot;
      acc[key] ??= { name: it.product_name_snapshot, qty: 0, price: Number(it.unit_price_snapshot) };
      acc[key].qty += Number(it.quantity);
      return acc;
    }, {})
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <div>
          <Link href="/mesas" className="text-sm text-slate-400 hover:underline">
            ← Volver a mesas
          </Link>
          <h1 className="text-2xl font-bold">{tableName || 'Mesa'}</h1>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold hover:bg-slate-700"
        >
          Imprimir precuenta
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-amber-500/50 bg-slate-800 p-3 text-sm text-amber-200 print:hidden">
          {msg}
        </div>
      )}

      {/* Layout de 2 columnas: Izquierda catálogo | Derecha dividida en 2 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* COLUMNA IZQUIERDA: Buscador, filtro rápido y lista de productos */}
        <section className="flex flex-col rounded-xl border border-slate-700 bg-slate-900 p-4 lg:col-span-5 lg:h-[calc(100dvh-11rem)] print:hidden">
          <div className="space-y-2 pb-3">
            <h2 className="text-sm font-semibold">Productos</h2>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto..."
              className="w-full rounded-lg border border-slate-600 bg-slate-800 p-2.5 text-sm"
            />
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                    selectedCategory === cat
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <input
              value={itemNotes}
              onChange={(e) => setItemNotes(e.target.value)}
              placeholder="Nota opcional para el siguiente ítem (ej. sin hielo)"
              className="w-full rounded-lg border border-slate-700 bg-slate-800/70 p-2 text-xs"
            />
          </div>

          <ul className="flex-1 divide-y divide-slate-800 overflow-y-auto pr-1">
            {filteredProducts.length === 0 ? (
              <li className="py-6 text-center text-xs text-slate-400">
                No se encontraron productos.
              </li>
            ) : (
              filteredProducts.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-slate-400">
                      ${p.sale_price.toLocaleString('es-CO')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void addProduct(p, 1)}
                    className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-amber-600"
                  >
                    + Agregar
                  </button>
                </li>
              ))
            )}
          </ul>
        </section>

        {/* COLUMNA DERECHA: Arriba cuenta actual | Abajo fijo totales y acciones */}
        <section className="flex flex-col gap-3 lg:col-span-7 lg:h-[calc(100dvh-11rem)] print:h-auto">
          {/* ARRIBA: Productos seleccionados / cuenta actual */}
          <div className="flex flex-1 flex-col overflow-hidden print:overflow-visible rounded-xl border border-slate-700 bg-slate-900 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">Cuenta actual ({items.length} ítems)</h2>
              {hasDraft && (
                <button
                  type="button"
                  onClick={sendToBartender}
                  className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-sky-600 print:hidden"
                >
                  Enviar pedido al bartender
                </button>
              )}
            </div>

            <ul className="hidden text-sm print:block">
              {grouped.map((g) => (
                <li key={g.name + g.price} className="flex justify-between py-1">
                  <span>{g.qty}× {g.name}</span>
                  <span>${(g.qty * g.price).toLocaleString('es-CO')}</span>
                </li>
              ))}
            </ul>

            <div className="flex-1 overflow-y-auto pr-1 print:hidden">
              {items.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No hay productos en esta mesa todavía.
                </p>
              ) : (
                <ul className="divide-y divide-slate-800 text-sm">
                  {items.map((it) => (
                    <li
                      key={it.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          {it.quantity}× {it.product_name_snapshot}{' '}
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                            {it.status}
                          </span>
                        </p>
                        {it.notes && (
                          <p className="text-xs text-slate-400">{it.notes}</p>
                        )}
                        <p className="text-xs text-slate-400">
                          Unitario: ${Number(it.unit_price_snapshot).toLocaleString('es-CO')}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold">
                          ${(Number(it.unit_price_snapshot) * Number(it.quantity)).toLocaleString('es-CO')}
                        </p>
                        {it.status === 'borrador' && (
                          <div className="mt-1 flex items-center justify-end gap-2 print:hidden">
                            <button type="button" aria-label="Quitar uno" onClick={() => void changeQty(it, -1)}
                              className="h-9 w-9 rounded-lg bg-slate-700 text-lg font-bold">−</button>
                            <button type="button" aria-label="Agregar uno" onClick={() => void changeQty(it, 1)}
                              className="h-9 w-9 rounded-lg bg-amber-500 text-lg font-bold text-black">+</button>
                            <button type="button" onClick={() => removeDraftItem(it.id)}
                              className="text-xs text-red-400 hover:underline">Quitar</button>
                          </div>
                        )}
                        {it.status === 'comandado' &&
                          canVoidWithPin && (
                            <button
                              type="button"
                              onClick={() => void voidCommandedItem(it.id)}
                              className="text-xs text-amber-400 hover:underline print:hidden"
                            >
                              Anular (PIN)
                            </button>
                          )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* ABAJO FIJO: Subtotal, servicio, total y acciones */}
          <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
            {canCharge && (
              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <span className="text-xs font-semibold text-slate-300">Servicio:</span>
                <div className="flex gap-1.5">
                  {[0, 10, 15, 20].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setServicePct(pct)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        servicePct === pct
                          ? 'border-amber-500 bg-amber-500 text-black'
                          : 'border-slate-600 bg-slate-800 text-slate-200'
                      }`}
                    >
                      {pct === 0 ? 'Sin servicio' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1 border-t border-slate-800 pt-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-400">Subtotal</span>
                <span>${subtotal.toLocaleString('es-CO')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Servicio ({servicePct}%)</span>
                <span>${serviceAmount.toLocaleString('es-CO')}</span>
              </div>
              <div className="flex justify-between pt-1 text-lg font-bold text-amber-400">
                <span>Total a pagar</span>
                <span>${total.toLocaleString('es-CO')}</span>
              </div>
            </div>

            {!canCharge && items.length > 0 && (
              <p className="rounded-lg bg-slate-800/70 p-2.5 text-xs text-slate-300 print:hidden">
                Puedes consultar y enviar pedidos. El cobro está habilitado únicamente para quien tenga permiso de cobro.
              </p>
            )}

            {canCharge && items.length > 0 && (
              <div className="flex gap-2 print:hidden">
                <button
                  type="button"
                  onClick={openCheckoutPanel}
                  className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-bold text-black hover:bg-emerald-600"
                >
                  Cobrar / Métodos de pago
                </button>
              </div>
            )}

            {canCharge && showCheckout && (
              <div className="fixed inset-x-0 bottom-0 z-40 mx-auto max-h-[75dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-t-2xl border border-emerald-500/40 bg-slate-900 p-4 text-sm shadow-2xl print:hidden">
                {msg && <p className="rounded-lg border border-amber-500/50 p-2 text-amber-200">{msg}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-emerald-300">Métodos de pago</h3>
                  <button
                    type="button"
                    onClick={() => setShowCheckout(false)}
                    className="text-xs text-slate-400 hover:underline"
                  >
                    Cerrar
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(METHOD_LABELS) as PayMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => fillAllWith(m)}
                      className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs hover:bg-slate-700"
                    >
                      Todo a {METHOD_LABELS[m]}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(Object.keys(METHOD_LABELS) as PayMethod[]).map((m) => (
                    <label
                      key={m}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900 p-2"
                    >
                      <span className="text-xs font-medium">{METHOD_LABELS[m]}</span>
                      <input
                        inputMode="decimal"
                        placeholder="0"
                        value={payments[m]}
                        onChange={(e) =>
                          setPayments((prev) => ({ ...prev, [m]: e.target.value }))
                        }
                        className="w-28 rounded border border-slate-600 bg-slate-800 p-1.5 text-right text-xs"
                      />
                    </label>
                  ))}
                </div>

                {creditAmount > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-amber-300">
                      Nombre del cliente (obligatorio para Crédito)
                    </label>
                    <input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ej. Juan Pérez"
                      className="w-full rounded-lg border border-amber-500/60 bg-slate-900 p-2 text-sm"
                    />
                  </div>
                )}

                <div className="flex justify-between border-t border-slate-700 pt-2 text-xs">
                  <span>
                    Suma pagos: <strong>${sumPayments.toLocaleString('es-CO')}</strong>
                  </span>
                  <span
                    className={
                      remaining === 0
                        ? 'font-bold text-emerald-400'
                        : 'font-bold text-amber-400'
                    }
                  >
                    {remaining === 0
                      ? 'Cuadra exacto'
                      : remaining > 0
                        ? `Falta: $${remaining.toLocaleString('es-CO')}`
                        : `Sobra: $${Math.abs(remaining).toLocaleString('es-CO')}`}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={busy || (total > 0 && Math.abs(remaining) > 1)}
                  onClick={finalizeSale}
                  className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-bold text-black hover:bg-emerald-600 disabled:opacity-50"
                >
                  {busy ? 'Finalizando...' : 'Confirmar cobro y cerrar mesa'}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
