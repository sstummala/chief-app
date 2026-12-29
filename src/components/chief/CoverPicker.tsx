'use client';

import { coverKey, coverOptions, dayRange, saveCover, TEAM, type AwaySpan, type Covers } from '@/lib/utils/team-list';
import type { MasterSchedule } from '@/lib/utils/master-schedule';
import type { ChiefService } from '@/lib/utils/team-sync';

/**
 * Someone is away: who covers? The usual people are offered as one-tap
 * suggestions (the float in their class). An R1 has no float: it is usually
 * another R1, to be determined that week (2026-12-28), so R1s come first in the
 * list and nobody is suggested. Nothing is picked until she picks it.
 */
export function CoverPicker({ name, pgy, span, service, master, covers, onChange }: {
  name: string;
  pgy: number;
  span: AwaySpan;
  service: ChiefService;
  master: MasterSchedule;
  covers: Covers;
  onChange: (covers: Covers) => void;
}) {
  const picked = covers[coverKey(name, span.start)] ?? '';
  const { floats, others } = coverOptions(master, service, name, span);
  const pick = (who: string) => onChange(saveCover(name, span.start, who || null));
  const suggested = floats.map((f) => ({ who: f.name, label: `${f.name} (${f.rotation})` }));
  const listed = picked === '' || picked === TEAM || [...floats, ...others].some((o) => o.name === picked);

  return (
    <div className="space-y-1.5 text-xs">
      <p className="text-[var(--soon)]">On vacation {dayRange(span.start, span.end)}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {!picked && suggested.map((s) => (
          <button key={s.who} type="button" onClick={() => pick(s.who)} className="min-h-7 rounded-full border border-primary/40 px-2.5 text-primary hover:bg-primary/10">
            {s.label}
          </button>
        ))}
        <select
          aria-label={`Who covers ${name}`} value={picked} onChange={(e) => pick(e.target.value)}
          className="h-7 max-w-full rounded-md border border-input bg-background px-1.5 text-xs"
        >
          <option value="">{suggested.length ? 'Someone else…' : 'Who covers?'}</option>
          {!listed && <option value={picked}>{picked}</option>}
          {[...floats, ...others].map((o) => <option key={o.name} value={o.name}>{o.name} (R{o.pgy}{o.rotation ? `, ${o.rotation}` : ''})</option>)}
          <option value={TEAM}>Cover it ourselves</option>
        </select>
        {picked && <span className="text-muted-foreground">covers</span>}
      </div>
      {!picked && !floats.length && <p className="text-muted-foreground">{pgy === 1 ? 'Coverage TBD, usually another R1.' : 'Coverage TBD. The master schedule lists no free float for these dates.'}</p>}
    </div>
  );
}
