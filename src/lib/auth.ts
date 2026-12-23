import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { hasPermission, type PermissionKey, type UserPermissions } from './permissions';

export async function getCurrentProfile() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, active, permissions')
    .eq('id', user.id)
    .single();

  if (!profile || !profile.active) redirect('/login');

  return {
    supabase,
    user,
    profile: profile as {
      id: string;
      email: string;
      full_name: string;
      role: string;
      active: boolean;
      permissions: Partial<UserPermissions> | null;
    },
  };
}

// Alias compatible con tu layout.tsx y el resto de páginas que importan requireUser
export async function requireUser() {
  return getCurrentProfile();
}

export async function requireSocio() {
  const ctx = await getCurrentProfile();
  if (ctx.profile.role !== 'socio') redirect('/');
  return ctx;
}

export async function requirePermission(permission: PermissionKey) {
  const ctx = await getCurrentProfile();
  if (!hasPermission(ctx.profile, permission)) {
    redirect('/?error=' + encodeURIComponent('No tienes permiso para acceder a esta sección.'));
  }
  return ctx;
}
