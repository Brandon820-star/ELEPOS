import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body?.orderId || (body.payments !== undefined && !Array.isArray(body.payments))) {
    return NextResponse.json({ error: 'Datos inválidos para cobrar.' }, { status: 400 });
  }

  const { data, error } = await supabase.rpc('cobrar_mesa', {
    p_order_id: body.orderId,
    p_service_percent: Number(body.servicePercent),
    p_payments: (body.payments ?? []).map((p: { method: string; amount: number }) => ({
      method: p.method,
      amount: Math.round(Number(p.amount)),
    })),
    p_customer_name: body.customerName ?? null,
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!data?.ok) return NextResponse.json({ error: data?.error ?? 'No se pudo cobrar.' }, { status: 400 });
  return NextResponse.json(data);
}
