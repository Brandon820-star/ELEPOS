import { requireUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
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

  // Construcción del menú basada en permisos granulares (y el rol socio siempre ve todo)
  const items: { href: string; label: string }[] = [];

  if (profile.role === 'socio') {
    items.push({ href: '/', label: 'Inicio' });
  }

  items.push({ href: '/inventario', label: 'Inventario' });

  if (hasPermission(profile, 'subir_facturas')) {
    items.push({ href: '/facturas/nueva', label: 'Facturas' });
  }

  if (
    profile.role === 'socio' ||
    profile.role === 'cajero' ||
    profile.role === 'mesero' ||
    hasPermission(profile, 'cobrar_mesas')
  ) {
    items.push({ href: '/mesas', label: 'Mesas' });
  }

  if (profile.role === 'socio' || profile.role === 'bartender') {
    items.push({ href: '/bartender', label: 'Barra' });
  }

  if (profile.role === 'bartender' || hasPermission(profile, 'aprobar_demo')) {
    items.push({ href: '/auditoria/demo', label: 'Inventario demo' });
  }

  if (hasPermission(profile, 'abrir_cerrar_caja')) {
    items.push({ href: '/caja', label: 'Caja' });
  }

  if (
    hasPermission(profile, 'cobrar_mesas') ||
    hasPermission(profile, 'abrir_cerrar_caja')
  ) {
    items.push({ href: '/creditos', label: 'Créditos' });
  }

  if (hasPermission(profile, 'editar_productos')) {
    items.push({ href: '/productos', label: 'Productos' });
  }

  if (hasPermission(profile, 'ver_reportes')) {
    items.push(
      { href: '/reportes', label: 'Reportes' },
      { href: '/auditoria', label: 'Auditoría' },
    );
  }

  if (hasPermission(profile, 'gestionar_usuarios')) {
    items.push({ href: '/usuarios', label: 'Usuarios' });
  }

  if (profile.role === 'socio') {
    items.push({ href: '/configuracion', label: 'Configuración' });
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
