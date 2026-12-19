import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { MesasBoard } from '@/components/mesas-board';

export default async function MesasPage() {
  const { profile } = await requireUser();
  const supabase = await createClient();

  const { data: tables } = await supabase
    .from('tables')
    .select('id, name, pos_x, pos_y, status, active_order_id')
    .eq('is_active', true)
    .order('created_at', { ascending: true });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Mesas</h1>
          <p className="text-sm text-slate-400">
            Arrastra una mesa para reorganizar el plano. Toca o haz clic en ella para abrir su cuenta.
          </p>
        </div>
      </div>

      <MesasBoard
        initialTables={tables || []}
        canManage={['socio', 'cajero'].includes(profile.role)}
      />
    </div>
  );
}
