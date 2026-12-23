'use client';

type PrintableShift = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  opening_base: number;
  expected_cash: number | null;
  counted_cash: number | null;
  cash_difference: number | null;
  transferred_to_major: number | null;
  kept_base: number | null;
  total_sales: number | null;
  total_cash_sales: number | null;
  total_transfer_sales: number | null;
  total_card_sales: number | null;
  total_qr_sales: number | null;
  total_credit_sales: number | null;
  total_credit_payments_cash: number | null;
  total_credit_payments_electronic: number | null;
  total_expenses_minor: number | null;
  total_expenses_major: number | null;
  notes: string | null;
};

const cop = (n: number | null | undefined) =>
  `$${Number(n || 0).toLocaleString('es-CO')}`;

export function CashClosePrintReport({
  companyName,
  logoUrl,
  responsibleName,
  shift,
}: {
  companyName: string;
  logoUrl?: string | null;
  responsibleName: string;
  shift: PrintableShift;
}) {
  return (
    <section className="hidden print:block bg-white text-black p-6 text-sm space-y-4">
      <div className="flex items-center justify-between border-b border-black pb-3">
        <div className="flex items-center gap-3">
          {logoUrl && (
            <img src={logoUrl} alt={companyName} className="h-12 w-12 object-contain" />
          )}
          <div>
            <h1 className="text-xl font-bold">{companyName}</h1>
            <p className="text-xs">Reporte de Cierre de Caja</p>
          </div>
        </div>
        <div className="text-right text-xs">
          <p><strong>Responsable:</strong> {responsibleName}</p>
          <p><strong>Apertura:</strong> {new Date(shift.opened_at).toLocaleString('es-CO')}</p>
          {shift.closed_at && (
            <p><strong>Cierre:</strong> {new Date(shift.closed_at).toLocaleString('es-CO')}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 text-xs">
        <div className="space-y-1">
          <h2 className="font-bold border-b border-gray-400 pb-1">Ventas por método</h2>
          <div className="flex justify-between"><span>Efectivo</span><span>{cop(shift.total_cash_sales)}</span></div>
          <div className="flex justify-between"><span>Transferencia</span><span>{cop(shift.total_transfer_sales)}</span></div>
          <div className="flex justify-between"><span>Tarjeta</span><span>{cop(shift.total_card_sales)}</span></div>
          <div className="flex justify-between"><span>QR</span><span>{cop(shift.total_qr_sales)}</span></div>
          <div className="flex justify-between"><span>Crédito</span><span>{cop(shift.total_credit_sales)}</span></div>
          <div className="flex justify-between font-bold border-t border-gray-300 pt-1">
            <span>Total ventas</span><span>{cop(shift.total_sales)}</span>
          </div>
        </div>

        <div className="space-y-1">
          <h2 className="font-bold border-b border-gray-400 pb-1">Abonos y gastos</h2>
          <div className="flex justify-between"><span>Abonos efectivo</span><span>{cop(shift.total_credit_payments_cash)}</span></div>
          <div className="flex justify-between"><span>Abonos electrónicos</span><span>{cop(shift.total_credit_payments_electronic)}</span></div>
          <div className="flex justify-between"><span>Gastos caja menor</span><span>{cop(shift.total_expenses_minor)}</span></div>
          <div className="flex justify-between"><span>Gastos caja mayor</span><span>{cop(shift.total_expenses_major)}</span></div>
        </div>
      </div>

      <div className="border-t border-black pt-3 space-y-1 text-xs">
        <h2 className="font-bold mb-1">Arqueo de efectivo</h2>
        <div className="flex justify-between"><span>Base inicial</span><span>{cop(shift.opening_base)}</span></div>
        <div className="flex justify-between"><span>Efectivo esperado</span><span>{cop(shift.expected_cash)}</span></div>
        <div className="flex justify-between"><span>Efectivo contado</span><span>{cop(shift.counted_cash)}</span></div>
        <div className="flex justify-between font-bold">
          <span>Diferencia</span><span>{cop(shift.cash_difference)}</span>
        </div>
        <div className="flex justify-between"><span>Base conservada en caja menor</span><span>{cop(shift.kept_base)}</span></div>
        <div className="flex justify-between font-bold">
          <span>Excedente trasladado a caja mayor</span><span>{cop(shift.transferred_to_major)}</span>
        </div>
      </div>

      {shift.notes && (
        <div className="border-t border-gray-300 pt-2 text-xs">
          <strong>Observaciones:</strong> {shift.notes}
        </div>
      )}
    </section>
  );
}
