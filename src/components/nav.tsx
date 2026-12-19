'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type NavItem = { href: string; label: string };

export function Nav({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir menú"
        className="btn-quiet px-3 py-2 text-lg leading-none"
      >
        ☰
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex"
          onClick={() => setOpen(false)}
        >
          {/* Fondo oscuro */}
          <div className="fixed inset-0 bg-black/60" />

          {/* Panel lateral izquierdo */}
          <aside
            className="relative z-10 flex h-full w-64 flex-col gap-2 bg-slate-900 border-r border-slate-700 p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="font-display text-lg font-bold">Menú</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar menú"
                className="btn-quiet px-2.5 py-1 text-sm"
              >
                ✕
              </button>
            </div>

            <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
              {items.map((item) => {
                const active =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={`rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'bg-amber-500 text-black font-semibold'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <form action="/auth/signout" method="post" className="pt-2 border-t border-slate-800">
              <button className="btn-quiet w-full text-sm" type="submit">
                Salir
              </button>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
