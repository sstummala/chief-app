'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/', label: 'Nightly plan' },
  { href: '/emails', label: 'Weekly & rotation emails' },
  { href: '/conferences', label: 'Conferences' },
];

/** The app's three pages, one row at the top. */
export function ChiefNav() {
  const pathname = usePathname();
  return (
    <nav className="mx-auto mb-6 flex max-w-6xl flex-wrap items-center gap-1 text-sm">
      <span className="mr-3 font-semibold text-primary">Chief</span>
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={cn(
            'rounded-md px-2.5 py-1 transition-colors',
            pathname === l.href ? 'bg-primary/10 font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
