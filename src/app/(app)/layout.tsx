import { requireUser } from '@/lib/auth';
import { Nav } from '@/components/nav';

const ROLE_LABELS: Record<string, string> = {
  socio: 'Socio',
  bartender: 'Bartender',
  mesero: 'Mesero',
  cajero: 'Cajero',
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile } = await requireUser();

  const { data: settingsRows } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', ['company_name', 'business_logo_path', 'elepos_logo_path']);

  const settings = new Map<string, string>();
  for (const r of settingsRows || []) {
    settings.set(r.key, String(r.value ?? ''));
  }

  const companyName = settings.get('company_name')?.trim() || 'ELEPOS';
  const businessLogoPath = settings.get('business_logo_path')?.trim() || '';
  const eleposLogoPath = settings.get('elepos_logo_path')?.trim() || '';

  let businessLogoUrl: string | null = null;
  let eleposLogoUrl: string | null = null;
  const [businessSigned, eleposSigned] = await Promise.all([
    businessLogoPath
      ? supabase.storage.from('receipts').createSignedUrl(businessLogoPath, 3600)
      : Promise.resolve({ data: null }),
    eleposLogoPath
      ? supabase.storage.from('receipts').createSignedUrl(eleposLogoPath, 3600)
      : Promise.resolve({ data: null }),
  ]);
  businessLogoUrl = businessSigned.data?.signedUrl || null;
  eleposLogoUrl = eleposSigned.data?.signedUrl || null;

  const items: { href: string; label: string }[] = [];

  if (profile.role === 'socio') {
    items.push(
      { href: '/', label: 'Inicio' },
      { href: '/inventario', label: 'Inventario' },
      { href: '/facturas/nueva', label: 'Facturas' },
      { href: '/mesas', label: 'Mesas' },
      { href: '/bartender', label: 'Barra' },
      { href: '/caja', label: 'Caja' },
      { href: '/creditos', label: 'Créditos' },
      { href: '/productos', label: 'Productos' },
      { href: '/reportes', label: 'Reportes' },
      { href: '/usuarios', label: 'Usuarios' },
      { href: '/auditoria', label: 'Auditoría' },
      { href: '/configuracion', label: 'Configuración' },
    );
  } else if (profile.role === 'cajero') {
    items.push(
      { href: '/mesas', label: 'Mesas' },
      { href: '/caja', label: 'Caja' },
      { href: '/creditos', label: 'Créditos' },
      { href: '/facturas/nueva', label: 'Facturas' },
      { href: '/inventario', label: 'Inventario' },
    );
  } else if (profile.role === 'mesero') {
    items.push(
      { href: '/mesas', label: 'Mesas' },
      { href: '/inventario', label: 'Inventario' },
    );
  } else if (profile.role === 'bartender') {
    items.push(
      { href: '/bartender', label: 'Barra' },
      { href: '/auditoria/demo', label: 'Inventario demo' },
      { href: '/inventario', label: 'Inventario' },
    );
  }

  return (
    <div className="mx-auto min-h-dvh max-w-3xl px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-6 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {eleposLogoUrl && (
            <img
              src={eleposLogoUrl}
              alt="Logo de ELEPOS"
              className="h-9 w-9 shrink-0 object-contain rounded"
            />
          )}
          <Nav items={items} />
          <div className="flex min-w-0 items-center gap-2">
            {businessLogoUrl && (
              <img
                src={businessLogoUrl}
                alt={`Logo de ${companyName}`}
                className="h-9 max-w-16 shrink-0 object-contain rounded"
              />
            )}
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-bold">{companyName}</p>
              <p className="text-xs text-muted">
                {profile.full_name} · {ROLE_LABELS[profile.role] || profile.role}
              </p>
            </div>
          </div>
        </div>
        <form action="/auth/signout" method="post">
          <button className="btn-quiet text-sm" type="submit">Salir</button>
        </form>
      </header>
      {children}
    </div>
  );
}
