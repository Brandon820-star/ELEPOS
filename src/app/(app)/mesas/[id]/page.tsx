'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

type ProductOpt = { id: string; name: string; sale_price: number };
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

  const [tableName, setTableName] = useState('');
  const [canCharge, setCanCharge] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');
  const [servicePct, setServicePct] = useState<number>(10);
  const [showPrecuenta, setShowPrecuenta] = useState(false);

  // Estado de cobro con múltiples métodos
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
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase.from('profiles').select('role, active').eq('id', user.id).maybeSingle();
      setCanCharge(Boolean(profile?.active && ['socio', 'cajero'].includes(profile.role)));
    } else {
      setCanCharge(false);
    }

    const [{ data: t }, { data: prods }] = await Promise.all([
      supabase.from('tables').select('id, name, active_order_id').eq('id', tableId).single(),
      supabase
        .from('products')
        .select('id, name, sale_price')
        .neq('status', 'archivado')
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
      }))
    );
  }

  useEffect(() => {
    void loadAll();
  }, [tableId]);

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

  async function addItem() {
    const prod = products.find((p) => p.id === selectedProdId);
    if (!prod || qty <= 0) return;
    setMsg(null);
    const activeId = await ensureOpenOrder();
    if (!activeId) return;

    const { error } = await supabase.from('table_order_items').insert({
      order_id: activeId,
      product_id: prod.id,
      product_name_snapshot: prod.name,
      unit_price_snapshot: prod.sale_price,
      quantity: qty,
      notes: notes.trim() || null,
      status: 'borrador',
    });

    if (error) {
      setMsg(error.message);
      return;
    }
    setNotes('');
    setQty(1);
    await loadAll();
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
    const reason = window.prompt('Motivo de la eliminación (opcional):') || '';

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
    if (sumPayments === 0 && total > 0) {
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

      setMsg(`Venta finalizada. Total: $${Number(data.total).toLocaleString('es-CO')}`);
      setShowPrecuenta(false);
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

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Link href="/mesas" className="text-sm text-slate-400 hover:underline">
            ← Volver a mesas
          </Link>
          <h1 className="text-2xl font-bold">{tableName || 'Mesa'}</h1>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold"
        >
          Imprimir
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-slate-800 border border-amber-500/50 text-amber-200 text-sm">
          {msg}
        </div>
      )}

      {/* Agregar producto */}
      <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
        <h2 className="font-semibold text-sm">Agregar producto a la cuenta</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={selectedProdId}
            onChange={(e) => setSelectedProdId(e.target.value)}
            className="sm:col-span-2 p-2.5 rounded-lg bg-slate-800 border border-slate-600 text-sm"
          >
            <option value="">-- Seleccionar producto --</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — ${p.sale_price.toLocaleString('es-CO')}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
            placeholder="Cantidad"
            className="p-2.5 rounded-lg bg-slate-800 border border-slate-600 text-sm"
          />
        </div>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Observaciones (ej. sin hielo, doble shot)"
          className="w-full p-2.5 rounded-lg bg-slate-800 border border-slate-600 text-sm"
        />
        <button
          type="button"
          onClick={addItem}
          className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold text-sm"
        >
          + Agregar a la cuenta
        </button>
      </div>

      {/* Lista de productos en la cuenta */}
      <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
        <h2 className="font-semibold">Cuenta actual ({items.length} ítems)</h2>
        {items.length === 0 ? (
          <p className="text-sm text-slate-400">No hay productos en esta mesa todavía.</p>
        ) : (
          <ul className="divide-y divide-slate-800 text-sm">
            {items.map((it) => (
              <li key={it.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {it.quantity}× {it.product_name_snapshot}{' '}
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      {it.status}
                    </span>
                  </p>
                  {it.notes && <p className="text-xs text-slate-400">{it.notes}</p>}
                  <p className="text-xs text-slate-400">
                    Unitario: ${Number(it.unit_price_snapshot).toLocaleString('es-CO')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">
                    ${(Number(it.unit_price_snapshot) * Number(it.quantity)).toLocaleString('es-CO')}
                  </p>
                  {it.status === 'borrador' && (
                    <button
                      type="button"
                      onClick={() => removeDraftItem(it.id)}
                      className="text-xs text-red-400 hover:underline"
                    >
                      Quitar
                    </button>
                  )}
                  {(it.status === 'comandado' || it.status === 'preparado') && (
                    <button
                      type="button"
                      onClick={() => void voidCommandedItem(it.id)}
                      className="text-xs text-amber-400 hover:underline"
                    >
                      Anular (PIN)
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {hasDraft && (
          <button
            type="button"
            onClick={sendToBartender}
            className="w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-black font-semibold text-sm"
          >
            Enviar pedido al bartender
          </button>
        )}
      </div>

      {/* Precuenta y cobro con múltiples métodos */}
      {!canCharge && items.length > 0 && (
        <p className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-slate-300">
          Puedes consultar y enviar pedidos. El cobro de la cuenta está habilitado únicamente para socio y cajero.
        </p>
      )}
      {canCharge && items.length > 0 && (
        <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">Servicio:</span>
            <div className="flex gap-2">
              {[0, 10, 15, 20].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setServicePct(pct)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    servicePct === pct
                      ? 'bg-amber-500 text-black border-amber-500'
                      : 'bg-slate-800 border-slate-600 text-slate-200'
                  }`}
                >
                  {pct === 0 ? 'Sin servicio' : `${pct}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="text-sm space-y-1 border-t border-slate-800 pt-3">
            <div className="flex justify-between">
              <span className="text-slate-400">Subtotal</span>
              <span>${subtotal.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Servicio ({servicePct}%)</span>
              <span>${serviceAmount.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-lg font-bold text-amber-400 pt-1">
              <span>Total a pagar</span>
              <span>${total.toLocaleString('es-CO')}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowPrecuenta((v) => !v)}
              className="py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-semibold text-sm"
            >
              {showPrecuenta ? 'Ocultar precuenta' : 'Ver precuenta'}
            </button>
            <button
              type="button"
              onClick={openCheckoutPanel}
              className="py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-sm"
            >
              Cobrar / Métodos de pago
            </button>
          </div>

          {showCheckout && (
            <div className="mt-3 p-4 rounded-xl bg-slate-800/80 border border-emerald-500/40 space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-emerald-300">Selecciona uno o varios métodos de pago</h3>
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
                    className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-700 border border-slate-600 text-xs"
                  >
                    Todo a {METHOD_LABELS[m]}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.keys(METHOD_LABELS) as PayMethod[]).map((m) => (
                  <label key={m} className="flex items-center justify-between gap-2 bg-slate-900 p-2 rounded-lg border border-slate-700">
                    <span className="text-xs font-medium">{METHOD_LABELS[m]}</span>
                    <input
                      inputMode="decimal"
                      placeholder="0"
                      value={payments[m]}
                      onChange={(e) =>
                        setPayments((prev) => ({ ...prev, [m]: e.target.value }))
                      }
                      className="w-28 p-1.5 rounded bg-slate-800 border border-slate-600 text-right text-xs"
                    />
                  </label>
                ))}
              </div>

              {creditAmount > 0 && (
                <div>
                  <label className="text-xs font-semibold text-amber-300 block mb-1">
                    Nombre del cliente (obligatorio para Crédito)
                  </label>
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ej. Juan Pérez"
                    className="w-full p-2 rounded-lg bg-slate-900 border border-amber-500/60 text-sm"
                  />
                </div>
              )}

              <div className="flex justify-between text-xs pt-2 border-t border-slate-700">
                <span>
                  Suma pagos: <strong>${sumPayments.toLocaleString('es-CO')}</strong>
                </span>
                <span className={remaining === 0 ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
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
                className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-black font-bold text-sm"
              >
                {busy ? 'Finalizando...' : 'Confirmar cobro y cerrar mesa'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
