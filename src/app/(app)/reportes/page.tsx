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
    .select('id, supplier_name_raw, invoice_number, invoice_date, total_amount, image_path, created_at')
    .order('invoice_date', { ascending: false });

  if (from) receiptsQuery = receiptsQuery.gte('invoice_date', from);
  if (to) receiptsQuery = receiptsQuery.lte('invoice_date', to);

  const { data: receipts } = await receiptsQuery;

  // Generar URL firmada (válida 1 hora) únicamente para los registros que tienen imagen
  const receiptsWithEvidence = await Promise.all(
    (receipts || []).map(async (r) => {
      if (!r.image_path) {
        return { ...r, evidenceUrl: null };
      }
      const { data: signed } = await supabase.storage
        .from('receipts')
        .createSignedUrl(r.image_path, 3600);
      return { ...r, evidenceUrl: signed?.signedUrl || null };
    })
  );

  const totalSpent = receiptsWithEvidence.reduce(
    (acc, r) => acc + (Number(r.total_amount) || 0),
    0
  );

  const bySupplier = new Map<string, number>();
  for (const r of receiptsWithEvidence) {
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
          <p className="text-2xl font-bold mt-1">{receiptsWithEvidence.length}</p>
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

      <div className="bg-slate-900 p-4 rounded-lg border border-slate-700 space-y-3">
        <h2 className="font-semibold">Historial de facturas y evidencias</h2>
        {receiptsWithEvidence.length === 0 ? (
          <p className="text-sm text-slate-400">No hay facturas en el rango seleccionado.</p>
        ) : (
          <ul className="divide-y divide-slate-800 text-sm">
            {receiptsWithEvidence.map((r) => (
              <li key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {r.supplier_name_raw?.trim() || 'Sin proveedor'}
                    {r.invoice_number ? ` · Factura ${r.invoice_number}` : ''}
                  </p>
                  <p className="text-xs text-slate-400">
                    Fecha: {r.invoice_date || 'Sin fecha'} · Total: ${(Number(r.total_amount) || 0).toLocaleString('es-CO')}
                  </p>
                </div>

                {r.evidenceUrl ? (
                  <a
                    href={r.evidenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-amber-400"
                  >
                    <img
                      src={r.evidenceUrl}
                      alt={`Evidencia factura ${r.invoice_number || r.id}`}
                      className="w-8 h-8 object-cover rounded border border-slate-600"
                    />
                    <span>Ver evidencia</span>
                  </a>
                ) : (
                  <span className="text-xs text-slate-500 italic">
                    Sin evidencia adjunta
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
