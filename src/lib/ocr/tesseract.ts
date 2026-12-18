import { createWorker } from 'tesseract.js';
import { OcrInvoiceResult } from './types';

export async function scanInvoiceWithTesseract(file: File): Promise<OcrInvoiceResult> {
  const worker = await createWorker('spa');
  try {
    const { data } = await worker.recognize(file);
    return {
      provider: 'tesseract',
      supplier_name: null,
      supplier_nit: null,
      invoice_number: null,
      invoice_date: null,
      subtotal: null,
      tax_total: null,
      total_amount: null,
      items: [],
      raw_text: data.text,
    };
  } finally {
    await worker.terminate();
  }
}