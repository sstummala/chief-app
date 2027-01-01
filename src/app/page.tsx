'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { copyText } from '@/lib/copy';
import {
  BookOpen, CalendarPlus, CalendarSync, Check, ChevronDown, ChevronRight, Copy, ExternalLink, Mail,
  MoreHorizontal, Plus, Undo2, X, Sunset, BarChart3, HardDriveDownload,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { addResident, loadAllConfigs, loadAllWeeks, loadResidents, localToday, nextWorkday } from '@/lib/utils/schedule-builder';
import {
  holidayCall, loadCallSwaps, loadMasterSchedule, loadSeedMasterIfNeeded, readMasterScheduleFile, saveCallSwaps, saveMasterSchedule, sameName, teamOn, type CallSwap,
} from '@/lib/utils/master-schedule';
import { loadConferences, loadSeedConferencesIfEmpty, mergeEvents, parseAssignmentEmail, saveConferences } from '@/lib/utils/conferences';
import { loadDone, loadMyName, loadTemplates, saveDone, saveMyName, type PrepDone } from '@/lib/utils/conference-prep';
import { loadEmailSettings, mondayOfIso, myServices, teachingTopic } from '@/lib/utils/chief-emails';
import { awaySpans, coverKey, loadCovers, loadPhones, teamWithCover, type AwaySpan } from '@/lib/utils/team-list';
import { CoverPicker } from '@/components/chief/CoverPicker';
import { chiefServices, missingFromRoster, type ChiefService } from '@/lib/utils/team-sync';
import { draftNight, nextEmailDay, saveNightDraft, serviceForNight } from '@/lib/utils/nightly-draft';
import { loadRotationTeams } from '@/lib/utils/rotation-team';
import { ReadyNight } from '@/components/chief/ReadyNight';
import { ImagePaste, PastePreview, usualService } from '@/components/chief/PastePreview';
import { RequestBox } from '@/components/chief/RequestBox';
import { CalendarLink } from '@/components/chief/CalendarLink';
import { copyIsOld, refreshCalendar, type CalendarStatus } from '@/lib/utils/call-calendar';
import { nightKeyFor } from '@/lib/utils/plan-request';
import { balance, scheduleConflicts, type ConflictFix } from '@/lib/utils/schedule-checks';
import { loadPeopleNotes, type PeopleNotes } from '@/lib/utils/people-notes';
import { OutlookButton } from '@/components/chief/OutlookButton';
import { PeopleSection } from '@/components/chief/PeopleSection';
import { mentionsPatient } from '@/lib/utils/or-paste';
import { ChooseScreenshots, DropHint, useScreenshots } from '@/components/chief/OrImageReview';
import { UsagePanel } from '@/components/chief/UsagePanel';
import { autoBackup } from '@/lib/utils/auto-backup';
import { loadAddressBook, missingAddresses } from '@/lib/utils/outlook';
import { looksPasted } from '@/lib/utils/paste-box';
import { requestProblem } from '@/lib/utils/request-schema';
import { calendarFile } from '@/lib/utils/ics';
import { loadTodos, parseQuickAdd, saveTodos } from '@/lib/utils/todos';
import { buildWeek, loadTodoDone, saveTodoDone, upcoming, weekAhead, type TodoDone, type TodoItem, type WeekInput } from '@/lib/utils/this-week';
import { firstNameFrom, greetingFor, splitWeek, summaryLine, todayNote } from '@/lib/utils/home';
import { STORAGE_KEYS } from '@/lib/utils/storage-keys';
import { isListStep, listLinkFor, loadCaseConferenceUrl } from '@/lib/utils/case-conference-link';

const addDaysIso = (iso: string, n: number) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

const dayLabel = (iso: string, today: string) => {
  if (iso === today) return 'Today';
  if (today && iso === addDaysIso(today, 1)) return 'Tomorrow';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
};

const TAG: Record<TodoItem['source'], string> = { conference: 'Conference', eval: 'Eval', email: 'Email', todo: 'To-do' };
const TAG_VAR: Record<TodoItem['source'], string> = { conference: 'conference', eval: 'eval', email: 'email', todo: 'todo' };

function Tag({ source, children }: { source: TodoItem['source']; children: React.ReactNode }) {
  const v = TAG_VAR[source];
  return (
    <span className="rounded-full px-2 py-px text-[11.5px] font-semibold" style={{ background: `var(--tag-${v})`, color: `var(--tag-${v}-ink)` }}>
      {children}
    </span>
  );
}

// ── Pieces ────────────────────────────────────────────────────────────────────

function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 26, c = 2 * Math.PI * r;
  const frac = total ? done / total : 1;
  return (
    <div className="relative h-16 w-16 shrink-0" title={`${done} of ${total} done`}>
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" style={{ stroke: 'var(--ring-track)' }} />
        <circle
          cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round"
          className="stroke-primary transition-[stroke-dashoffset] duration-500"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
        {total ? `${done}/${total}` : <Check className="h-5 w-5 text-primary" />}
      </span>
    </div>
  );
}

