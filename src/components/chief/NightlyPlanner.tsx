'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle, Info, Copy, Mail, Camera, Loader2, Wand2, CalendarRange, ChevronDown, ChevronRight, CheckCircle2, History, Plus, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { resizeImageToDataUrl } from '@/lib/utils/image-resize';
import { apiKeyHeaders } from '@/lib/utils/api-key';
import { checkForPhi } from '@/lib/utils/phi-check';
import {
  weekDaysFrom, loadDayPlan, setDayPlan, saveWeekSchedule, unavailableResidentIdsOn, previousWorkdays, personTag,
  type DayPlan, type ScheduleResident, type UnavailabilityStore, type WeekSchedule, type WeekHeader,
  type RotationScheduleConfig, type ServiceDay,
} from '@/lib/utils/schedule-builder';
import {
  checkDay, formatNightEmail, planFor, startFrom, suggestOrTeam, suggestPager, suggestOvernight, tallyRecent,
  weekdayName, weekdayOf, servicesOf, pagerServicesOf, serviceDay, isEmptyPlan, dutiesFor, DIDACTICS_LINE,
} from '@/lib/utils/nightly-plan';
import { PeoplePicker, ScheduleBlockList } from '@/components/chief/ScheduleBlockList';

const WEEKDAYS = [{ n: 1, label: 'Mon' }, { n: 2, label: 'Tue' }, { n: 3, label: 'Wed' }, { n: 4, label: 'Thu' }, { n: 5, label: 'Fri' }];
const ALL_DAYS = [...WEEKDAYS, { n: 6, label: 'Sat' }, { n: 0, label: 'Sun' }];

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function PersonSelect({
  value, residents, onChange, placeholder, label,
}: { value?: string | null; residents: ScheduleResident[]; onChange: (id: string | null) => void; placeholder: string; label: string }) {
  return (
    <select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      className="h-8 min-w-0 rounded-md border border-input bg-card px-2 text-sm"
    >
      <option value="">{placeholder}</option>
      {residents.map((r) => <option key={r.id} value={r.id}>{r.name} ({personTag(r)})</option>)}
    </select>
  );
}

const SmallAction = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
    {children}
  </button>
);

/**
 * The nightly plan for one day: edit on the left; checks, last-two-weeks
 * fairness and the email itself on the right. Saves as you type.
 */
