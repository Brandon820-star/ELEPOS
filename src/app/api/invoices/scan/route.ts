import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { scanInvoiceWithGemini } from '@/lib/ocr/gemini';

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('active')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError || !profile?.active) {
      return NextResponse.json({ error: 'Usuario inactivo o sin perfil autorizado.' }, { status: 403 });
    }

    const { imageBase64, mimeType, imageHash } = await req.json();
    if (!imageBase64) {
      return NextResponse.json({ error: 'Falta la imagen' }, { status: 400 });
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

    // 3. Llamar a Gemini
    const result = await scanInvoiceWithGemini(
      imageBase64,
      mimeType || 'image/jpeg',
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