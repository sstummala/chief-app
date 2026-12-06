'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/', label: 'This week' },
  { href: '/nightly', label: 'Nightly email' },
  { href: '/conferences', label: 'Conferences' },
  { href: '/emails', label: 'Email templates' },
];

/** The app's pages, one row at the top. This week is home. */
export function ChiefNav() {
  const pathname = usePathname();
  return (
    <nav className="mx-auto mb-6 flex max-w-6xl flex-wrap items-center gap-1 text-sm">
      <span className="mr-3 font-[family-name:var(--font-heading-chief)] text-lg font-bold text-primary">Chief</span>
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={cn(
            'rounded-full px-3 py-1.5 transition-colors',
            pathname === l.href ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
