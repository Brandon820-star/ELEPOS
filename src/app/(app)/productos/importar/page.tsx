import Link from 'next/link';
import { requireSocio } from '@/lib/auth';
import { Importer } from './importer';

export default async function ImportarPage() {
  const { supabase } = await requireSocio();
  const { data } = await supabase.from('products').select('name');
  return (
    <main className="space-y-4">
      <Link href="/productos" className="text-sm text-muted">← Productos</Link>
      <h1 className="font-display text-3xl font-bold">Importar productos</h1>
      <Importer existing={(data ?? []).map((p) => p.name as string)} />
    </main>
  );
}
