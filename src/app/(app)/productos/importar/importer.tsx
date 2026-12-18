'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CATEGORIES, UNITS, isCategory, isUnit, nameKey, type Category, type Unit } from '@/lib/catalog';
import { importProducts } from '../actions';
import { parseInventoryTable, readTable } from './parse';

type Row = { key: number; name: string; category: Category; stock_unit: Unit; initial_stock: string; min_stock: string };
const toNum = (s: string) => Number(s.trim().replace(',', '.'));

export function Importer({ existing }: { existing: string[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const existingSet = useMemo(() => new Set(existing.map(nameKey)), [existing]);
  const issues = useMemo(() => {
    const counts = new Map<string, number>();
    (rows ?? []).forEach((r) => counts.set(nameKey(r.name), (counts.get(nameKey(r.name)) ?? 0) + 1));
    return new Map((rows ?? []).map((r) => {
      const k = nameKey(r.name);
      const stock = toNum(r.initial_stock || '0'), min = toNum(r.min_stock || '0');
      const msg =
        !k ? 'Falta el nombre' :
        existingSet.has(k) ? 'Ya existe un producto con este nombre' :
        (counts.get(k) ?? 0) > 1 ? 'Nombre repetido en el archivo' :
        !Number.isFinite(stock) || stock < 0 ? 'Cantidad no válida' :
        !Number.isFinite(min) || min < 0 ? 'Mínimo no válido' : null;
      return [r.key, msg] as const;
    }));
  }, [rows, existingSet]);
  const blocked = (rows ?? []).some((r) => issues.get(r.key));

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErr(null);
    try {
      const { rows: parsed, notes } = parseInventoryTable(await readTable(f));
      if (parsed.length === 0) { setErr('No encontré productos en el archivo.'); setRows(null); return; }
      setNotes(notes);
      setRows(parsed.map((r, i) => ({
        key: i, name: r.name, category: r.category, stock_unit: r.stock_unit,
        initial_stock: String(r.initial_stock), min_stock: String(r.min_stock),
      })));
    } catch {
      setErr('No se pudo leer el archivo. Usa .xlsx o .csv.');
    }
  }

  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, ...p } : r)));

  function submit() {
    if (!rows) return;
    setErr(null);
    start(async () => {
      const res = await importProducts(rows.map((r) => ({
        name: r.name, category: r.category, stock_unit: r.stock_unit,
        initial_stock: toNum(r.initial_stock || '0'), min_stock: toNum(r.min_stock || '0'),
      })));
      if (res.error) setErr(res.error);
      else router.push(`/productos?ok=${encodeURIComponent(`Se importaron ${res.count} productos con su stock inicial.`)}`);
    });
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-2">
        <label htmlFor="file" className="label">Archivo Excel (.xlsx) o CSV</label>
        <input id="file" type="file" accept=".xlsx,.csv" onChange={onFile} className="input py-2.5" />
        <p className="text-xs text-muted">
          Reconozco columnas como producto/licor, REAL/cantidad, categoría, unidad y mínimo.{' '}
          <a href="/plantilla-productos.csv" download className="underline">Descargar plantilla</a>
        </p>
      </div>

      {err && <p role="alert" className="notice-error">{err}</p>}

      {rows && (
        <>
          <div className="card space-y-2 text-sm">
            <p className="font-medium">{rows.length} productos leídos. Revisa antes de importar.</p>
            {notes.map((n) => <p key={n} className="text-muted">{n}</p>)}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <select aria-label="Categoría para todas las filas" className="input min-h-10 text-sm" defaultValue=""
                onChange={(e) => isCategory(e.target.value) && setRows(rows.map((r) => ({ ...r, category: e.target.value as Category })))}>
                <option value="" disabled>Categoría a todas…</option>
                {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <select aria-label="Unidad para todas las filas" className="input min-h-10 text-sm" defaultValue=""
                onChange={(e) => isUnit(e.target.value) && setRows(rows.map((r) => ({ ...r, stock_unit: e.target.value as Unit })))}>
                <option value="" disabled>Unidad a todas…</option>
                {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </select>
            </div>
          </div>

          <ul className="space-y-2">
            {rows.map((r) => {
              const issue = issues.get(r.key);
              return (
                <li key={r.key} className={`card space-y-2 ${issue ? 'border-danger/60' : ''}`}>
                  <div className="flex gap-2">
                    <input aria-label="Nombre" value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} className="input min-h-10" />
                    <button type="button" aria-label={`Quitar ${r.name}`} className="btn-danger shrink-0"
                      onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Quitar</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select aria-label="Categoría" value={r.category} onChange={(e) => patch(r.key, { category: e.target.value as Category })} className="input min-h-10 text-sm">
                      {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                    <select aria-label="Unidad" value={r.stock_unit} onChange={(e) => patch(r.key, { stock_unit: e.target.value as Unit })} className="input min-h-10 text-sm">
                      {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                    <label className="text-xs text-muted">Stock inicial
                      <input inputMode="decimal" value={r.initial_stock} onChange={(e) => patch(r.key, { initial_stock: e.target.value })} className="input min-h-10 text-sm text-ink" /></label>
                    <label className="text-xs text-muted">Mínimo
                      <input inputMode="decimal" value={r.min_stock} onChange={(e) => patch(r.key, { min_stock: e.target.value })} className="input min-h-10 text-sm text-ink" /></label>
                  </div>
                  {issue && <p role="alert" className="text-sm text-danger">{issue}</p>}
                </li>
              );
            })}
          </ul>

          <button onClick={submit} disabled={pending || blocked || rows.length === 0} className="btn w-full">
            {pending ? 'Importando…' : `Importar ${rows.length} productos`}
          </button>
          {blocked && <p className="text-center text-sm text-danger">Corrige las filas marcadas para continuar.</p>}
        </>
      )}
    </div>
  );
}
