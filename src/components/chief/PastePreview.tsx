'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mondayOfIso } from '@/lib/utils/chief-emails';
import { nextWorkday, type ScheduleResident } from '@/lib/utils/schedule-builder';
import type { MasterSchedule } from '@/lib/utils/master-schedule';
import { AlreadyThere, PasteDays, PasteLeftOut, PastedCases, OrImagesReview, usePickedNames } from '@/components/chief/OrImageReview';
import { type PastedCase, savedName } from '@/lib/utils/or-paste';
import {
  applyAddresses, applyConferences, applyOrCases, applyServiceWeek, dayProblem, daysReplaced, leftOver, readPaste, savedOr, type Paste,
} from '@/lib/utils/paste-box';
import { loadRotationTeams } from '@/lib/utils/rotation-team';
import type { ChiefService } from '@/lib/utils/team-sync';

const KIND: Record<Paste['kind'], string> = {
  conferences: "The coordinator's conference email",
  service: "A service's weekly email",
  or: 'An OR schedule from Epic',
  addresses: 'Names with email addresses',
};

const day = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The next ten workdays, with `first` and `extra` among them. */
function dayChoices(first: string, extra: string | null): string[] {
  const out = new Set(extra ? [first, extra] : [first]);
  let d = first;
  while (out.size < 10) { d = nextWorkday(new Date(d + 'T12:00:00')); out.add(d); }
  return [...out].sort();
}

const selectClass = 'h-9 rounded-lg border border-border bg-card px-2 text-[14px]';

const NONE: PastedCase[] = [];

/**
 * What a paste into the box on This week holds (paste-box.ts), before anything
 * is saved. The text stays in memory only and goes when this closes.
 */
export function PastePreview({ text, today, roster, master, services, service: usual, dateIso: tonight, onAdded, onCancel }: {
  text: string; today: string; roster: ScheduleResident[]; master: MasterSchedule | null; services: ChiefService[];
  /** Used when the text does not say. */
  service: ChiefService; dateIso: string;
  onAdded: () => void; onCancel: () => void;
}) {
  const [pickedKind, setPickedKind] = useState<Paste['kind'] | null>(null);
  const [pickedService, setPickedService] = useState<string | null>(null);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [withPatients, setWithPatients] = useState(false);
  const [replaceOn, setReplaceOn] = useState<Record<string, boolean>>({});
  const [allOn, setAllOn] = useState<string | null>(null);

  const forced = services.find((s) => s.name === pickedService);
  const found = useMemo(
    () => readPaste(text, { today, roster, master, services, service: usual }, forced),
    [text, today, roster, master, services, usual, forced],
  );
  const paste = found.find((p) => p.kind === pickedKind) ?? found[0];
  const [cases, fixCase] = usePickedNames(paste?.kind === 'or' ? paste.cases : NONE);
  const service = forced ?? (paste?.kind === 'service' ? paste.service : usual);
  const date = pickedDay ?? (paste?.kind === 'or' ? paste.date : null) ?? tonight;

  if (!paste) {
    return (
      <section role="status" className="space-y-3 rounded-[22px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
        <p className="font-semibold">I can&apos;t tell what that is, so nothing was saved.</p>
        <p className="text-[14px] text-muted-foreground">
          This box reads the coordinator&apos;s conference email, a service&apos;s weekly email, an OR schedule from Epic, and names with email addresses. For a to-do, type it on one line.
        </p>
        <Button size="sm" variant="outline" onClick={onCancel}>Close</Button>
      </section>
    );
  }

  const others = paste.kind === 'or' ? leftOver(service.name, date, cases) : [];
  const dayKey = `${service.name}|${date}`;
  const askDay = paste.kind === 'or' && dayProblem(paste.days, date) === 'several' && allOn !== date;
  const unanswered = others.length > 0 && replaceOn[dayKey] === undefined;
  const replaced = paste.kind === 'service' ? daysReplaced(paste) : [];

  function add() {
    if (paste.kind === 'conferences') {
      applyConferences(paste.events);
      toast.success(`Added ${many(paste.events.length, 'conference')}.`);
    } else if (paste.kind === 'service') {
      applyServiceWeek(paste.service.name, paste.week);
      toast.success(`Filled ${many(Object.keys(paste.week.days).length, 'day')} for ${paste.service.name}.`);
    } else if (paste.kind === 'or') {
      applyOrCases(service, date, cases, { master, teams: loadRotationTeams(), today, withPatients, replace: others.length > 0 && replaceOn[dayKey] });
      toast.success(`Added ${many(cases.length, 'case')} to ${day(date)}.`, { description: 'Check them against Epic.' });
    } else {
      applyAddresses(paste.addresses);
      toast.success('Email addresses saved.');
    }
    onAdded();
  }

  const servicePicker = (
    <label className="flex items-center gap-2">For
      <select className={selectClass} value={service.name} onChange={(e) => setPickedService(e.target.value)}>
        {services.map((s) => <option key={s.name}>{s.name}</option>)}
      </select>
    </label>
  );

  return (
    <section aria-label="What you pasted" className="space-y-3 rounded-[22px] border border-primary/30 bg-card p-5 text-[14px] shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {found.length > 1 ? (
          <label className="flex items-center gap-2 font-semibold">This is
            <select className={selectClass} value={paste.kind} onChange={(e) => setPickedKind(e.target.value as Paste['kind'])}>
              {found.map((p) => <option key={p.kind} value={p.kind}>{KIND[p.kind]}</option>)}
            </select>
          </label>
        ) : <h2 className="text-[16px] font-bold">{KIND[paste.kind]}</h2>}
        <span className="text-muted-foreground">Not saved yet</span>
      </div>

      {paste.kind === 'conferences' && (
        <List items={paste.events.map((e) => `${day(e.date)} · ${e.kind}${e.title ? ` ${e.title}` : ''}${e.people.length ? `: ${e.people.map((p) => p.name).join(', ')}` : ''}`)} />
      )}

      {paste.kind === 'service' && (
        <>
          <div className="flex flex-wrap items-center gap-3">{servicePicker}<span>Week of {day(paste.week.monday)}</span></div>
          {paste.week.weekAssumed && (
            <p className="flex items-start gap-1.5 font-semibold" style={{ color: 'var(--soon)' }}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />The email gives no dates, so I assumed next week. If that is wrong, cancel, write a date after the first day (&ldquo;Monday, {day(paste.week.monday).split(' ').pop()}&rdquo;) and paste it again.
            </p>
          )}
          <List items={Object.entries(paste.week.days).sort().map(([d, p]) => [
            day(d),
            p.roundingAttending && `rounding ${p.roundingAttending}`,
            p.or.length && many(p.or.length, 'OR room'),
            p.clinic.length && many(p.clinic.length, 'clinic'),
          ].filter(Boolean).join(' · '))} />
          {Object.keys(paste.week.addresses).length > 0 && <p>Also saves {Object.keys(paste.week.addresses).length} of the email addresses in it.</p>}
          {paste.week.unmatched.length > 0 && <p>Not a resident I know, so left out: {paste.week.unmatched.join(', ')}.</p>}
          {replaced.length > 0 && (
            <p className="flex items-start gap-1.5 font-semibold" style={{ color: 'var(--soon)' }}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This replaces what is already planned for {replaced.map(day).join(', ')}.
            </p>
          )}
        </>
      )}

      {paste.kind === 'or' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {servicePicker}
            <label className="flex items-center gap-2">on
              <select className={selectClass} value={date} onChange={(e) => setPickedDay(e.target.value)}>
                {dayChoices(tonight, paste.date).map((d) => <option key={d} value={d}>{day(d)}</option>)}
              </select>
            </label>
          </div>
          <PasteDays days={paste.days} date={date} value={allOn === date} onChange={(ok) => setAllOn(ok ? date : null)} />
          <PastedCases cases={cases} withPatients={withPatients} onFix={fixCase} />
          <PasteLeftOut paste={paste} />
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={withPatients} onChange={(e) => setWithPatients(e.target.checked)} className="mt-0.5 size-[18px] shrink-0" />
            <span>Include initials and MRN in this day&apos;s email (for the encrypted team email). Kept in this browser only, never in a backup, and erased after that week.</span>
          </label>
          <p className="text-[13px] text-muted-foreground">Read on this Mac only. Check the lines above: patient names should not be in them.</p>
        </>
      )}

      {paste.kind === 'addresses' && <List items={Object.entries(paste.addresses).map(([n, a]) => `${n} · ${a}`)} />}

      {others.length > 0 && <AlreadyThere key={dayKey} date={date} cases={others} value={replaceOn[dayKey]} onChange={(v) => setReplaceOn((cur) => ({ ...cur, [dayKey]: v }))} />}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={add} disabled={askDay || unanswered}>{replaced.length ? 'Replace and add' : 'Add'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {(askDay || unanswered) && <span className="text-[13px] text-muted-foreground">{askDay ? 'Check the day above first' : 'Answer the question above first'}</span>}
      </div>
    </section>
  );
}

