'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardPaste, Download, FileSpreadsheet, FolderInput, Mail, Users } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import type { DayCases } from '@/components/chief/OrImageReview';
import { applyOrCases, applyServiceWeek, daysReplaced, readServiceWeek } from '@/lib/utils/paste-box';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/chief/PageHeader';
import { NightlyPlanner } from '@/components/chief/NightlyPlanner';
import { ScheduleRosterPanel } from '@/components/chief/ScheduleRosterPanel';
import { RotationTeamCard } from '@/components/chief/RotationTeamCard';
import { loadRotationTeams, saveRotationTeams, startTeam, teamBlock, upsertTeam, type RotationTeam } from '@/lib/utils/rotation-team';
import { nextEmailDay, nightTeam, serviceForNight, sundayPostCall } from '@/lib/utils/nightly-draft';
import { loadMyName } from '@/lib/utils/conference-prep';
import {
  addResident, clearUnavailable, loadAllConfigs, loadResidents, loadRotationConfig, loadUnavailability, loadWeekSchedule,
  localToday, mondayOf, nextWorkday, setUnavailable, setWeekHeader, updateResident, personTag,
  type RotationScheduleConfig, type ScheduleResident, type UnavailabilityStore, type WeekSchedule,
} from '@/lib/utils/schedule-builder';
import {
  dayRoster, loadMasterSchedule, loadSeedMasterIfNeeded, readMasterScheduleFile, sameName, saveMasterSchedule, weekendCallFor, type MasterSchedule,
} from '@/lib/utils/master-schedule';
import { refreshCalendar } from '@/lib/utils/call-calendar';
import { mentionsPatient } from '@/lib/utils/or-paste';
import { awaySpans, loadPhones, loadCovers, teamRows, type Covers, type Phones } from '@/lib/utils/team-list';
import { CoverPicker } from '@/components/chief/CoverPicker';
import { StudentFile } from '@/components/chief/StudentFile';
import { chiefServices, missingFromRoster } from '@/lib/utils/team-sync';
import { backupEntries, makeBackup } from '@/lib/utils/backup';
import { STORAGE_KEYS } from '@/lib/utils/storage-keys';