export function NightlyPlanner({
  rotationName, config, dateIso, onDateChange, week, onWeekChange, residents, unavailability, onMarkOut, onClearOut,
}: {
  rotationName: string;
  config: RotationScheduleConfig;
  dateIso: string;
  onDateChange: (dateIso: string) => void;
  week: WeekSchedule;
  onWeekChange: (week: WeekSchedule) => void;
  residents: ScheduleResident[];
  unavailability: UnavailabilityStore;
  onMarkOut: (residentId: string) => void;
  onClearOut: (residentId: string) => void;
}) {
  const [showWeek, setShowWeek] = useState(false);
  const [reading, setReading] = useState(false);
  const [copied, setCopied] = useState(false);

  const plan = loadDayPlan(week, dateIso);
  const header = week.header ?? {};
  const days = weekDaysFrom(week.weekMonday);
  const services = servicesOf(config);
  const pagerServices = pagerServicesOf(config);
  const byPerson = config.emailStyle === 'by-person';
  const weekday = weekdayOf(dateIso);

  // Recomputed whenever the week (and so any saved plan) changes.
  const tally = useMemo(
    () => tallyRecent(rotationName, dateIso, residents),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rotationName, dateIso, residents, week],
  );
  const checks = checkDay(plan, config, dateIso, residents, unavailability);
  const email = formatNightEmail(plan, config, dateIso, residents, header, unavailability);

  const lastPlanned = useMemo(() => {
    for (const d of previousWorkdays(dateIso, 7)) {
      const p = planFor(rotationName, d);
      if (!isEmptyPlan(p)) return { date: d, plan: p };
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotationName, dateIso, week]);

  const outIds = unavailableResidentIdsOn(unavailability, dateIso);

  function patch(fields: Partial<DayPlan>) {
    onWeekChange(setDayPlan(week, dateIso, { ...plan, ...fields }));
  }

  function patchService(svc: string, fields: Partial<ServiceDay>) {
    patch({ services: { ...(plan.services ?? {}), [svc]: { ...serviceDay(plan, svc), ...fields } } });
  }

  function patchHeader(fields: Partial<WeekHeader>) {
    const updated = { ...week, header: { ...header, ...fields } };
    saveWeekSchedule(updated);
    onWeekChange(updated);
  }

  function suggestTeam(blockId: string) {
    const ids = suggestOrTeam(plan, blockId, config, dateIso, residents, unavailability, tally);
    if (ids.length === 0) { toast.message('No one free to suggest for this room.'); return; }
    patch({ or: plan.or.map((b) => (b.id === blockId ? { ...b, residentIds: ids } : b)) });
  }

  function fillPager(svc: string) {
    const r = suggestPager(plan, svc, dateIso, residents, unavailability, tally);
    if (!r) { toast.message('No resident free to hold this pager.'); return; }
    patchService(svc, { pagerId: r.id });
  }

  function fillOvernight() {
    const r = suggestOvernight(rotationName, dateIso, residents, unavailability, tally);
    if (!r) { toast.message('No R3/R4 free for overnight.'); return; }
    patch({ overnightId: r.id });
  }

  async function readOrPhoto(file: File) {
    setReading(true);
    try {
      const image = await resizeImageToDataUrl(file, 1400, 0.85);
      const res = await fetch('/api/schedule/extract-or-cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...apiKeyHeaders() },
        body: JSON.stringify({ image, dateIso }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || result.error) { toast.error(result.error ?? 'Could not read that photo'); return; }
      const found: { label: string; attending?: string }[] = Array.isArray(result.cases) ? result.cases : [];
      if (found.length === 0) { toast.warning('No cases found in that photo. Try a closer shot.'); return; }
      // One OR block per attending; cases join a block whose name has that attending in it.
      const or = plan.or.map((b) => ({ ...b, cases: [...(b.cases ?? [])] }));
      for (const c of found) {
        const who = c.attending?.trim();
        let block = who ? or.find((b) => b.label.toLowerCase().includes(who.toLowerCase())) : or[0];
        if (!block) {
          block = { id: crypto.randomUUID(), label: who ? `${who} OR` : 'OR', residentIds: [], cases: [] };
          or.push(block);
        }
        block.cases!.push(c.label);
      }
      patch({ or });
      toast.success(`Added ${found.length} case${found.length === 1 ? '' : 's'}`, { description: 'Check them against the OR schedule.' });
    } catch {
      toast.error('Could not process that photo');
    } finally {
      setReading(false);
    }
  }

  async function copyEmail() {
    await navigator.clipboard.writeText(email);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast.success('Copied. Paste it into your email.');
  }

  const subject = `${rotationName} ${dateIso.slice(5).replace('-', '/')}`;
  const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(email)}`;
  const preRoundingPhi = plan.preRounding ? checkForPhi(plan.preRounding).hasPhi : false;
  const warnCount = checks.filter((c) => c.level === 'warn').length;
  const onCallRows = header.onCall ?? [];

  return (
    <div className="space-y-4">
      {/* Day picker */}
      <div className="flex flex-wrap items-center gap-1.5">
        {days.map(({ label, dateIso: d }) => {
          const saved = !isEmptyPlan(loadDayPlan(week, d));
          return (
            <button
              key={d}
              type="button"
              onClick={() => onDateChange(d)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-sm transition-colors',
                d === dateIso
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="font-semibold">{label}</span>
              <span className="ml-1 text-xs opacity-80">{d.slice(5).replace('-', '/')}</span>
              {saved && d !== dateIso && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" />}
            </button>
          );
        })}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        {/* ── Editor ── */}
        <div className="space-y-5 rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{weekdayName(dateIso)} plan</h2>
            {isEmptyPlan(plan) && lastPlanned && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => patch(startFrom(lastPlanned.plan))}>
                <History className="h-3.5 w-3.5" />Start from {weekdayName(lastPlanned.date)}
              </Button>
            )}
          </div>

          {/* One row per service: rounding, census, pager */}
          {services.map((svc, i) => {
            const s = serviceDay(plan, svc);
            const defaultAttending = i === 0 ? header.roundingByWeekday?.[weekday] : undefined;
            const hasPager = pagerServices.includes(svc);
            return (
              <Section
                key={svc}
                title={services.length > 1 ? `${svc} rounds` : 'Rounds'}
                action={hasPager ? <SmallAction onClick={() => fillPager(svc)}><Wand2 className="h-3 w-3" />Suggest pager</SmallAction> : undefined}
              >
                <div className="grid gap-2 sm:grid-cols-4">
                  <Input value={s.attending ?? ''} onChange={(e) => patchService(svc, { attending: e.target.value || undefined })} placeholder={defaultAttending ? `Attending (${defaultAttending})` : 'Attending'} className="h-8 text-sm" />
                  <Input value={s.time ?? ''} onChange={(e) => patchService(svc, { time: e.target.value || undefined })} placeholder="Time, e.g. 0700" className="h-8 text-sm" />
                  <Input value={s.location ?? ''} onChange={(e) => patchService(svc, { location: e.target.value || undefined })} placeholder="Where" className="h-8 text-sm" />
                  <Input value={s.census ?? ''} onChange={(e) => patchService(svc, { census: e.target.value || undefined })} placeholder="Census, e.g. 3 in house" className="h-8 text-sm" />
                </div>
                <PeoplePicker ids={s.teamIds ?? []} residents={residents} onChange={(teamIds) => patchService(svc, { teamIds })} placeholder="+ who rounds" />
                {hasPager && (
                  <div className="grid gap-2 sm:grid-cols-3">
                    <PersonSelect label={`${svc} pager`} value={s.pagerId} residents={residents} onChange={(pagerId) => patchService(svc, { pagerId })} placeholder="Pager: who holds it?" />
                    <PersonSelect label={`${svc} pager backup`} value={s.pagerBackupId} residents={residents.filter((r) => r.id !== s.pagerId)} onChange={(pagerBackupId) => patchService(svc, { pagerBackupId })} placeholder="Backup (optional)" />
                    <Input value={s.pagerNote ?? ''} onChange={(e) => patchService(svc, { pagerNote: e.target.value || undefined })} placeholder="Handoff, e.g. AM > Tummala PM" className="h-8 text-sm" />
                  </div>
                )}
              </Section>
            );
          })}

          <Input value={plan.roundsNote ?? ''} onChange={(e) => patch({ roundsNote: e.target.value || undefined })} placeholder="Rounds note, e.g. meet as a team at 0645 in the GME room" className="h-8 text-sm" />
          {!byPerson && (
            <>
              <Textarea
                value={plan.preRounding ?? ''}
                onChange={(e) => patch({ preRounding: e.target.value || undefined })}
                placeholder={'Pre-rounding split, one per line, room numbers only, e.g.\n2305: Goodman'}
                rows={2}
                className="min-h-0 resize-none text-sm"
              />
              {preRoundingPhi && (
                <p className="text-xs text-amber-700 dark:text-amber-300">This may contain a patient identifier. Use room numbers, not names.</p>
              )}
            </>
          )}

          {config.overnight && (
            <Section title="Overnight onc PRN (R3/R4 home call)" action={<SmallAction onClick={fillOvernight}><Wand2 className="h-3 w-3" />Suggest</SmallAction>}>
              <PersonSelect label="Overnight onc PRN" value={plan.overnightId} residents={residents.filter((r) => (!r.role || r.role === 'resident') && r.pgyLevel >= 3)} onChange={(overnightId) => patch({ overnightId })} placeholder="Who takes tonight?" />
            </Section>
          )}

          <Section
            title="Conference"
            action={weekday === 4 && !/didactic/i.test(plan.conference ?? '') ? (
              <SmallAction onClick={() => patch({ conference: [plan.conference?.trim(), DIDACTICS_LINE].filter(Boolean).join(', ') })}>
                + Thursday didactics
              </SmallAction>
            ) : undefined}
          >
            <Input value={plan.conference ?? ''} onChange={(e) => patch({ conference: e.target.value || undefined })} placeholder="None, or e.g. Gyn topic review 0700" className="h-8 text-sm" />
          </Section>

          <Section title="Clinic">
            <ScheduleBlockList kind="Clinic" blocks={plan.clinic} residents={residents} onChange={(clinic) => patch({ clinic })} />
          </Section>

          <Section
            title="OR"
            action={
              <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                {reading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />}
                {reading ? 'Reading…' : 'Add from OR schedule photo'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={reading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) readOrPhoto(f);
                  }}
                />
              </label>
            }
          >
            <ScheduleBlockList
              kind="OR"
              blocks={plan.or}
              residents={residents}
              onChange={(or) => patch({ or })}
              onSuggestTeam={suggestTeam}
              services={services}
              showSite={byPerson}
            />
          </Section>

          {!byPerson && (
            <Section title="Floor / consults">
              <Input value={plan.floorConsults ?? ''} onChange={(e) => patch({ floorConsults: e.target.value || undefined })} placeholder="e.g. Kieffer > Heath" className="h-8 text-sm" />
            </Section>
          )}

          <Section title="Each person">
            <ul className="divide-y divide-border/60 rounded-lg border border-border">
              {residents.map((r) => {
                const duties = dutiesFor(r, { ...plan, personNotes: {} }, services, dateIso, unavailability);
                const out = outIds.has(r.id);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
                    <span className="w-32 shrink-0 truncate text-sm font-medium">{r.name} <span className="text-xs font-normal text-muted-foreground">{personTag(r)}</span></span>
                    <span className={cn('min-w-0 flex-1 truncate text-xs', duties.length ? 'text-foreground/90' : 'text-amber-700 dark:text-amber-300')}>
                      {duties.length ? duties.join(', ') : 'Nothing assigned yet'}
                    </span>
                    <Input
                      value={plan.personNotes?.[r.id] ?? ''}
                      onChange={(e) => patch({ personNotes: { ...(plan.personNotes ?? {}), [r.id]: e.target.value } })}
                      placeholder="Note, e.g. AM interview"
                      className="h-7 w-full text-xs sm:w-48"
                    />
                    <button
                      type="button"
                      onClick={() => (out ? onClearOut(r.id) : onMarkOut(r.id))}
                      className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[11px]', out ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'border-border text-muted-foreground hover:text-foreground')}
                    >
                      {out ? 'Out' : 'Mark out'}
                    </button>
                  </li>
                );
              })}
              {residents.length === 0 && <li className="px-2.5 py-2 text-xs text-muted-foreground">Add your team in Roster above.</li>}
            </ul>
          </Section>

          <Section title="Anything else">
            <Input value={plan.extraNote ?? ''} onChange={(e) => patch({ extraNote: e.target.value || undefined })} placeholder="e.g. RAW time: Goodman AM" className="h-8 text-sm" />
          </Section>
        </div>

        {/* ── Checks, fairness, email ── */}
        <div className="space-y-4 xl:sticky xl:top-0">
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
              {warnCount > 0 ? <AlertTriangle className="h-4 w-4 text-amber-600" /> : <CheckCircle2 className="h-4 w-4 text-primary" />}
              {checks.length === 0 ? 'Looks good' : `${checks.length} thing${checks.length === 1 ? '' : 's'} to look at`}
            </h3>
            {checks.length > 0 && (
              <ul className="space-y-1.5">
                {checks.map((c) => (
                  <li key={c.text} className={cn('flex gap-1.5 text-xs leading-snug', c.level === 'warn' ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground')}>
                    {c.level === 'warn' ? <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> : <Info className="mt-0.5 h-3 w-3 shrink-0" />}
                    {c.text}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {residents.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
              <h3 className="text-sm font-semibold">Last two weeks</h3>
              <p className="mb-2 text-xs text-muted-foreground">From the plans saved here. Suggestions go to whoever is behind.</p>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-muted-foreground">
                    <th className="py-1 text-left font-medium">Person</th>
                    <th className="py-1 text-right font-medium">OR</th>
                    <th className="py-1 text-right font-medium">Pager</th>
                    <th className="py-1 text-right font-medium">Clinic</th>
                    {config.overnight && <th className="py-1 text-right font-medium">Nights</th>}
                  </tr>
                </thead>
                <tbody>
                  {residents.map((r) => {
                    const t = tally.get(r.id);
                    return (
                      <tr key={r.id} className="border-t border-border/60">
                        <td className="py-1">{r.name} <span className="text-muted-foreground">{personTag(r)}</span></td>
                        <td className="py-1 text-right tabular-nums">{t?.or ?? 0}</td>
                        <td className="py-1 text-right tabular-nums">{t?.pager ?? 0}</td>
                        <td className="py-1 text-right tabular-nums">{t?.clinic ?? 0}</td>
                        {config.overnight && <td className="py-1 text-right tabular-nums">{t?.night ?? 0}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Email</h3>
              <div className="flex gap-1.5">
                <Button size="sm" onClick={copyEmail} className="gap-1.5">
                  <Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy'}
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" nativeButton={false} render={<a href={mailto} />}>
                  <Mail className="h-3.5 w-3.5" />Mail
                </Button>
              </div>
            </div>
            <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-sans text-xs leading-relaxed text-foreground">{email}</pre>
          </div>
        </div>
      </div>

      {/* ── This week: set once, printed every night ── */}
      <div className="rounded-xl border border-border bg-card shadow-sm">
        <button
          type="button"
          onClick={() => setShowWeek((v) => !v)}
          aria-expanded={showWeek}
          className="flex w-full items-center gap-2 px-4 py-3 text-left"
        >
          {showWeek ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
          <CalendarRange className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">This week</span>
          <span className="text-xs text-muted-foreground">rounding attendings, call, nights, coverage, sign-off</span>
        </button>
        {showWeek && (
          <div className="space-y-4 border-t border-border/60 px-4 py-4">
            <Section title={`${services[0]} rounding attending`}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {WEEKDAYS.map(({ n, label }) => (
                  <label key={n} className="space-y-1 text-xs text-muted-foreground">
                    {label}
                    <Input
                      value={header.roundingByWeekday?.[n] ?? ''}
                      onChange={(e) => patchHeader({ roundingByWeekday: { ...(header.roundingByWeekday ?? {}), [n]: e.target.value } })}
                      placeholder="Attending"
                      className="h-8 text-sm text-foreground"
                    />
                  </label>
                ))}
              </div>
            </Section>

            <Section
              title="Attending call"
              action={
                <SmallAction onClick={() => patchHeader({ onCall: [...onCallRows, { label: '', byDay: {} }] })}>
                  <Plus className="h-3 w-3" />Add a row
                </SmallAction>
              }
            >
              {onCallRows.length === 0 && <p className="text-xs text-muted-foreground">Add a row per call list, e.g. Gyn Onc, Gyn unassigned, Gyn WG.</p>}
              <div className="space-y-2 overflow-x-auto">
                {onCallRows.map((row, i) => (
                  <div key={i} className="flex min-w-[40rem] items-center gap-1.5">
                    <Input
                      value={row.label}
                      onChange={(e) => patchHeader({ onCall: onCallRows.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)) })}
                      placeholder="e.g. Gyn Onc"
                      className="h-8 w-32 text-sm"
                    />
                    {ALL_DAYS.map(({ n, label }) => (
                      <Input
                        key={n}
                        value={row.byDay[n] ?? ''}
                        onChange={(e) => patchHeader({ onCall: onCallRows.map((r, j) => (j === i ? { ...r, byDay: { ...r.byDay, [n]: e.target.value } } : r)) })}
                        placeholder={label}
                        className="h-8 w-20 text-xs"
                      />
                    ))}
                    <button type="button" title="Remove row" onClick={() => patchHeader({ onCall: onCallRows.filter((_, j) => j !== i) })} className="p-1 text-muted-foreground hover:text-destructive">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </Section>

            <div className="grid gap-4 sm:grid-cols-2">
              <Section title="Night resident (printed every night)">
                <Input value={header.nights ?? ''} onChange={(e) => patchHeader({ nights: e.target.value || undefined })} placeholder="e.g. Gyn Nights: Sherin" className="h-8 text-sm" />
              </Section>
              <Section title="Vacation / coverage (printed every night)">
                <Input value={header.vacation ?? ''} onChange={(e) => patchHeader({ vacation: e.target.value || undefined })} placeholder="e.g. Sherin on vacation, Tummala covering" className="h-8 text-sm" />
              </Section>
            </div>
            <Section title="Weekend resident call (printed in Friday's email)">
              <Textarea
                value={header.weekendCall ?? ''}
                onChange={(e) => patchHeader({ weekendCall: e.target.value || undefined })}
                placeholder={'e.g.\nFri UoU R4: …\nHome: …'}
                rows={3}
                className="min-h-0 resize-none text-sm"
              />
            </Section>
            <Section title="Sign-off">
              <Textarea
                value={header.signOff ?? ''}
                onChange={(e) => patchHeader({ signOff: e.target.value || undefined })}
                placeholder={'e.g.\nThanks,\nShilpa'}
                rows={2}
                className="min-h-0 resize-none text-sm"
              />
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}
