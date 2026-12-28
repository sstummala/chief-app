'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { eraseOldPhiOnReturn } from '@/lib/utils/or-paste';
import { localToday } from '@/lib/utils/schedule-builder';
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
  useEffect(() => eraseOldPhiOnReturn(localToday), []);
  // On a phone the row scrolls sideways: keep the page she is on in view.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = nav.current;
    const here = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && here) row.scrollLeft = here.offsetLeft - (row.clientWidth - here.offsetWidth) / 2;
  }, [pathname]);
  return (
    <div className="mx-auto -mt-2 mb-4 flex max-w-6xl items-center gap-2 sm:mb-5 sm:gap-3">
    {/* Outside the row that scrolls, so it is never cut in half. */}
    <span className="shrink-0 font-[family-name:var(--font-heading-chief)] text-xl font-bold text-[var(--color-primary-hover)] dark:text-primary">Chief</span>
    <nav ref={nav} aria-label="Pages" className="relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-2 text-sm [scrollbar-width:none]">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={pathname === l.href ? 'page' : undefined}
          className={cn(
            'shrink-0 rounded-full px-3 py-1.5 transition-colors',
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
        className="inline-flex shrink-0 items-center sm:ml-auto gap-1 rounded-full px-3 py-1.5 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        title="Your study and boards prep, in the case conference app"
      >
        My learning<ArrowUpRight className="h-3.5 w-3.5" />
      </a>
    </nav>
    </div>
  );
}
