'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/copy';
import { loadUsage, resetUsage, usageRows, usageSummary } from '@/lib/utils/usage';

const shortDate = (iso: string) => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };

/** "What you used": the counts from usage.ts, with a summary to send Claude so the unused parts can be folded away. */
export function UsagePanel({ today, onClose }: { today: string; onClose: () => void }) {
  const [log, setLog] = useState(() => loadUsage());
  const rows = log ? usageRows(log) : [];
  const days = log ? Math.round((Date.parse(today) - Date.parse(log.since)) / 86_400_000) : 0;
  return (
    <section data-usage-skip className="space-y-3 rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">What you used</h2>
        <span className="text-xs text-muted-foreground">
          {log ? `Since ${shortDate(log.since)}${days < 7 ? `, ${7 - days} more day${7 - days === 1 ? '' : 's'} for a full week` : ''}` : 'Nothing counted yet'}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">Counted in this browser only, by the wording of each page and button. No names or patient details are kept, and nothing is sent anywhere.</p>
      {rows.map(({ page, items }) => (
        <div key={page}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{page}</h3>
          <ul className="mt-1 space-y-0.5">
            {items.map((i) => (
              <li key={i.what} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{i.what}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{i.n}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        {log && <Button size="sm" onClick={() => copyText(usageSummary(log, today), 'Copied. Paste it to Claude to plan what to trim.')}>Copy summary for Claude</Button>}
        {log && <Button size="sm" variant="outline" onClick={() => { resetUsage(today); setLog(loadUsage()); }}>Start counting again</Button>}
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
    </section>
  );
}
