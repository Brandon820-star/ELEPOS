'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireSocio } from '@/lib/auth';
import { isCategory, isUnit, nameKey, validateRow, type ImportRow } from '@/lib/catalog';

const num = (v: FormDataEntryValue | null, def: number | null): number | null => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (s === '') return def;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

function refresh() {
  revalidatePath('/productos');
  revalidatePath('/inventario');
  revalidatePath('/');
}

export async function saveProduct(formData: FormData) {
  const { supabase, user } = await requireSocio();
  const id = String(formData.get('id') ?? '');
  const here = id ? `/productos/${id}` : '/productos/nuevo';
  const fail = (m: string): never => redirect(`${here}?error=${encodeURIComponent(m)}`);

  const name = String(formData.get('name') ?? '').replace(/\s+/g, ' ').trim();
  const category = String(formData.get('category') ?? '');
  const unit = String(formData.get('stock_unit') ?? '');
  const min = num(formData.get('min_stock'), 0);
  const max = num(formData.get('max_stock'), 0);
  const factor = num(formData.get('purchase_factor'), 1);
  const pUnit = String(formData.get('purchase_unit') ?? '').trim() || null;
  const cost = num(formData.get('last_cost'), null);
  const salePrice = num(formData.get('sale_price'), 0);
  const initial = num(formData.get('initial_stock'), 0);

  if (!name) fail('Escribe el nombre del producto.');
  if (!isCategory(category)) fail('Elige una categoría.');
  if (!id && !isUnit(unit)) fail('Elige una unidad de medida.');
  if (min === null || Number.isNaN(min) || min < 0) fail('El stock mínimo no es válido.');
  if (max === null || Number.isNaN(max) || max < 0) fail('El stock máximo no es válido.');
  if (max! > 0 && max! < min!) fail('El stock máximo no puede ser menor al stock mínimo.');
  if (factor === null || Number.isNaN(factor) || factor <= 0) fail('El factor de compra debe ser mayor que 0.');
  if (cost !== null && (Number.isNaN(cost) || cost < 0)) fail('El costo no es válido.');
  if (salePrice === null || Number.isNaN(salePrice) || salePrice < 0) fail('El precio de venta no es válido.');
  if (initial === null || Number.isNaN(initial) || initial < 0) fail('El stock inicial no es válido.');

  let productId = id;
  if (!id) {
    const { data, error } = await supabase.rpc('import_products', {
      p_rows: [{ name, category, stock_unit: unit, min_stock: min, purchase_unit: pUnit, purchase_factor: factor, initial_stock: initial }],
    });
    if (error) fail(error.message.includes('repetido') ? 'Ya existe un producto con ese nombre.' : 'No se pudo crear el producto.');
    productId = (data as string[])[0];
    await supabase.from('products').update({ sale_price: salePrice, max_stock: max }).eq('id', productId);
  } else {
    const { error } = await supabase.from('products')
      .update({
        name, category, min_stock: min, max_stock: max,
        purchase_unit: pUnit, purchase_factor: factor, sale_price: salePrice,
      })
      .eq('id', id);
    if (error) fail(error.code === '23505' ? 'Ya existe un producto con ese nombre.' : 'No se pudo guardar.');
  }

  const kind = String(formData.get('kind') ?? 'venta');
  const preparation = String(formData.get('preparation') ?? '').trim() || null;
  const { error: kindError } = await supabase.from('products').update({ kind, preparation }).eq('id', productId);
  if (kindError) fail('El producto se guardó, pero no su tipo ni su preparación.');
  if (!id && kind === 'coctel') { refresh(); redirect(`/productos/${productId}`); }

  if (cost !== null) {
    const { error } = await supabase.from('product_costs')
      .upsert({ product_id: productId, last_cost: cost, updated_at: new Date().toISOString(), updated_by: user.id });
    if (error) fail('El producto se guardó, pero no el costo.');
  }
  refresh();
  redirect(`/productos?ok=${encodeURIComponent(id ? 'Producto actualizado.' : `Producto "${name}" creado.`)}`);
}

export async function setProductStatus(formData: FormData) {
  const { supabase } = await requireSocio();
  const id = String(formData.get('id'));
  const status = String(formData.get('status'));
  const here = `/productos/${id}`;
  if (status !== 'activo' && status !== 'archivado') redirect(`${here}?error=Estado%20no%20v%C3%A1lido`);

  if (status === 'archivado') {
    const { data } = await supabase.from('product_stock').select('stock').eq('product_id', id).maybeSingle();
    if (data && Number(data.stock) > 0) {
      redirect(`${here}?error=${encodeURIComponent('Antes de archivar, descuenta o ajusta el stock a 0.')}`);
    }
  }
  const { error } = await supabase.from('products').update({ status }).eq('id', id);
  if (error) redirect(`${here}?error=${encodeURIComponent('No se pudo cambiar el estado.')}`);
  refresh();
  redirect(`/productos?ok=${encodeURIComponent(status === 'activo' ? 'Producto activo.' : 'Producto archivado.')}`);
}

export async function importProducts(rows: ImportRow[]): Promise<{ error?: string; count?: number }> {
  const { supabase } = await requireSocio();
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) return { error: 'No hay filas válidas para importar.' };

  const seen = new Set<string>();
  for (const r of rows) {
    const err = validateRow(r);
    if (err) return { error: err };
    const k = nameKey(r.name);
    if (seen.has(k)) return { error: `Nombre repetido en el archivo: "${r.name}".` };
    seen.add(k);
  }
  const { data: existing } = await supabase.from('products').select('name');
  const clash = rows.find((r) => (existing ?? []).some((e) => nameKey(e.name as string) === nameKey(r.name)));
  if (clash) return { error: `Ya existe un producto llamado "${clash.name}".` };

  const payload = rows.map((r) => ({ ...r, name: r.name.replace(/\s+/g, ' ').trim() }));
  const { data, error } = await supabase.rpc('import_products', { p_rows: payload });
  if (error) return { error: 'No se pudo importar. No se guardó nada.' };
  refresh();
  return { count: (data as string[]).length };
}
