import { isCategory, type Category, type Unit } from '@/lib/catalog';

export type ParsedRow = { name: string; category: Category; stock_unit: Unit; initial_stock: number; min_stock: number };

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const toNum = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v).replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/)[0] ?? '';
  const delim = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export async function readTable(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  const { default: readXlsxFile } = await import('read-excel-file');
  return (await readXlsxFile(file)) as unknown[][];
}

const SMALL = new Set(['de', 'del', 'la', 'el', 'y', 'con', 'en']);

/** "1/2 agte rojo" → "Aguardiente Rojo Media"; "botella agte rojo" → "Aguardiente Rojo Botella". */
export function normalizeName(raw: string): string {
  let n = raw.replace(/\s+/g, ' ').trim().toLowerCase().replace(/\bagte\b/g, 'aguardiente');
  let suffix = '';
  const half = n.match(/^(1\/2|media)\s+(.*)$/);
  if (half) { n = half[2]; suffix = ' media'; }
  else {
    const bot = n.match(/^botella\s+(.*)$/);
    if (bot) { n = bot[1]; suffix = ' botella'; }
  }
  return (n + suffix).split(' ').filter(Boolean)
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

function parseCategory(t: string): Category | null {
  const n = norm(t);
  if (!n) return null;
  if (/licor|cerveza/.test(n)) return 'licores';
  if (/fruta|organ/.test(n)) return 'frutas_organicos';
  if (/prepar/.test(n)) return 'preparados';
  if (/mecato|snack|pasabocas/.test(n)) return 'mecato';
  if (/insumo/.test(n)) return 'insumos';
  return null;
}

function parseUnit(t: string): Unit | null {
  const n = norm(t);
  if (/^botellas?$/.test(n)) return 'botella';
  if (/^(unidades?|und|u)$/.test(n)) return 'unidad';
  if (/^(ml|mililitros?)$/.test(n)) return 'ml';
  if (/^(g|gr|gramos?)$/.test(n)) return 'g';
  if (/^(kg|kilos?|kilogramos?)$/.test(n)) return 'kg';
  return null;
}

const BEER = /(aguila|club colombia|corona|coronita|costen|sibaris|cordillera|poker|pilsen|heineken|stella)/;

export function defaultUnit(name: string, category: Category): Unit {
  if (category === 'licores') return BEER.test(norm(name)) ? 'unidad' : 'botella';
  if (category === 'frutas_organicos') return 'kg';
  return 'unidad';
}

export function parseInventoryTable(table: unknown[][]): { rows: ParsedRow[]; notes: string[] } {
  const notes: string[] = [];
  const cells = (r: unknown[]) => r.map(str);

  let hi = table.slice(0, 15).findIndex((r) => {
    const c = cells(r).filter(Boolean);
    return c.length >= 2 && c.some((x) => /^(licor|producto|nombre|articulo|artículo|insumo|item|descripcion|descripción)/i.test(x));
  });
  if (hi < 0) hi = table.slice(0, 15).findIndex((r) => cells(r).filter(Boolean).length >= 2);
  if (hi < 0) return { rows: [], notes: ['No encontré una fila de encabezados.'] };

  const header = cells(table[hi]);
  const heads = header.map(norm);
  const used = new Set<number>();
  const find = (res: RegExp[]) => {
    for (const re of res) {
      const i = heads.findIndex((h, idx) => !used.has(idx) && h !== '' && re.test(h));
      if (i >= 0) { used.add(i); return i; }
    }
    return -1;
  };

  let nameCol = find([/^(licor|producto|nombre|articulo|insumo|item|descripcion)/]);
  if (nameCol < 0) { nameCol = heads.findIndex((h) => h !== ''); used.add(nameCol); }
  const stockCol = find([/^real/, /^conteo/, /^stock/, /^cantidad/, /^existencia/]);
  const catCol = find([/categor/]);
  const unitCol = find([/unidad|medida/]);
  const minCol = find([/^min/]);

  if (stockCol >= 0) notes.push(`Cantidad tomada de la columna "${header[stockCol]}".`);
  else notes.push('No encontré una columna de cantidades: todo quedará en 0.');

  const hint: Category = /^licor/.test(heads[nameCol]) ? 'licores' : 'insumos';
  const rows: ParsedRow[] = [];
  for (const raw of table.slice(hi + 1)) {
    const name = str(raw[nameCol]);
    if (!name || /^total/i.test(name) || norm(name) === heads[nameCol]) continue;
    const category = (catCol >= 0 && parseCategory(str(raw[catCol]))) || hint;
    const stock_unit = (unitCol >= 0 && parseUnit(str(raw[unitCol]))) || defaultUnit(name, category);
    rows.push({
      name: normalizeName(name),
      category: isCategory(category) ? category : hint,
      stock_unit,
      initial_stock: Math.max(0, stockCol >= 0 ? toNum(raw[stockCol]) ?? 0 : 0),
      min_stock: Math.max(0, minCol >= 0 ? toNum(raw[minCol]) ?? 0 : 0),
    });
  }
  return { rows, notes };
}
