import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';

export default async function HomePage() {
  const { supabase, profile } = await requireUser();
  const role = profile.role as string;

  if (role === 'cajero' || role === 'mesero') {
    redirect('/mesas');
  }
  if (role === 'bartender') {
    redirect('/bartender');
  }

  const [{ data: stocks }, { data: prods }] = await Promise.all([
    supabase.from('product_stock').select('product_id, stock'),
    supabase.from('products').select('id, min_stock').neq('status', 'archivado'),
  ]);

  const stockMap = new Map<string, number>();
  for (const s of stocks || []) stockMap.set(s.product_id, Number(s.stock) || 0);

  const totalProducts = (prods || []).length;
  const lowStock = (prods || []).filter(
    (p: any) => (stockMap.get(p.id) ?? 0) <= Number(p.min_stock ?? 0)
  ).length;

  let finance = null;
  if (role === 'socio') {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const isoStart = startOfDay.toISOString();

    const [{ data: regs }, { data: openShift }, { data: ops }, { data: cps }] =
      await Promise.all([
        supabase.from('cash_registers').select('code, balance'),
        supabase
          .from('cash_shifts')
          .select('id, opened_at, opening_base')
          .eq('register_code', 'caja_menor')
          .eq('status', 'abierta')
          .maybeSingle(),
        supabase.from('order_payments').select('method, amount').gte('created_at', isoStart),
        supabase.from('credit_payments').select('method, amount').gte('created_at', isoStart),
      ]);

    const minorBalance = Number(regs?.find((r) => r.code === 'caja_menor')?.balance ?? 0);
    const majorBalance = Number(regs?.find((r) => r.code === 'caja_mayor')?.balance ?? 0);

    const sumOp = (m: string) =>
      (ops || []).filter((x) => x.method === m).reduce((a, b) => a + Number(b.amount || 0), 0);

    const cashSales = sumOp('efectivo');
    const transferSales = sumOp('transferencia');
    const cardSales = sumOp('tarjeta');
    const qrSales = sumOp('qr');
    const creditSales = sumOp('credito');
    const totalSales = cashSales + transferSales + cardSales + qrSales + creditSales;
    const totalAbonos = (cps || []).reduce((a, b) => a + Number(b.amount || 0), 0);

    finance = {
      minorBalance,
      majorBalance,
      openShift,
      totalSales,
      cashSales,
      transferSales,
      cardSales,
      qrSales,
      creditSales,
      totalAbonos,
    };
  }

  return (
    <main className="space-y-6">
      <h1 className="font-display text-3xl font-bold">Hola, {profile.full_name}</h1>

      <div className="grid grid-cols-2 gap-3">
        <Link href="/inventario" className="card hover:border-amber-500/50 transition">
          <p className="font-display text-3xl font-bold">{totalProducts}</p>
          <p className="text-sm text-muted">Ver inventario</p>
        </Link>
        <Link href="/inventario" className="card hover:border-amber-500/50 transition">
          <p className={`font-display text-3xl font-bold ${lowStock > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {lowStock}
          </p>
          <p className="text-sm text-muted">Bajo el mínimo</p>
        </Link>
      </div>

      {finance && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Resumen financiero del día</h2>
            <span
              className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
                finance.openShift
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {finance.openShift ? 'Caja abierta' : 'Caja cerrada'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Link href="/caja" className="card">
              <p className="text-xs text-muted">Caja menor (efectivo)</p>
              <p className="font-display text-2xl font-bold text-amber-400">
                ${finance.minorBalance.toLocaleString('es-CO')}
              </p>
            </Link>
            <Link href="/caja" className="card">
              <p className="text-xs text-muted">Caja mayor (fondo central)</p>
              <p className="font-display text-2xl font-bold text-emerald-400">
                ${finance.majorBalance.toLocaleString('es-CO')}
              </p>
            </Link>
          </div>

          <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-2 text-sm">
            <div className="flex justify-between font-bold text-base pb-2 border-b border-slate-800">
              <span>Ventas del día</span>
              <span className="text-amber-400">${finance.totalSales.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted">Efectivo</span>
              <span>${finance.cashSales.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted">Transferencia</span>
              <span>${finance.transferSales.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted">Tarjeta</span>
              <span>${finance.cardSales.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted">QR</span>
              <span>${finance.qrSales.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted">Créditos generados</span>
              <span className="text-amber-300">${finance.creditSales.toLocaleString('es-CO')}</span>
            </div>
            <div className="flex justify-between text-xs pt-2 border-t border-slate-800">
              <span className="text-muted">Abonos de créditos recibidos hoy</span>
              <span className="text-emerald-400 font-semibold">${finance.totalAbonos.toLocaleString('es-CO')}</span>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
