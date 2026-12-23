'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { logAudit } from '@/lib/audit';
import { CashClosePrintReport } from './CashClosePrintReport';

type Shift = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  opening_base: number;
  status: 'abierta' | 'cerrada';
  expected_cash: number | null;
  counted_cash: number | null;
  cash_difference: number | null;
  transferred_to_major: number | null;
  kept_base: number | null;
  total_sales: number | null;
  total_cash_sales: number | null;
  total_transfer_sales: number | null;
  total_card_sales: number | null;
  total_qr_sales: number | null;
  total_credit_sales: number | null;
  total_credit_payments_cash: number | null;
  total_credit_payments_electronic: number | null;
  total_expenses_minor: number | null;
  total_expenses_major: number | null;
  notes: string | null;
};

type Movement = {
  id: string;
  register_code: string;
  movement_type: string;
  payment_method: string | null;
  amount: number;
  concept: string;
  created_at: string;
};

export default function CajaPage() {
  const supabase = createClient();
  const [companyName, setCompanyName] = useState('ELEPOS');
  const [minorBalance, setMinorBalance] = useState(0);
  const [majorBalance, setMajorBalance] = useState(0);
  const [openShift, setOpenShift] = useState<Shift | null>(null);
  const [lastShifts, setLastShifts] = useState<Shift[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [openingBaseInput, setOpeningBaseInput] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [live, setLive] = useState({
    cashSales: 0,
    transferSales: 0,
    cardSales: 0,
    qrSales: 0,
    creditSales: 0,
    creditCashAbonos: 0,
    creditElecAbonos: 0,
    expensesMinor: 0,
    expensesMajor: 0,
  });

  async function loadAll() {
    const [{ data: settings }, { data: regs }, { data: shifts }, { data: movs }] =
      await Promise.all([
        supabase.from('app_settings').select('key, value').eq('key', 'company_name'),
        supabase.from('cash_registers').select('code, balance'),
        supabase.from('cash_shifts').select('*').order('opened_at', { ascending: false }).limit(10),
        supabase.from('cash_movements').select('*').order('created_at', { ascending: false }).limit(30),
      ]);

    for (const s of settings || []) {
      if (s.key === 'company_name' && s.value) setCompanyName(String(s.value));
    }

    for (const r of regs || []) {
      if (r.code === 'caja_menor') setMinorBalance(Number(r.balance) || 0);
      if (r.code === 'caja_mayor') setMajorBalance(Number(r.balance) || 0);
    }

    const allShifts = (shifts as Shift[]) || [];
    const current = allShifts.find((s) => s.status === 'abierta') || null;
    setOpenShift(current);
    setLastShifts(allShifts.filter((s) => s.status === 'cerrada'));
    setMovements((movs as Movement[]) || []);

    if (current) {
      const [{ data: ops }, { data: cps }, { data: shiftMovs }] = await Promise.all([
        supabase.from('order_payments').select('method, amount').eq('shift_id', current.id),
        supabase.from('credit_payments').select('method, amount').eq('shift_id', current.id),
        supabase.from('cash_movements').select('register_code, movement_type, amount').eq('shift_id', current.id),
      ]);

      const sumBy = (arr: any[], method: string) =>
        arr.filter((x) => x.method === method).reduce((a, b) => a + Number(b.amount || 0), 0);

      const expMinor = (shiftMovs || [])
        .filter((m) => m.register_code === 'caja_menor' && m.movement_type === 'gasto')
        .reduce((a, b) => a + Math.abs(Number(b.amount || 0)), 0);

      const expMajor = (shiftMovs || [])
        .filter((m) => m.register_code === 'caja_mayor' && m.movement_type === 'gasto')
        .reduce((a, b) => a + Math.abs(Number(b.amount || 0)), 0);

      setLive({
        cashSales: sumBy(ops || [], 'efectivo'),
        transferSales: sumBy(ops || [], 'transferencia'),
        cardSales: sumBy(ops || [], 'tarjeta'),
        qrSales: sumBy(ops || [], 'qr'),
        creditSales: sumBy(ops || [], 'credito'),
        creditCashAbonos: sumBy(cps || [], 'efectivo'),
        creditElecAbonos: (cps || [])
          .filter((x) => x.method !== 'efectivo')
          .reduce((a, b) => a + Number(b.amount || 0), 0),
        expensesMinor: expMinor,
        expensesMajor: expMajor,
      });
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function openCashShift() {
    const baseAmount = Math.round(Number(openingBaseInput.replace(',', '.')) || 0);
    if (baseAmount < 0 || openingBaseInput.trim() === '') {
      setMsg('Ingresa la base inicial de efectivo antes de abrir la caja.');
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

    const { data: shift, error } = await supabase
      .from('cash_shifts')
      .insert({
        register_code: 'caja_menor',
        opened_by: user.id,
        opening_base: baseAmount,
        opening_balance: baseAmount,
        status: 'abierta',
      })
      .select('id')
      .single();

    if (error) {
      setMsg(error.message);
      setBusy(false);
      return;
    }

    await supabase
      .from('cash_registers')
      .update({ balance: baseAmount, updated_at: new Date().toISOString() })
      .eq('code', 'caja_menor');

    await supabase.from('cash_movements').insert({
      shift_id: shift.id,
      register_code: 'caja_menor',
      movement_type: 'apertura',
      payment_method: 'efectivo',
      amount: baseAmount,
      concept: 'Apertura de turno con base inicial',
      created_by: user.id,
    });

    await logAudit(supabase, {
      actorId: user.id,
      actionSummary: `abrió caja con base de $${baseAmount.toLocaleString('es-CO')}`,
      entityType: 'cash_shift',
      entityId: shift.id,
    });

    setOpeningBaseInput('');
    setMsg('Turno de caja abierto.');
    await loadAll();
    setBusy(false);
  }

  async function closeCashShift() {
    if (!openShift) return;
    const counted = Math.round(Number(countedCash.replace(',', '.')) || 0);
    if (counted < 0 || countedCash.trim() === '') {
      setMsg('Ingresa el efectivo total contado (incluyendo la base).');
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

    const expectedCash =
      Number(openShift.opening_base) +
      live.cashSales +
      live.creditCashAbonos -
      live.expensesMinor;
    const diff = counted - expectedCash;
    const keptBase = Math.min(counted, Number(openShift.opening_base));
    const surplus = Math.max(0, counted - Number(openShift.opening_base));
    const totalSales =
      live.cashSales + live.transferSales + live.cardSales + live.qrSales + live.creditSales;

    const { error } = await supabase
      .from('cash_shifts')
      .update({
        status: 'cerrada',
        closed_by: user.id,
        closed_at: new Date().toISOString(),
        expected_cash: expectedCash,
        counted_cash: counted,
        cash_difference: diff,
        kept_base: keptBase,
        transferred_to_major: surplus,
        total_sales: totalSales,
        total_cash_sales: live.cashSales,
        total_transfer_sales: live.transferSales,
        total_card_sales: live.cardSales,
        total_qr_sales: live.qrSales,
        total_credit_sales: live.creditSales,
        total_credit_payments_cash: live.creditCashAbonos,
        total_credit_payments_electronic: live.creditElecAbonos,
        total_expenses_minor: live.expensesMinor,
        total_expenses_major: live.expensesMajor,
        notes: closeNotes.trim() || null,
      })
      .eq('id', openShift.id);

    if (error) {
      setMsg(error.message);
      setBusy(false);
      return;
    }

    if (surplus > 0) {
      await supabase.from('cash_movements').insert([
        {
          shift_id: openShift.id,
          register_code: 'caja_menor',
          destination_register_code: 'caja_mayor',
          movement_type: 'traslado_salida',
          payment_method: 'efectivo',
          amount: -surplus,
          concept: 'Traslado de excedente al cierre de caja',
          created_by: user.id,
        },
        {
          shift_id: openShift.id,
          register_code: 'caja_mayor',
          movement_type: 'traslado_entrada',
          payment_method: 'efectivo',
          amount: surplus,
          concept: 'Recepción de excedente desde caja menor',
          created_by: user.id,
        },
      ]);

      await supabase
        .from('cash_registers')
        .update({ balance: majorBalance + surplus, updated_at: new Date().toISOString() })
        .eq('code', 'caja_mayor');
    }

    await supabase
      .from('cash_registers')
      .update({ balance: keptBase, updated_at: new Date().toISOString() })
      .eq('code', 'caja_menor');

    await logAudit(supabase, {
      actorId: user.id,
      actionSummary: 'realizó el cierre de caja',
      entityType: 'cash_shift',
      entityId: openShift.id,
      metadata: { expectedCash, counted, diff, surplus, keptBase },
    });

    setCountedCash('');
    setCloseNotes('');
    setMsg('Cierre de caja realizado. Puedes imprimir o guardar el PDF del último cierre.');
    await loadAll();
    setBusy(false);
  }

  const expectedCashLive = openShift
    ? Number(openShift.opening_base) +
      live.cashSales +
      live.creditCashAbonos -
      live.expensesMinor
    : 0;

  return (
    <main className="space-y-5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold">Caja y arqueo</h1>
          <p className="text-sm text-muted">{companyName}</p>
        </div>
        <button type="button" onClick={() => window.print()} className="btn-quiet text-xs">
          Imprimir / Guardar PDF
        </button>
      </div>

      {msg && (
        <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/40 text-amber-200 text-sm">
          {msg}
        </p>
      )}

      {/* Saldos de ambas cajas */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card">
          <p className="text-xs text-muted">Caja menor (efectivo)</p>
          <p className="font-display text-2xl font-bold text-amber-400">
            ${minorBalance.toLocaleString('es-CO')}
          </p>
        </div>
        <div className="card">
          <p className="text-xs text-muted">Caja mayor (fondo central)</p>
          <p className="font-display text-2xl font-bold text-emerald-400">
            ${majorBalance.toLocaleString('es-CO')}
          </p>
        </div>
      </div>

      {/* Apertura o arqueo de cierre */}
      {!openShift ? (
        <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
          <h2 className="font-semibold">Caja cerrada</h2>
          <label className="label" htmlFor="opening_base_input">
            Base inicial de efectivo (COP)
          </label>
          <input
            id="opening_base_input"
            inputMode="decimal"
            value={openingBaseInput}
            onChange={(e) => setOpeningBaseInput(e.target.value)}
            placeholder="Ej. 100000"
            className="input"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void openCashShift()}
            className="btn w-full"
          >
            Abrir caja
          </button>
        </div>
      ) : (
        <div className="bg-slate-900 p-4 rounded-xl border border-amber-500/50 space-y-4 text-sm">
          <div>
            <h2 className="font-semibold text-base">Turno abierto</h2>
            <p className="text-xs text-muted">
              Apertura: {new Date(openShift.opened_at).toLocaleString('es-CO')} · Base:{' '}
              ${Number(openShift.opening_base).toLocaleString('es-CO')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs bg-slate-800/60 p-3 rounded-lg">
            <span>Ventas efectivo:</span><span className="text-right font-semibold">${live.cashSales.toLocaleString('es-CO')}</span>
            <span>Abonos efectivo:</span><span className="text-right font-semibold">${live.creditCashAbonos.toLocaleString('es-CO')}</span>
            <span>Gastos caja menor:</span><span className="text-right font-semibold text-red-300">-${live.expensesMinor.toLocaleString('es-CO')}</span>
            <span className="font-bold text-amber-300">Efectivo esperado:</span>
            <span className="text-right font-bold text-amber-300">${expectedCashLive.toLocaleString('es-CO')}</span>
            <span>Transferencias:</span><span className="text-right">${live.transferSales.toLocaleString('es-CO')}</span>
            <span>Tarjetas:</span><span className="text-right">${live.cardSales.toLocaleString('es-CO')}</span>
            <span>QR:</span><span className="text-right">${live.qrSales.toLocaleString('es-CO')}</span>
            <span>Créditos generados:</span><span className="text-right">${live.creditSales.toLocaleString('es-CO')}</span>
            <span>Gastos caja mayor:</span><span className="text-right">-${live.expensesMajor.toLocaleString('es-CO')}</span>
          </div>

          <div className="space-y-2">
            <label className="label" htmlFor="counted_cash">
              Efectivo total contado (incluida la base)
            </label>
            <input
              id="counted_cash"
              inputMode="decimal"
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
              placeholder={String(expectedCashLive)}
              className="input"
            />
            <input
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              placeholder="Observaciones del cierre (opcional)"
              className="input"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void closeCashShift()}
              className="btn w-full"
            >
              Cerrar turno y trasladar excedente
            </button>
          </div>
        </div>
      )}

      {/* Últimos cierres */}
      {lastShifts.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Últimos cierres</h2>
          {lastShifts.map((s) => (
            <div key={s.id} className="bg-slate-900 p-3 rounded-xl border border-slate-700 text-xs space-y-1">
              <div className="flex justify-between font-semibold">
                <span>Cierre #{s.id.slice(0, 8)}</span>
                <span>{s.closed_at ? new Date(s.closed_at).toLocaleString('es-CO') : ''}</span>
              </div>
              <p>
                Esperado: ${Number(s.expected_cash || 0).toLocaleString('es-CO')} · Contado:{' '}
                ${Number(s.counted_cash || 0).toLocaleString('es-CO')} · Dif:{' '}
                <strong className={Number(s.cash_difference) === 0 ? 'text-emerald-400' : 'text-red-400'}>
                  ${Number(s.cash_difference || 0).toLocaleString('es-CO')}
                </strong>
              </p>
              <p className="text-muted">
                Base conservada: ${Number(s.kept_base || 0).toLocaleString('es-CO')} · Trasladado a caja mayor:{' '}
                ${Number(s.transferred_to_major || 0).toLocaleString('es-CO')}
              </p>
            </div>
          ))}
        </section>
      )}

      {/* Historial de movimientos */}
      <section className="space-y-2">
        <h2 className="font-semibold">Movimientos recientes de caja</h2>
        <div className="divide-y divide-slate-800 bg-slate-900 rounded-xl border border-slate-700 text-xs">
          {movements.length === 0 ? (
            <p className="p-3 text-muted">Sin movimientos registrados.</p>
          ) : (
            movements.map((m) => (
              <div key={m.id} className="p-3 flex justify-between gap-2">
                <div>
                  <p className="font-medium">{m.concept}</p>
                  <p className="text-muted">
                    {m.register_code} · {new Date(m.created_at).toLocaleString('es-CO')}
                  </p>
                </div>
                <span className={Number(m.amount) >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                  {Number(m.amount) >= 0 ? '+' : ''}${Number(m.amount).toLocaleString('es-CO')}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
      {lastShifts[0] && (
        <CashClosePrintReport
          companyName={companyName}
          responsibleName="Usuario actual"
          shift={lastShifts[0]}
        />
      )}
    </main>
  );
}
