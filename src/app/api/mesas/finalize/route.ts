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

    // El mesero puede crear/enviar pedidos, pero no puede cobrar ni cerrar cuentas.
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, active')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile?.active || !['socio', 'cajero'].includes(profile.role)) {
      return NextResponse.json({ error: 'No tienes permisos para cobrar cuentas.' }, { status: 403 });
    }

    // Las sesiones de usuarios desactivados no deben poder ejecutar operaciones críticas.
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('active')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError || !profile?.active) {
      return NextResponse.json({ error: 'Usuario inactivo o sin perfil autorizado.' }, { status: 403 });
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'El cuerpo de la solicitud no es JSON válido.' }, { status: 400 });
    }
    const { orderId, servicePercent, payments, customerName } = body ?? {};
    const pct = Number(servicePercent);

    if (!orderId || ![0, 10, 15, 20].includes(pct)) {
      return NextResponse.json(
        { error: 'Datos inválidos para finalizar la venta.' },
        { status: 400 }
      );
    }

    // Validar todos los datos de pago ANTES de finalizar la orden o descontar inventario.
    // Así una solicitud inválida no puede dejar una venta finalizada sin pagos.
    const allowedMethods = new Set<PaymentInput['method']>([
      'efectivo', 'transferencia', 'tarjeta', 'qr', 'credito',
    ]);
    if (payments !== undefined && !Array.isArray(payments)) {
      return NextResponse.json({ error: 'El formato de los pagos no es válido.' }, { status: 400 });
    }
    const requestedPayments = Array.isArray(payments) ? payments : [];
    for (const payment of requestedPayments) {
      const amount = Number(payment?.amount);
      if (!allowedMethods.has(payment?.method) || !Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json(
          { error: 'Cada pago debe tener un método permitido y un monto mayor que cero.' },
          { status: 400 }
        );
      }
    }
    const requestedCredit = requestedPayments
      .filter((payment: any) => payment.method === 'credito')
      .reduce((sum: number, payment: any) => sum + Math.round(Number(payment.amount)), 0);
    if (requestedCredit > 0 && !String(customerName || '').trim()) {
      return NextResponse.json(
        { error: 'Debes indicar el nombre del cliente para registrar un crédito.' },
        { status: 400 }
      );
    }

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
    if (!orderRow) {
      return NextResponse.json({ error: 'No se encontró la cuenta que se intenta cobrar.' }, { status: 404 });
    }
    const tableName = (orderRow as any)?.tables?.name || 'Mesa';

    // Recalcular el total esperado desde los ítems en servidor antes de ejecutar
    // la RPC que finaliza la orden y descuenta inventario.
    const { data: orderItems, error: itemsError } = await supabase
      .from('table_order_items')
      .select('quantity, unit_price_snapshot, status')
      .eq('order_id', orderId)
      .neq('status', 'eliminado');
    if (itemsError) {
      return NextResponse.json({ error: 'No se pudieron validar los ítems de la cuenta.' }, { status: 500 });
    }
    const subtotalExpected = (orderItems || []).reduce((sum, item: any) => {
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.unit_price_snapshot);
      if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
        return Number.NaN;
      }
      return sum + quantity * unitPrice;
    }, 0);
    if (!Number.isFinite(subtotalExpected)) {
      return NextResponse.json({ error: 'La cuenta contiene cantidades o precios inválidos.' }, { status: 400 });
    }
    const expectedTotal = subtotalExpected + Math.round(subtotalExpected * (pct / 100));
    const preflightPayments: PaymentInput[] = requestedPayments.length
      ? requestedPayments.map((payment: any) => ({
          method: payment.method as PaymentInput['method'],
          amount: Math.round(Number(payment.amount)),
        }))
      : expectedTotal > 0 ? [{ method: 'efectivo', amount: expectedTotal }] : [];
    const preflightSum = preflightPayments.reduce((sum, payment) => sum + payment.amount, 0);
    if (expectedTotal > 0 && Math.abs(preflightSum - expectedTotal) > 1) {
      return NextResponse.json(
        { error: `La suma de los pagos ($${preflightSum.toLocaleString('es-CO')}) no coincide con el total ($${expectedTotal.toLocaleString('es-CO')}).` },
        { status: 400 }
      );
    }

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

    const total = Number(data.total);
    if (!Number.isFinite(total) || total < 0) {
      return NextResponse.json(
        { error: 'La venta se finalizó, pero el servidor devolvió un total inválido. Requiere revisión administrativa.' },
        { status: 500 }
      );
    }

    if (Math.abs(total - expectedTotal) > 1) {
      return NextResponse.json(
        { error: 'La venta fue finalizada, pero el total calculado no coincide con la prevalidación. Bloquea nuevos intentos y solicita conciliación administrativa.' },
        { status: 500 }
      );
    }

    // 2. Normalizar pagos
    const cleanPayments: PaymentInput[] =
      requestedPayments.length > 0
        ? requestedPayments.map((p: any) => ({
            method: p.method as PaymentInput['method'],
            amount: Math.round(Number(p.amount)),
          }))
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

    // 3. Registrar pagos y movimientos de caja
    for (const p of cleanPayments) {
      await supabase.from('order_payments').insert({
        order_id: orderId,
        shift_id: openShift.id,
        method: p.method,
        amount: p.amount,
        reconciled: p.method === 'efectivo',
        created_by: user.id,
      });

      if (p.method === 'efectivo') {
        await supabase.from('cash_movements').insert({
          shift_id: openShift.id,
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
        await supabase.from('cash_movements').insert({
          shift_id: openShift.id,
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
