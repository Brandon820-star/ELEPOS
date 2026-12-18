import Link from 'next/link';
import { requireSocio } from '@/lib/auth';
import { ProductForm } from '@/components/product-form';
import { saveProduct } from '../actions';

export default async function NuevoProducto({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireSocio();
  const { error } = await searchParams;
  return (
    <main className="space-y-4">
      <Link href="/productos" className="text-sm text-muted">← Productos</Link>
      <h1 className="font-display text-3xl font-bold">Nuevo producto</h1>
      {error && <p role="alert" className="notice-error">{error}</p>}
      <ProductForm action={saveProduct} />
    </main>
  );
}
