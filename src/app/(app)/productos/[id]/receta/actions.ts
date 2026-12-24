'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';

const num = (v: FormDataEntryValue | null) => Number(String(v ?? '').replace(',', '.'));

async function run(formData: FormData, job: (db: any, id: string) => PromiseLike<{ error: any } | null>) {
  const { supabase } = await requirePermission('editar_productos');
  const id = String(formData.get('id'));
  const res = await job(supabase, id);
  redirect(`/productos/${id}/receta${res?.error ? '?error=' + encodeURIComponent(res.error.message) : ''}`);
}

export async function saveMeasure(fd: FormData) {
  await run(fd, (db, id) =>
    db.from('product_measures').upsert({
      product_id: id,
      name: String(fd.get('name')).trim().toLowerCase(),
      per_unit: num(fd.get('per_unit')),
    }));
}

export async function deleteMeasure(fd: FormData) {
  await run(fd, async (db, id) => {
    const name = String(fd.get('name'));
    const used = await db.from('recipe_items').select('id').eq('ingredient_product_id', id).eq('unit', name).limit(1);
    if (used.data?.length) return { error: { message: 'Esa medida se usa en una receta.' } };
    return db.from('product_measures').delete().eq('product_id', id).eq('name', name);
  });
}

export async function addIngredient(fd: FormData) {
  await run(fd, async (db, id) => {
    const [ingredient, unit] = String(fd.get('choice')).split('|');
    let factor = 1;
    if (unit !== 'unidad base') {
      const { data } = await db.from('product_measures').select('per_unit')
        .eq('product_id', ingredient).eq('name', unit).single();
      if (!data) return { error: { message: 'Medida no encontrada.' } };
      factor = 1 / Number(data.per_unit);
    }
    const recipe = await db.from('recipes').upsert({ product_id: id }, { onConflict: 'product_id' }).select('id').single();
    if (recipe.error) return recipe;
    return db.from('recipe_items').upsert(
      { recipe_id: recipe.data.id, ingredient_product_id: ingredient, quantity: num(fd.get('quantity')), unit, conversion_factor: factor },
      { onConflict: 'recipe_id,ingredient_product_id' });
  });
}

export async function removeIngredient(fd: FormData) {
  await run(fd, (db) => db.from('recipe_items').delete().eq('id', String(fd.get('item'))));
}
