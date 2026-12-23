'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requirePermission, requireSocio } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { DEFAULT_PERMISSIONS_BY_ROLE, extractPermissionsFromFormData, type AppRole } from '@/lib/permissions';

const back = (kind: 'error' | 'ok', msg: string): never =>
  redirect(`/usuarios?${kind}=${encodeURIComponent(msg)}`);

const isRole = (v: string): v is AppRole => ['socio', 'cajero', 'mesero', 'bartender'].includes(v);

export async function createUser(formData: FormData) {
  const { supabase } = await requirePermission('gestionar_usuarios');
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const name = String(formData.get('full_name') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const role = String(formData.get('role') ?? '');

  if (!email || !name) back('error', 'Completa el nombre y el correo.');
  if (!isRole(role)) back('error', 'Rol no válido.');
  if (password.length < 8) back('error', 'La contraseña debe tener al menos 8 caracteres.');

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) back('error', 'No se pudo crear la cuenta. ¿El correo ya existe?');

  const custom = formData.get('custom_perms') === 'true';
  const { error: pErr } = await supabase.rpc('create_profile', {
    p_id: data!.user!.id,
    p_email: email,
    p_full_name: name,
    p_role: role,
    ...(custom ? { p_permissions: extractPermissionsFromFormData(formData) } : {}),
  });
  if (pErr) {
    await admin.auth.admin.deleteUser(data!.user!.id);
    back('error', 'No se pudo guardar el perfil. No se creó el usuario.');
  }
  revalidatePath('/usuarios');
  back('ok', `Usuario ${name} creado.`);
}

export async function setUserActive(formData: FormData) {
  const { supabase, user } = await requireSocio();
  const id = String(formData.get('id'));
  const active = formData.get('active') === 'true';
  if (id === user.id && !active) back('error', 'No puedes desactivar tu propia cuenta.');

  const { error } = await supabase.from('profiles').update({ active }).eq('id', id);
  if (error) back('error', 'No se pudo actualizar.');
  await createAdminClient().auth.admin.updateUserById(id, { ban_duration: active ? 'none' : '876000h' });
  revalidatePath('/usuarios');
  back('ok', active ? 'Usuario activado.' : 'Usuario desactivado.');
}

export async function setUserRole(formData: FormData) {
  const { supabase } = await requireSocio();
  const id = String(formData.get('id'));
  const role = String(formData.get('role'));
  if (!isRole(role)) back('error', 'Rol no válido.');

  const { error } = await supabase
    .from('profiles')
    .update({ role, permissions: DEFAULT_PERMISSIONS_BY_ROLE[role as AppRole] })
    .eq('id', id);
  if (error) back('error', 'No se pudo cambiar el rol.');
  revalidatePath('/usuarios');
  back('ok', 'Rol actualizado.');
}

export async function resetPassword(formData: FormData) {
  const { supabase } = await requireSocio();
  const id = String(formData.get('id'));
  const password = String(formData.get('password') ?? '');
  if (password.length < 8) back('error', 'La contraseña debe tener al menos 8 caracteres.');

  const { error } = await createAdminClient().auth.admin.updateUserById(id, { password });
  if (error) back('error', 'No se pudo cambiar la contraseña.');
  await supabase.rpc('log_event', { p_table: 'auth.users', p_record: id, p_detail: { evento: 'contraseña restablecida por un socio' } });
  back('ok', 'Contraseña actualizada.');
}

export async function setPermissions(formData: FormData) {
  const { supabase } = await requireSocio();
  const { error } = await supabase
    .from('profiles')
    .update({ permissions: extractPermissionsFromFormData(formData) })
    .eq('id', String(formData.get('id')));
  if (error) back('error', 'No se pudieron guardar los permisos.');
  revalidatePath('/usuarios');
  back('ok', 'Permisos guardados.');
}
