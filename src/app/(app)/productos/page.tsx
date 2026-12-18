import Link from 'next/link';
import { requireSocio } from '@/lib/auth';
import { loadProducts, isLow } from '@/lib/stock';
import { categoryLabel, formatQty, unitShort } from '@/lib/catalog';

export default async function ProductosPage({
  searchParams,
}: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { supabase } = await requireSocio();
  const { ok, error } = await searchParams;
  const products = await loadProducts(supabase);
  const pending = products.filter((p) => p.status === 'pendiente_revision');

  return (
    <main className="space-y-4">
      <h1 className="font-display text-3xl font-bold">Productos</h1>
      {ok && <p role="status" className="notice-ok">{ok}</p>}
      {error && <p role="alert" className="notice-error">{error}</p>}

      <div className="grid grid-cols-2 gap-2">
        <Link href="/productos/nuevo" className="btn">Nuevo producto</Link>
        <Link href="/productos/importar" className="btn-quiet min-h-12">Importar Excel/CSV</Link>
      </div>

      {pending.length > 0 && (
        <p className="notice-error border-accent/50 bg-accent/10 text-accent">
          {pending.length} producto(s) pendiente(s) de revisión.
        </p>
      )}
      {products.length === 0 && <p className="card text-muted">Aún no hay productos. Crea uno o importa tu listado.</p>}

      <ul className="space-y-2">
        {products.map((p) => (
          <li key={p.id}>
            <Link href={`/productos/${p.id}`} className={`card flex items-center justify-between gap-3 py-3 ${p.status === 'archivado' ? 'opacity-60' : ''}`}>
              <div className="min-w-0">
                <p className="font-medium">{p.name}</p>
                <p className="text-sm text-muted">
                  {categoryLabel(p.category)}
                  {p.status === 'archivado' && ' · Archivado'}
                  {p.status === 'pendiente_revision' && <span className="text-accent"> · Pendiente</span>}
                </p>
              </div>
              <p className={`shrink-0 font-display text-xl font-bold ${isLow(p) ? 'text-danger' : ''}`}>
                {formatQty(p.stock)} <span className="text-sm font-normal text-muted">{unitShort(p.stock_unit)}</span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
