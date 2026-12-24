import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { PrintButton } from './PrintButton';

export default async function PedidoPage() {
  const { supabase } = await requireUser();
  const [{ data: products }, { data: stocks }] = await Promise.all([
    supabase.from('products').select('id, name, min_stock, max_stock, stock_unit').neq('status', 'archivado').neq('kind', 'coctel').order('name'),
    supabase.from('product_stock').select('product_id, stock'),
  ]);
  const rows = (products ?? []).flatMap((p) => {
    const stock = Number(stocks?.find((s) => s.product_id === p.id)?.stock ?? 0);
    const min = Number(p.min_stock);
    const order = Math.ceil(Math.max(Number(p.max_stock), min) - stock);
    return min > 0 && stock <= min && order > 0 ? [{ ...p, order }] : [];
  });

  return (
    <main className="space-y-4">
      <style>{`@media print { header, .no-print { display: none !important } html, body { background: #fff !important; color: #000 !important } }`}</style>
      <div className="no-print flex items-center justify-between">
        <Link href="/inventario" className="text-sm text-muted">← Inventario</Link>
        <PrintButton />
      </div>
      <div className="border-b-2 border-current pb-2">
        <h1 className="text-2xl font-bold">Lista de pedido</h1>
        <p className="text-sm">{new Date().toLocaleDateString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long' })}</p>
      </div>
      {rows.length === 0 ? <p>No hay productos por pedir.</p> : (
        <table className="w-full text-sm">
          <thead><tr className="border-b border-current text-left"><th className="py-2">Producto</th><th className="text-right">Cantidad a pedir</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-gray-500/40"><td className="py-2">{r.name}</td><td className="text-right font-semibold">{r.order} {r.stock_unit}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
