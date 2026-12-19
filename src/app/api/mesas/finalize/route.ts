import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { logAudit } from '@/lib/audit';

type PaymentInput = {
  method: 'efectivo' | 'transferencia' | 'tarjeta' | 'qr' | 'credito';
  amount: number;
};

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { orderId, servicePercent, payments, customerName } = await req.json();
    const pct = Number(servicePercent);

    if (!orderId || ![0, 10, 15, 20].includes(pct)) {
      return NextResponse.json(
        { error: 'Datos inválidos para finalizar la venta.' },
        { status: 400 }
      );
    }

    // Buscar turno de caja menor abierto (si existe)
    const { data: openShift } = await supabase
      .from('cash_shifts')
      .select('id')
      .eq('register_code', 'caja_menor')
      .eq('status', 'abierta')
      .maybeSingle();
    
    // Buscar turno de caja menor abierto (obligatorio para vender)
    const { data: openShift } = await supabase
      .from('cash_shifts')
      .select('id')
      .eq('register_code', 'caja_menor')
      .eq('status', 'abierta')
      .maybeSingle();

    if (!openShift) {
      return NextResponse.json(
        { error: 'La caja está cerrada. Debes abrir turno en Caja antes de registrar ventas.' },
        { status: 400 }
      );
    }

    // Obtener nombre de la mesa para auditoría
    const { data: orderRow } = await supabase
      .from('table_orders')
      .select('id, tables(name)')
      .eq('id', orderId)
      .maybeSingle();
    const tableName = (orderRow as any)?.tables?.name || 'Mesa';

    // 1. Finalizar venta y descontar inventario una sola vez vía RPC
    const { data, error } = await supabase.rpc('finalize_sale_and_deduct_inventory', {
      p_order_id: orderId,
      p_service_percent: pct,
      p_user_id: user.id,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data?.ok) {
      return NextResponse.json(
        { error: data?.error || 'No se pudo finalizar la venta.' },
        { status: 400 }
      );
    }

    const total = Number(data.total || 0);

    // 2. Normalizar pagos (si el cliente no envió arreglo, se asume todo en efectivo)
    const cleanPayments: PaymentInput[] =
      Array.isArray(payments) && payments.length > 0
        ? payments
            .map((p: any) => ({
              method: p.method,
              amount: Math.round(Number(p.amount) || 0),
            }))
            .filter((p) => p.amount > 0)
        : total > 0
          ? [{ method: 'efectivo', amount: total }]
          : [];

    const sumPayments = cleanPayments.reduce((acc, p) => acc + p.amount, 0);
    if (total > 0 && Math.abs(sumPayments - total) > 1) {
      return NextResponse.json(
        {
          error: `La suma de los pagos ($${sumPayments.toLocaleString('es-CO')}) no coincide con el total ($${total.toLocaleString('es-CO')}).`,
        },
        { status: 400 }
      );
    }

    const creditTotal = cleanPayments
      .filter((p) => p.method === 'credito')
      .reduce((acc, p) => acc + p.amount, 0);

    if (creditTotal > 0 && !String(customerName || '').trim()) {
      return NextResponse.json(
        { error: 'Debes indicar el nombre del cliente para registrar un crédito.' },
        { status: 400 }
      );
    }

    // 3. Registrar pagos y movimientos de caja
    for (const p of cleanPayments) {
      await supabase.from('order_payments').insert({
        order_id: orderId,
        shift_id: openShift?.id ?? null,
        method: p.method,
        amount: p.amount,
        reconciled: p.method === 'efectivo',
        created_by: user.id,
      });

      if (p.method === 'efectivo') {
        await supabase.from('cash_movements').insert({
          shift_id: openShift?.id ?? null,
          register_code: 'caja_menor',
          movement_type: 'venta',
          payment_method: 'efectivo',
          amount: p.amount,
          concept: `Venta en efectivo - ${tableName}`,
          reference_type: 'table_order',
          reference_id: orderId,
          reconciled: true,
          created_by: user.id,
        });

        const { data: reg } = await supabase
          .from('cash_registers')
          .select('balance')
          .eq('code', 'caja_menor')
          .single();
        if (reg) {
          await supabase
            .from('cash_registers')
            .update({
              balance: Number(reg.balance) + p.amount,
              updated_at: new Date().toISOString(),
            })
            .eq('code', 'caja_menor');
        }
      } else if (p.method !== 'credito') {
        // transferencia, tarjeta, qr -> caja_mayor (fondos electrónicos)
        await supabase.from('cash_movements').insert({
          shift_id: openShift?.id ?? null,
          register_code: 'caja_mayor',
          movement_type: 'venta',
          payment_method: p.method,
          amount: p.amount,
          concept: `Venta ${p.method} - ${tableName}`,
          reference_type: 'table_order',
          reference_id: orderId,
          reconciled: false,
          created_by: user.id,
        });

        const { data: reg } = await supabase
          .from('cash_registers')
          .select('balance')
          .eq('code', 'caja_mayor')
          .single();
        if (reg) {
          await supabase
            .from('cash_registers')
            .update({
              balance: Number(reg.balance) + p.amount,
              updated_at: new Date().toISOString(),
            })
            .eq('code', 'caja_mayor');
        }
      }
    }

    // 4. Registrar crédito pendiente (si hubo)
    if (creditTotal > 0) {
      await supabase.from('customer_credits').insert({
        order_id: orderId,
        customer_name: String(customerName).trim(),
        original_amount: creditTotal,
        paid_amount: 0,
        pending_amount: creditTotal,
        status: 'pendiente',
        created_by: user.id,
      });
    }

    // 5. Auditoría legible
    await logAudit(supabase, {
      actorId: user.id,
      actionSummary: `registró una venta de $${total.toLocaleString('es-CO')} en ${tableName}`,
      entityType: 'table_order',
      entityId: orderId,
      metadata: {
        table_name: tableName,
        total,
        service_percent: pct,
        payments: cleanPayments,
        customer_name: creditTotal > 0 ? String(customerName).trim() : null,
      },
    });

    return NextResponse.json({ ...data, payments: cleanPayments });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error inesperado al cobrar.' },
      { status: 500 }
    );
  }
}
