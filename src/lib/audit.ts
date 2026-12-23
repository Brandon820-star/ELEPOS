import type { SupabaseClient } from '@supabase/supabase-js';

export async function logAudit(
  supabase: SupabaseClient,
  entry: {
    actorId: string;
    actorName?: string;
    actionSummary: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const { error } = await supabase.from('app_audit_logs').insert({
    actor_id: entry.actorId,
    actor_name: entry.actorName ?? null,
    action_summary: entry.actionSummary,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
  });
  if (error) console.error('No se pudo registrar la actividad:', error.message);
}
