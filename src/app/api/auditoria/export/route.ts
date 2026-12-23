import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

function escapeCsv(value: unknown): string {
  const raw = value == null ? '' : String(value);
  // Neutraliza inyección de fórmulas en Excel/Sheets (CSV Injection)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, active')
    .eq('id', user.id)
    .single();

  if (!profile?.active || profile.role !== 'socio') {
    return NextResponse.json({ error: 'Solo socios pueden exportar auditoría' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  let query = supabase
    .from('inventory_movements')
    .select('id, created_at, type, quantity, reason, receipt_id, user_id, products(name)')
    .order('created_at', { ascending: false })
    .limit(5000);

  if (from) query = query.gte('created_at', `${from}T00:00:00-05:00`);
  if (to) query = query.lte('created_at', `${to}T23:59:59-05:00`);

  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const header = ['ID', 'Fecha (Bogotá)', 'Producto', 'Tipo', 'Cantidad', 'Motivo', 'Receipt ID', 'User ID'].join(';');
  const lines = (rows || []).map((r: any) =>
    [
      escapeCsv(r.id),
      escapeCsv(new Date(r.created_at).toLocaleString('es-CO', { timeZone: 'America/Bogota' })),
      escapeCsv(r.products?.name ?? ''),
      escapeCsv(r.type),
      escapeCsv(r.quantity),
      escapeCsv(r.reason),
      escapeCsv(r.receipt_id),
      escapeCsv(r.user_id),
    ].join(';')
  );

  // BOM (\uFEFF) para que Excel abra tildes y eñes correctamente
  const csv = '\uFEFF' + [header, ...lines].join('\r\n');

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="auditoria-inventario-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
