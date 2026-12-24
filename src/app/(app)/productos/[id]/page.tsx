import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSocio } from '@/lib/auth';
import { ProductForm } from '@/components/product-form';
import { saveProduct, setProductStatus } from '../actions';

export default async function EditarProducto({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { supabase } = await requireSocio();
  const { id } = await params;
  const { error } = await searchParams;

  const { data: p } = await supabase.from('products').select('*').eq('id', id).maybeSingle();
  if (!p) notFound();
  const [{ data: c }, { data: s }] = await Promise.all([
    supabase.from('product_costs').select('last_cost').eq('product_id', id).maybeSingle(),
    supabase.from('product_stock').select('stock').eq('product_id', id).maybeSingle(),
  ]);
  const archived = p.status === 'archivado';

  return (
    <main className="space-y-4">
      <Link href="/productos" className="text-sm text-muted">← Productos</Link>
      <h1 className="font-display text-3xl font-bold">{p.name}</h1>
      <Link href={`/productos/${id}/receta`} className="flex min-h-12 w-full items-center justify-center rounded-xl border border-amber-500/60 font-semibold text-amber-400">Equivalencias y receta</Link>
      {p.status === 'pendiente_revision' && (
        <p className="notice-error border-accent/50 bg-accent/10 text-accent">
          Producto pendiente de revisión. Revisa los datos y guarda para aprobarlo.
        </p>
      )}
      {error && <p role="alert" className="notice-error">{error}</p>}
      {c && Number(p.sale_price) > 0 && Number(c.last_cost) > 0 && (
        <p className="card text-sm">
          Costo ${Number(c.last_cost).toLocaleString('es-CO')} · Ganancia{' '}
          <strong>${(Number(p.sale_price) - Number(c.last_cost)).toLocaleString('es-CO')}</strong> · Margen{' '}
          {Math.round(((Number(p.sale_price) - Number(c.last_cost)) / Number(p.sale_price)) * 100)}%
        </p>
      )}

     <ProductForm
        action={saveProduct}
        product={{
          id: p.id, name: p.name, category: p.category, stock_unit: p.stock_unit,
          min_stock: Number(p.min_stock), max_stock: Number(p.max_stock ?? 0), purchase_unit: p.purchase_unit,
          purchase_factor: Number(p.purchase_factor), last_cost: c ? Number(c.last_cost) : null,
          sale_price: p.sale_price != null ? Number(p.sale_price) : 0,
          stock: s ? Number(s.stock) : 0,
        }}
      />

      {p.status === 'pendiente_revision' && (
        <form action={setProductStatus}>
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="status" value="activo" />
          <button className="btn w-full">Aprobar producto</button>
        </form>
      )}
      <form action={setProductStatus}>
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="status" value={archived ? 'activo' : 'archivado'} />
        <button className={`w-full ${archived ? 'btn-quiet min-h-12' : 'btn-danger min-h-12'}`}>
          {archived ? 'Restaurar producto' : 'Archivar producto'}
        </button>
        {!archived && <p className="mt-2 text-center text-xs text-muted">Los productos no se borran: se archivan para conservar el historial.</p>}
      </form>
    </main>
  );
}
