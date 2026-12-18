import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { loadProducts, isLow } from '@/lib/stock';
import { formatQty, unitShort } from '@/lib/catalog';

export default async function HomePage() {
  const { supabase, profile } = await requireUser();
  const products = (await loadProducts(supabase)).filter((p) => p.status !== 'archivado');
  const low = products.filter(isLow);

  return (
    <main className="space-y-4">
      <h1 className="font-display text-3xl font-bold">Hola, {profile.full_name.split(' ')[0]}</h1>

      <div className="grid grid-cols-2 gap-3">
        <Link href="/inventario" className="card">
          <p className="font-display text-3xl font-bold">{products.length}</p>
          <p className="text-sm text-muted">Ver inventario</p>
        </Link>
        <Link href="/inventario?low=1" className="card">
          <p className={`font-display text-3xl font-bold ${low.length ? 'text-danger' : 'text-ok'}`}>{low.length}</p>
          <p className="text-sm text-muted">Bajo el mínimo</p>
        </Link>
      </div>

      {low.length > 0 && (
        <section className="card">
          <h2 className="mb-2 font-display text-lg font-semibold">Por reponer</h2>
          <ul className="space-y-1 text-sm">
            {low.slice(0, 8).map((p) => (
              <li key={p.id} className="flex justify-between gap-3">
                <span>{p.name}</span>
                <span className="text-danger">{formatQty(p.stock)} {unitShort(p.stock_unit)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {products.length === 0 && profile.role === 'socio' && (
        <Link href="/productos/importar" className="btn w-full">Importar mi listado de productos</Link>
      )}
    </main>
  );
}
