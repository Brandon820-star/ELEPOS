export const CATEGORIES = [
  { value: 'licores', label: 'Licores' },
  { value: 'frutas_organicos', label: 'Frutas/Orgánicos' },
  { value: 'preparados', label: 'Preparados' },
  { value: 'mecato', label: 'Mecato' },
  { value: 'insumos', label: 'Insumos' },
] as const;
export type Category = (typeof CATEGORIES)[number]['value'];

export const UNITS = [
  { value: 'botella', label: 'Botellas', short: 'bot.' },
  { value: 'unidad', label: 'Unidades', short: 'und.' },
  { value: 'ml', label: 'Mililitros', short: 'ml' },
  { value: 'g', label: 'Gramos', short: 'g' },
  { value: 'kg', label: 'Kilogramos', short: 'kg' },
] as const;
export type Unit = (typeof UNITS)[number]['value'];

export type Status = 'activo' | 'archivado' | 'pendiente_revision';

export const isCategory = (v: string): v is Category => CATEGORIES.some((c) => c.value === v);
export const isUnit = (v: string): v is Unit => UNITS.some((u) => u.value === v);
export const categoryLabel = (v: string) => CATEGORIES.find((c) => c.value === v)?.label ?? v;
export const unitShort = (v: string) => UNITS.find((u) => u.value === v)?.short ?? v;
export const formatQty = (n: number) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 }).format(n);
export const nameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export type ImportRow = {
  name: string;
  category: Category;
  stock_unit: Unit;
  min_stock: number;
  initial_stock: number;
  purchase_unit?: string | null;
  purchase_factor?: number;
};

export function validateRow(r: ImportRow): string | null {
  if (!r.name?.trim()) return 'Hay un producto sin nombre.';
  if (!isCategory(r.category)) return `Categoría no válida en "${r.name}".`;
  if (!isUnit(r.stock_unit)) return `Unidad no válida en "${r.name}".`;
  if (!Number.isFinite(r.initial_stock) || r.initial_stock < 0) return `Cantidad no válida en "${r.name}".`;
  if (!Number.isFinite(r.min_stock) || r.min_stock < 0) return `Stock mínimo no válido en "${r.name}".`;
  if (r.purchase_factor !== undefined && !(r.purchase_factor > 0)) return `Factor de compra no válido en "${r.name}".`;
  return null;
}
