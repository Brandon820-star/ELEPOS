'use client';

import Link from 'next/link';
import { useState } from 'react';

type Product = { id: string; name: string; stock_unit: string };
type Measure = { product_id: string; name: string; per_unit: number };

export function IngredientForm({ id, products, measures, action }: {
  id: string; products: Product[]; measures: Measure[]; action: (fd: FormData) => Promise<void>;
}) {
  const [ingredient, setIngredient] = useState('');
  const [unit, setUnit] = useState('');
  const [quantity, setQuantity] = useState('');
  const product = products.find((p) => p.id === ingredient);
  const own = measures.filter((m) => m.product_id === ingredient);
  const measure = own.find((m) => m.name === unit);
  const qty = Number(quantity.replace(',', '.'));
  const label = measure ? measure.name : product?.stock_unit;

  function pick(value: string) {
    setIngredient(value);
    const first = measures.find((m) => m.product_id === value);
    setUnit(first ? first.name : 'unidad base');
  }

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="choice" value={`${ingredient}|${unit}`} />
      <label className="label">Ingrediente
        <select required value={ingredient} onChange={(e) => pick(e.target.value)} className="input mt-1">
          <option value="" disabled>Elegir…</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>

      {product && (
        <>
          <label className="label">Se mide en
            <select value={unit} onChange={(e) => setUnit(e.target.value)} className="input mt-1">
              {own.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
              <option value="unidad base">{product.stock_unit} completa</option>
            </select>
          </label>
          {own.length === 0 && (
            <p className="rounded-xl border border-amber-500/40 p-3 text-sm text-amber-300">
              Para usar onzas o gajos, primero dile a la app cuántos trae.{' '}
              <Link href={`/productos/${product.id}/receta`} className="underline">Definir en {product.name}</Link>
            </p>
          )}
          <label className="label">Cuántas {label}
            <input name="quantity" inputMode="decimal" required value={quantity}
              onChange={(e) => setQuantity(e.target.value)} className="input mt-1" />
          </label>
          {measure && qty > 0 && (
            <p className="text-sm text-muted">
              Descuenta {(qty / Number(measure.per_unit)).toLocaleString('es-CO', { maximumFractionDigits: 3 })} {product.stock_unit} de {product.name}.
            </p>
          )}
        </>
      )}

      <button disabled={!product}
        className="flex min-h-12 w-full items-center justify-center rounded-xl bg-amber-500 font-bold text-black disabled:opacity-40">
        Agregar a la receta
      </button>
    </form>
  );
}
