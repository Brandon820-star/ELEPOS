import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

export async function logAudit(params: {
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: Record<string, unknown>;
  actorId?: string | null;
}) {
  const admin = createAdminClient();
  const { error } = await admin.from('app_audit_logs').insert({
    action: params.action,
    entity: params.entity,
    entity_id: params.entityId ?? null,
    detail: params.detail ?? {},
    actor_id: params.actorId ?? null,
  });

  if (error) {
    console.error('Error registrando auditoría en servidor:', error.message);
  }
}
