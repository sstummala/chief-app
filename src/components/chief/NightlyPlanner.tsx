'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { copyText } from '@/lib/copy';
import { weekEmailHtml } from '@/lib/email-html';
import {
  AlertTriangle, Info, Copy, ClipboardPaste, Wand2, ChevronDown, ChevronRight, ChevronLeft, CheckCircle2, Plus, X, Sparkles, Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { TeamRow } from '@/lib/utils/team-list';
import { cn } from '@/lib/utils';
import { checkForPhi } from '@/lib/utils/phi-check';
import {
  weekDaysFrom, loadDayPlan, setDayPlan, setWeekHeader, saveWeekSchedule, unavailableResidentIdsOn, personTag,
  emptyDayPlan, loadWeekSchedule, orName, localToday, shiftWeek, mondayOf, clinicDaysOf, clinicHalfOf, clinicHalvesOn, halvesText,
  type DayPlan, type ScheduleResident, type UnavailabilityStore, type WeekSchedule, type WeekHeader,
  type RotationScheduleConfig, type ServiceDay,
} from '@/lib/utils/schedule-builder';
import {
  checkDay, checkWeek, formatNightEmail, formatWeekEmail, suggestDay, restPostCall, spreadResidents, freePagers, rememberWeekSent, suggestOrTeam, suggestPager, suggestOvernight, tallyRecent,
  weekdayName, weekdayOf, servicesOf, pagerServicesOf, serviceDay, isEmptyPlan, hasTypedText, keepTyped, dutiesFor, DIDACTICS_LINE, clinicLines, pagerLine,
} from '@/lib/utils/nightly-plan';
import {
  prefillDay, prefillHeader, learnDefault, loadServiceDefaults, saveServiceDefaults, namesOf, serviceSummary,
} from '@/lib/utils/nightly-prefill';
import { conferenceNote, lastPlannedDay, notInOn, postCallOn, withWeekChanges } from '@/lib/utils/nightly-draft';
import { PeoplePicker, ScheduleBlockList } from '@/components/chief/ScheduleBlockList';
import { RegularDays } from '@/components/chief/ScheduleRosterPanel';
import { OutlookButton } from '@/components/chief/OutlookButton';
import { placesFor, placesOf, togglePlace } from '@/lib/utils/rotation-team';
import { casesNotIn, savedName, withSavedNames, loadOrPhi, readOrPaste, saveOrPhi, withPhi, phiTagFor, type OrPhiStore } from '@/lib/utils/or-paste';
import { datesIn, dayProblem } from '@/lib/utils/paste-box';
import { AlreadyThere, PasteDays, PasteLeftOut, PastedCases, ChooseScreenshots, DropHint, OrImagesReview, usePickedNames, useScreenshots, type DayCases } from '@/components/chief/OrImageReview';

const WEEKDAYS = [{ n: 1, label: 'Mon' }, { n: 2, label: 'Tue' }, { n: 3, label: 'Wed' }, { n: 4, label: 'Thu' }, { n: 5, label: 'Fri' }];
const ALL_DAYS = [...WEEKDAYS, { n: 6, label: 'Sat' }, { n: 0, label: 'Sun' }];

const mmdd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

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
  <button type="button" onClick={onClick} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">
    {children}
  </button>
);

