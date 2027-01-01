'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { countUse, usageLabel } from '@/lib/utils/usage';
import { loadResidents, localToday } from '@/lib/utils/schedule-builder';
import { loadMasterSchedule } from '@/lib/utils/master-schedule';

const PAGES: Record<string, string> = { '/': 'This week', '/nightly': 'Nightly email', '/conferences': 'Conferences', '/emails': 'Email templates' };
const pageOf = (path: string) => PAGES[path] ?? 'Other page';

/** Every word of every name she has in the app, so no one's name is ever counted as a button. */
function namesInApp(): string[] {
  const people = [...loadResidents().map((r) => r.name), ...(loadMasterSchedule()?.people ?? []).map((p) => p.name)];
  return [...new Set(people.flatMap((n) => n.split(/[\s,.-]+/)).filter((w) => w.length > 1))];
}

/** Counts pages opened and buttons pressed, in this browser only (usage.ts). */
export function UsageTracker() {
  const pathname = usePathname();
  useEffect(() => { countUse(pageOf(pathname), localToday()); }, [pathname]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-usage], button, a, [role="menuitem"], [role="tab"], summary');
      if (!el || el.closest('[data-usage-skip]')) return;
      const text = el.getAttribute('data-usage') ?? el.getAttribute('aria-label') ?? el.textContent ?? '';
      const label = usageLabel(text, namesInApp());
      if (label) countUse(`${pageOf(window.location.pathname)} · ${label}`, localToday());
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  return null;
}