/** Screenshots of the Epic OR schedule, one per day: pick the service, check the cases, add them. `onAdded` gets the service and the days filled. */
export function ImagePaste({ files, onFiles, today, master, services, service: usual, onAdded, onCancel }: {
  files: File[]; onFiles: (files: File[]) => void; today: string; master: MasterSchedule | null; services: ChiefService[]; service: ChiefService;
  onAdded: (service: ChiefService, days: string[]) => void; onCancel: () => void;
}) {
  const [pickedService, setPickedService] = useState<string | null>(null);
  const service = services.find((s) => s.name === pickedService) ?? usual;
  return (
    <section aria-label="Your screenshots" className="space-y-3 lg:-mx-[calc((min(66rem,100vw-4rem)-42rem)/2)] rounded-[22px] border border-primary/30 bg-card p-5 shadow-[var(--shadow-card)]">
      <h2 className="text-[16px] font-bold">OR schedule from {files.length === 1 ? 'a screenshot' : `${files.length} screenshots`}</h2>
      <OrImagesReview
        files={files} onFiles={onFiles} today={today} onCancel={onCancel} leftOver={(date, cases) => leftOver(service.name, date, cases)}
        savedFor={(date, c) => savedName(savedOr(service.name, date), c)}
        controls={
          <label className="flex items-center gap-2">For
            <select className={selectClass} value={service.name} onChange={(e) => setPickedService(e.target.value)}>
              {services.map((s) => <option key={s.name}>{s.name}</option>)}
            </select>
          </label>
        }
        onAdd={(days, withPatients) => {
          for (const d of days) applyOrCases(service, d.date, d.cases, { master, teams: loadRotationTeams(), today, withPatients, replace: d.replace });
          onAdded(service, days.map((d) => d.date));
        }}
      />
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return <ul className="max-h-64 list-disc space-y-0.5 overflow-auto pl-5">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>;
}

/** The service a paste is for when it does not say: tonight's, else the next one of hers, else the first. */
export function usualService(tonight: ChiefService | null, services: ChiefService[], mine: (monday: string) => ChiefService[], today: string): ChiefService {
  if (tonight) return tonight;
  for (let w = 0; w < 26; w++) {
    const monday = mondayOfIso(new Date(Date.parse(today + 'T12:00:00Z') + w * 7 * 86_400_000).toISOString().slice(0, 10));
    const m = mine(monday);
    if (m.length) return m[0];
  }
  return services[0];
}
