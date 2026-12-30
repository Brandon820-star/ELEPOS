'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { hasPermission } from '@/lib/permissions';

type Product = { id: string; name: string; sale_price: number; category: string };
type Item = {
  id: string; product_id: string; product_name_snapshot: string; unit_price_snapshot: number;
  quantity: number; notes: string | null; status: string;
};
const METHODS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', qr: 'QR', credito: 'Crédito' };
type Method = keyof typeof METHODS;
const EMPTY = { efectivo: '', transferencia: '', tarjeta: '', qr: '', credito: '' };
const cop = (n: number) => `$${n.toLocaleString('es-CO')}`;
const BOX = 'rounded-xl border border-slate-700 bg-slate-900 p-4';
const INPUT = 'w-full rounded-lg border border-slate-600 bg-slate-800 p-2.5 text-sm';

export default function MesaDetallePage() {
  const { id: tableId } = useParams<{ id: string }>();
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [table, setTable] = useState({ name: '', customer: '' });
  const [perms, setPerms] = useState({ charge: false, voidPin: false });
  const [products, setProducts] = useState<Product[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('todas');
  const [note, setNote] = useState('');
  const [servicePct, setServicePct] = useState(10);
  const [checkout, setCheckout] = useState(false);
  const [payments, setPayments] = useState<Record<Method, string>>(EMPTY);
  const [customer, setCustomer] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const itemsRef = useRef<Item[]>([]);
  const orderRef = useRef<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);

  function apply(next: Item[]) {
    itemsRef.current = next;
    setItems(next);
  }

  async function loadItems() {
    if (!orderRef.current) return;
    const { data } = await supabase.from('table_order_items').select('*')
      .eq('order_id', orderRef.current).neq('status', 'eliminado').order('created_at');
    if (pending.current <= 1) apply((data as Item[]) ?? []);
  }

  // Guarda en orden, sin frenar la pantalla
  function enqueue(job: () => Promise<{ message: string } | null>) {
    pending.current++;
    queue.current = queue.current.then(async () => {
      try {
        const error = await job();
        if (error) throw error;
      } catch (e: any) {
        setMsg(`No se guardó: ${e?.message}`);
        await loadItems();
      }
      pending.current--;
    });
    return queue.current;
  }

  useEffect(() => {
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      const [{ data: profile }, { data: t }, { data: prods }] = await Promise.all([
        supabase.from('profiles').select('role, active, permissions').eq('id', session?.user.id ?? '').maybeSingle(),
        supabase.from('tables').select('name, customer_name, active_order_id').eq('id', tableId).single(),
        supabase.from('products').select('id, name, sale_price, category')
          .neq('status', 'archivado').neq('kind', 'ingrediente').order('name'),
      ]);
      setPerms({ charge: hasPermission(profile, 'cobrar_mesas'), voidPin: hasPermission(profile, 'anular_con_pin') });
      setProducts((prods ?? []).map((p) => ({ ...p, sale_price: Number(p.sale_price) || 0 })));
      if (!t) return;
      setTable({ name: t.name, customer: t.customer_name ?? '' });
      setCustomer(t.customer_name ?? '');
      orderRef.current = t.active_order_id;
      await loadItems();
    }
    void init();
  }, [tableId]);

  async function ensureOrder() {
    if (orderRef.current) return orderRef.current;
    const { data: t } = await supabase.from('tables').select('active_order_id').eq('id', tableId).single();
    if (t?.active_order_id) return (orderRef.current = t.active_order_id as string);
    const { data: { session } } = await supabase.auth.getSession();
    const { data, error } = await supabase.from('table_orders')
      .insert({ table_id: tableId, status: 'abierta', opened_by: session?.user.id ?? null })
      .select('id').single();
    if (error) throw error;
    const res = await supabase.from('tables').update({ status: 'ocupada', active_order_id: data.id }).eq('id', tableId);
    if (res.error) throw res.error;
    return (orderRef.current = data.id as string);
  }

  function changeQty(itemId: string, delta: number) {
    const item = itemsRef.current.find((i) => i.id === itemId);
    if (!item) return;
    const quantity = Number(item.quantity) + delta;
    apply(quantity > 0
      ? itemsRef.current.map((i) => (i.id === itemId ? { ...i, quantity } : i))
      : itemsRef.current.filter((i) => i.id !== itemId));
    void enqueue(async () => (await supabase.from('table_order_items')
      .update(quantity > 0 ? { quantity } : { status: 'eliminado' })
      .eq('id', itemId).eq('status', 'borrador')).error);
  }

  function addProduct(p: Product) {
    const notes = note.trim() || null;
    setNote('');
    const same = itemsRef.current.find((i) => i.status === 'borrador' && i.product_id === p.id && (i.notes || null) === notes);
    if (same) return changeQty(same.id, 1);
    const item: Item = {
      id: crypto.randomUUID(), product_id: p.id, product_name_snapshot: p.name,
      unit_price_snapshot: p.sale_price, quantity: 1, notes, status: 'borrador',
    };
    apply([...itemsRef.current, item]);
    void enqueue(async () => {
      const order_id = await ensureOrder();
      return (await supabase.from('table_order_items').insert({ ...item, order_id })).error;
    });
  }

  async function sendToBartender() {
    setBusy(true);
    setMsg(null);
    await enqueue(async () => {
      const { error } = await supabase.from('table_order_items')
        .update({ status: 'comandado', sent_at: new Date().toISOString(), command_batch_id: crypto.randomUUID() })
        .eq('order_id', orderRef.current).eq('status', 'borrador');
      if (!error) {
        setMsg('Pedido enviado al bartender.');
        await loadItems();
      }
      return error;
    });
    setBusy(false);
  }

  async function voidItem(itemId: string) {
    const pin = window.prompt('Clave de gerencia para eliminar este producto:');
    if (!pin) return;
    const reason = window.prompt('Motivo (opcional):') || 'Anulación desde mesa';
    const res = await fetch('/api/mesas/void-item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, pin, reason }),
    });
    const data = await res.json();
    if (!res.ok) return setMsg(data.error || 'No se pudo eliminar.');
    setMsg('Producto eliminado.');
    await loadItems();
  }

  const subtotal = items.reduce((a, i) => a + Number(i.unit_price_snapshot) * Number(i.quantity), 0);
  const service = Math.round(subtotal * (servicePct / 100));
  const total = subtotal + service;
  const methods = Object.keys(METHODS) as Method[];
  const paid = methods
    .map((method) => ({ method, amount: Math.round(Number(payments[method].replace(',', '.')) || 0) }))
    .filter((p) => p.amount > 0);
  const remaining = total - paid.reduce((a, p) => a + p.amount, 0);
  const isCredit = paid.some((p) => p.method === 'credito');
  const fill = (m: Method) => setPayments({ ...EMPTY, [m]: String(total) });

  async function finalize() {
    if (isCredit && !customer.trim()) return setMsg('Ingresa el nombre del cliente para el crédito.');
    setBusy(true);
    setMsg(null);
    try {
      await queue.current;
      const res = await fetch('/api/mesas/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: orderRef.current, servicePercent: servicePct, payments: paid, customerName: customer.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al cobrar');
      router.push('/mesas');
      router.refresh();
    } catch (e: any) {
      setMsg(e?.message);
      setBusy(false);
    }
  }

  const categories = ['todas', ...Array.from(new Set(products.map((p) => p.category))).sort()];
  const visible = products.filter((p) =>
    (category === 'todas' || p.category === category) && p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <Link href="/mesas" className="text-sm text-slate-400">← Volver a mesas</Link>
          <h1 className="text-2xl font-bold">{table.customer || table.name || 'Mesa'}</h1>
          {table.customer && <p className="text-xs text-slate-400">{table.name}</p>}
        </div>
        <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-600 px-3 py-2 text-xs">
          Imprimir precuenta
        </button>
      </div>
      {msg && <p className="rounded-lg border border-amber-500/50 p-3 text-sm text-amber-200 print:hidden">{msg}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${BOX} space-y-2 print:hidden`}>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar producto..." className={INPUT} />
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {categories.map((c) => (
              <button key={c} type="button" onClick={() => setCategory(c)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs capitalize ${category === c ? 'bg-amber-500 text-black' : 'bg-slate-800'}`}>
                {c.replace('_', ' ')}
              </button>
            ))}
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota para el siguiente ítem" className={INPUT} />
          <ul className="max-h-[50dvh] divide-y divide-slate-800 overflow-y-auto">
            {visible.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <span className="text-sm">{p.name}<span className="block text-xs text-slate-400">{cop(p.sale_price)}</span></span>
                <button type="button" onClick={() => addProduct(p)} className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-black">
                  + Agregar
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${BOX} space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Cuenta actual</h2>
            {items.some((i) => i.status === 'borrador') && (
              <button type="button" disabled={busy} onClick={sendToBartender}
                className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-black disabled:opacity-50 print:hidden">
                Enviar pedido al bartender
              </button>
            )}
          </div>
          <ul className="divide-y divide-slate-800 text-sm">
            {items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 py-2">
                <div>
                  <p>{i.quantity}× {i.product_name_snapshot} <span className="text-xs text-slate-400 print:hidden">{i.status}</span></p>
                  {i.notes && <p className="text-xs text-slate-400">{i.notes}</p>}
                </div>
                <div className="text-right">
                  <p>{cop(Number(i.unit_price_snapshot) * Number(i.quantity))}</p>
                  {i.status === 'borrador' && (
                    <div className="mt-1 flex justify-end gap-2 print:hidden">
                      <button type="button" aria-label="Quitar uno" onClick={() => changeQty(i.id, -1)} className="h-9 w-9 rounded-lg bg-slate-700">−</button>
                      <button type="button" aria-label="Agregar uno" onClick={() => changeQty(i.id, 1)} className="h-9 w-9 rounded-lg bg-amber-500 text-black">+</button>
                      <button type="button" onClick={() => changeQty(i.id, -Number(i.quantity))} className="text-xs text-red-400">Quitar</button>
                    </div>
                  )}
                  {i.status !== 'borrador' && perms.voidPin && (
                    <button type="button" onClick={() => void voidItem(i.id)} className="text-xs text-amber-400 print:hidden">Anular (PIN)</button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <div className="space-y-1 border-t border-slate-800 pt-2 text-sm">
            {perms.charge && (
              <div className="flex gap-1.5 pb-2 print:hidden">
                {[0, 10, 15, 20].map((pct) => (
                  <button key={pct} type="button" onClick={() => setServicePct(pct)}
                    className={`rounded-lg px-2.5 py-1 text-xs ${servicePct === pct ? 'bg-amber-500 text-black' : 'bg-slate-800'}`}>
                    {pct}%
                  </button>
                ))}
              </div>
            )}
            <p className="flex justify-between"><span>Subtotal</span><span>{cop(subtotal)}</span></p>
            <p className="flex justify-between"><span>Servicio ({servicePct}%)</span><span>{cop(service)}</span></p>
            <p className="flex justify-between text-lg font-bold text-amber-400"><span>Total</span><span>{cop(total)}</span></p>
          </div>
          {perms.charge && items.length > 0 && (
            <button type="button" onClick={() => { setCheckout(true); fill('efectivo'); }}
              className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-bold text-black print:hidden">
              Cobrar
            </button>
          )}
        </section>
      </div>

      {checkout && (
        <div className="fixed inset-x-0 bottom-0 z-40 mx-auto max-h-[75dvh] max-w-lg space-y-3 overflow-y-auto rounded-t-2xl border border-emerald-500/40 bg-slate-900 p-4 text-sm print:hidden">
          {msg && <p className="text-amber-200">{msg}</p>}
          <div className="flex justify-between">
            <h3 className="font-bold text-emerald-300">Métodos de pago · {cop(total)}</h3>
            <button type="button" onClick={() => setCheckout(false)} className="text-xs text-slate-400">Cerrar</button>
          </div>
          {methods.map((m) => (
            <div key={m} className="flex items-center gap-2">
              <button type="button" onClick={() => fill(m)} className="flex-1 rounded-lg border border-slate-600 p-2 text-left">
                Todo a {METHODS[m]}
              </button>
              <input inputMode="decimal" placeholder="0" aria-label={METHODS[m]} value={payments[m]}
                onChange={(e) => setPayments((prev) => ({ ...prev, [m]: e.target.value }))}
                className="w-28 rounded-lg border border-slate-600 bg-slate-800 p-2 text-right" />
            </div>
          ))}
          {isCredit && (
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre del cliente (crédito)" className={INPUT} />
          )}
          <p className="text-xs">
            {remaining === 0 ? 'Cuadra exacto' : remaining > 0 ? `Falta ${cop(remaining)}` : `Sobra ${cop(-remaining)}`}
          </p>
          <button type="button" disabled={busy || Math.abs(remaining) > 1} onClick={finalize}
            className="w-full rounded-lg bg-emerald-500 py-2.5 font-bold text-black disabled:opacity-50">
            {busy ? 'Finalizando...' : 'Confirmar cobro y cerrar mesa'}
          </button>
        </div>
      )}
    </div>
  );
}
