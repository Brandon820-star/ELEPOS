import { createClient } from '@/lib/supabase/server';
import { saveMeasure, deleteMeasure, addIngredient, removeIngredient } from './receta/actions';
import { IngredientForm } from './receta/IngredientForm';

const cop = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;

export async function Receta({ id }: { id: string }) {
  const supabase = await createClient();
  const [{ data: products }, { data: measures }, { data: recipe }, { data: costs }] = await Promise.all([
    supabase.from('products').select('id, name, stock_unit, sale_price, kind').neq('status', 'archivado').order('name'),
    supabase.from('product_measures').select('product_id, name, per_unit'),
    supabase.from('recipes').select('recipe_items(id, ingredient_product_id, quantity, unit, conversion_factor)').eq('product_id', id).maybeSingle(),
    supabase.from('product_costs').select('product_id, last_cost'),
  ]);
  const product = products?.find((p) => p.id === id);
  if (!product) return null;
  const items = ((recipe as any)?.recipe_items ?? []).map((it: any) => {
    const unitCost = costs?.find((c) => c.product_id === it.ingredient_product_id)?.last_cost;
    return { ...it, cost: unitCost ? Number(it.quantity) * Number(it.conversion_factor) * Number(unitCost) : null };
  });
  const total = items.reduce((sum: number, it: any) => sum + (it.cost ?? 0), 0);
  const sale = Number(product.sale_price) || 0;

  return (
    <>
      {product.kind !== 'coctel' && (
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
      )}
      {product.kind !== 'ingrediente' && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Ingredientes</h2>
          {items.map((it: any) => (
            <form key={it.id} action={removeIngredient} className="flex justify-between gap-2 text-sm">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="item" value={it.id} />
              <span>{Number(it.quantity)} {it.unit} · {products?.find((p) => p.id === it.ingredient_product_id)?.name}</span>
              <span>{it.cost === null ? 'sin costo' : cop(it.cost)} <button className="ml-2 text-danger">Quitar</button></span>
            </form>
          ))}
          {items.length > 0 && (
            <p className="border-t border-line pt-2 font-semibold">
              Costo: {cop(total)}
              {sale > 0 && total > 0 && ` · Ganancia: ${cop(sale - total)} (${Math.round(((sale - total) / sale) * 100)}%)`}
            </p>
          )}
          <IngredientForm id={id} products={(products ?? []).filter((p) => p.kind !== 'coctel')} measures={measures ?? []} action={addIngredient} />
        </section>
      )}
    </>
  );
}
