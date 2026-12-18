import { OcrInvoiceResult } from './types';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

export async function scanInvoiceWithGemini(
  imageBase64: string,
  mimeType: string,
  catalog: Array<{ id: string; name: string }>
): Promise<OcrInvoiceResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en .env.local');
  }

  const catalogText = catalog
    .map((p) => `- ${p.id}: ${p.name}`)
    .join('\n');

  const prompt = `
Eres un extractor estricto de facturas y remisiones de compra de un bar en Colombia (moneda COP).
Analiza la imagen y devuelve ÚNICAMENTE un JSON válido (sin markdown, sin explicaciones).

Reglas críticas:
1. Ignora notas escritas a mano sobre métodos de pago (ej: "ok cancelado", "453.000 efectivo", "QR").
2. Si un ítem indica empaque o paca (ej: "costeñita x38", "caja x12"), coloca quantity = cantidad comprada y suggested_pack_size = 38 (o 12). Si es individual, suggested_pack_size = 1.
3. Si la letra es manuscrita y dudosa, marca confidence: "low". Si es impresa clara, "high".
4. Intenta mapear cada ítem a un producto del catálogo adjunto usando su ID en suggested_product_id (si no hay coincidencia clara, pon null).
5. Los montos deben ser números enteros o decimales sin separadores de miles (ej: 158000, no 158.000).
6. Fecha en formato YYYY-MM-DD (si el año es "26", usa "2026").

Catálogo actual del bar:
${catalogText}

Esquema JSON exacto:
{
  "supplier_name": string | null,
  "supplier_nit": string | null,
  "invoice_number": string | null,
  "invoice_date": string | null,
  "subtotal": number | null,
  "tax_total": number | null,
  "total_amount": number | null,
  "items": [
    {
      "raw_name": string,
      "quantity": number,
      "unit_label": string,
      "suggested_pack_size": number,
      "unit_price": number | null,
      "line_total": number | null,
      "confidence": "high" | "medium" | "low",
      "suggested_product_id": string | null
    }
  ]
}
`.trim();

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok || (res.status !== 503 && res.status !== 429)) {
      break;
    }

    // Espera 1.5 segundos antes de reintentar si el servidor está saturado
    await new Promise((r) => setTimeout(r, 1500));
  }

  if (!res || !res.ok) {
    const errText = res ? await res.text() : 'Sin respuesta';
    throw new Error(`Gemini error ${res?.status ?? 503}: ${errText}`);
  }

  const data = await res.json();
  const rawContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawContent) {
    throw new Error('Gemini no devolvió contenido interpretable');
  }

  const parsed = JSON.parse(rawContent);
  return {
    provider: 'gemini',
    supplier_name: parsed.supplier_name ?? null,
    supplier_nit: parsed.supplier_nit ?? null,
    invoice_number: parsed.invoice_number ?? null,
    invoice_date: parsed.invoice_date ?? null,
    subtotal: parsed.subtotal ?? null,
    tax_total: parsed.tax_total ?? null,
    total_amount: parsed.total_amount ?? null,
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}
