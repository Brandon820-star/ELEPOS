'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  DEFAULT_PERMISSIONS_BY_ROLE,
  extractPermissionsFromFormData,
  type AppRole,
} from '@/lib/permissions';

const back = (kind: 'error' | 'ok', msg: string): never =>
  redirect(`/usuarios?${kind}=${encodeURIComponent(msg)}`);

const isRole = (v: string): v is AppRole =>
  v === 'socio' || v === 'cajero' || v === 'mesero' || v === 'bartender';

export async function createUser(formData: FormData) {
  const { supabase } = await requirePermission('gestionar_usuarios');
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const name = String(formData.get('full_name') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const role = String(formData.get('role') ?? '');
  const useCustomPerms = formData.get('custom_perms') === 'true';

  if (!email || !name) back('error', 'Completa el nombre y el correo.');
  if (!isRole(role)) back('error', 'Rol no válido.');
  if (password.length < 8) back('error', 'La contraseña debe tener al menos 8 caracteres.');

  const permissions = useCustomPerms
    ? extractPermissionsFromFormData(formData)
    : DEFAULT_PERMISSIONS_BY_ROLE[role as AppRole];

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) back('error', 'No se pudo crear la cuenta. ¿El correo ya existe?');

  const { error: pErr } = await supabase.rpc('create_profile', {
    p_id: data!.user!.id,
    p_email: email,
    p_full_name: name,
    p_role: role,
    p_permissions: permissions,
  });

  if (pErr) {
    await admin.auth.admin.deleteUser(data!.user!.id);
    back('error', 'No se pudo guardar el perfil. No se creó el usuario.');
  }

  revalidatePath('/usuarios');
  back('ok', `Usuario ${name} creado con sus permisos.`);
}

export async function updateUserPermissions(formData: FormData) {
  const { supabase } = await requirePermission('gestionar_usuarios');
  const id = String(formData.get('id') ?? '');
  const role = String(formData.get('role') ?? '');
  if (!id || !isRole(role)) back('error', 'Datos inválidos.');

  const permissions =
    role === 'socio'
      ? DEFAULT_PERMISSIONS_BY_ROLE.socio
      : extractPermissionsFromFormData(formData);

  const { error } = await supabase
    .from('profiles')
    .update({ role, permissions })
    .eq('id', id);

  if (error) back('error', 'No se pudieron actualizar los permisos.');

  revalidatePath('/usuarios');
  back('ok', 'Rol y permisos actualizados.');
}
