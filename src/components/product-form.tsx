import { CATEGORIES, UNITS, unitShort, formatQty } from '@/lib/catalog';

export type FormProduct = {
  id?: string; name?: string; category?: string; stock_unit?: string; min_stock?: number; kind?: string; max_stock?: number;
  purchase_unit?: string | null; purchase_factor?: number; last_cost?: number | null;
  sale_price?: number | null; stock?: number; preparation?: string | null;
};

export function ProductForm({ action, product }: { action: (fd: FormData) => Promise<void>; product?: FormProduct }) {
  const editing = !!product?.id;
  return (
    <form action={action} className="card space-y-3">
      {editing && <input type="hidden" name="id" value={product!.id} />}
      <style>{`form:not(:has(#sellable:checked)) div:has(>#sale_price) { display: none }`}</style>

      <label className="flex items-center gap-2 rounded-xl border border-line p-3">
        <input id="sellable" type="checkbox" name="kind" value="venta" defaultChecked={product?.kind !== 'ingrediente'} />
        Activo para venta
      </label>
      <input type="hidden" name="kind" value="ingrediente" />

      <div><label className="label" htmlFor="name">Nombre</label>
        <input id="name" name="name" required defaultValue={product?.name} className="input" /></div>

      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="category">Categoría</label>
          <select id="category" name="category" required defaultValue={product?.category ?? ''} className="input">
            <option value="" disabled>Elegir…</option>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select></div>
        <div><label className="label" htmlFor="stock_unit">Unidad de stock</label>
          {editing ? (
            <p className="input flex items-center text-muted">{unitShort(product!.stock_unit ?? '')}</p>
          ) : (
            <select id="stock_unit" name="stock_unit" required defaultValue="" className="input">
              <option value="" disabled>Elegir…</option>
              {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
            </select>
          )}</div>
      </div>

      {editing ? (
        <p className="text-sm text-muted">
          Stock actual: <strong className="text-ink">{formatQty(product!.stock ?? 0)} {unitShort(product!.stock_unit ?? '')}</strong>.
        </p>
      ) : (
        <div><label className="label" htmlFor="initial_stock">Stock inicial (opcional)</label>
          <input id="initial_stock" name="initial_stock" inputMode="decimal" defaultValue="0" className="input" /></div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="min_stock">Stock mínimo</label>
          <input id="min_stock" name="min_stock" inputMode="decimal" defaultValue={product?.min_stock ?? 0} className="input" /></div>
        <div><label className="label" htmlFor="max_stock">Stock máximo</label>
          <input id="max_stock" name="max_stock" inputMode="decimal" defaultValue={product?.max_stock ?? 0} className="input" /></div>
        <div><label className="label" htmlFor="purchase_unit">Se compra por</label>
          <input id="purchase_unit" name="purchase_unit" placeholder="caja, canasta…" defaultValue={product?.purchase_unit ?? ''} className="input" /></div>
        <div><label className="label" htmlFor="purchase_factor">Trae cuántas</label>
          <input id="purchase_factor" name="purchase_factor" inputMode="decimal" defaultValue={product?.purchase_factor ?? 1} className="input" /></div>
        <div><label className="label" htmlFor="last_cost">Precio de compra</label>
          <input id="last_cost" name="last_cost" inputMode="decimal" defaultValue={product?.last_cost ?? ''} className="input" /></div>
        <div><label className="label" htmlFor="sale_price">Precio de venta</label>
          <input id="sale_price" name="sale_price" inputMode="decimal" defaultValue={product?.sale_price ?? 0} className="input" /></div>
      </div>

      <div><label className="label" htmlFor="preparation">Preparación (se ve en la barra)</label>
        <textarea id="preparation" name="preparation" rows={3} defaultValue={product?.preparation ?? ''} className="input py-2" /></div>

      <button className="btn w-full">{editing ? 'Guardar cambios' : 'Crear producto'}</button>
    </form>
  );
}
