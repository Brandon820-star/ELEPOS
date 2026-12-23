import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, active')
    .eq('id', user.id)
    .single();

  if (!profile?.active || !['socio', 'cajero'].includes(profile.role)) {
    return NextResponse.json(
      { error: 'No tienes permisos para confirmar facturas de compra.' },
      { status: 403 }
    );
  }

  let body: {
    supplierId?: string | null;
    invoiceNumber?: string | null;
    items?: unknown[];
    imageUrl?: string | null;
    rawOcrJson?: Record<string, unknown> | null;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json(
      { error: 'Debes incluir al menos un ítem en la factura.' },
      { status: 400 }
    );
  }

  const { data: receiptId, error } = await supabase.rpc('register_purchase', {
    p_supplier_id: body.supplierId ?? null,
    p_invoice_number: body.invoiceNumber ?? null,
    p_items: body.items,
    p_image_url: body.imageUrl ?? null,
    p_raw_ocr_json: body.rawOcrJson ?? null,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, receiptId });
}
