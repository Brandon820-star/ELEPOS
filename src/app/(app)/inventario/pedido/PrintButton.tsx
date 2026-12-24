'use client';

export function PrintButton() {
  return <button type="button" onClick={() => window.print()} className="rounded-xl bg-amber-500 px-4 py-2 font-semibold text-black">Imprimir / PDF</button>;
}
