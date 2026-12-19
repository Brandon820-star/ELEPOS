'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { logAudit } from '@/lib/audit';

type CreditRow = {
  id: string;
  order_id: string;
  customer_name: string;
  original_amount: number;
  paid_amount: number;
  pending_amount: number;
  status: 'pendiente' | 'parcial' | 'pagado';
  created_at: string;
};

const STATUS_BADGE: Record<CreditRow['status'], string> = {
  pendiente: 'bg-red-500/20 text-red-300 border border-red-500/40',
  parcial: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
  pagado: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
};

export default function CreditosPage() {
  const supabase = createClient();
  const [credits, setCredits] = useState<CreditRow[]>([]);
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'efectivo' | 'transferencia' | 'tarjeta' | 'qr'>('efectivo');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadCredits() {
    const { data } = await supabase
      .from('customer_credits')
      .select('*')
      .order('created_at', { ascending: false });
    setCredits((data as CreditRow[]) || []);
  }

  useEffect(() => {
    void loadCredits();
  }, []);

  async function registerAbono(c: CreditRow) {
    const amount = Math.round(Number(payAmount.replace(',', '.')) || 0);
    if (amount <= 0 || amount > Number(c.pending_amount)) {
      setMsg('El abono debe ser mayor que 0 y no superar el saldo pendiente.');
      return;
    }

    setBusy(true);
    setMsg(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setBusy(false);
      return;
    }

    const { data: openShift } = await supabase
      .from('cash_shifts')
      .select('id')
      .eq('register_code', 'caja_menor')
      .eq('status', 'abierta')
      .maybeSingle();

    // 1. Insertar abono
    const { error: payErr } = await supabase.from('credit_payments').insert({
      credit_id: c.id,
      shift_id: openShift?.id ?? null,
      method: payMethod,
      amount,
      received_by: user.id,
    });
    if (payErr) {
      setMsg(payErr.message);
      setBusy(false);
      return;
    }

    // 2. Actualizar deuda
    const newPaid = Number(c.paid_amount) + amount;
    const newPending = Math.max(0, Number(c.original_amount) - newPaid);
    const newStatus = newPending === 0 ? 'pagado' : 'parcial';

    await supabase
      .from('customer_credits')
      .update({
        paid_amount: newPaid,
        pending_amount: newPending,
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', c.id);

    // 3. Registrar ingreso en caja correspondiente
    const registerCode = payMethod === 'efectivo' ? 'caja_menor' : 'caja_mayor';
    await supabase.from('cash_movements').insert({
      shift_id: openShift?.id ?? null,
      register_code: registerCode,
      movement_type: 'abono_credito',
      payment_method: payMethod,
      amount,
      concept: `Abono crédito (${payMethod}) - ${c.customer_name}`,
      reference_type: 'customer_credit',
      reference_id: c.id,
      reconciled: payMethod === 'efectivo',
      created_by: user.id,
    });

    const { data: reg } = await supabase
      .from('cash_registers')
      .select('balance')
      .eq('code', registerCode)
      .single();
    if (reg) {
      await supabase
        .from('cash_registers')
        .update({
          balance: Number(reg.balance) + amount,
          updated_at: new Date().toISOString(),
        })
        .eq('code', registerCode);
    }

    await logAudit(supabase, {
      actorId: user.id,
      actionSummary: `registró un abono de $${amount.toLocaleString('es-CO')} (${payMethod}) de ${c.customer_name}`,
      entityType: 'customer_credit',
      entityId: c.id,
      metadata: { amount, method: payMethod, new_pending: newPending },
    });

    setMsg(`Abono de $${amount.toLocaleString('es-CO')} registrado.`);
    setActiveId(null);
    setPayAmount('');
    await loadCredits();
    setBusy(false);
  }

  const filtered = credits.filter((c) =>
    c.customer_name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <main className="space-y-4">
      <div>
        <h1 className="font-display text-3xl font-bold">Créditos y abonos</h1>
        <p className="text-sm text-muted">
          Los abonos ingresan a caja sin generar nuevas ventas ni descontar inventario.
        </p>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar cliente por nombre…"
        className="input"
      />

      {msg && (
        <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/40 text-amber-200 text-sm">
          {msg}
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="card text-sm text-muted">No hay créditos registrados.</p>
      ) : (
        <div className="space-y-3">
          {filtered.map((c) => (
            <div key={c.id} className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-base">{c.customer_name}</p>
                  <p className="text-xs text-muted">
                    {new Date(c.created_at).toLocaleString('es-CO')} · Cuenta #{c.order_id.slice(0, 8)}
                  </p>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_BADGE[c.status]}`}>
                  {c.status}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs bg-slate-800/60 p-2.5 rounded-lg">
                <div>
                  <p className="text-muted">Original</p>
                  <p className="font-semibold">${Number(c.original_amount).toLocaleString('es-CO')}</p>
                </div>
                <div>
                  <p className="text-muted">Abonado</p>
                  <p className="font-semibold text-emerald-400">${Number(c.paid_amount).toLocaleString('es-CO')}</p>
                </div>
                <div>
                  <p className="text-muted">Pendiente</p>
                  <p className="font-bold text-amber-400">${Number(c.pending_amount).toLocaleString('es-CO')}</p>
                </div>
              </div>

              {c.status !== 'pagado' && (
                activeId === c.id ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      inputMode="decimal"
                      placeholder={`Máx $${Number(c.pending_amount).toLocaleString('es-CO')}`}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="input"
                    />
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as any)}
                      className="input"
                    >
                      <option value="efectivo">Efectivo (caja menor)</option>
                      <option value="transferencia">Transferencia</option>
                      <option value="tarjeta">Tarjeta</option>
                      <option value="qr">QR</option>
                    </select>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void registerAbono(c)}
                        className="flex-1 btn text-xs"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveId(null)}
                        className="btn-quiet text-xs"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveId(c.id);
                      setPayAmount(String(c.pending_amount));
                    }}
                    className="btn-quiet w-full text-xs"
                  >
                    Registrar abono o pago completo
                  </button>
                )
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
