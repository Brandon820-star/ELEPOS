export type OcrProviderName = 'gemini' | 'tesseract' | 'manual';

export interface OcrExtractedItem {
  raw_name: string;
  quantity: number;
  unit_label: string;          // ej: "botella", "caja", "kg", "unidad"
  suggested_pack_size: number; // ej: 38 para "costeñita x 38", si no aplica = 1
  unit_price: number | null;
  line_total: number | null;
  confidence: 'high' | 'medium' | 'low';
  suggested_product_id?: string | null;
}

export interface OcrInvoiceResult {
  provider: OcrProviderName;
  supplier_name: string | null;
  supplier_nit: string | null;
  invoice_number: string | null;
  invoice_date: string | null; // YYYY-MM-DD
  subtotal: number | null;
  tax_total: number | null;
  total_amount: number | null;
  items: OcrExtractedItem[];
  raw_text?: string;
}