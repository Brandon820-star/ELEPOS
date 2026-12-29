import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { scanInvoiceWithGemini } from '@/lib/ocr/gemini';
import { hasPermission, type UserPermissions } from '@/lib/permissions';
import { aliasKey } from '@/lib/alias';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function detectImageMimeFromMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, active, permissions')
      .eq('id', user.id)
      .maybeSingle();
    const typedProfile = profile as {
      role: string;
      active: boolean;
      permissions: Partial<UserPermissions> | null;
    } | null;
    if (profileError || !hasPermission(typedProfile, 'subir_facturas')) {
      return NextResponse.json({ error: 'No tienes permisos para escanear facturas.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
    }
    const rawBase64 = String(body.imageBase64 ?? '').trim();
    const imageHash = typeof body.imageHash === 'string' ? body.imageHash.trim() : null;
    if (!rawBase64) return NextResponse.json({ error: 'Falta la imagen.' }, { status: 400 });

    const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    if (Math.ceil((cleanBase64.length * 3) / 4) > MAX_IMAGE_BYTES + 1024) {
      return NextResponse.json({ error: 'La imagen supera el tamaño máximo permitido (5 MB).' }, { status: 413 });
    }
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: 'Archivo de imagen vacío o mayor a 5 MB.' }, { status: 413 });
    }
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'Formato de imagen no válido. Solo se permiten JPEG, PNG o WebP reales.' },
        { status: 415 }
      );
    }

    let isDuplicateImage = false;
    if (imageHash) {
      const { data: existing } = await supabase
        .from('purchase_receipts')
        .select('id')
        .eq('image_hash', imageHash)
        .limit(1);
      isDuplicateImage = Boolean(existing && existing.length > 0);
    }

    const { data: products } = await supabase
      .from('products')
      .select('id, name')
      .neq('status', 'archivado')
      .order('name');

    const result = await scanInvoiceWithGemini(cleanBase64, detectedMime, products || []);

    const { data: aliases } = await supabase.from('product_aliases').select('alias_key, product_id');
    const ids = new Set((products ?? []).map((p) => p.id));
    const known = new Map((products ?? []).map((p) => [aliasKey(p.name), p.id]));
    for (const a of aliases ?? []) if (ids.has(a.product_id)) known.set(a.alias_key, a.product_id);
    for (const it of result.items as any[]) {
      it.suggested_product_id =
        known.get(aliasKey(it.raw_name, it.presentation)) ??
        known.get(aliasKey(it.raw_name)) ??
        (ids.has(it.suggested_product_id) ? it.suggested_product_id : null);
    }

    return NextResponse.json({ result, warnings: { duplicateImage: isDuplicateImage } });
  } catch (error: any) {
    console.error('[OCR Scan Error]', error);
    return NextResponse.json(
      {
        error: 'No se pudo leer la factura con Gemini. Usa el respaldo Tesseract o ingreso manual.',
        details: error?.message,
        fallbackRecommended: 'tesseract',
      },
      { status: 502 }
    );
  }
}
