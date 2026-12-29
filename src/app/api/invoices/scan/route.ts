import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { scanInvoiceWithGemini } from '@/lib/ocr/gemini';
import { hasPermission, type UserPermissions } from '@/lib/permissions';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const { data: aliases } = await supabase.from('product_aliases').select('alias_key, product_id');
const ids = new Set((products ?? []).map((p) => p.id));
const known = new Map((products ?? []).map((p) => [aliasKey(p.name), p.id]));
for (const a of aliases ?? []) if (ids.has(a.product_id)) known.set(a.alias_key, a.product_id);
for (const it of result.items as any[]) {
  it.suggested_product_id =
    known.get(aliasKey(it.raw_name, it.presentation)) ?? known.get(aliasKey(it.raw_name)) ??
    (ids.has(it.suggested_product_id) ? it.suggested_product_id : null);
}

function detectImageMimeFromMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF .... WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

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
      return NextResponse.json(
        { error: 'No tienes permisos para escanear facturas.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
    }

    const rawBase64 = String(body.imageBase64 ?? '').trim();
    const imageHash = typeof body.imageHash === 'string' ? body.imageHash.trim() : null;

    if (!rawBase64) {
      return NextResponse.json({ error: 'Falta la imagen.' }, { status: 400 });
    }

    // Quitar prefijo data URL si viene incluido
    const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');

    // Pre-chequeo rápido de longitud base64 antes de decodificar
    const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
    if (estimatedBytes > MAX_IMAGE_BYTES + 1024) {
      return NextResponse.json(
        { error: 'La imagen supera el tamaño máximo permitido (5 MB).' },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Archivo de imagen vacío o mayor a 5 MB.' },
        { status: 413 }
      );
    }

    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'Formato de imagen no válido. Solo se permiten JPEG, PNG o WebP reales.' },
        { status: 415 }
      );
    }

    // 1. Verificar si ya existe una factura con el mismo hash (solo alerta)
    let isDuplicateImage = false;
    if (imageHash) {
      const { data: existing } = await supabase
        .from('purchase_receipts')
        .select('id, created_at')
        .eq('image_hash', imageHash)
        .limit(1);
      isDuplicateImage = Boolean(existing && existing.length > 0);
    }

    // 2. Traer catálogo activo para que Gemini sugiera coincidencias
    const { data: products } = await supabase
      .from('products')
      .select('id, name')
      .order('name');

    // 3. Llamar a Gemini usando el MIME real detectado por magic bytes
    const result = await scanInvoiceWithGemini(
      cleanBase64,
      detectedMime,
      products || []
    );

    return NextResponse.json({
      result,
      warnings: {
        duplicateImage: isDuplicateImage,
      },
    });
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
