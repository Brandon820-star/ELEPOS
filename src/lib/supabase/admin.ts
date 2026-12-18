import 'server-only';
import { createClient } from '@supabase/supabase-js';

/** Solo para crear/desactivar cuentas de acceso. Nunca importar desde componentes de cliente. */
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}
