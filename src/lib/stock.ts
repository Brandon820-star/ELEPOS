import type { SupabaseClient } from '@supabase/supabase-js';
import type { Category, Status, Unit } from '@/lib/catalog';

export type ProductRow = {
  id: string; name: string; category: Category; stock_unit: Unit;
  min_stock: number; status: Status; stock: number;
};

/** Productos visibles para quien consulta (RLS) con su stock calculado desde los movimientos. */
export async function loadProducts(supabase: SupabaseClient): Promise<ProductRow[]> {
  const [{ data: p }, { data: s }] = await Promise.all([
    supabase.from('products').select('id, name, category, stock_unit, min_stock, status').order('name'),
    supabase.from('product_stock').select('product_id, stock'),
  ]);
  const stock = new Map<string, number>((s ?? []).map((x) => [x.product_id as string, Number(x.stock)]));
  return (p ?? []).map((x) => ({
    ...x, min_stock: Number(x.min_stock), stock: stock.get(x.id) ?? 0,
  })) as ProductRow[];
}

export const isLow = (p: ProductRow) => p.status !== 'archivado' && p.min_stock > 0 && p.stock <= p.min_stock;