/** One folded line: label, what it says now, and the editor underneath when opened. */
function Fold({
  label, summary, empty = 'Tap to fill in', open, onToggle, action, warn, children,
}: {
  label: string; summary: string; empty?: string; open: boolean; onToggle: () => void;
  action?: React.ReactNode; warn?: boolean; children: React.ReactNode;
}) {
  return (
    <div className={cn('rounded-lg border bg-background/50 transition-colors', open ? 'border-primary/40' : 'border-border/70 hover:border-border')}>
      <div className="flex items-center gap-2 px-3 py-1">
        <button type="button" onClick={onToggle} aria-expanded={open} data-usage={`Open ${label}`} className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-left">
          {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className="w-24 shrink-0 truncate text-sm font-medium sm:w-28">{label}</span>
          <span className={cn(
            'min-w-0 flex-1 truncate text-sm',
            warn ? 'text-[var(--soon)]' : summary ? 'text-foreground/85' : 'italic text-muted-foreground',
          )}>
            {summary || empty}
          </span>
        </button>
        {action}
      </div>
      {open && <div className="space-y-2 border-t border-border/60 px-3 py-3">{children}</div>}
    </div>
  );
}

/** A one-line field that needs no folding. */
function Line({ label, children, action }: { label: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-background/50 px-3 py-1.5">
      <span className="w-[8.5rem] shrink-0 pl-6 text-sm font-medium">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

const lineInput = 'h-7 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-1';

/**
 * The nightly plan: a Mon–Fri grid of the week on top; under it the chosen
 * day as one folded line per item (tap to edit) beside the email as it will
 * be sent. An empty upcoming day fills itself from the last planned day.
 */
export function NightlyPlanner({
  rotationName, config, dateIso, onDateChange, week, onWeekChange, residents, unavailability, onPerson, onMarkOut, onClearOut,
  teamIds, allowedIds, onVacation, cover, weekList, weekendCallText, standing, tonight, upBefore, startWhole = false, onAddDays,
}: {
  rotationName: string;
  config: RotationScheduleConfig;
  dateIso: string;
  onDateChange: (dateIso: string) => void;
  week: WeekSchedule;
  onWeekChange: (week: WeekSchedule) => void;
  residents: ScheduleResident[];
  unavailability: UnavailabilityStore;
  /** Changes someone on the roster (their weekly clinic days). */
  onPerson: (residentId: string, patch: Partial<ScheduleResident>) => void;
  onMarkOut: (residentId: string) => void;
  onClearOut: (residentId: string) => void;
  /** Roster ids of this week's team from the master schedule. */
  teamIds: string[];
  /** Team plus students and PAs: who may be carried into a new day. Undefined without a master schedule. */
  allowedIds?: Set<string>;
  /** On this rotation but on vacation this week (master schedule). */
  onVacation: string[];
  /** Away → who she picked to cover. */
  cover: Record<string, string>;
  /** The week's full team list, people away included, for the whole-week email. */
  weekList: TeamRow[];
  /** This weekend's call lines from the master schedule. */
  weekendCallText: string;
  /** The rotation team's repeating week (weekday → item). */
  standing?: Record<number, string>;
  /** The day tonight's email is for (holidays skipped). */
  tonight: string;
  /** Who was on call the night before a day (yesterday's overnight PRN is added here). */
  upBefore: (dateIso: string) => string[];
  /** Open on the whole-week email. */
  startWhole?: boolean;
  /** Cases from screenshots, by day: saved by the page, which knows the service's team. */
  onAddDays: (days: DayCases[], withPatients: boolean) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [whole, setWhole] = useState(startWhole);
  const [orPaste, setOrPaste] = useState<string | null>(null);
  /** "day|text" she said is all one day. */
  const [orAllOn, setOrAllOn] = useState<string | null>(null);
  /** Screenshots of the schedule, held only while they are checked. */
  const shots = useScreenshots(() => { setOrPaste(null); setOpen((cur) => new Set(cur).add('or')); });
  const [orPhiOn, setOrPhiOn] = useState(false);
  const [orReplace, setOrReplace] = useState<boolean | undefined>(undefined);
  const [phi, setPhi] = useState<OrPhiStore>({ tags: {}, include: {} });
  // Initials + MRN live only in this browser and are cleared once the week is over.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setPhi(loadOrPhi(localToday())); }, [week]);
  const [filledNote, setFilledNote] = useState<{ key: string; text: string } | null>(null);
  const dismissed = useRef(new Set<string>());

  const plan = loadDayPlan(week, dateIso);
  const header = useMemo(() => week.header ?? {}, [week]);
  const emailHeader = useMemo(() => ({ ...header, standing }), [header, standing]);
  const days = weekDaysFrom(week.weekMonday);
  const services = servicesOf(config);
  const pagerServices = pagerServicesOf(config);
  const byPerson = config.emailStyle === 'by-person';
  const weekday = weekdayOf(dateIso);
  const byId = useMemo(() => new Map(residents.map((r) => [r.id, r])), [residents]);
  const dayKey = `${rotationName}|${dateIso}`;

  const toggle = (k: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });

  // Recomputed whenever the week (and so any saved plan) changes.
  const tally = useMemo(
    () => tallyRecent(rotationName, dateIso, residents),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rotationName, dateIso, residents, week],
  );
  const postCall = useMemo(
    () => postCallOn(rotationName, dateIso, upBefore(dateIso)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rotationName, dateIso, upBefore, week],
  );
  const checks = checkDay({ ...plan, conference: plan.conference || standing?.[weekday] }, config, dateIso, residents, unavailability, postCall);
  const weekChecks = whole
    ? checkWeek(days.map((d) => {
      const p = loadDayPlan(week, d.dateIso);
      return { dateIso: d.dateIso, plan: isEmptyPlan(p) ? p : { ...p, conference: p.conference || standing?.[weekdayOf(d.dateIso)] }, postCallIds: postCallOn(rotationName, d.dateIso, upBefore(d.dateIso)) };
    }), config, residents, unavailability).map((d) => ({ ...d, checks: d.checks.filter((c) => c.level === 'warn') })).filter((d) => d.checks.length)
    : [];
  const plannedDays = days.filter((d) => !isEmptyPlan(loadDayPlan(week, d.dateIso))).length;
  const email = whole
    ? formatWeekEmail(Object.fromEntries(days.map((d) => [d.dateIso, loadDayPlan(week, d.dateIso)])), config, days.map((d) => d.dateIso), residents, emailHeader, unavailability, weekList, (d, b, line) => phiTagFor(phi, d, b, line))
    : withPhi(withWeekChanges(formatNightEmail(plan, config, dateIso, residents, emailHeader, unavailability), rotationName, config, dateIso, residents, emailHeader, unavailability), dateIso, phi);
  const pastedText = useMemo(() => readOrPaste(orPaste ?? ''), [orPaste]);
  const [pastedCases, fixCase] = usePickedNames(pastedText.cases);
  const pastedOver = pastedCases.length ? casesNotIn(plan.or, withSavedNames(plan.or, pastedCases)) : [];
  const pastedDays = useMemo(() => datesIn(orPaste ?? '', localToday()), [orPaste]);
  const pasteKey = `${dateIso}|${orPaste}`;
  const phiCount = Object.keys(phi.tags[dateIso] ?? {}).length;

  function addScreenshots(found: DayCases[], withPatients: boolean) {
    const total = found.reduce((n, d) => n + d.cases.length, 0);
    shots.clear();
    onAddDays(found, withPatients);
    setPhi(loadOrPhi(localToday()));
    if (found.length > 1) setWhole(true);
    toast.success(`Added ${total} case${total === 1 ? '' : 's'} to ${found.length === 1 ? `${weekdayName(found[0].date)} ${mmdd(found[0].date)}` : `${found.length} days`}.`, { description: 'Check them against Epic.' });
  }

  const orOn = (date: string) => loadDayPlan(date === dateIso ? week : loadWeekSchedule(rotationName, mondayOf(date)), date).or;

  function addPastedCases() {
    const cases = pastedCases;
    onAddDays([{ date: dateIso, cases, replace: pastedOver.length > 0 && !!orReplace }], orPhiOn);
    setPhi(loadOrPhi(localToday()));
    setOrPaste(null);
    setOrReplace(undefined);
    setOrPhiOn(false);
    setOpen((cur) => new Set(cur).add('or'));
    toast.success(`Added ${cases.length} case${cases.length === 1 ? '' : 's'}.`, { description: 'Check them against Epic.' });
  }

  function setPhiIncluded(on: boolean) {
    const now = loadOrPhi(localToday());
    const next = { ...now, include: { ...now.include, [dateIso]: on } };
    saveOrPhi(next);
    setPhi(next);
  }

  function clearPhi() {
    const now = loadOrPhi(localToday());
    const tagsLeft = { ...now.tags }; delete tagsLeft[dateIso];
    const includeLeft = { ...now.include }; delete includeLeft[dateIso];
    const next = { tags: tagsLeft, include: includeLeft };
    saveOrPhi(next);
    setPhi(next);
  }

  const lastPlanned = useMemo(
    () => lastPlannedDay(rotationName, dateIso),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rotationName, dateIso, week],
  );

  const outIds = unavailableResidentIdsOn(unavailability, dateIso);
  // Someone up all night is not suggested, unless nobody else is there.
  const rested = residents.filter((r) => !postCall.includes(r.id));

  // ── Prefill, in one write so the two never overwrite each other ──
  // Week settings: sign-off and call rows from last week; vacation and weekend
  // call from the master schedule. Day: an empty day from today on starts from
  // the last planned day.
  useEffect(() => {
    // The page swaps the week a render after the date: wait until they match.
    if (week.weekMonday !== mondayOf(dateIso) || week.rotationName !== rotationName) return;
    // What is stored now, not what this page last read: another tab may have saved since.
    const now = loadWeekSchedule(rotationName, week.weekMonday);
    let w = now;
    const last = loadWeekSchedule(rotationName, shiftWeek(week.weekMonday, -1)).header ?? null;
    const h = prefillHeader(w.header ?? {}, last, onVacation, weekendCallText, cover);
    if (h.changed) w = { ...w, header: h.header };

    let note: string | null = null;
    if (isEmptyPlan(loadDayPlan(w, dateIso)) && !dismissed.current.has(dayKey) && dateIso >= localToday()) {
      const typed = loadDayPlan(w, dateIso);
      const r = prefillDay({
        prev: lastPlanned?.plan ?? null,
        services,
        defaults: loadServiceDefaults()[rotationName] ?? {},
        weekdayAttending: w.header?.roundingByWeekday?.[weekday],
        teamIds,
        outIds: notInOn(residents, unavailability, dateIso),
        allowedIds,
        conference: conferenceNote(dateIso, standing?.[weekday]),
      });
      if (r.filled.length > 0) {
        let filled = keepTyped(r.plan, typed);
        const picked: string[] = [];
        // Tonight's plan starts with the same picks as the draft on This week, so the two never differ.
        if (dateIso === tonight) {
          const s = suggestDay(restPostCall(filled, config, residents, postCall), config, dateIso, residents, unavailability, tally, postCall);
          const pagers = freePagers(spreadResidents(s.plan, config, residents), config, dateIso, residents, unavailability, tally, postCall);
          filled = pagers.plan;
          picked.push(...s.filled, ...pagers.filled);
          const night = config.overnight && !filled.overnightId ? suggestOvernight(rotationName, dateIso, residents, unavailability, tally) : null;
          if (night) { filled = { ...filled, overnightId: night.id }; picked.push(`Overnight onc PRN: ${night.name}`); }
        }
        w = { ...w, dayPlans: { ...(w.dayPlans ?? {}), [dateIso]: filled } };
        note = (lastPlanned
          ? `Started from ${weekdayName(lastPlanned.date)} ${mmdd(lastPlanned.date)}. Change only what's different.`
          : `Filled in ${r.filled.join(' and ')}.`) + (picked.length ? ` Picked for you: ${picked.join('; ')}.` : '');
      }
    }
    if (w === now) return;
    saveWeekSchedule(w);
    onWeekChange(w);
    if (note) setFilledNote({ key: dayKey, text: note });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey, week, lastPlanned, teamIds, onVacation.join('|'), JSON.stringify(cover), weekendCallText]);

  function undoFill() {
    dismissed.current.add(dayKey);
    onWeekChange(setDayPlan(week, dateIso, emptyDayPlan()));
    setFilledNote(null);
  }

  function patch(fields: Partial<DayPlan>) {
    onWeekChange(setDayPlan(week, dateIso, { ...plan, ...fields }));
  }

  function patchService(svc: string, fields: Partial<ServiceDay>) {
    patch({ services: { ...(plan.services ?? {}), [svc]: { ...serviceDay(plan, svc), ...fields } } });
    if (fields.time !== undefined || fields.location !== undefined) {
      saveServiceDefaults(learnDefault(loadServiceDefaults(), rotationName, svc, fields));
    }
  }

  function patchHeader(fields: Partial<WeekHeader>) {
    onWeekChange(setWeekHeader(week, fields));
  }

  function suggestTeam(blockId: string) {
    const ids = suggestOrTeam(plan, blockId, config, dateIso, rested, unavailability, tally, true);
    if (ids.length === 0) { toast.message('No one free to suggest for this room.'); return; }
    patch({ or: plan.or.map((b) => (b.id === blockId ? { ...b, residentIds: ids } : b)) });
  }

  function fillPager(svc: string) {
    const r = suggestPager(plan, svc, dateIso, rested, unavailability, tally) ?? suggestPager(plan, svc, dateIso, residents, unavailability, tally);
    if (!r) { toast.message('No resident free to hold this pager.'); return; }
    patchService(svc, { pagerId: r.id });
  }

  function fillOvernight() {
    const r = suggestOvernight(rotationName, dateIso, residents, unavailability, tally);
    if (!r) { toast.message('No R3/R4 free for overnight.'); return; }
    patch({ overnightId: r.id });
  }

  function rememberIfWeek() {
    if (whole) rememberWeekSent(rotationName, Object.fromEntries(days.map((d) => [d.dateIso, loadDayPlan(week, d.dateIso)])));
  }

  function suggestWholeDay() {
    const r = suggestDay(plan, config, dateIso, residents, unavailability, tally, postCall, true);
    if (!r.filled.length) { toast.message('Nothing empty to fill: every room and pager has someone.'); return; }
    patch(r.plan);
    toast.success('Suggested, fairly by the last two weeks:', { description: r.filled.join(' · ') });
  }

  async function copyEmail() {
    rememberIfWeek();
    if (!await copyText(email, undefined, whole ? weekEmailHtml : undefined)) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const subject = whole ? `${rotationName} schedule ${mmdd(days[0].dateIso)}-${mmdd(days[days.length - 1].dateIso)} (tentative)` : `${rotationName} ${mmdd(dateIso)}`;
  const preRoundingPhi = plan.preRounding ? checkForPhi(plan.preRounding).hasPhi : false;
  const warnCount = whole ? weekChecks.reduce((n, d) => n + d.checks.length, 0) : checks.filter((c) => c.level === 'warn').length;
  const onCallRows = header.onCall ?? [];

  /** The email's clinic lines without the label ("PM: Oak"), so weekly clinic days show here too. */
  const clinicText = (p: DayPlan, date: string) => clinicLines(p, residents, date, unavailability)
    .filter((l) => l !== 'Clinic: None').map((l) => l.replace(/^(AM |PM )?Clinic: /, (_, half?: string) => (half ? `${half.trim()}: ` : '')));
  const blocksSummary = (blocks: DayPlan['or']) => blocks
    .map((b) => `${orName(b)}${b.residentIds.length ? ` (${namesOf(b.residentIds, byId)})` : ''}`)
    .join('; ');
  const idle = residents.filter((r) => !outIds.has(r.id) && dutiesFor(r, { ...plan, personNotes: {} }, services, dateIso, unavailability).length === 0);
  const weekSummary = [
    header.roundingByWeekday && Object.values(header.roundingByWeekday).some(Boolean) && 'rounding attendings',
    onCallRows.length > 0 && 'attending call',
    header.nights && 'nights',
    header.vacation && 'vacation',
    header.weekendCall && 'weekend call',
    header.signOff && 'sign-off',
  ].filter(Boolean).join(', ');

  return (
    <div className="space-y-4">
      <DropHint show={shots.dragging} />
      {/* ── Week grid ── */}
      <WeekGrid
        days={days}
        week={week}
        dateIso={dateIso}
        tonight={tonight}
        onDateChange={onDateChange}
        services={services}
        config={config}
        byId={byId}
        header={header}
        clinicText={clinicText}
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        {/* ── The day, one line per item ── */}
        <div className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
            <h2 className="text-lg font-semibold">{weekdayName(dateIso)} {mmdd(dateIso)}</h2>
            {(!isEmptyPlan(plan) || hasTypedText(plan)) && filledNote?.key !== dayKey && (
              <button type="button" onClick={() => { if (window.confirm('Clear this day and start over?')) undoFill(); }} className="min-h-7 text-xs text-muted-foreground hover:text-foreground">
                Clear day
              </button>
            )}
          </div>
          {filledNote?.key === dayKey && (
            <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm text-foreground">
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">{filledNote.text}</span>
              <button type="button" onClick={undoFill} className="inline-flex min-h-7 shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">
                <Undo2 className="h-3 w-3" />Start blank
              </button>
            </div>
          )}

          {/* ── Who's where: tap a name, pick where they go ── */}
          {residents.length > 0 && (() => {
            const places = placesFor(plan, services, pagerServices, !!config.overnight);
            return (
              <div className="space-y-1 pb-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Who&apos;s where: tap a name to put them somewhere (tap again to take them off).</p>
                  <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={suggestWholeDay}><Wand2 className="h-3 w-3" />Suggest the day</Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {residents.map((r) => {
                    const at = placesOf(plan, r.id, places);
                    const out = outIds.has(r.id);
                    const clinicHalves = clinicHalvesOn(r, weekday).filter((h) => !plan.clinic.some((b) => b.residentIds.includes(r.id) && (clinicHalfOf(b) ?? h) === h));
                    const standingDay = clinicHalves.length ? `${halvesText(clinicHalves)} clinic` : r.offWeekdays?.includes(weekday) ? 'off' : '';
                    const where = out ? 'out' : [...places.filter((p) => at.includes(p.key)).map((p) => p.label), standingDay].filter(Boolean).join(', ');
                    return (
                      <label key={r.id} className={cn(
                        'relative inline-flex min-h-8 cursor-pointer items-center rounded-full border px-2.5 py-1 text-xs focus-within:ring-2 focus-within:ring-primary',
                        out ? 'border-border text-muted-foreground line-through' : where ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-[var(--soon)]/40 bg-[var(--soon)]/10 text-foreground',
                      )}>
                        {r.name.split(/\s+/).pop()} <span className="ml-1">({personTag(r)})</span>
                        <span className="ml-1 max-w-[14rem] truncate">· {where || 'not placed'}</span>
                        <select
                          aria-label={`Where is ${r.name}`}
                          value=""
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === '__out') { if (out) onClearOut(r.id); else onMarkOut(r.id); return; }
                            if (v) patch(togglePlace(plan, v, r.id));
                          }}
                          className="absolute inset-0 cursor-pointer opacity-0"
                        >
                          <option value="">{r.name}</option>
                          {places.map((p) => <option key={p.key} value={p.key}>{at.includes(p.key) ? '✓ ' : ''}{p.label}</option>)}
                          <option value="__out">{out ? 'Back in today' : 'Out today'}</option>
                        </select>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {services.map((svc, i) => {
            const s = serviceDay(plan, svc);
            const defaultAttending = i === 0 ? header.roundingByWeekday?.[weekday] : undefined;
            const hasPager = pagerServices.includes(svc);
            const k = `svc:${svc}`;
            const needsPager = hasPager && !s.pagerId;
            return (
              <Fold
                key={svc}
                label={services.length > 1 ? svc : 'Rounds'}
                summary={serviceSummary(s, byId, defaultAttending) + (needsPager && serviceSummary(s, byId, defaultAttending) ? ' · no pager yet' : '')}
                warn={needsPager && !!serviceSummary(s, byId, defaultAttending)}
                open={open.has(k)}
                onToggle={() => toggle(k)}
                action={hasPager && needsPager ? <SmallAction onClick={() => fillPager(svc)}><Wand2 className="h-3 w-3" />Pager</SmallAction> : undefined}
              >
                <div className="grid gap-2 sm:grid-cols-4">
                  <Input value={s.attending ?? ''} onChange={(e) => patchService(svc, { attending: e.target.value || undefined })} placeholder={defaultAttending ? `Attending (${defaultAttending})` : 'Attending'} className="h-8 text-sm" aria-label={`${svc} attending`} />
                  <Input value={s.time ?? ''} onChange={(e) => patchService(svc, { time: e.target.value || undefined })} placeholder="Time, e.g. 0700" className="h-8 text-sm" aria-label={`${svc} time`} />
                  <Input value={s.location ?? ''} onChange={(e) => patchService(svc, { location: e.target.value || undefined })} placeholder="Where" className="h-8 text-sm" aria-label={`${svc} place`} />
                  <Input value={s.census ?? ''} onChange={(e) => patchService(svc, { census: e.target.value || undefined })} placeholder="Census, e.g. 3 in house" className="h-8 text-sm" aria-label={`${svc} census`} />
                </div>
                <PeoplePicker ids={s.teamIds ?? []} residents={residents} onChange={(ids) => patchService(svc, { teamIds: ids })} placeholder="+ who rounds" />
                {hasPager && (
                  <div className="grid gap-2 sm:grid-cols-4">
                    <PersonSelect label={`${svc} pager`} value={s.pagerId} residents={residents} onChange={(pagerId) => patchService(svc, { pagerId })} placeholder={s.pagerPmId ? 'AM pager' : 'Pager (all day, or AM)'} />
                    <PersonSelect label={`${svc} PM pager`} value={s.pagerPmId} residents={residents.filter((r) => r.id !== s.pagerId)} onChange={(pagerPmId) => patchService(svc, { pagerPmId })} placeholder="PM pager (if it changes hands)" />
                    <PersonSelect label={`${svc} pager assist`} value={s.pagerBackupId} residents={residents.filter((r) => r.id !== s.pagerId && r.id !== s.pagerPmId)} onChange={(pagerBackupId) => patchService(svc, { pagerBackupId })} placeholder="Assist (optional)" />
                    <Input value={s.pagerNote ?? ''} onChange={(e) => patchService(svc, { pagerNote: e.target.value || undefined })} placeholder="Pager note (optional)" aria-label={`${svc} pager note`} className="h-8 text-sm" />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">The time and place you type here become the usual ones for {svc}.</p>
              </Fold>
            );
          })}

          <Line label="Rounds note">
            <Input value={plan.roundsNote ?? ''} onChange={(e) => patch({ roundsNote: e.target.value || undefined })} placeholder="e.g. meet as a team at 0645" className={lineInput} />
          </Line>

          {!byPerson && (
            <Fold
              label="Pre-rounding"
              summary={(plan.preRounding ?? '').split('\n').map((l) => l.trim()).filter(Boolean).join('; ')}
              empty="None"
              open={open.has('pre')}
              onToggle={() => toggle('pre')}
            >
              <Textarea
                value={plan.preRounding ?? ''}
                onChange={(e) => patch({ preRounding: e.target.value || undefined })}
                placeholder={'One per line, room numbers only, e.g.\n2305: Elm'}
                rows={3}
                className="min-h-0 resize-none text-sm"
              />
              {preRoundingPhi && (
                <p className="text-xs text-[var(--soon)]">This may contain a patient identifier. Use room numbers, not names.</p>
              )}
            </Fold>
          )}

          {config.overnight && (
            <Fold
              label="Overnight PRN"
              summary={plan.overnightId ? byId.get(plan.overnightId)?.name ?? '' : ''}
              empty="Nobody yet"
              warn={!plan.overnightId}
              open={open.has('night')}
              onToggle={() => toggle('night')}
              action={!plan.overnightId ? <SmallAction onClick={fillOvernight}><Wand2 className="h-3 w-3" />Suggest</SmallAction> : undefined}
            >
              <PersonSelect label="Overnight onc PRN" value={plan.overnightId} residents={residents.filter((r) => (!r.role || r.role === 'resident') && r.pgyLevel >= 3)} onChange={(overnightId) => patch({ overnightId })} placeholder="R3/R4 home call tonight" />
            </Fold>
          )}

          <Line
            label="Conference"
            action={weekday === 4 && !/didactic/i.test(plan.conference ?? '') ? (
              <SmallAction onClick={() => patch({ conference: [plan.conference?.trim(), DIDACTICS_LINE].filter(Boolean).join(', ') })}>+ Didactics</SmallAction>
            ) : undefined}
          >
            <Input value={plan.conference ?? ''} onChange={(e) => patch({ conference: e.target.value || undefined })} placeholder="None" className={lineInput} />
          </Line>

          <Fold label="Clinic" summary={clinicText(plan, dateIso).join('; ')} empty="None" open={open.has('clinic')} onToggle={() => toggle('clinic')}>
            <ScheduleBlockList kind="Clinic" blocks={plan.clinic} residents={residents} onChange={(clinic) => patch({ clinic })} />
            <WeeklyClinic residents={residents} onPerson={onPerson} />
          </Fold>

          <Fold
            label="OR"
            summary={plan.or.length ? `${plan.or.length} room${plan.or.length === 1 ? '' : 's'}: ${blocksSummary(plan.or)}` : ''}
            empty="None"
            open={open.has('or')}
            onToggle={() => toggle('or')}
            action={
              <span className="inline-flex items-center gap-3">
              <button type="button" onClick={() => { setOrPaste(orPaste === null && !shots.files.length ? '' : null); setOpen((cur) => new Set(cur).add('or')); }} className="inline-flex min-h-7 shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline" title="Paste the OR schedule from Epic: copied text or a screenshot">
                <ClipboardPaste className="h-3 w-3" />Paste from Epic
              </button>
              </span>
            }
          >
            {shots.files.length > 0 && (
              <div className="mb-3 rounded-lg border border-primary/30 bg-muted/40 p-3">
                <OrImagesReview files={shots.files} onFiles={shots.add} today={localToday()} openDay={dateIso} onCancel={shots.clear} onAdd={addScreenshots} leftOver={(date, cases) => casesNotIn(orOn(date), withSavedNames(orOn(date), cases))} savedFor={(date, c) => savedName(orOn(date), c)} />
              </div>
            )}
            {orPaste !== null && !shots.files.length && (
              <div className="mb-3 space-y-2 rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">
                  Paste the day&apos;s OR schedule from Epic with ⌘V: copied text, or screenshots (⌃⇧⌘4, then drag over the list with its column names, copies one). You can also drop several screenshots anywhere on this page, one per day. It is read on this Mac only (no AI, nothing sent anywhere).
                  Only rooms, surgeons, times and procedures are added. Check the lines below: no patient name should be left in them.
                </p>
                <Textarea value={orPaste} onChange={(e) => setOrPaste(e.target.value)} rows={5} placeholder="Paste the text or screenshot here" aria-label="Paste the OR schedule: text or a screenshot" />
                <ChooseScreenshots onFiles={shots.add} className="text-xs">Or choose saved screenshots</ChooseScreenshots>
                <label className="flex items-start gap-2 text-xs">
                  <input type="checkbox" checked={orPhiOn} onChange={(e) => setOrPhiOn(e.target.checked)} className="mt-0.5 size-[18px] shrink-0" />
                  <span>Add patient initials and MRN to this day&apos;s email (for the encrypted team email). Kept in this browser only, never in a backup, and erased after this week.</span>
                </label>
                {pastedCases.length > 0 && (
                  <div className="max-h-72 overflow-auto rounded-md bg-card p-2 text-[13px]" role="group" aria-label="Cases that will be added"><PastedCases cases={pastedCases} withPatients={orPhiOn} onFix={fixCase} /></div>
                )}
                {pastedCases.length > 0 && <PasteDays days={pastedDays} date={dateIso} value={orAllOn === pasteKey} onChange={(ok) => setOrAllOn(ok ? pasteKey : null)} />}
                <PasteLeftOut paste={pastedText} />
                {pastedOver.length > 0 && <AlreadyThere date={dateIso} cases={pastedOver} value={orReplace} onChange={setOrReplace} />}
                {orPaste.trim() && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-muted-foreground">
                      {pastedCases.length
                        ? `${pastedCases.length} case${pastedCases.length === 1 ? '' : 's'} in ${new Set(pastedCases.map((c) => c.room)).size} room${new Set(pastedCases.map((c) => c.room)).size === 1 ? '' : 's'}: ${[...new Set(pastedCases.map((c) => c.room))].join(', ')}`
                        : 'No cases found yet. Each case needs a procedure on its line.'}
                    </span>
                    {pastedCases.length > 0 && <Button size="sm" className="h-7 text-xs" disabled={(pastedOver.length > 0 && orReplace === undefined) || (dayProblem(pastedDays, dateIso) === 'several' && orAllOn !== pasteKey)} onClick={() => addPastedCases()}>Add to {weekdayName(dateIso)}</Button>}
                    <button type="button" onClick={() => setOrPaste(null)} className="text-muted-foreground hover:text-foreground">Cancel</button>
                  </div>
                )}
              </div>
            )}
            {phiCount > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <label className="flex min-h-6 items-center gap-1.5">
                  <input type="checkbox" className="size-[18px] shrink-0" checked={!!phi.include[dateIso]} onChange={(e) => setPhiIncluded(e.target.checked)} />
                  Initials and MRN for {phiCount} case{phiCount === 1 ? '' : 's'} in the email (this Mac only, erased after this week)
                </label>
                <button type="button" onClick={clearPhi} className="hover:text-foreground">Erase now</button>
              </div>
            )}
            <ScheduleBlockList
              kind="OR"
              blocks={plan.or}
              residents={residents}
              onChange={(or) => patch({ or })}
              onSuggestTeam={suggestTeam}
              services={services}
              showSite={byPerson}
            />
          </Fold>

          {!byPerson && (
            <Line label="Floor / consults">
              <Input value={plan.floorConsults ?? ''} onChange={(e) => patch({ floorConsults: e.target.value || undefined })} placeholder="e.g. Elm > Birch" className={lineInput} />
            </Line>
          )}

          <Fold
            label="Each person"
            summary={residents.length === 0 ? '' : idle.length === 0 ? 'Everyone has something' : `Nothing yet: ${idle.map((r) => r.name).join(', ')}`}
            empty="Add your team from the ⋯ menu (Edit roster)"
            warn={idle.length > 0}
            open={open.has('people')}
            onToggle={() => toggle('people')}
          >
            <ul className="divide-y divide-border/60 rounded-lg border border-border">
              {residents.map((r) => {
                const duties = dutiesFor(r, { ...plan, personNotes: {} }, services, dateIso, unavailability);
                const out = outIds.has(r.id);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
                    <span className="w-32 shrink-0 truncate text-sm font-medium">{r.name} <span className="text-xs font-normal text-muted-foreground">{personTag(r)}</span></span>
                    <span className={cn('min-w-0 flex-1 truncate text-xs', duties.length ? 'text-foreground/90' : 'text-[var(--soon)]')}>
                      {duties.length ? duties.join(', ') : 'Nothing assigned yet'}
                    </span>
                    <Input
                      value={plan.personNotes?.[r.id] ?? ''}
                      onChange={(e) => patch({ personNotes: { ...(plan.personNotes ?? {}), [r.id]: e.target.value } })}
                      placeholder="Note, e.g. AM interview"
                      className="h-7 w-full text-xs sm:w-44"
                    />
                    <button
                      type="button"
                      onClick={() => (out ? onClearOut(r.id) : onMarkOut(r.id))}
                      className={cn('min-h-7 shrink-0 rounded-md border px-2 text-xs', out ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'border-border text-muted-foreground hover:text-foreground')}
                    >
                      {out ? 'Out' : 'Mark out'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Fold>

          <Line label="Anything else">
            <Input value={plan.extraNote ?? ''} onChange={(e) => patch({ extraNote: e.target.value || undefined })} placeholder="e.g. RAW time: Elm AM" className={lineInput} />
          </Line>

          <div className="pt-2" />

          <Fold label="Week settings" summary={weekSummary} empty="Rounding attendings, call, vacation, sign-off" open={open.has('week')} onToggle={() => toggle('week')}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{services[0]} rounding attending</h4>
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
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Attending call</h4>
                  <SmallAction onClick={() => patchHeader({ onCall: [...onCallRows, { label: '', byDay: {} }] })}><Plus className="h-3 w-3" />Add a row</SmallAction>
                </div>
                {onCallRows.length === 0 && <p className="text-xs text-muted-foreground">Add a row per call list, e.g. Gyn Onc, Gyn unassigned, Gyn WG. The rows carry to next week.</p>}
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
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground">
                  Night resident (every night)
                  <Input value={header.nights ?? ''} onChange={(e) => patchHeader({ nights: e.target.value || undefined })} placeholder="e.g. Elm" className="h-8 text-sm text-foreground" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Vacation / coverage (every night)
                  <Input value={header.vacation ?? ''} onChange={(e) => patchHeader({ vacation: e.target.value })} placeholder="e.g. Elm on vacation, Birch covering" className="h-8 text-sm text-foreground" />
                </label>
              </div>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Weekend resident call (Friday&apos;s email)
                <Textarea
                  value={header.weekendCall ?? ''}
                  onChange={(e) => patchHeader({ weekendCall: e.target.value })}
                  placeholder={'e.g.\nFri UoU R4: …\nHome: …'}
                  rows={3}
                  className="min-h-0 resize-none text-sm text-foreground"
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Sign-off (carries to next week)
                <Textarea
                  value={header.signOff ?? ''}
                  onChange={(e) => patchHeader({ signOff: e.target.value || undefined })}
                  placeholder={'e.g.\nThanks,\nShilpa'}
                  rows={2}
                  className="min-h-0 resize-none text-sm text-foreground"
                />
              </label>
            </div>
          </Fold>

          {residents.length > 0 && (
            <Fold label="Last two weeks" summary="OR, pager and clinic days per person" open={open.has('tally')} onToggle={() => toggle('tally')}>
              <p className="text-xs text-muted-foreground">From the plans saved here. Suggestions go to whoever is behind.</p>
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
            </Fold>
          )}
        </div>

        {/* ── The email, live ── */}
        <div className="lg:sticky lg:top-4">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">The email</h3>
                <div className="mt-1 inline-flex rounded-full border border-border p-0.5 text-xs" role="group" aria-label="Which email">
                  {([[dateIso === tonight ? 'Tonight' : `${weekdayName(dateIso).slice(0, 3)} ${mmdd(dateIso)}`, false], ['Whole week', true]] as const).map(([label, v]) => (
                    <button key={label} type="button" onClick={() => setWhole(v)} aria-pressed={whole === v}
                      className={cn('min-h-7 whitespace-nowrap rounded-full px-3', whole === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <Button size="sm" onClick={copyEmail} className="gap-1.5">
                  <Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy'}
                </Button>
                <OutlookButton onOpen={rememberIfWeek} sensitive={whole ? days.some((d) => phi.include[d.dateIso] && Object.keys(phi.tags[d.dateIso] ?? {}).length > 0) : !!phi.include[dateIso] && phiCount > 0} draft={{ subject, body: email }} names={residents.filter((r) => !r.role || r.role === 'resident').map((r) => r.name)} label="Outlook" html={whole ? weekEmailHtml : undefined} />
              </div>
            </div>
            {whole ? (
              <section aria-label="Checks for the week" className="mb-2 text-xs leading-snug">
                <p className={cn('flex items-center gap-1.5 font-semibold', warnCount ? 'text-[var(--soon)]' : 'text-[var(--ok)]')}>
                  {warnCount ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  {plannedDays === 0 ? 'No days planned yet' : `Checked ${plannedDays === 1 ? 'the one planned day' : `all ${plannedDays} planned days`}: ${warnCount ? `${warnCount} thing${warnCount === 1 ? '' : 's'} to look at` : 'no conflicts found'}`}
                </p>
                {weekChecks.length > 0 && (
                  <ul className="mt-1 max-h-52 space-y-1.5 overflow-auto" tabIndex={0}>
                    {weekChecks.map((d) => (
                      <li key={d.dateIso} className="flex gap-2">
                        <button type="button" onClick={() => { onDateChange(d.dateIso); setOpen((cur) => new Set(cur).add('or')); }} className="min-h-6 w-16 shrink-0 self-start text-left font-semibold text-primary hover:underline" title="Open this day">
                          {weekdayName(d.dateIso).slice(0, 3)} {mmdd(d.dateIso)}
                        </button>
                        <ul className="min-w-0 flex-1 space-y-1 pt-1">{d.checks.map((c) => <li key={c.text}>{c.text}</li>)}</ul>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : checks.length === 0 ? (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-[var(--ok)]"><CheckCircle2 className="h-3.5 w-3.5" />No conflicts found</p>
            ) : (
              <ul className="mb-2 space-y-1">
                {checks.map((c) => (
                  <li key={c.text} className={cn('flex gap-1.5 text-xs leading-snug', c.level === 'warn' ? 'text-[var(--soon)]' : 'text-muted-foreground')}>
                    {c.level === 'warn' ? <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> : <Info className="mt-0.5 h-3 w-3 shrink-0" />}
                    {c.text}
                  </li>
                ))}
              </ul>
            )}
            <pre
              aria-label="Email preview"
              className={cn('max-h-[calc(100vh-14rem)] overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-sans text-xs leading-relaxed text-foreground', warnCount > 0 && 'ring-1 ring-[var(--soon)]/30')}
            >
              {email}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Who has clinic every week, set right where the clinic line is. It is kept on the person, so it fills every week. */
function WeeklyClinic({ residents, onPerson }: { residents: ScheduleResident[]; onPerson: (id: string, patch: Partial<ScheduleResident>) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const has = residents.filter((r) => clinicDaysOf(r).length > 0);
  const edited = residents.find((r) => r.id === editing);
  const others = residents.filter((r) => !has.includes(r) && r.id !== editing);
  if (!residents.length) return null;
  return (
    <div className="space-y-1.5 border-t border-border/60 pt-2.5" role="group" aria-label="Clinic every week">
      <p className="text-xs font-medium">Clinic every week</p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {has.map((r) => (
          <button key={r.id} type="button" aria-expanded={editing === r.id} onClick={() => setEditing(editing === r.id ? null : r.id)} title="Change the days"
            className="min-h-7 rounded-full border border-primary/25 bg-primary/10 px-2.5 text-primary hover:bg-primary/15">
            {r.name}: {clinicDaysOf(r).map((c) => `${WEEKDAYS[c.weekday - 1].label} ${c.half}`).join(', ')}
          </button>
        ))}
        {others.length > 0 && (
          <select aria-label="Add someone's weekly clinic" value="" onChange={(e) => e.target.value && setEditing(e.target.value)} className="h-7 rounded-md border border-dashed border-input bg-transparent px-1 text-muted-foreground">
            <option value="">+ someone&apos;s clinic days</option>
            {others.map((r) => <option key={r.id} value={r.id}>{r.name} ({personTag(r)})</option>)}
          </select>
        )}
      </div>
      {edited && (
        <div className="rounded-lg border border-border bg-card p-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">{edited.name}</span>
            <button type="button" onClick={() => setEditing(null)} className="min-h-7 px-1 font-medium text-primary hover:underline">Done</button>
          </div>
          <RegularDays r={edited} onChange={(p) => onPerson(edited.id, p)} />
        </div>
      )}
    </div>
  );
}

/** An empty list is an empty cell. */
const filled = (cell: React.ReactNode) => (Array.isArray(cell) && !cell.length ? null : cell);

/** Mon–Fri across, each service down: the whole week at a glance. Tap a day to open it. */
function WeekGrid({
  days, week, dateIso, onDateChange, services, config, byId, header, tonight, clinicText,
}: {
  /** The day's clinic lines, weekly clinic included: "PM: Oak". */
  clinicText: (p: DayPlan, dateIso: string) => string[];
  days: { label: string; dateIso: string }[];
  week: WeekSchedule;
  dateIso: string;
  onDateChange: (d: string) => void;
  services: string[];
  config: RotationScheduleConfig;
  byId: Map<string, ScheduleResident>;
  header: WeekHeader;
  tonight: string;
}) {
  const plans = days.map((d) => loadDayPlan(week, d.dateIso));
  const pagers = pagerServicesOf(config);
  const shift = (n: number) => {
    const d = new Date(dateIso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    onDateChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  };
  const today = localToday();
  const rows: { label: string; cell: (p: DayPlan, i: number) => React.ReactNode }[] = [
    ...services.map((svc, si) => ({
      label: services.length > 1 ? svc : 'Rounds',
      cell: (p: DayPlan, i: number) => {
        const s = serviceDay(p, svc);
        const attending = s.attending || (si === 0 ? header.roundingByWeekday?.[weekdayOf(days[i].dateIso)] : undefined);
        const team = namesOf(s.teamIds, byId);
        return (
          <>
            {attending && <div className="truncate font-medium">{attending}{s.time ? ` · ${s.time}` : ''}</div>}
            {team && <div className="truncate text-muted-foreground">{team}</div>}
            {pagers.includes(svc) && (s.pagerId || s.pagerPmId
              ? <div>Pager: {pagerLine({ ...s, pagerNote: undefined }, byId)}</div>
              : !isEmptyPlan(p) && <div className="text-[var(--soon)]">No pager</div>)}
          </>
        );
      },
    })),
    {
      label: 'OR',
      cell: (p) => p.or.length > 0 && (
        <>
          {p.or.map((b) => (
            <div key={b.id} className="mb-1.5 last:mb-0">
              <div className="break-words font-semibold">{orName(b)}</div>
              {b.residentIds.length ? <div>{namesOf(b.residentIds, byId)}</div> : <div className="text-[var(--soon)]">No one yet</div>}
            </div>
          ))}
        </>
      ),
    },
    {
      label: 'Clinic',
      cell: (p, i) => clinicText(p, days[i].dateIso).map((l) => <div key={l}>{l}</div>),
    },
    ...(config.overnight ? [{ label: 'Overnight', cell: (p: DayPlan) => p.overnightId && <div className="truncate">{byId.get(p.overnightId)?.name}</div> }] : []),
  ];

  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2.5">
        <h2 className="text-base font-semibold">Week of {mmdd(week.weekMonday)}</h2>
        <div className="ml-auto flex items-center gap-1">
          {dateIso !== tonight && (
            <Button variant="ghost" size="sm" onClick={() => onDateChange(tonight)}>Tonight&apos;s plan</Button>
          )}
          <Button variant="outline" size="sm" onClick={() => shift(-7)} aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" onClick={() => shift(7)} aria-label="Next week"><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] table-fixed text-xs">
          <thead>
            <tr>
              <th className="w-24 px-3 py-2" />
              {days.map((d, i) => {
                const selected = d.dateIso === dateIso;
                const planned = !isEmptyPlan(plans[i]);
                return (
                  <th key={d.dateIso} className="px-1 py-1.5">
                    <button
                      type="button"
                      onClick={() => onDateChange(d.dateIso)}
                      aria-pressed={selected}
                      className={cn(
                        'w-full rounded-lg px-2 py-1 text-sm transition-colors',
                        selected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <span className="font-semibold">{d.label}</span>{' '}
                      <span className="text-xs">{mmdd(d.dateIso)}</span>
                      {d.dateIso === today && !selected && <span className="ml-1 text-[10px] uppercase">today</span>}
                      {planned && !selected && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[var(--ok)] align-middle" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-border/50">
                <th className="px-3 py-1.5 text-left align-top text-xs font-medium text-muted-foreground">{row.label}</th>
                {plans.map((p, i) => (
                  <td
                    key={days[i].dateIso}
                    onClick={() => onDateChange(days[i].dateIso)}
                    className={cn(
                      'cursor-pointer px-2 py-1.5 align-top leading-snug',
                      days[i].dateIso === dateIso ? 'bg-primary/10' : 'hover:bg-muted/60',
                    )}
                  >
                    {filled(row.cell(p, i)) || <span className="text-muted-foreground/50">·</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
