export type AppRole = 'socio' | 'cajero' | 'mesero' | 'bartender';

export const PERMISSION_KEYS = [
  'abrir_cerrar_caja',
  'cobrar_mesas',
  'anular_con_pin',
  'ver_reportes',
  'editar_productos',
  'subir_facturas',
  'aprobar_demo',
  'gestionar_usuarios',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type UserPermissions = Record<PermissionKey, boolean>;

export const PERMISSION_LABELS: Record<PermissionKey, { label: string; desc: string }> = {
  abrir_cerrar_caja: { label: 'Abrir / cerrar caja', desc: 'Gestionar turnos y arqueo de efectivo' },
  cobrar_mesas: { label: 'Cobrar mesas', desc: 'Registrar pagos y créditos de órdenes' },
  anular_con_pin: { label: 'Anular con PIN', desc: 'Solicitar anulación de ítems con PIN de gerencia' },
  ver_reportes: { label: 'Ver reportes', desc: 'Acceder a cierres, créditos y auditoría' },
  editar_productos: { label: 'Editar productos', desc: 'Crear, editar y archivar catálogo' },
  subir_facturas: { label: 'Subir facturas', desc: 'Escanear y confirmar compras de proveedores' },
  aprobar_demo: { label: 'Aprobar conteo demo', desc: 'Revisar y aprobar inventarios de prueba' },
  gestionar_usuarios: { label: 'Gestionar usuarios', desc: 'Crear usuarios, cambiar roles y permisos' },
};

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<AppRole, UserPermissions> = {
  socio: {
    abrir_cerrar_caja: true,
    cobrar_mesas: true,
    anular_con_pin: true,
    ver_reportes: true,
    editar_productos: true,
    subir_facturas: true,
    aprobar_demo: true,
    gestionar_usuarios: true,
  },
  cajero: {
    abrir_cerrar_caja: true,
    cobrar_mesas: true,
    anular_con_pin: true,
    ver_reportes: true,
    editar_productos: false,
    subir_facturas: true,
    aprobar_demo: false,
    gestionar_usuarios: false,
  },
  mesero: {
    abrir_cerrar_caja: false,
    cobrar_mesas: false,
    anular_con_pin: false,
    ver_reportes: false,
    editar_productos: false,
    subir_facturas: false,
    aprobar_demo: false,
    gestionar_usuarios: false,
  },
  bartender: {
    abrir_cerrar_caja: false,
    cobrar_mesas: false,
    anular_con_pin: false,
    ver_reportes: false,
    editar_productos: false,
    subir_facturas: false,
    aprobar_demo: false,
    gestionar_usuarios: false,
  },
};

export function hasPermission(
  profile: { role: string; active?: boolean; permissions?: Partial<UserPermissions> | null } | null,
  permission: PermissionKey
): boolean {
  if (!profile || profile.active === false) return false;
  if (profile.role === 'socio') return true;
  return Boolean(profile.permissions?.[permission]);
}

export function extractPermissionsFromFormData(formData: FormData): UserPermissions {
  const result = {} as UserPermissions;
  for (const key of PERMISSION_KEYS) {
    result[key] = formData.get(`perm_${key}`) === 'on';
  }
  return result;
}
