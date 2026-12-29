import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { hasPermission } from '@/lib/permissions';
import { aliasKey } from '@/lib/alias';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { data: profile } = await supabase.from('profiles').select('role, active, permissions').eq('id', user.id).single();
  if (!hasPermission(profile, 'subir_facturas')) {
    return NextResponse.json({ error: 'No tienes permiso para subir facturas.' }, { status: 403 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  let payload: any = null;
  try {
    payload = JSON.parse(String(form?.get('payload') ?? ''));
  } catch {}
  if (!(file instanceof File) || !payload) {
    return NextResponse.json({ error: 'Falta la foto o los datos de la factura.' }, { status: 400 });
  }
  const ext = TYPES[file.type];
  if (!ext || file.size > 8 * 1024 * 1024) {
    return NextResponse.json({ error: 'La foto debe ser JPG, PNG o WebP de máximo 8 MB.' }, { status: 415 });
  }

  const storage = createAdminClient().storage.from('receipts');
  const path = `facturas/${user.id}/${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await storage.upload(path, file, { contentType: file.type });
  if (upErr) return NextResponse.json({ error: 'No se pudo guardar la foto: ' + upErr.message }, { status: 500 });

  const { data: receiptId, error } = await supabase.rpc('register_invoice', { p_data: payload, p_image_path: path });
  if (error) {
    await storage.remove([path]);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const rows = new Map<string, { alias_key: string; alias: string; product_id: string }>();
  for (const it of payload.items ?? []) {
    if (!it.product_id) continue;
    const key = aliasKey(it.raw_name, it.presentation);
    rows.set(key, { alias_key: key, alias: it.raw_name, product_id: it.product_id });
  }
  if (rows.size) {
    const { error: aliasErr } = await createAdminClient().from('product_aliases').upsert([...rows.values()]);
    if (aliasErr) console.error('Alias:', aliasErr.message);
  }

  return NextResponse.json({ ok: true, receiptId });
}