/** The Sunday ending the last week. */
function lastSunday(weeks: string[]): string {
  const d = new Date(weeks[weeks.length - 1] + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}

function shortDate(dateIso: string): string {
  return new Date(dateIso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function NightlyPlanPage() {
  const [mounted, setMounted] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [dateIso, setDateIso] = useState('');
  const [roster, setRoster] = useState<ScheduleResident[]>([]);
  const [unavailability, setUnavailabilityState] = useState<UnavailabilityStore>({});
  const [master, setMaster] = useState<MasterSchedule | null>(null);
  const [savedNames, setSavedNames] = useState<string[]>([]);
  const [config, setConfig] = useState<RotationScheduleConfig | null>(null);
  const [week, setWeek] = useState<WeekSchedule | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [showEveryone, setShowEveryone] = useState(false);
  const [startWhole, setStartWhole] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [rotationTeams, setRotationTeams] = useState<RotationTeam[]>([]);
  const [covers, setCovers] = useState<Covers>({});
  const [phones, setPhones] = useState<Phones>({});
  const xlsxInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);

  const services = useMemo(() => chiefServices(savedNames), [savedNames]);
  const service = services.find((s) => s.name === serviceName) ?? services[0];

  // Everything lives in this browser; read it once mounted.
  useEffect(() => {
    setRoster(loadResidents());
    setUnavailabilityState(loadUnavailability());
    setMaster(loadMasterSchedule());
    setRotationTeams(loadRotationTeams());
    setCovers(loadCovers());
    setPhones(loadPhones());
    loadSeedMasterIfNeeded().then((m) => { if (m) setMaster(m); })
      .then(() => refreshCalendar()).then((s) => { if (s.linked || s.copyFrom) setMaster(loadMasterSchedule()); });
    setSavedNames(Object.keys(loadAllConfigs()));
    setServiceName(localStorage.getItem(STORAGE_KEYS.SELECTED_SERVICE) ?? '');
    // Open on tonight's email: the next working day, on the service she is on.
    const saved = loadMasterSchedule();
    const day = nextEmailDay(saved, nextWorkday());
    const mine = serviceForNight(chiefServices(Object.keys(loadAllConfigs())), day, saved, loadMyName(), loadRotationTeams(), localStorage.getItem(STORAGE_KEYS.SELECTED_SERVICE));
    // From the screenshots on This week: the service and day they filled.
    const asked = new URLSearchParams(window.location.search);
    const askedDay = asked.get('day');
    const askedService = asked.get('service');
    if (askedService) setServiceName(askedService); else if (mine) setServiceName(mine.name);
    setStartWhole(asked.get('email') === 'week');
    // Once only: a reload later opens on tonight again.
    if (askedDay) window.history.replaceState(null, '', window.location.pathname);
    setDateIso(askedDay && /^\d{4}-\d{2}-\d{2}$/.test(askedDay) ? askedDay : day);
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !service || !dateIso) return;
    setConfig(loadRotationConfig(service.name));
    setWeek(loadWeekSchedule(service.name, mondayOf(dateIso)));
  }, [mounted, service, dateIso]);

  // Coming back to this page after saving in another tab: read everything again,
  // so an edit here starts from the plan as it is now.
  useEffect(() => {
    if (!mounted || !service || !dateIso) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      setRoster(loadResidents());
      setUnavailabilityState(loadUnavailability());
      setMaster(loadMasterSchedule());
      setRotationTeams(loadRotationTeams());
      setCovers(loadCovers());
      setPhones(loadPhones());
      setConfig(loadRotationConfig(service.name));
      setWeek(loadWeekSchedule(service.name, mondayOf(dateIso)));
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [mounted, service, dateIso]);

  const savedPlanJson = week && dateIso ? JSON.stringify(week.dayPlans?.[dateIso] ?? {}) : '';
  // Who is on this service that day: the master schedule's residents, plus what she changed
  // (shared with the "Ready for you" draft on This week).
  const { team, rotTeam, memberIds, scheduleIds, cover, people, teamIds, allowedIds } = useMemo(
    () => (service && dateIso
      ? nightTeam(service, dateIso, roster, master, rotationTeams, savedPlanJson, showEveryone, covers)
      : { team: null, rotTeam: undefined, memberIds: [], scheduleIds: [], cover: {}, people: roster, teamIds: [], allowedIds: undefined }),
    [service, dateIso, roster, master, rotationTeams, savedPlanJson, showEveryone, covers],
  );

  // New names on the master schedule join the roster with their class.
  useEffect(() => {
    if (!team) return;
    const missing = missingFromRoster(team.team, roster);
    if (!missing.length) return;
    let updated = roster;
    for (const m of missing) updated = addResident(m.name, m.pgy);
    setRoster(updated);
    toast.success(`Added to roster: ${missing.map((m) => `${m.name} (R${m.pgy})`).join(', ')}`);
  }, [team, roster]);

  // Her changes to the team, or a fresh sheet for the block; saved once she changes something.
  const teamEdits = useMemo(
    () => (service && dateIso ? rotTeam ?? startTeam(service.name, dateIso, teamBlock(service, dateIso, master, loadMyName())) : null),
    [service, dateIso, master, rotTeam],
  );
  // The whole-week email lists everyone on the service that week, away or not.
  const weekList = useMemo(() => {
    if (!service || !dateIso) return [];
    const monday = mondayOf(dateIso);
    const sunday = new Date(Date.parse(monday + 'T12:00:00Z') + 6 * 86_400_000).toISOString().slice(0, 10);
    return teamRows(service, monday, sunday, master, { roster, rotationTeams, covers, phones });
  }, [service, dateIso, master, roster, rotationTeams, covers, phones]);

  function saveRotTeam(t: RotationTeam) {
    const next = upsertTeam(loadRotationTeams(), t);
    saveRotationTeams(next);
    setRotationTeams(next);
  }

  const onVacation = useMemo(() => team?.onVacation ?? [], [team]);

  const weekendCall = master && dateIso ? weekendCallFor(master, dateIso) : null;
  // This team's people with a call shift on this day (Fri/Sun, Sat/Mon), and the sheet's holiday note.
  const today = useMemo(() => (master && dateIso ? dayRoster(master, dateIso) : null), [master, dateIso]);
  const teamOnCall = today && team
    ? today.people.filter((p) => p.call.length && (team.team.some((t) => sameName(t.name, p.name)) || team.onVacation.some((v) => sameName(v, p.name))))
    : [];
  const weekendText = weekendCall?.lines.join('\n') ?? '';
  // Monday: whoever had Sunday call is post-call.
  const upBefore = useCallback((date: string) => sundayPostCall(master, date, roster), [master, roster]);
  const weekendInEmail = !!week?.header?.weekendCall && week.header.weekendCall === weekendText;

  // Shown only when the schedule has something she needs to know or do.
  const scheduleNews = !master || !team || team.onVacation.length > 0 || teamOnCall.length > 0 || !!today?.callNotes.length || (!!weekendCall && !weekendInEmail);

  function chooseService(name: string) {
    setServiceName(name);
    localStorage.setItem(STORAGE_KEYS.SELECTED_SERVICE, name);
  }

  function putWeekendCall() {
    if (!week || !weekendText) return;
    setWeek(setWeekHeader(week, { weekendCall: weekendText }));
    toast.success("Weekend call added. It prints in Friday's email.");
  }

  async function onMasterFile(file: File | undefined) {
    if (!file) return;
    try {
      const parsed = await readMasterScheduleFile(file);
      saveMasterSchedule(parsed);
      setMaster(loadMasterSchedule());
      toast.success(`Loaded ${parsed.people.length} residents, ${parsed.weeks.length} weeks, ${parsed.call.length} call weekends.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file.');
    }
  }

  async function onBackupFile(file: File | undefined) {
    if (!file) return;
    try {
      const result = backupEntries(JSON.parse(await file.text()));
      if ('error' in result) { toast.error(result.error); return; }
      const hasPlans = !!localStorage.getItem(STORAGE_KEYS.SCHEDULE_WEEKS);
      if (hasPlans && !window.confirm('Replace the nightly plans in this app with the ones in the backup?')) return;
      for (const [k, v] of result.entries) localStorage.setItem(k, v);
      setRoster(loadResidents());
      setUnavailabilityState(loadUnavailability());
      setMaster(loadMasterSchedule());
      setRotationTeams(loadRotationTeams());
      setCovers(loadCovers());
      setPhones(loadPhones());
      setSavedNames(Object.keys(loadAllConfigs()));
      if (service) {
        setConfig(loadRotationConfig(service.name));
        setWeek(loadWeekSchedule(service.name, mondayOf(dateIso)));
      }
      toast.success(`Loaded ${result.entries.length} items from the backup.`);
    } catch {
      toast.error('Could not read that backup file.');
    }
  }

  function downloadBackup() {
    const blob = new Blob([JSON.stringify(makeBackup(localStorage, window.location.origin), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chief-backup-${localToday()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const markOut = useCallback((id: string) => setUnavailabilityState(setUnavailable(id, dateIso)), [dateIso]);
  const clearOut = useCallback((id: string) => setUnavailabilityState(clearUnavailable(id, dateIso)), [dateIso]);

  // The weekly email the team sends (e.g. "IHC Gyn 11/4-12/30"): fills the week for this service.
  // This reader keeps lines it doesn't know as notes for the day, so it never reads a list with patients in it.
  const hasPatients = useMemo(
    () => mentionsPatient(pasted, [...roster, ...(master?.people ?? [])].map((p) => p.name)),
    [pasted, roster, master],
  );
  const parsedWeek = useMemo(() => {
    if (!pasted.trim() || !config || !service) return null;
    if (hasPatients) return null;
    return readServiceWeek(pasted, service, { today: localToday(), roster, master });
  }, [pasted, hasPatients, roster, config, service, master]);

  function addDays(days: DayCases[], withPatients: boolean) {
    if (!service || !days.length) return;
    for (const d of days) applyOrCases(service, d.date, d.cases, { master, teams: rotationTeams, today: localToday(), withPatients, replace: d.replace });
    setRoster(loadResidents());
    const show = days.some((d) => d.date === dateIso) ? dateIso : days[0].date;
    setDateIso(show);
    setWeek(loadWeekSchedule(service.name, mondayOf(show)));
  }

  function applyServiceEmail() {
    if (!parsedWeek || !service) return;
    const replacing = daysReplaced({ service, week: parsedWeek });
    if (replacing.length && !window.confirm(`Replace the plans already saved for ${replacing.length} day${replacing.length === 1 ? '' : 's'} that week?`)) return;
    applyServiceWeek(service.name, parsedWeek);
    setRoster(loadResidents());
    const first = Object.keys(parsedWeek.days).sort()[0];
    if (mondayOf(dateIso) === parsedWeek.monday) setWeek(loadWeekSchedule(service.name, parsedWeek.monday));
    if (first) setDateIso(first);
    setPasting(false);
    setPasted('');
    toast.success(`Filled ${Object.keys(parsedWeek.days).length} days for ${service.name}.`, {
      description: parsedWeek.unmatched.length ? `Not on the roster, so left out: ${parsedWeek.unmatched.join(', ')}.` : undefined,
    });
  }

  if (!mounted || !service || !config || !week) return null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Nightly plan"
        icon={Mail}
        description="Tonight's email: the day fills itself in from the last one, so you change only what's different."
        more={[
          { label: master ? 'Replace master schedule (.xlsx)' : 'Load master schedule (.xlsx)', icon: FileSpreadsheet, onClick: () => xlsxInput.current?.click() },
          { label: "Paste the team's weekly email", icon: ClipboardPaste, onClick: () => setPasting((v) => !v) },
          { label: showRoster ? 'Hide roster' : 'Edit roster', icon: Users, onClick: () => setShowRoster((v) => !v) },
          { label: 'Load backup (from either app)', icon: FolderInput, onClick: () => backupInput.current?.click() },
          { label: 'Download backup', icon: Download, onClick: downloadBackup },
        ]}
      >
        <div className="flex flex-wrap gap-1 border-b border-border">
          {services.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => chooseService(s.name)}
              className={cn(
                '-mb-px border-b-2 px-3 py-1.5 text-sm transition-colors',
                s.name === service.name ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {s.name}
            </button>
          ))}
        </div>
      </PageHeader>

      <input ref={xlsxInput} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { onMasterFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={backupInput} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { onBackupFile(e.target.files?.[0]); e.target.value = ''; }} />

      {teamEdits && (
        <RotationTeamCard
          service={service.name}
          dateIso={dateIso}
          phones={phones}
          onPhones={setPhones}
          team={teamEdits}
          memberIds={memberIds}
          scheduleIds={scheduleIds}
          roster={roster}
          onChange={saveRotTeam}
          onRoster={setRoster}
        >
          <StudentFile services={services} master={master} onSaved={() => { setRoster(loadResidents()); setPhones(loadPhones()); }} />
          {team && (
            <label className="flex min-h-6 items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" className="size-[18px] shrink-0" checked={showEveryone} onChange={(e) => setShowEveryone(e.target.checked)} />
              Offer everyone on the roster, not just this team
            </label>
          )}
        </RotationTeamCard>
      )}

      {scheduleNews && <section className="space-y-1.5 text-sm">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <CalendarDays className="h-3.5 w-3.5" /> From the master schedule{master?.away && ' and call calendars'}
        </div>
        {!master ? (
          <p className="text-muted-foreground">
            Load the program&apos;s master schedule export (.xlsx) and the team for each night fills in by itself.{' '}
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => xlsxInput.current?.click()}>Load it now</Button>
          </p>
        ) : !team ? (
          <p className="text-muted-foreground">{shortDate(dateIso)} is outside the master schedule ({shortDate(master.weeks[0])} to {shortDate(master.lastDay ?? lastSunday(master.weeks))}). Everyone on the roster is shown.</p>
        ) : (
          <>
            {team.onVacation.map((name) => awaySpans(master, name, dateIso, dateIso).slice(0, 1).map((span) => (
              <div key={name} className="space-y-0.5">
                <p className="font-medium">{name}</p>
                <CoverPicker name={name} pgy={master.people.find((p) => p.name === name)?.pgy ?? 0} span={span} service={service} master={master} covers={covers} onChange={setCovers} />
              </div>
            )))}
            {teamOnCall.length > 0 && (
              <p className="text-xs">
                <span className="text-muted-foreground">On call {shortDate(dateIso)}: </span>
                {teamOnCall.map((p) => `${p.name} (${p.call.join(', ')})`).join('; ')}
              </p>
            )}
            {today && today.callNotes.length > 0 && (
              <p className="text-xs text-[var(--soon)]">Call sheet: {today.callNotes.join(' ')}</p>
            )}
          </>
        )}
        {weekendCall && !weekendInEmail && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Weekend call for Fri {shortDate(weekendCall.friday)} is on the {weekendCall.fromCalendar ? 'call calendar' : 'call sheet'}.</span>
            {week.header?.weekendCall && <span className="text-[var(--soon)]">Friday&apos;s email says something different.</span>}
            <Button variant="outline" size="sm" onClick={putWeekendCall}>
              {week.header?.weekendCall ? 'Replace it with this' : <>Put it in Friday&apos;s email</>}
            </Button>
          </div>
        )}
      </section>}

      {pasting && (
        <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Paste the team&apos;s weekly email</h2>
          <p className="text-xs text-muted-foreground">
            The email the R4 sends each weekend with the on-call attendings, overnight PRN, rounding attendings, each day&apos;s pagers and ORs, and weekend call.
            It fills that week for {service.name}. Phone numbers are skipped; work email addresses are kept so Open in Outlook can fill in recipients.
          </p>
          <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={6} placeholder="Paste the whole email here" />
          {pasted.trim() && (
            parsedWeek ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="text-muted-foreground">
                  Week of {shortDate(parsedWeek.monday)}: {Object.keys(parsedWeek.days).length} days,{' '}
                  {Object.values(parsedWeek.days).reduce((n, d) => n + d.or.length, 0)} OR rooms,{' '}
                  {parsedWeek.header.onCall?.length ?? 0} call rows{parsedWeek.header.weekendCall ? ', weekend call' : ''}
                  {Object.keys(parsedWeek.addresses).length ? `, ${Object.keys(parsedWeek.addresses).length} email addresses` : ''}.
                </span>
                <Button size="sm" onClick={applyServiceEmail}>Fill that week</Button>
                {parsedWeek.weekAssumed && <p className="w-full font-medium text-[var(--soon)]">The email gives no dates, so next week is assumed. If that is wrong, add the date to the first day (&ldquo;Monday, 1/4&rdquo;).</p>}
              </div>
            ) : hasPatients ? <p className="text-sm font-medium text-[var(--soon)]">This looks like it has patients in it, so it was not read. For an OR schedule, use Paste from Epic on the OR line below.</p>
              : <p className="text-xs text-muted-foreground">No day headings like &quot;Mon 11/30&quot; found yet.</p>
          )}
        </section>
      )}

      {showRoster && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Roster</h2>
          <p className="text-xs text-muted-foreground">
            Residents come from the master schedule. Add students and PAs here, and set continuity clinic and regular days off.
            {' '}{roster.length} people: {roster.map((r) => `${r.name} ${personTag(r)}`).slice(0, 6).join(', ')}{roster.length > 6 ? '…' : ''}
          </p>
          <ScheduleRosterPanel onChange={setRoster} />
        </section>
      )}

      <NightlyPlanner
        rotationName={service.name}
        config={config}
        dateIso={dateIso}
        onDateChange={setDateIso}
        week={week}
        onWeekChange={setWeek}
        residents={people}
        unavailability={unavailability}
        onPerson={(id, p) => setRoster(updateResident(id, p))}
        onMarkOut={markOut}
        onClearOut={clearOut}
        teamIds={teamIds}
        allowedIds={allowedIds}
        onVacation={onVacation}
        cover={cover}
        weekList={weekList}
        weekendCallText={weekendText}
        standing={rotTeam?.standing}
        tonight={nextEmailDay(master, nextWorkday())}
        upBefore={upBefore}
        startWhole={startWhole}
        onAddDays={addDays}
      />
    </div>
  );
}
