'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type Item = { href: string; label: string };

export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  return (
    <nav
      aria-label="Principal"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]
                 md:static md:border-0 md:bg-transparent md:pb-0 md:gap-1"
    >
      {items.map((it) => {
        const active = it.href === '/' ? path === '/' : path.startsWith(it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? 'page' : undefined}
            className={`flex min-h-14 flex-1 items-center justify-center px-3 text-sm font-medium md:min-h-10 md:flex-none md:rounded-lg
              ${active ? 'text-accent md:bg-raised' : 'text-muted'}`}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
