import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { hasPermission } from '@/lib/permissions';

const cell = (value: unknown) => {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { data: profile } = await supabase.from('profiles').select('role, active, permissions').eq('id', user.id).single();
  if (!hasPermission(profile, 'ver_reportes')) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });

  const { data, error } = await supabase
    .from('product_profitability')
    .select('name, category, stock_unit, current_stock, min_stock, max_stock')
    .order('name');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (data ?? [])
    .filter((p) => Number(p.current_stock) <= Number(p.min_stock))
    .map((p) =>
      [p.name, p.category, p.stock_unit, p.current_stock, p.min_stock, p.max_stock,
        Math.max(0, Number(p.max_stock) - Number(p.current_stock))].map(cell).join(';'),
    );
  const header = ['Producto', 'Categoría', 'Unidad', 'Stock', 'Mínimo', 'Máximo', 'Sugerido'].join(';');

  return new NextResponse('\uFEFF' + [header, ...rows].join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="stock-bajo.csv"',
    },
  });
}
