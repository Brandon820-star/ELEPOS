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

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('active')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError || !profile?.active) {
      return NextResponse.json({ error: 'Usuario inactivo o sin perfil autorizado.' }, { status: 403 });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const payloadRaw = formData.get('payload') as string | null;

    if (!file || !payloadRaw) {
      return NextResponse.json(
        { error: 'Falta la imagen de la factura o los datos.' },
        { status: 400 }
      );
    }

    const payload = JSON.parse(payloadRaw);
    const {
      supplier_name,
      supplier_nit,
      invoice_number,
      invoice_date,
      subtotal,
      tax_total,
      total_amount,
      image_hash,
      ocr_provider,
      ocr_raw_json,
      items,
    } = payload;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: 'Debes incluir al menos un ítem para guardar la factura.' },
        { status: 400 }
      );
    }

    // 1. Subir la foto original al bucket privado 'receipts'
    const ext = file.name?.split('.').pop() || 'jpg';
    const imagePath = `${user.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from('receipts')
      .upload(imagePath, buffer, {
        contentType: file.type || 'image/jpeg',
        upsert: false,
      });

    if (uploadError) {
      throw new Error(`Error subiendo foto: ${uploadError.message}`);
    }

    // 2. Buscar o crear proveedor si viene nombre
    let supplierId: string | null = null;
    const cleanSupplier = (supplier_name || '').trim();
    if (cleanSupplier) {
      const { data: existingSup } = await supabase
        .from('suppliers')
        .select('id')
        .ilike('name', cleanSupplier)
        .limit(1)
        .maybeSingle();

      if (existingSup?.id) {
        supplierId = existingSup.id;
      } else {
        const { data: newSup } = await supabase
          .from('suppliers')
          .insert({
            name: cleanSupplier,
            nit: supplier_nit || null,
          })
          .select('id')
          .single();
        supplierId = newSup?.id ?? null;
      }
    }

    // 3. Crear la cabecera de la factura
    const { data: receipt, error: receiptError } = await supabase
      .from('purchase_receipts')
      .insert({
        supplier_id: supplierId,
        supplier_name_raw: cleanSupplier || null,
        invoice_number: invoice_number || null,
        invoice_date: invoice_date || null,
        subtotal: subtotal ?? null,
        tax_total: tax_total ?? null,
        total_amount: total_amount ?? null,
        image_path: imagePath,
        image_hash: image_hash || '',
        ocr_provider: ocr_provider || 'manual',
        ocr_raw_json: ocr_raw_json ?? null,
        created_by: user.id,
      })
      .select('id')
      .single();

    if (receiptError || !receipt) {
      throw new Error(`Error guardando factura: ${receiptError?.message}`);
    }

    // 4. Insertar ítems (creando productos nuevos si no existen) y movimientos de entrada
    const receiptItemsToInsert = [];
    const movementsToInsert = [];

    for (const item of items) {
      let targetProductId = item.product_id || null;

      // Si no viene vinculado a un producto existente, lo buscamos por nombre o lo creamos
      if (!targetProductId && item.raw_name?.trim()) {
        const cleanName = item.raw_name.trim();
        const { data: existing } = await supabase
          .from('products')
          .select('id')
          .ilike('name', cleanName)
          .maybeSingle();

        if (existing) {
          targetProductId = existing.id;
        } else {
          const { data: created, error: createErr } = await supabase
            .from('products')
            .insert({
              name: cleanName,
              category: item.category || 'Insumos',
              unit: item.unit_label || 'und',
              is_active: true,
            })
            .select('id')
            .single();

          if (createErr) {
            return NextResponse.json(
              { error: `No se pudo crear el producto "${cleanName}": ${createErr.message}` },
              { status: 500 }
            );
          }
          targetProductId = created.id;
        }
      }

      if (!targetProductId) {
        return NextResponse.json(
          { error: `El ítem "${item.raw_name || 'Sin nombre'}" no tiene nombre ni producto vinculado.` },
          { status: 400 }
        );
      }

      const qtyPurchased = Number(item.quantity) || 0;
      const packSize = Number(item.suggested_pack_size) || 1;
      const qtyStock = qtyPurchased * packSize;
      const lineTotal = item.line_total != null ? Number(item.line_total) : null;
      const unitPrice =
        qtyStock > 0 && lineTotal != null ? lineTotal / qtyStock : item.unit_price ?? null;

      if (qtyStock <= 0) {
        return NextResponse.json(
          { error: `La cantidad para "${item.raw_name}" debe ser mayor a 0.` },
          { status: 400 }
        );
      }

      receiptItemsToInsert.push({
        receipt_id: receipt.id,
        raw_name: item.raw_name || 'Sin nombre',
        product_id: targetProductId,
        qty_purchased: qtyPurchased,
        unit_label: item.unit_label || 'unidad',
        conversion_factor: packSize,
        qty_stock: qtyStock,
        unit_price: unitPrice,
        line_total: lineTotal,
        confidence: item.confidence || 'medium',
      });

      movementsToInsert.push({
        product_id: targetProductId,
        type: 'compra',
        quantity: qtyStock,
        reason: `Factura ${invoice_number || 'S/N'}${cleanSupplier ? ` - ${cleanSupplier}` : ''}`,
        receipt_id: receipt.id,
        user_id: user.id,
      });

      // 5. Guardar alias para futuras facturas del mismo proveedor
      if (supplierId && item.raw_name?.trim()) {
        await supabase.from('supplier_product_aliases').upsert(
          {
            supplier_id: supplierId,
            raw_name: item.raw_name.trim(),
            product_id: targetProductId,
            default_conversion_factor: packSize,
          },
          { onConflict: 'supplier_id,raw_name' }
        );
      }
    }

    const { error: itemsError } = await supabase
      .from('purchase_receipt_items')
      .insert(receiptItemsToInsert);

    if (itemsError) {
      throw new Error(`Error guardando ítems de factura: ${itemsError.message}`);
    }

    const { error: movError } = await supabase
      .from('inventory_movements')
      .insert(movementsToInsert);

    if (movError) {
      throw new Error(`Error actualizando inventario: ${movError.message}`);
    }

    return NextResponse.json({ ok: true, receiptId: receipt.id });
  } catch (error: any) {
    console.error('[Confirm Invoice Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Error al confirmar la factura.' },
      { status: 500 }
    );
  }
}
