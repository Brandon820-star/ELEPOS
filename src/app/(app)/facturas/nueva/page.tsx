'use client';

import { useState, useRef } from 'react';
import type { OcrInvoiceResult, OcrExtractedItem } from '@/lib/ocr/types';
import { scanInvoiceWithTesseract } from '@/lib/ocr/tesseract';

interface CatalogProduct {
  id: string;
  name: string;
}

export default function NuevaFacturaPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imageHash, setImageHash] = useState<string>('');
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState(false);
  const [result, setResult] = useState<OcrInvoiceResult | null>(null);

  async function computeHash(file: File): Promise<string> {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result as string;
        resolve(res.split(',')[1]);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setErrorMsg(null);
    setSuccessMsg(null);
    setDuplicateWarning(false);
    setResult(null);
    setLoading(true);
    setStatusMsg('Analizando factura con Gemini...');

    try {
      const [imageBase64, hash] = await Promise.all([
        fileToBase64(file),
        computeHash(file),
      ]);
      setImageHash(hash);

      const res = await fetch('/api/invoices/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: file.type || 'image/jpeg',
          imageHash: hash,
        }),
      });

      if (!res.ok) {
        throw new Error('Gemini no pudo procesar la imagen');
      }

      const data = await res.json();
      setResult(data.result);
      if (Array.isArray(data.catalog)) {
        setCatalog(data.catalog);
      }
      if (data.warnings?.duplicateImage) {
        setDuplicateWarning(true);
      }
      setStatusMsg('Lectura completada. Vincula los productos y pulsa "Confirmar y subir al inventario".');
    } catch {
      setStatusMsg('Gemini no respondió. Intentando lectura local con Tesseract...');
      try {
        const fallback = await scanInvoiceWithTesseract(file);
        setResult(fallback);
        setErrorMsg('Se usó OCR básico (Tesseract). Completa o corrige los ítems abajo.');
      } catch {
        setErrorMsg('No se pudo leer la imagen. Puedes ingresar los datos manualmente.');
        setResult({
          provider: 'manual',
          supplier_name: '',
          supplier_nit: '',
          invoice_number: '',
          invoice_date: new Date().toISOString().split('T')[0],
          subtotal: null,
          tax_total: null,
          total_amount: null,
          items: [],
        });
      }
    } finally {
      setLoading(false);
    }
  }

  function updateItem(index: number, field: keyof OcrExtractedItem, value: any) {
    if (!result) return;
    const updated = [...result.items];
    updated[index] = { ...updated[index], [field]: value };
    setResult({ ...result, items: updated });
  }

  function removeItem(index: number) {
    if (!result) return;
    setResult({
      ...result,
      items: result.items.filter((_, i) => i !== index),
    });
  }

  function addEmptyItem() {
    if (!result) return;
    setResult({
      ...result,
      items: [
        ...result.items,
        {
          raw_name: '',
          quantity: 1,
          unit_label: 'unidad',
          suggested_pack_size: 1,
          unit_price: 0,
          line_total: 0,
          confidence: 'medium',
          suggested_product_id: '',
        },
      ],
    });
  }

  async function handleConfirmAndSave() {
    if (!selectedFile || !result) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const missingProduct = result.items.find((it) => !it.suggested_product_id);
    if (result.items.length === 0) {
      setErrorMsg('Agrega al menos un ítem antes de subir al inventario.');
      return;
    }
    if (missingProduct) {
      setErrorMsg(
        `Debes seleccionar un producto del bar para "${missingProduct.raw_name || 'la línea vacía'}" (o eliminar la línea).`
      );
      return;
    }

    setSaving(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append(
        'payload',
        JSON.stringify({
          supplier_name: result.supplier_name,
          supplier_nit: result.supplier_nit,
          invoice_number: result.invoice_number,
          invoice_date: result.invoice_date,
          subtotal: result.subtotal,
          tax_total: result.tax_total,
          total_amount: result.total_amount,
          image_hash: imageHash,
          ocr_provider: result.provider,
          ocr_raw_json: result,
          items: result.items.map((it) => ({
            ...it,
            product_id: it.suggested_product_id,
          })),
        })
      );

      const res = await fetch('/api/invoices/confirm', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo guardar la factura.');
      }

      setSuccessMsg('¡Factura guardada! El inventario ya se actualizó con los productos.');
      setResult(null);
      setPreviewUrl(null);
      setSelectedFile(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ocurrió un error al guardar.');
    } finally {
      setSaving(false);
    }
  }

  const sumItems = result
    ? result.items.reduce((acc, it) => acc + (Number(it.line_total) || 0), 0)
    : 0;
  const totalMismatch =
    result?.total_amount != null && Math.abs(sumItems - result.total_amount) > 50;

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-6 text-white">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Ingresar factura por foto</h1>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold"
        >
          Tomar foto / Subir
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {loading && (
        <div className="p-4 rounded-lg bg-slate-800 border border-amber-500/40 text-amber-300">
          {statusMsg || 'Procesando...'}
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-lg bg-emerald-900/40 border border-emerald-500 text-emerald-200">
          {successMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-lg bg-red-900/40 border border-red-500 text-red-200">
          {errorMsg}
        </div>
      )}

      {duplicateWarning && (
        <div className="p-4 rounded-lg bg-yellow-900/40 border border-yellow-500 text-yellow-200">
          Atención: ya existe una factura registrada con esta misma imagen.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {previewUrl && (
          <div className="bg-slate-900 p-2 rounded-lg border border-slate-700">
            <img src={previewUrl} alt="Vista previa factura" className="w-full rounded" />
          </div>
        )}

        {result && (
          <div className="space-y-4 bg-slate-900 p-4 rounded-lg border border-slate-700">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <label className="text-slate-400">Proveedor</label>
                <input
                  value={result.supplier_name || ''}
                  onChange={(e) => setResult({ ...result, supplier_name: e.target.value })}
                  className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-600"
                />
              </div>
              <div>
                <label className="text-slate-400">N° Factura</label>
                <input
                  value={result.invoice_number || ''}
                  onChange={(e) => setResult({ ...result, invoice_number: e.target.value })}
                  className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-600"
                />
              </div>
              <div>
                <label className="text-slate-400">Fecha</label>
                <input
                  type="date"
                  value={result.invoice_date || ''}
                  onChange={(e) => setResult({ ...result, invoice_date: e.target.value })}
                  className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-600"
                />
              </div>
              <div>
                <label className="text-slate-400">Total Factura ($)</label>
                <input
                  type="number"
                  value={result.total_amount ?? ''}
                  onChange={(e) =>
                    setResult({ ...result, total_amount: Number(e.target.value) || 0 })
                  }
                  className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-600"
                />
              </div>
            </div>

            {totalMismatch && (
              <div className="p-2 text-xs rounded bg-yellow-900/40 border border-yellow-600 text-yellow-200">
                La suma de ítems (${sumItems.toLocaleString('es-CO')}) no coincide con el total (${result.total_amount?.toLocaleString('es-CO')}).
              </div>
            )}

            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <h2 className="font-semibold">Ítems ({result.items.length})</h2>
                <button
                  type="button"
                  onClick={addEmptyItem}
                  className="text-xs px-2 py-1 rounded bg-slate-700 hover:bg-slate-600"
                >
                  + Agregar línea
                </button>
              </div>

              {result.items.map((item, i) => (
                <div
                  key={i}
                  className={`p-3 rounded border space-y-2 text-sm ${
                    item.confidence === 'low'
                      ? 'bg-red-950/30 border-red-500/60'
                      : 'bg-slate-800 border-slate-700'
                  }`}
                >
                  <div className="flex gap-2">
                    <input
                      value={item.raw_name}
                      onChange={(e) => updateItem(i, 'raw_name', e.target.value)}
                      placeholder="Nombre en factura"
                      className="flex-1 p-1.5 rounded bg-slate-900 border border-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => removeItem(i)}
                      className="px-2 rounded bg-red-900/50 hover:bg-red-800 text-red-200 text-xs"
                    >
                      Quitar
                    </button>
                  </div>

                  <select
                    value={item.suggested_product_id || ''}
                    onChange={(e) => updateItem(i, 'suggested_product_id', e.target.value)}
                    className="w-full p-1.5 rounded bg-slate-900 border border-slate-600"
                  >
                    <option value="">-- Vincular producto del inventario --</option>
                    {catalog.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      value={item.quantity}
                      onChange={(e) => updateItem(i, 'quantity', Number(e.target.value))}
                      placeholder="Cant."
                      className="p-1.5 rounded bg-slate-900 border border-slate-600"
                    />
                    <input
                      type="number"
                      value={item.suggested_pack_size}
                      onChange={(e) =>
                        updateItem(i, 'suggested_pack_size', Number(e.target.value))
                      }
                      placeholder="x Unds"
                      title="Factor de conversión (ej. 38 para costeñita x38)"
                      className="p-1.5 rounded bg-slate-900 border border-slate-600"
                    />
                    <input
                      type="number"
                      value={item.line_total ?? 0}
                      onChange={(e) => updateItem(i, 'line_total', Number(e.target.value))}
                      placeholder="Total $"
                      className="p-1.5 rounded bg-slate-900 border border-slate-600"
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleConfirmAndSave}
              disabled={saving}
              className="w-full py-3 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-black font-bold text-base"
            >
              {saving ? 'Guardando en inventario...' : 'Confirmar y subir al inventario'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}