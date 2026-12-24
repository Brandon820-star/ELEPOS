import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { saveMeasure, deleteMeasure, addIngredient, removeIngredient } from './actions';

export default async function RecetaPage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { supabase } = await requirePermission('editar_productos');
  const { id } = await params;
  const { error } = await searchParams;
  const [{ data: products }, { data: measures }, { data: recipe }] = await Promise.all([
    supabase.from('products').select('id, name, stock_unit').neq('status', 'archivado').order('name'),
    supabase.from('product_measures').select('product_id, name, per_unit'),
    supabase.from('recipes').select('recipe_items(id, ingredient_product_id, quantity, unit)').eq('product_id', id).maybeSingle(),
  ]);
  const product = products?.find((p) => p.id === id);
  const nameOf = (pid: string) => products?.find((p) => p.id === pid)?.name ?? 'Producto';
  const items = (recipe as any)?.recipe_items ?? [];

  return (
    <main className="space-y-4">
      <Link href={`/productos/${id}`} className="text-sm text-muted">← Volver</Link>
      <h1 className="font-display text-2xl font-bold">{product?.name}</h1>
      {error && <p role="alert" className="notice-error">{error}</p>}

      <section className="card space-y-2">
        <h2 className="font-semibold">Equivalencias: 1 {product?.stock_unit} trae…</h2>
        {measures?.filter((m) => m.product_id === id).map((m) => (
          <form key={m.name} action={deleteMeasure} className="flex justify-between text-sm">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="name" value={m.name} />
            <span>{Number(m.per_unit)} {m.name}</span><button className="text-danger">Quitar</button>
          </form>
        ))}
        <form action={saveMeasure} className="grid grid-cols-3 gap-2">
          <input type="hidden" name="id" value={id} />
          <input name="per_unit" inputMode="decimal" required placeholder="Cuántos" className="input" />
          <input name="name" required placeholder="oz, gajo…" className="input" />
          <button className="btn-quiet">Guardar</button>
        </form>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Al vender 1 se descuenta</h2>
        {items.length === 0 && <p className="text-sm text-muted">Sin receta: se descuenta 1 del mismo producto.</p>}
        {items.map((it: any) => (
          <form key={it.id} action={removeIngredient} className="flex justify-between text-sm">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="item" value={it.id} />
            <span>{Number(it.quantity)} {it.unit} · {nameOf(it.ingredient_product_id)}</span>
            <button className="text-danger">Quitar</button>
          </form>
        ))}
        <form action={addIngredient} className="space-y-2">
          <input type="hidden" name="id" value={id} />
          <select name="choice" required defaultValue="" className="input">
            <option value="" disabled>Ingrediente y medida…</option>
            {measures?.map((m) => (
              <option key={m.product_id + m.name} value={`${m.product_id}|${m.name}`}>{nameOf(m.product_id)} ({m.name})</option>
            ))}
            {products?.map((p) => (
              <option key={p.id} value={`${p.id}|unidad base`}>{p.name} ({p.stock_unit} completa)</option>
            ))}
          </select>
          <input name="quantity" inputMode="decimal" required placeholder="Cantidad" className="input" />
          <button className="btn w-full">Agregar a la receta</button>
        </form>
      </section>
    </main>
  );
}