function Row({ item, today, onToggle, onDelete, listHref }: { item: TodoItem; today: string; onToggle: () => void; onDelete?: () => void; listHref?: string | null }) {
  const overdue = !item.done && item.due < today;
  const soon = !item.done && !overdue && item.due <= addDaysIso(today, 1);
  async function copy() {
    if (!item.email) return;
    await copyText(item.email.body);
  }
  return (
    <li className="flex items-start gap-3 py-3.5">
      <button
        onClick={onToggle}
        aria-label={item.done ? 'Mark not done' : 'Mark done'}
        className={cn(
          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          item.done ? 'chief-pop text-background' : 'border-[var(--color-border-strong)] hover:border-primary',
        )}
        style={item.done ? { background: 'var(--ok)', borderColor: 'var(--ok)' } : undefined}
      >
        {item.done && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-[15px] leading-snug', item.done && 'text-muted-foreground line-through')}>{item.text}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <span className={cn((overdue || soon) && 'font-semibold')} style={overdue ? { color: 'var(--late)' } : soon ? { color: 'var(--soon)' } : undefined}>
            {item.done ? 'Done ✓' : overdue ? `Was due ${dayLabel(item.due, today)}` : dayLabel(item.due, today)}
          </span>
          <span aria-hidden>·</span>
          <Tag source={item.source}>{item.person ? `Follow-up · ${item.person}` : TAG[item.source]}</Tag>
        </p>
        {listHref && !item.done && (
          <div className="mt-2">
            <a href={listHref} target="_blank" rel="noreferrer" className={buttonVariants({ size: 'sm', variant: 'outline' })}>
              <ExternalLink className="h-3.5 w-3.5" />Build it in Case Conference
            </a>
          </div>
        )}
        {item.email && !item.done && (
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={copy}><Copy className="h-3.5 w-3.5" />Copy email</Button>
            <OutlookButton draft={item.email} names={item.to ?? []} variant="ghost" />
          </div>
        )}
      </div>
      {onDelete && (
        <Button size="icon-sm" variant="ghost" onClick={onDelete} aria-label="Delete" title="Delete" className="text-muted-foreground">
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </li>
  );
}

function Section({
  emoji, title, count, note, defaultOpen = true, delay = 0, children,
}: {
  emoji: string;
  title: string;
  count?: number;
  /** One friendly line under the title. */
  note?: string;
  defaultOpen?: boolean;
  delay?: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="chief-rise overflow-hidden rounded-[22px] border border-border bg-card shadow-[var(--shadow-card)]" style={{ animationDelay: `${delay}ms` }}>
      <button onClick={() => setOpen((v) => !v)} className="w-full px-5 pb-2 pt-4 text-left">
        <span className="flex items-center gap-2.5">
          <span className="text-xl leading-none" aria-hidden>{emoji}</span>
          <h2 className="flex-1 text-[19px] font-bold">{title}</h2>
          {count !== undefined && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">{count}</span>}
          {open ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
        </span>
        {note && open && <span className="mt-1 block text-[13px] text-muted-foreground">{note}</span>}
      </button>
      {open && <div className="border-t border-border px-5 pb-3">{children}</div>}
    </section>
  );
}

function SetupStep({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={cn(
        'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
        done ? 'bg-emerald-500 text-white' : 'bg-card text-primary ring-1 ring-primary/30',
      )}>
        {done ? <Check className="h-4 w-4" strokeWidth={3} /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className={cn('font-medium', done && 'text-muted-foreground')}>{title}{done && ': done'}</p>
        {!done && children}
      </div>
    </li>
  );
}

// ── Reading what's saved ──────────────────────────────────────────────────────

function readInput(): WeekInput {
  return {
    today: localToday(),
    myName: loadMyName(),
    master: loadMasterSchedule(),
    weeks: Object.values(loadAllWeeks()),
    roster: loadResidents(),
    conferences: loadConferences(),
    templates: loadTemplates(),
    prepDone: loadDone(),
    todoDone: loadTodoDone(),
    services: chiefServices(Object.keys(loadAllConfigs())),
    emailSettings: loadEmailSettings(),
    todos: loadTodos(),
    rotationTeams: loadRotationTeams(),
    covers: loadCovers(),
    phones: loadPhones(),
  };
}

/** The service whose email she writes tonight. */
function tonightsService(i: Pick<WeekInput, 'services' | 'master' | 'myName'>) {
  return serviceForNight(i.services, nextEmailDay(i.master, nextWorkday()), i.master, i.myName, loadRotationTeams(), localStorage.getItem(STORAGE_KEYS.SELECTED_SERVICE));
}

/** New names on that team join the roster with their class, as on the nightly page, so the draft can name them. */
function addTeamToRoster() {
  const i = readInput();
  const service = tonightsService(i);
  const team = service && i.master ? teamWithCover(i.master, nextEmailDay(i.master, nextWorkday()), service.masterRotations, loadCovers()) : null;
  if (team) for (const m of missingFromRoster(team.team, i.roster)) addResident(m.name, m.pgy);
}

/** Who is away on her services, today to four weeks on, with no coverage picked. */
function myUncovered(input: WeekInput) {
  const { master, services, myName, today, covers = {} } = input;
  const out = new Map<string, { name: string; pgy: number; span: AwaySpan; service: ChiefService }>();
  if (!master?.people.some((p) => sameName(p.name, myName))) return [];
  for (let d = today; d <= addDaysIso(today, 28); d = addDaysIso(d, 1)) {
    if ([0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())) continue;
    for (const service of myServices(master, services, myName, d)) {
      for (const name of teamOn(master, d, service.masterRotations)?.onVacation ?? []) {
        const span = awaySpans(master, name, d, d)[0];
        const key = span && coverKey(name, span.start);
        if (!key || covers[key] || out.has(key) || sameName(name, myName)) continue;
        out.set(key, { name, pgy: master.people.find((p) => p.name === name)?.pgy ?? 0, span, service });
      }
    }
  }
  return [...out.values()];
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ThisWeekPage() {
  const [input, setInput] = useState<WeekInput | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [pasted, setPasted] = useState('');
  const [quick, setQuick] = useState('');
  /** Text pasted into the box, held only while its preview is open. */
  const [boxPaste, setBoxPaste] = useState<string | null>(null);
  /** Screenshots pasted or dropped anywhere on the page, held only while they are checked. */
  const shots = useScreenshots(() => setBoxPaste(null));
  const router = useRouter();
  const [setupHidden, setSetupHidden] = useState(true);
  const [hour, setHour] = useState(12);
  const xlsx = useRef<HTMLInputElement>(null);
  const [swaps, setSwaps] = useState<CallSwap[]>([]);
  const [notes, setNotes] = useState<PeopleNotes>({});
  const [showAhead, setShowAhead] = useState(false);
  const [ccUrl, setCcUrl] = useState('');
  const [calendar, setCalendar] = useState<CalendarStatus | null>(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showUsage, setShowUsage] = useState(false);

  useEffect(() => {
    addTeamToRoster();
    setInput(readInput());
    setSetupHidden(localStorage.getItem(STORAGE_KEYS.SETUP_DISMISSED) === '1');
    setHour(new Date().getHours());
    setSwaps(loadCallSwaps());
    setNotes(loadPeopleNotes());
    setShowAhead(new Date().getDay() === 0);
    setCcUrl(loadCaseConferenceUrl());
    // First run: pull in the coordinator's conference email kept on this Mac.
    loadSeedConferencesIfEmpty(localToday()).then((n) => {
      if (n > 0) setInput((cur) => (cur ? { ...cur, conferences: loadConferences() } : cur));
    });
    // The call and coverage calendars, then again whenever she comes back (at most every ten minutes).
    const readCalendar = () => refreshCalendar().then((s) => {
      setCalendar(s);
      addTeamToRoster();
      setInput((cur) => (cur ? { ...cur, master: loadMasterSchedule(), roster: loadResidents() } : cur));
    });
    // And the master schedule export kept on this Mac (roster, vacations, weekend call).
    loadSeedMasterIfNeeded().then((m) => {
      if (!m) return;
      addTeamToRoster();
      setInput((cur) => (cur ? { ...cur, master: m, roster: loadResidents() } : cur));
    }).finally(readCalendar);
    // Coming back to a tab left open (overnight, or after editing the nightly page): read everything again.
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      addTeamToRoster();
      setInput(readInput());
      setHour(new Date().getHours());
      readCalendar();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const week = useMemo(() => (input ? buildWeek(input) : null), [input]);
  const conflicts = useMemo(() => (input ? scheduleConflicts(input.master, input.conferences, input.today) : []), [input]);
  // Tonight's email, drafted from what is saved. Nothing is written until she acts on it.
  const night = useMemo(() => {
    const service = input && tonightsService(input);
    return service ? draftNight(service, nextEmailDay(input.master, nextWorkday()), input.master, loadRotationTeams()) : null;
  }, [input]);
  const bal = useMemo(() => (input ? balance(input.master, input.conferences) : { rows: [], flags: [] }), [input]);
  const preview = useMemo(() => (pasted.trim() ? parseAssignmentEmail(pasted, localToday()) : []), [pasted]);
  if (!input || !week) return null;

  const { today: todayItems, thisWeek } = splitWeek(week.now, input.today);
  const nightKey = night ? nightKeyFor(night.service, night.dateIso) : '';
  const nightDone = !!input.todoDone[nightKey];
  // It goes out the evening before, so Monday's counts from Sunday.
  const nightCounts = !!night && addDaysIso(night.dateIso, -1) <= input.today;
  const nightOpen = nightCounts && !nightDone ? 1 : 0;
  // Emails due now sit in "Ready for you"; everything else due now is under Today.
  const readyItems = todayItems.filter((i) => i.email && !i.done);
  const noAddress = missingAddresses(
    [...new Set([...(night && !nightDone ? night.names.filter((n) => !sameName(n, input.myName)) : []), ...readyItems.flatMap((i) => i.to ?? [])])],
    loadAddressBook(),
  );
  const restToday = todayItems.filter((i) => !readyItems.includes(i));
  const allNow = [...todayItems, ...thisWeek];
  const doneCount = allNow.filter((i) => i.done).length + (nightCounts && nightDone ? 1 : 0);
  const openToday = todayItems.filter((i) => !i.done).length + nightOpen;
  const openWeek = allNow.filter((i) => !i.done).length + nightOpen;

  const soonConflicts = conflicts.filter((c) => c.date <= addDaysIso(input.today, 28));
  const holidays = Array.from({ length: 14 }, (_, i) => addDaysIso(input.today, i))
    .map((d) => ({ date: d, cover: holidayCall(input.master, d) })).filter((h) => h.cover.length > 0);
  // On a weekend, the topic to prepare is the coming week's.
  const teachMonday = mondayOfIso(addDaysIso(input.today, 2));
  const teaching = myServices(input.master, input.services, input.myName, teachMonday)
    .map((s) => ({ service: s.name, topic: teachingTopic(input.emailSettings, s.name, teachMonday) }))
    .filter((t): t is { service: string; topic: string } => !!t.topic);
  // People away on her service in the next four weeks with nobody picked to cover.
  const uncovered = !input.master ? [] : myUncovered(input);
  const headsUp = uncovered.length + teaching.length + soonConflicts.length + holidays.length + swaps.length;

  const steps = [!!input.myName, !!input.master, input.conferences.length > 0];
  const showSetup = !setupHidden && steps.some((s) => !s);
  const firstName = firstNameFrom(input.emailSettings.signOff);
  const ahead = showAhead ? weekAhead(input) : null;
  const people = input.master
    ? input.master.people.map((p) => ({ name: p.name, tag: `R${p.pgy}` }))
    : input.roster.map((r) => ({ name: r.name, tag: r.role === 'student' ? 'MS' : r.role === 'pa' ? 'PA' : `R${r.pgyLevel}` }));

  // ── Actions ──
  function toggle(item: TodoItem) {
    if (!input) return;
    if (item.source === 'todo') {
      const todos = input.todos.map((t) => (t.id === item.key ? { ...t, done: !item.done } : t));
      saveTodos(todos);
      setInput({ ...input, todos });
    } else if (item.source === 'conference') {
      const next: PrepDone = { ...input.prepDone, [item.key]: !item.done };
      if (!next[item.key]) delete next[item.key];
      saveDone(next);
      setInput({ ...input, prepDone: next });
    } else {
      const next: TodoDone = { ...input.todoDone, [item.key]: !item.done };
      if (!next[item.key]) delete next[item.key];
      saveTodoDone(next);
      setInput({ ...input, todoDone: next });
    }
  }

  function toggleNight() {
    if (!input || !night) return;
    const next: TodoDone = { ...input.todoDone, [nightKey]: !nightDone };
    if (!next[nightKey]) delete next[nightKey];
    if (next[nightKey]) saveNightDraft(night); // what went out is what tomorrow starts from
    saveTodoDone(next);
    setInput({ ...input, todoDone: next, weeks: Object.values(loadAllWeeks()) });
  }

  function saveNight() {
    if (!input || !night) return;
    saveNightDraft(night);
    setInput({ ...input, weeks: Object.values(loadAllWeeks()) });
  }

  function addQuick() {
    if (!input) return;
    const staff = [...input.roster, ...(input.master?.people ?? [])].map((p) => p.name);
    if (requestProblem(quick) || mentionsPatient(quick, staff)) {
      toast.error('Not saved: that looks like it has patient details. Take them out and try again.');
      return;
    }
    const people = [...new Set([...input.roster.map((r) => r.name), ...(input.master?.people.map((p) => p.name) ?? [])])];
    const parsed = parseQuickAdd(quick, input.today, people);
    if (!parsed) return;
    const todos = [...input.todos, { id: crypto.randomUUID(), ...parsed }];
    saveTodos(todos);
    setInput({ ...input, todos });
    setQuick('');
    toast.success(`Added for ${dayLabel(parsed.due, input.today)}${parsed.person ? `, follow-up with ${parsed.person}` : ''}`);
  }

  function remove(item: TodoItem) {
    if (!input) return;
    const todos = input.todos.filter((t) => t.id !== item.key);
    saveTodos(todos);
    setInput({ ...input, todos });
  }

  function saveName() {
    const n = nameDraft.trim();
    if (!n || !input) return;
    saveMyName(n);
    setInput({ ...input, myName: n });
  }

  async function loadXlsx(file: File | undefined) {
    if (!file || !input) return;
    try {
      const m = await readMasterScheduleFile(file);
      saveMasterSchedule(m);
      setInput({ ...input, master: loadMasterSchedule() });
      toast.success(`Loaded ${m.people.length} residents and ${m.weeks.length} weeks.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file.');
    }
  }

  function addConferences() {
    if (!input || !preview.length) return;
    const next = mergeEvents(input.conferences, preview);
    saveConferences(next);
    setInput({ ...input, conferences: next });
    setPasted('');
    toast.success(`Added ${preview.length} conferences.`);
  }

  function setSwapList(next: CallSwap[]) {
    if (!input) return;
    saveCallSwaps(next);
    setSwaps(next);
    setInput({ ...input, master: loadMasterSchedule() });
  }

  function applyFix(fix: ConflictFix) {
    if (!input) return;
    if (fix.kind === 'swap') {
      setSwapList([...swaps, fix.swap]);
      toast.success(`${fix.swap.to} now has ${fix.swap.shift} on that weekend. Tell the coordinator so the call calendar matches.`);
    } else {
      const next = input.conferences.map((e) => (e.id !== fix.eventId ? e : {
        ...e, people: e.people.map((p) => (p.name === fix.name ? { ...p, onVacation: true } : p)),
      }));
      saveConferences(next);
      setInput({ ...input, conferences: next });
      toast.success(`${fix.name} marked on vacation for it.`);
    }
  }

  async function copyAhead() {
    if (!ahead) return;
    await copyText(ahead.text, 'Copied.');
  }

  function hideSetup() {
    localStorage.setItem(STORAGE_KEYS.SETUP_DISMISSED, '1');
    setSetupHidden(true);
  }

  async function backUpNow() {
    const out = await autoBackup(localToday(), true);
    if (out.saved) toast.success('Backed up to this Mac.', { description: `chief-app/data/backups/${out.file}. It also saves by itself once a day.` });
    else toast.error(out.error ?? 'There was nothing to back up yet.');
  }

  function downloadCalendar() {
    if (!input) return;
    const ics = calendarFile(upcoming(input), input.conferences, input.today);
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `chief-calendar-${input.today}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Saved. In Google Calendar: Settings, Import & export, Import. Importing a newer file later updates the same events.');
  }

  // A prep step done in the case conference app opens its Conference Lists page for that conference.
  function listHref(i: TodoItem): string | null {
    if (!input || i.source !== 'conference' || !i.eventId || !isListStep(i.text)) return null;
    const e = input.conferences.find((c) => c.id === i.eventId);
    return e ? listLinkFor(e, ccUrl, window.location.origin, input.conferences) : null;
  }

  const rows = (items: TodoItem[]) => (
    <ul className="divide-y divide-border">
      {items.map((i) => (
        <Row key={i.key} item={i} today={input.today} onToggle={() => toggle(i)} onDelete={i.source === 'todo' ? () => remove(i) : undefined} listHref={listHref(i)} />
      ))}
    </ul>
  );

  const summary = summaryLine(hour, openToday, openWeek);

  return (
    <div className="mx-auto max-w-2xl space-y-3.5 text-[15px]">
      {/* Greeting */}
      <section className="chief-rise relative overflow-hidden rounded-[24px] p-6 shadow-[var(--shadow-card)] sm:p-7" style={{ background: 'var(--hero)', color: 'var(--hero-ink)' }}>
        <svg className="pointer-events-none absolute -bottom-8 -right-5" width="220" height="160" viewBox="0 0 220 160" aria-hidden>
          <circle cx="150" cy="110" r="70" fill="var(--hero-art)" />
          <path d="M0 150 Q60 90 120 130 T220 110 V160 H0Z" fill="var(--hero-art-2)" />
        </svg>
        <div className="relative flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]" style={{ color: 'var(--hero-ink)' }}>{greetingFor(hour)}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="mt-1.5 text-[16px] opacity-85">{summary}</p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Link href="/nightly" className={cn(buttonVariants({ size: 'lg' }), 'rounded-full px-5 shadow-sm')}>
              <Mail className="h-4 w-4" />Tonight&apos;s email · {dayLabel(nextEmailDay(input.master, nextWorkday()), '')}
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon-lg" className="rounded-full border-current/40 bg-transparent text-current hover:bg-white/20" aria-label="More actions" title="More actions" />}>
                <MoreHorizontal className="h-4 w-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={() => setShowAhead(true)}><Sunset className="h-4 w-4" />Preview next week</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowCalendar(true)}><CalendarSync className="h-4 w-4" />Call and vacation calendars</DropdownMenuItem>
                <DropdownMenuItem onClick={downloadCalendar}><CalendarPlus className="h-4 w-4" />Download calendar file (Google Calendar)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => { window.location.href = '/emails'; }}><BookOpen className="h-4 w-4" />Edit teaching topics</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowUsage(true)}><BarChart3 className="h-4 w-4" />What you used</DropdownMenuItem>
                <DropdownMenuItem onClick={backUpNow}><HardDriveDownload className="h-4 w-4" />Back up to this Mac now</DropdownMenuItem>
                {setupHidden && steps.some((s) => !s) && (
                  <DropdownMenuItem onClick={() => { localStorage.removeItem(STORAGE_KEYS.SETUP_DISMISSED); setSetupHidden(false); }}>
                    <Check className="h-4 w-4" />Show setup steps
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <ProgressRing done={doneCount} total={allNow.length + (nightCounts ? 1 : 0)} />
        </div>
      </section>

      {/* Counts */}
      <div className="grid grid-cols-3 gap-2.5">
        {[
          [openToday, 'due today'],
          [openWeek, 'this week'],
          [uncovered.length + soonConflicts.length + bal.flags.length, 'to keep an eye on'],
        ].map(([n, label], i) => (
          <div key={i} className="chief-rise rounded-[18px] border border-border bg-card px-4 py-3 shadow-[var(--shadow-card)]" style={{ animationDelay: `${60 + i * 40}ms` }}>
            <div className="font-[family-name:var(--font-heading-chief)] text-[26px] font-bold leading-none text-primary tabular-nums">{n}</div>
            <div className="mt-1 text-[13px] text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>

      {/* The program's call and coverage calendars: opened from the menu, or by itself when a read fails. */}
      {showUsage && <UsagePanel today={input.today} onClose={() => setShowUsage(false)} />}
      {(showCalendar || calendar?.problem) && calendar && (
        <CalendarLink
          status={calendar} today={input.today} open={showCalendar} onOpen={() => setShowCalendar(true)} onClose={() => setShowCalendar(false)}
          onChange={(s) => { setCalendar(s); setInput(readInput()); }}
        />
      )}

      {calendar && !calendar.linked && !calendar.problem && !showCalendar && input.master && (!calendar.copyFrom || copyIsOld(calendar.copyFrom)) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[18px] border border-border bg-card px-4 py-3 text-[14px]">
          <span className="min-w-0 flex-1">{calendar.copyFrom
            ? `The call and vacation calendars were last checked ${new Date(calendar.copyFrom).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. Ask Claude to refresh them.`
            : 'Vacation and call come from the master schedule, which may be out of date.'}</span>
          <Button size="sm" variant="outline" onClick={() => setShowCalendar(true)}><CalendarSync className="h-3.5 w-3.5" />{calendar.copyFrom ? 'Details' : 'Link the calendars'}</Button>
        </p>
      )}

      {/* First run */}
      {showSetup && (
        <section className="space-y-4 rounded-2xl border border-primary/25 bg-primary/5 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold">Three steps to fill this page</h2>
              <p className="text-sm text-muted-foreground">Once these are in, everything below fills itself.</p>
            </div>
            <Button size="sm" variant="ghost" onClick={hideSetup}>Skip for now</Button>
          </div>
          <ol className="space-y-4">
            <SetupStep n={1} done={steps[0]} title="Your name as it reads on the master schedule">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
                <Input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="Last name" className="max-w-56 bg-card" />
                <Button type="submit" size="sm" disabled={!nameDraft.trim()}>Save</Button>
              </form>
            </SetupStep>
            <SetupStep n={2} done={steps[1]} title="The master schedule (.xlsx export)">
              <input ref={xlsx} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { loadXlsx(e.target.files?.[0]); e.target.value = ''; }} />
              <Button size="sm" variant="outline" className="bg-card" onClick={() => xlsx.current?.click()}>Choose file</Button>
            </SetupStep>
            <SetupStep n={3} done={steps[2]} title="The coordinator's Pre-Op and M&M email">
              <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={3} placeholder="Paste the email text here" className="bg-card" />
              <Button size="sm" className="mt-2" disabled={!preview.length} onClick={addConferences}>
                {preview.length ? `Add ${preview.length} conferences` : 'Add conferences'}
              </Button>
            </SetupStep>
          </ol>
        </section>
      )}

      {/* Quick add: a typed line is a to-do; anything longer that is pasted is read and shown first. */}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addQuick(); }}>
        <Input
          value={quick}
          onChange={(e) => setQuick(e.target.value)}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text/plain');
            if (!looksPasted(t)) return;
            e.preventDefault();
            setBoxPaste(t);
          }}
          placeholder="Type a to-do, or paste an email or OR list"
          aria-label="Type a to-do, or paste an email, a schedule or a screenshot of one"
          className="h-12 rounded-full bg-card px-5 text-[15px] shadow-[var(--shadow-card)]"
        />
        <Button type="submit" className="h-12 rounded-full px-5" disabled={!quick.trim()}><Plus className="h-4 w-4" /><span className="hidden sm:inline">Add</span></Button>
      </form>
      {boxPaste !== null && (
        <PastePreview
          key={boxPaste} text={boxPaste} today={input.today} roster={input.roster} master={input.master} services={input.services}
          service={usualService(tonightsService(input), input.services, (monday) => (input.master ? myServices(input.master, input.services, input.myName, monday) : []), input.today)}
          dateIso={nextEmailDay(input.master, nextWorkday())}
          onAdded={() => { setBoxPaste(null); setInput(readInput()); }} onCancel={() => setBoxPaste(null)}
        />
      )}

      {!shots.files.length && (
        <p className="-mt-2 flex flex-wrap items-center gap-x-1.5 px-5 text-[13px] text-muted-foreground">
          <span>Week&apos;s OR schedule: drop your Epic screenshots anywhere here, one per day, or</span>
          <ChooseScreenshots onFiles={shots.add}>choose them</ChooseScreenshots>
        </p>
      )}
      <DropHint show={shots.dragging} />
      {shots.files.length > 0 && (
        <ImagePaste
          files={shots.files} onFiles={shots.add} today={input.today} master={input.master} services={input.services}
          service={usualService(tonightsService(input), input.services, (monday) => (input.master ? myServices(input.master, input.services, input.myName, monday) : []), input.today)}
          onAdded={(service, days) => {
            shots.clear();
            // On to the email they fill, written out.
            router.push(`/nightly?${new URLSearchParams({ service: service.name, day: days[0], ...(days.length > 1 ? { email: 'week' } : {}) })}`);
          }}
          onCancel={shots.clear}
        />
      )}

      {(night || readyItems.length > 0) && (
        <Section
          emoji="📬" title="Ready for you" count={readyItems.length + (night && !nightDone ? 1 : 0)}
          note="Already written. Check each one, open it in Outlook, press Send." delay={100}
        >
          {night && (
            <ReadyNight draft={night} done={nightDone} today={input.today} onToggle={toggleNight} onUse={saveNight} />
          )}
          {noAddress.length > 0 && (
            <p className={cn('py-3 text-[13px] text-muted-foreground', night && 'border-t border-border')}>
              No address yet for {noAddress.join(', ')}. Paste one email sent to the residents into the box above, and Outlook opens with them filled in.
            </p>
          )}
          {readyItems.length > 0 && <div className={cn((night || noAddress.length > 0) && 'border-t border-border')}>{rows(readyItems)}</div>}
          {night && (
            <RequestBox
              service={input.services.find((s) => s.name === night.service)!} today={input.today} master={input.master}
              onSaved={() => setInput(readInput())}
            />
          )}
        </Section>
      )}

      {/* Sunday preview */}
      {ahead && (
        <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-5 dark:border-amber-900 dark:bg-amber-950/20">
          <div className="flex items-start justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold"><Sunset className="h-5 w-5 text-amber-600" />The week ahead</h2>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" className="bg-card" onClick={copyAhead}><Copy className="h-3.5 w-3.5" />Copy</Button>
              <Button size="icon-sm" variant="ghost" onClick={() => setShowAhead(false)} aria-label="Close"><X className="h-4 w-4" /></Button>
            </div>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{ahead.text}</pre>
        </section>
      )}

      <Section emoji="☀️" title="Today" count={restToday.filter((i) => !i.done).length} note={todayNote(restToday, input.today)} delay={120}>
        {restToday.length ? rows(restToday) : <p className="py-4 text-sm text-muted-foreground">{openToday ? 'Nothing else due today.' : 'Nothing due today. Nice.'}</p>}
      </Section>

      <Section emoji="🗓️" title="This week" count={thisWeek.filter((i) => !i.done).length} delay={160}>
        {thisWeek.length ? rows(thisWeek) : <p className="py-4 text-sm text-muted-foreground">The rest of the week is clear.</p>}
      </Section>

      {headsUp > 0 && (
        <Section emoji="💡" title="Heads-up" count={headsUp} delay={200}>
          <ul className="space-y-2.5 py-3 text-sm">
            {teaching.map((t) => (
              <li key={t.service} className="flex gap-2.5"><span aria-hidden>📚</span><span><span className="font-semibold">Teach on {t.service}:</span> {t.topic}</span></li>
            ))}
            {holidays.map((h) => (
              <li key={h.date} className="flex gap-2.5"><span aria-hidden>🎉</span><span><span className="font-semibold">Holiday {dayLabel(h.date, '')}:</span> no nightly email, the call team covers. {h.cover.join('; ')}</span></li>
            ))}
            {uncovered.map((u) => (
              <div key={`${u.name}${u.span.start}`} className="space-y-0.5 py-2">
                <p className="text-[14.5px] font-medium">{u.name} (R{u.pgy}, {u.service.name}): coverage TBD</p>
                <CoverPicker name={u.name} pgy={u.pgy} span={u.span} service={u.service} master={input.master!} covers={input.covers ?? {}} onChange={(covers) => setInput({ ...input, covers })} />
              </div>
            ))}
            {soonConflicts.map((c, i) => (
              <li key={`c${i}`} className="flex gap-2.5">
                <span aria-hidden>⚠️</span>
                <div className="min-w-0 flex-1">
                  <p>{c.text}</p>
                  {c.fix && (
                    <button
                      onClick={() => applyFix(c.fix!)}
                      className="mt-2 rounded-full border-[1.5px] border-primary px-3 py-1 text-[13px] font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                    >
                      ✨ {c.fix.label}
                    </button>
                  )}
                </div>
              </li>
            ))}
            {swaps.map((sw, i) => (
              <li key={`s${i}`} className="flex items-center gap-2.5 text-muted-foreground">
                <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="flex-1">Swapped: {sw.to} has {sw.shift} on {dayLabel(sw.friday, '')} instead of {sw.from}</span>
                <Button size="sm" variant="ghost" onClick={() => setSwapList(swaps.filter((_, j) => j !== i))}><Undo2 className="h-3.5 w-3.5" />Undo</Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {week.comingUp.length > 0 && (
        <Section emoji="🔭" title="Coming up" count={week.comingUp.length} defaultOpen={false} delay={240}>
          {rows(week.comingUp)}
        </Section>
      )}

      <Section emoji="👥" title="People" count={people.length || undefined} note="Notes for 1:1s: feedback, wellness, follow-ups." defaultOpen={false} delay={260}>
        <PeopleSection people={people} notes={notes} setNotes={setNotes} todos={input.todos} today={input.today} />
      </Section>

      {bal.rows.length > 0 && (
        <Section emoji="⚖️" title="Balance" count={bal.flags.length || undefined} note="Weekend calls and presentations per resident." defaultOpen={false} delay={280}>
          {bal.flags.length > 0 && (
            <ul className="list-disc space-y-1 py-3 pl-5 text-sm">
              {bal.flags.map((f, i) => <li key={i}>{f.text}</li>)}
            </ul>
          )}
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="py-1 font-medium">Resident</th><th className="font-medium">Class</th><th className="font-medium">Weekend calls</th><th className="font-medium">Presentations</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bal.rows.map((r) => (
                  <tr key={r.name} className={cn(bal.flags.some((f) => f.name === r.name) && 'font-semibold')}>
                    <td className="py-1.5">{r.name}</td><td>R{r.pgy}</td><td className="tabular-nums">{r.calls}</td><td className="tabular-nums">{r.presentations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {conflicts.length > soonConflicts.length && (
            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
              <p className="font-medium">Schedule conflicts after the next 4 weeks</p>
              {conflicts.slice(soonConflicts.length).map((c, i) => <p key={i}>{c.text}</p>)}
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
