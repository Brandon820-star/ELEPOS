import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type Role = 'socio' | 'bartender' | 'mesero' | 'cajero';
export type Profile = { id: string; email: string; full_name: string; role: Role; active: boolean };

/** Sesión + perfil. Redirige a login si no hay sesión, o cierra sesión si el usuario fue desactivado. */
export async function requireUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, active')
    .eq('id', user.id)
    .single<Profile>();

  if (!profile || !profile.active) redirect('/auth/inactivo');
  return { supabase, user, profile };
}

export async function requireSocio() {
  const ctx = await requireUser();
  if (ctx.profile.role !== 'socio') redirect('/');
  return ctx;
}
