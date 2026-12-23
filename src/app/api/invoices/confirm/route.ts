import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { hasPermission, type UserPermissions } from '@/lib/permissions';

const MAX_ITEMS = 200;

function isSafeImageUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (trimmed.length === 0 || trimmed.length > 1024) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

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
    .select('role, active, permissions')
    .eq('id', user.id)
    .maybeSingle();

  const typedProfile = profile as {
    role: string;
    active: boolean;
    permissions: Partial<UserPermissions> | null;
  } | null;

  if (!hasPermission(typedProfile, 'subir_facturas')) {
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

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_ITEMS) {
    return NextResponse.json(
      { error: `Debes incluir entre 1 y ${MAX_ITEMS} ítems en la factura.` },
      { status: 400 }
    );
  }

  if (!isSafeImageUrl(body.imageUrl)) {
    return NextResponse.json(
      { error: 'La URL de la imagen de la factura no es válida.' },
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
