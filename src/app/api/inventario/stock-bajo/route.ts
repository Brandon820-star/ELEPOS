import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { hasPermission } from '@/lib/permissions';

function safeCsv(value: unknown): string {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, active, permissions')
    .eq('id', user.id)
    .single();

  if (!hasPermission(profile, 'ver_reportes')) {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  }

  const { data, error } = await supabase
    .from('product_profitability')
    .select('name, category, stock_unit, current_stock, min_stock, max_stock')
    .order('name');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const lowStock = (data ?? []).filter(
    (p) => Number(p.current_stock) <= Number(p.min_stock)
  );

  const header = ['Producto', 'Categoría', 'Unidad', 'Stock Actual', 'Stock Mínimo', 'Stock Máximo', 'Sugerido Compra'];
  const rows = lowStock.map((p) => {
    const current = Number(p.current_stock);
    const max = Number(p.max_stock);
    const suggested = Math.max(0, max - current);
    return [p.name, p.category, p.stock_unit, current, p.min_stock, max, suggested]
      .map(safeCsv)
      .join(',');
  });

  const csv = [header.join(','), ...rows].join('\r\n');
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="reporte-stock-bajo.csv"',
    },
  });
}
