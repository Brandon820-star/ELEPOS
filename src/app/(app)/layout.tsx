import { requireUser } from '@/lib/auth';
import { Nav } from '@/components/nav';

const ROLE_LABELS: Record<string, string> = {
  socio: 'Socio',
  bartender: 'Bartender',
  mesero: 'Mesero',
  cajero: 'Cajero',
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireUser();

  const items = [
    { href: '/', label: 'Inicio' },
    { href: '/inventario', label: 'Inventario' },
    { href: '/facturas/nueva', label: 'Facturas' },
  ];

  // Mesas visible para Socio, Mesero y Cajero
  if (['socio', 'mesero', 'cajero'].includes(profile.role)) {
    items.push({ href: '/mesas', label: 'Mesas' });
  }
  
  if (['socio', 'bartender'].includes(profile.role)) {
    items.push({ href: '/bartender', label: 'Barra' });
  }

  if (profile.role === 'socio') {
    items.push(
      { href: '/productos', label: 'Productos' },
      { href: '/reportes', label: 'Reportes' },
      { href: '/usuarios', label: 'Usuarios' },
      { href: '/auditoria', label: 'Auditoría' },
    );
  }

  return (
    <div className="mx-auto min-h-dvh max-w-3xl px-4 pb-24 pt-[max(1rem,env(safe-area-inset-top))] md:pb-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-display text-xl font-bold">Inventario del bar</p>
          <p className="text-sm text-muted">
            {profile.full_name} · {ROLE_LABELS[profile.role] || profile.role}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden md:block"><Nav items={items} /></div>
          <form action="/auth/signout" method="post">
            <button className="btn-quiet" type="submit">Salir</button>
          </form>
        </div>
      </header>
      {children}
      <div className="md:hidden"><Nav items={items} /></div>
    </div>
  );
}
