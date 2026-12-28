'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { CoverPicker } from '@/components/chief/CoverPicker';
import { dayRange, setPhone, tidyPhone, type TeamData, type TeamRow } from '@/lib/utils/team-list';
import type { MasterSchedule } from '@/lib/utils/master-schedule';
import type { ChiefService } from '@/lib/utils/team-sync';

/** The team list as the email prints it, with the two things she fills in: cell numbers and who covers. */
export function TeamListCard({ service, rows, master, data, onData }: {
  service: ChiefService;
  rows: TeamRow[];
  master: MasterSchedule | null;
  data: TeamData;
  onData: (patch: Partial<TeamData>) => void;
}) {
  return (
    <section aria-label={`${service.name} team list`} className="space-y-2">
      <h2 className="font-sans text-xs font-semibold uppercase tracking-wider text-muted-foreground">Team list: {service.name}</h2>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">Nobody on the schedule for these dates.</p>}
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {rows.map((r) => (
          <li key={`${r.tag}${r.name}`} className="space-y-1.5 px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="w-7 shrink-0 text-xs text-muted-foreground">{r.tag}</span>
              <span className="min-w-0 flex-1 text-sm">
                {r.name}
                {r.dates && <span className="block text-xs text-muted-foreground">{r.dates.map((d) => dayRange(d.start, d.end)).join(', ')}</span>}
              </span>
              <PhoneBox key={`${r.name}${r.phone ?? ''}`} name={r.name} phone={r.phone} onSave={(t) => onData({ phones: setPhone(r.name, t) })} />
            </div>
            {master && r.away.map((a) => (
              <div key={a.start} className="pl-9">
                <CoverPicker name={r.name} pgy={Number(r.tag.slice(1))} span={a} service={service} master={master} covers={data.covers} onChange={(covers) => onData({ covers })} />
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PhoneBox({ name, phone, onSave }: { name: string; phone?: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(phone ?? '');
  const save = () => { if (tidyPhone(text) !== (phone ?? '')) onSave(text); };
  return (
    <Input
      type="tel" value={text} onChange={(e) => setText(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      aria-label={`Cell number for ${name}`} placeholder="Cell number" className="h-8 w-36 shrink-0 text-sm"
    />
  );
}
