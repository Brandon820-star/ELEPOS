import type { SupabaseClient } from '@supabase/supabase-js';

export async function logAudit(
  supabase: SupabaseClient,
  params: {
    actorId: string;
    actorName?: string;
    actionSummary: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, any>;
  }
) {
  let name = params.actorName;
  if (!name) {
    const { data: prof } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', params.actorId)
      .maybeSingle();
    name = prof?.full_name || 'Usuario';
  }

  await supabase.from('app_audit_logs').insert({
    actor_id: params.actorId,
    actor_name: name,
    action_summary: params.actionSummary,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    metadata: params.metadata ?? {},
  });
}
