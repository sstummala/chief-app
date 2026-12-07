'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DEFAULT_CASE_CONFERENCE_URL, loadCaseConferenceUrl } from '@/lib/utils/case-conference-link';

const LINKS = [
  { href: '/', label: 'This week' },
  { href: '/nightly', label: 'Nightly email' },
  { href: '/conferences', label: 'Conferences' },
  { href: '/emails', label: 'Email templates' },
];

/**
 * The app's pages, one row at the top. This week is home. "My learning" opens
 * the case conference app's dashboard (her study topics and boards prep live
 * there; 2026-12-06 she asked for a link rather than a rebuild).
 */
export function ChiefNav() {
  const pathname = usePathname();
  const [learnUrl, setLearnUrl] = useState(DEFAULT_CASE_CONFERENCE_URL);
  useEffect(() => setLearnUrl(loadCaseConferenceUrl()), []);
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
      <a
        href={`${learnUrl.replace(/\/$/, '')}/dashboard`}
        target="_blank"
        rel="noreferrer"
        className="ml-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        title="Your study and boards prep, in the case conference app"
      >
        My learning<ArrowUpRight className="h-3.5 w-3.5" />
      </a>
    </nav>
  );
}
