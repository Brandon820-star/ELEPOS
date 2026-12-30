import { createClient } from '@/lib/supabase/server';
import { saveMeasure, deleteMeasure, addIngredient, removeIngredient } from './receta/actions';
import { IngredientForm } from './receta/IngredientForm';

const cop = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;

export async function Receta({ id }: { id: string }) {
  const supabase = await createClient();
  const [{ data: products }, { data: measures }, { data: recipes }, { data: costs }] = await Promise.all([
    supabase.from('products').select('id, name, stock_unit, sale_price, kind').neq('status', 'archivado').order('name'),
    supabase.from('product_measures').select('product_id, name, per_unit'),
    supabase.from('recipes').select('product_id, recipe_items(id, ingredient_product_id, quantity, unit, conversion_factor)'),
    supabase.from('product_costs').select('product_id, last_cost'),
  ]);
  const product = products?.find((p) => p.id === id);
  if (!product) return null;

  const itemsOf = (pid: string): any[] => (recipes as any[])?.find((r) => r.product_id === pid)?.recipe_items ?? [];

  // Costo de 1 unidad: por su receta si tiene, si no por su precio de compra
  function unitCost(pid: string, seen: string[] = []): number | null {
    if (seen.includes(pid)) return null;
    const parts = itemsOf(pid);
    if (!parts.length) {
      const c = costs?.find((x) => x.product_id === pid)?.last_cost;
      return c ? Number(c) : null;
    }
    let sum = 0;
    for (const it of parts) {
      const c = unitCost(it.ingredient_product_id, [...seen, pid]);
      if (c === null) return null;
      sum += Number(it.quantity) * Number(it.conversion_factor) * c;
    }
    return sum;
  }

  const items = itemsOf(id).map((it) => {
    const c = unitCost(it.ingredient_product_id, [id]);
    return { ...it, cost: c === null ? null : Number(it.quantity) * Number(it.conversion_factor) * c };
  });
  const total = items.reduce((sum, it) => sum + (it.cost ?? 0), 0);
  const missing = items.some((it) => it.cost === null);
  const sale = product.kind === 'ingrediente' ? 0 : Number(product.sale_price) || 0;

  return (
    <>
      <section className="card space-y-2">
        <h2 className="font-semibold">¿Cuánto trae 1 {product.stock_unit}?</h2>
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
        <h2 className="font-semibold">Ingredientes</h2>
        {items.map((it) => (
          <form key={it.id} action={removeIngredient} className="flex justify-between gap-2 text-sm">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="item" value={it.id} />
            <span>{Number(it.quantity)} {it.unit} · {products?.find((p) => p.id === it.ingredient_product_id)?.name}</span>
            <span>{it.cost === null ? 'sin costo' : cop(it.cost)} <button className="ml-2 text-danger">Quitar</button></span>
          </form>
        ))}
        {items.length > 0 && (
          <p className="border-t border-line pt-2 font-semibold">
            Costo: {cop(total)}
            {missing ? ' (incompleto: faltan costos)' : sale > 0 && ` · Ganancia: ${cop(sale - total)} (${Math.round(((sale - total) / sale) * 100)}%)`}
          </p>
        )}
        <IngredientForm id={id} products={(products ?? []).filter((p) => p.id !== id)} measures={measures ?? []} action={addIngredient} />
      </section>
    </>
  );
}
