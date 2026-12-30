import { requireUser } from '@/lib/auth';
import { MesasBoard } from '@/components/mesas-board';

export default async function MesasPage() {
  const { supabase, profile } = await requireUser();
  const { data: tables } = await supabase
    .from('tables')
    .select('id, name, customer_name, pos_x, pos_y, status, active_order_id')
    .eq('is_active', true)
    .order('created_at', { ascending: true });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Mesas</h1>
        <p className="text-sm text-slate-400">Toca una mesa para abrir su cuenta.</p>
      </div>
      <MesasBoard initialTables={tables || []} canManage={['socio', 'cajero'].includes(profile.role)} />
    </div>
  );
}
