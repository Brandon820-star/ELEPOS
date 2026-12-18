import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { orderId, servicePercent } = await req.json();
    const pct = Number(servicePercent);

    if (!orderId || ![0, 10, 15, 20].includes(pct)) {
      return NextResponse.json(
        { error: 'Datos inválidos para finalizar la venta.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('finalize_sale_and_deduct_inventory', {
      p_order_id: orderId,
      p_service_percent: pct,
      p_user_id: user.id,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data?.ok) {
      return NextResponse.json(
        { error: data?.error || 'No se pudo finalizar la venta.' },
        { status: 400 }
      );
    }

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error inesperado al cobrar.' },
      { status: 500 }
    );
  }
}
