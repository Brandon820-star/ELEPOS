import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { itemId, pin, reason } = await req.json();
    if (!itemId || !pin) {
      return NextResponse.json(
        { error: 'Falta el ítem o la clave de gerencia.' },
        { status: 400 }
      );
    }

    // 1. Verificar rol (solo socio o cajero pueden ejecutar eliminación con PIN)
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile || !['socio', 'cajero'].includes(profile.role)) {
      return NextResponse.json(
        { error: 'No tienes permiso para autorizar eliminaciones.' },
        { status: 403 }
      );
    }

    // 2. Validar PIN de gerencia desde app_settings
    const { data: setting } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'management_pin')
      .maybeSingle();

    if (!setting || String(setting.value) !== String(pin).trim()) {
      return NextResponse.json(
        { error: 'Clave de gerencia incorrecta.' },
        { status: 403 }
      );
    }

    // 3. Buscar el ítem y su mesa
    const { data: item } = await supabase
      .from('table_order_items')
      .select('id, order_id, product_id, quantity, status, table_orders(table_id)')
      .eq('id', itemId)
      .maybeSingle();

    if (!item) {
      return NextResponse.json({ error: 'Ítem no encontrado.' }, { status: 404 });
    }
    if (item.status === 'eliminado') {
      return NextResponse.json({ error: 'Este ítem ya fue eliminado.' }, { status: 400 });
    }

    const tableId = (item as any).table_orders?.table_id;

    // 4. Registrar log inmutable de auditoría
    const { error: logErr } = await supabase.from('order_item_void_logs').insert({
      order_item_id: item.id,
      table_id: tableId,
      product_id: item.product_id,
      quantity: item.quantity,
      reason: String(reason ?? '').trim() || 'Eliminación autorizada con clave de gerencia',
      requested_by: user.id,
      authorized_by: user.id,
      used_management_pin: true,
    });

    if (logErr) {
      return NextResponse.json({ error: logErr.message }, { status: 500 });
    }

    // 5. Marcar como eliminado (conservando historial)
    const { error: updErr } = await supabase
      .from('table_order_items')
      .update({ status: 'eliminado' })
      .eq('id', item.id);

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error inesperado al eliminar ítem.' },
      { status: 500 }
    );
  }
}
