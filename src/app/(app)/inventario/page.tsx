import { requireUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { loadProducts, isLow } from '@/lib/stock';
import { CATEGORIES, categoryLabel, formatQty, unitShort } from '@/lib/catalog';

export default async function InventarioPage({
  searchParams,
}: { searchParams: Promise<{ q?: string; cat?: string; low?: string }> }) {
  const { supabase, profile } = await requireUser();
  const { q = '', cat = '', low = '' } = await searchParams;

  const all = (await loadProducts(supabase)).filter((p) => p.status !== 'archivado');
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const items = all.filter((p) =>
    (!q || norm(p.name).includes(norm(q))) && (!cat || p.category === cat) && (!low || isLow(p)));
  const lowCount = all.filter(isLow).length;
  const { data: measures } = await supabase.from('product_measures').select('product_id, name, per_unit');

  const { data: profit } = profile.role === 'socio'
    ? await supabase.from('product_profitability').select('product_id, sale_price, unit_cost, profit_cop, margin_percent')
    : { data: null };
  const gains = new Map((profit ?? []).map((g) => [g.product_id, g]));

  return (
    <main className="space-y-4">
      <h1 className="font-display text-3xl font-bold">Inventario</h1>
      {hasPermission(profile, 'ver_reportes') && (
        <a href="/inventario/pedido" className="flex min-h-12 w-full items-center justify-center rounded-xl border border-amber-500/60 font-semibold text-amber-400">
          📋 Lista de pedido (stock bajo)
        </a>
      )}

      <form className="grid grid-cols-2 gap-2" role="search">
        <input name="q" defaultValue={q} placeholder="Buscar producto" aria-label="Buscar producto" className="input col-span-2" />
        <select name="cat" defaultValue={cat} aria-label="Categoría" className="input">
          <option value="">Todas las categorías</option>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <select name="low" defaultValue={low} aria-label="Filtro de stock" className="input">
          <option value="">Todo el stock</option>
          <option value="1">Bajo mínimo ({lowCount})</option>
        </select>
        <button className="btn-quiet col-span-2 min-h-12">Filtrar</button>
      </form>

      {all.length === 0 && (
        <p className="card text-muted">Todavía no hay productos. Un socio puede crearlos o importarlos desde Productos.</p>
      )}
      {all.length > 0 && items.length === 0 && <p className="card text-muted">Ningún producto coincide con el filtro.</p>}

      <ul className="space-y-2">
        {items.map((p) => (
          <li key={p.id} className="card flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-medium">{p.name}</p>
              <p className="text-sm text-muted">
                {categoryLabel(p.category)}
                {p.status === 'pendiente_revision' && <span className="text-accent"> · Pendiente de revisión</span>}
              </p>
              {(() => {
                const g = gains.get(p.id);
                if (!g || !(Number(g.sale_price) > 0) || !(Number(g.unit_cost) > 0)) return null;
                return (
                  <p className="text-xs text-muted">
                    Venta ${Number(g.sale_price).toLocaleString('es-CO')} · Ganancia ${Number(g.profit_cop).toLocaleString('es-CO')} ({Math.round(Number(g.margin_percent))}%)
                  </p>
                );
              })()}
            </div>
            <div className="text-right">
              <p className={`font-display text-2xl font-bold ${isLow(p) ? 'text-danger' : ''}`}>
                {formatQty(p.stock)} <span className="text-sm font-normal text-muted">{unitShort(p.stock_unit)}</span>
              </p>
              {measures?.filter((m) => m.product_id === p.id).map((m) => (
                <p key={m.name} className="text-xs text-muted">≈ {(Number(p.stock) * Number(m.per_unit)).toLocaleString('es-CO', { maximumFractionDigits: 1 })} {m.name}</p>
              ))}
              {isLow(p) && <p className="text-xs text-danger">Bajo mínimo ({formatQty(p.min_stock)})</p>}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
