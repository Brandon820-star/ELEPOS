import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { hasPermission, type PermissionKey, type UserPermissions } from './permissions';

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: 'socio' | 'bartender' | 'mesero' | 'cajero';
  active: boolean;
  permissions: Partial<UserPermissions> | null;
  created_at: string;
  updated_at: string;
};

export async function getCurrentProfile() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  const profile = data as Profile | null;
  if (!profile || !profile.active) redirect('/login');
  return { supabase, user, profile };
}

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
