import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { profile } = await requireUser();
  if (profile.role !== 'socio') redirect('/');

  const params = await searchParams;
  const from = params.from || '';
  const to = params.to || '';

  const supabase = await createClient();

  let receiptsQuery = supabase
    .from('purchase_receipts')
    .select('id, supplier_name_raw, invoice_date, total_amount, created_at')
    .order('invoice_date', { ascending: false });

  if (from) receiptsQuery = receiptsQuery.gte('invoice_date', from);
  if (to) receiptsQuery = receiptsQuery.lte('invoice_date', to);

  const { data: receipts } = await receiptsQuery;

  const totalSpent = (receipts || []).reduce(
    (acc, r) => acc + (Number(r.total_amount) || 0),
    0
  );

  const bySupplier = new Map<string, number>();
  for (const r of receipts || []) {
    const key = r.supplier_name_raw?.trim() || 'Sin proveedor';
    bySupplier.set(key, (bySupplier.get(key) || 0) + (Number(r.total_amount) || 0));
  }
  const supplierRows = Array.from(bySupplier.entries()).sort((a, b) => b[1] - a[1]);

  const exportUrl = `/api/auditoria/export${
    from || to ? `?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()}` : ''
  }`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Reportes y Auditoría</h1>
        <a
          href={exportUrl}
          className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-black font-semibold text-sm"
        >
          Exportar CSV de auditoría
        </a>
      </div>

      <form className="flex flex-wrap items-end gap-3 bg-slate-900 p-4 rounded-lg border border-slate-700 text-sm">
        <div>
          <label className="block text-slate-400 mb-1">Desde</label>
          <input
            type="date"
            name="from"
            defaultValue={from}
            className="p-2 rounded bg-slate-800 border border-slate-600"
          />
        </div>
        <div>
          <label className="block text-slate-400 mb-1">Hasta</label>
          <input
            type="date"
            name="to"
            defaultValue={to}
            className="p-2 rounded bg-slate-800 border border-slate-600"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold"
        >
          Filtrar
        </button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-slate-900 p-4 rounded-lg border border-slate-700">
          <p className="text-sm text-slate-400">Gasto en compras (COP)</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">
            ${totalSpent.toLocaleString('es-CO')}
          </p>
        </div>
        <div className="bg-slate-900 p-4 rounded-lg border border-slate-700">
          <p className="text-sm text-slate-400">Facturas registradas</p>
          <p className="text-2xl font-bold mt-1">{receipts?.length ?? 0}</p>
        </div>
      </div>

      <div className="bg-slate-900 p-4 rounded-lg border border-slate-700 space-y-3">
        <h2 className="font-semibold">Compras por proveedor</h2>
        {supplierRows.length === 0 ? (
          <p className="text-sm text-slate-400">No hay facturas en el rango seleccionado.</p>
        ) : (
          <ul className="divide-y divide-slate-800 text-sm">
            {supplierRows.map(([name, amount]) => (
              <li key={name} className="py-2 flex justify-between gap-4">
                <span>{name}</span>
                <span className="font-semibold">${amount.toLocaleString('es-CO')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}