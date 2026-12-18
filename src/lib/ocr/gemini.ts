import { OcrInvoiceResult } from './types';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

export async function scanInvoiceWithGemini(
  imageBase64: string,
  mimeType: string,
  catalog: Array<{ id: string; name: string }>
): Promise<OcrInvoiceResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en las variables de entorno');
  }

  const catalogText = catalog
    .map((p) => `- ${p.id}: ${p.name}`)
    .join('\n');

  const prompt = `
Eres un asistente estricto de extracción de facturas de compra para un bar en Colombia (moneda COP).
Analiza la imagen y devuelve ÚNICAMENTE un JSON válido (sin markdown, sin explicaciones).

Reglas críticas de precisión:
1. Ignora notas escritas a mano sobre métodos de pago (ej: "ok cancelado", "453.000 efectivo", "QR").
2. Separa SIEMPRE:
   - "raw_name": nombre limpio del producto sin mezclar valores monetarios ni cantidades compradas.
   - "presentation": referencia comercial o presentación (ej: "x38", "330ml", "750ml", "paca x12"). Si no aparece, pon null.
3. NO asumas que un número dentro del nombre comercial (ej: "Costeñita x38" o "Cerveza Costeñita *38") es la cantidad comprada. Lee la columna Cantidad de la factura para "quantity".
4. "suggested_pack_size": solo coloca un número > 1 si la factura indica claramente cuántas unidades individuales trae el paquete comprado. Si no hay certeza, coloca 1 y marca "needs_review": true.
5. Los montos deben ser números sin separadores de miles (ej: 78000, NO 78.000 ni 78).
6. NO inventes ni completes valores ilegibles. Si un número no es legible con certeza, usa null y marca "confidence": "low" y "needs_review": true.
7. Fecha en formato YYYY-MM-DD (si el año es "26", usa "2026").
8. Sugiere "suggested_product_id" solo si hay una coincidencia clara con el catálogo; si hay duda, pon null.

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
      "presentation": string | null,
      "quantity": number,
      "unit_label": string,
      "suggested_pack_size": number,
      "unit_price": number | null,
      "line_total": number | null,
      "discount": number | null,
      "tax": number | null,
      "confidence": "high" | "medium" | "low",
      "needs_review": boolean,
      "review_reason": string | null,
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
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

  // Validación matemática en servidor: Cantidad × Precio unitario ≈ Total línea
  const validatedItems = rawItems.map((it: any) => {
    const qty = Number(it.quantity) || 0;
    const unitPrice = it.unit_price != null ? Number(it.unit_price) : null;
    const lineTotal = it.line_total != null ? Number(it.line_total) : null;
    const discount = it.discount != null ? Number(it.discount) : 0;
    const tax = it.tax != null ? Number(it.tax) : 0;

    let needsReview = Boolean(it.needs_review);
    let confidence: 'high' | 'medium' | 'low' = it.confidence || 'medium';
    let reviewReason: string | null = it.review_reason ?? null;

    if (qty <= 0 || (unitPrice == null && lineTotal == null)) {
      needsReview = true;
      confidence = 'low';
      reviewReason = reviewReason || 'Cantidad o precio faltante/ilegible.';
    } else if (unitPrice != null && lineTotal != null) {
      const expectedBase = qty * unitPrice;
      const expectedNet = expectedBase - discount + tax;
      const diffBase = Math.abs(expectedBase - lineTotal);
      const diffNet = Math.abs(expectedNet - lineTotal);
      // Tolerancia de $100 COP por redondeos de impuestos
      if (diffBase > 100 && diffNet > 100) {
        needsReview = true;
        confidence = 'low';
        reviewReason = `Validación: ${qty} × $${unitPrice} ≠ $${lineTotal}`;
      }
    }

    return {
      raw_name: it.raw_name || '',
      presentation: it.presentation ?? null,
      quantity: qty,
      unit_label: it.unit_label || 'unidad',
      suggested_pack_size: Number(it.suggested_pack_size) || 1,
      unit_price: unitPrice,
      line_total: lineTotal,
      confidence,
      suggested_product_id: it.suggested_product_id ?? null,
      ...(needsReview ? { needs_review: true, review_reason: reviewReason } : {}),
    };
  });

  return {
    provider: 'gemini',
    supplier_name: parsed.supplier_name ?? null,
    supplier_nit: parsed.supplier_nit ?? null,
    invoice_number: parsed.invoice_number ?? null,
    invoice_date: parsed.invoice_date ?? null,
    subtotal: parsed.subtotal ?? null,
    tax_total: parsed.tax_total ?? null,
    total_amount: parsed.total_amount ?? null,
    items: validatedItems,
  };
}
