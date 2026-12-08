'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardPaste, Download, FileSpreadsheet, FolderInput, Mail, Users } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { parseServiceEmail } from '@/lib/utils/service-email';
import { loadAddressBook, saveAddressBook } from '@/lib/utils/outlook';
import { isEmptyPlan, servicesOf, sundayCallIds } from '@/lib/utils/nightly-plan';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/chief/PageHeader';
import { NightlyPlanner } from '@/components/chief/NightlyPlanner';
import { ScheduleRosterPanel } from '@/components/chief/ScheduleRosterPanel';
import { RotationTeamCard } from '@/components/chief/RotationTeamCard';
import { loadRotationTeams, saveRotationTeams, startTeam, teamFor, upsertTeam, type RotationTeam } from '@/lib/utils/rotation-team';
import { blocksFor } from '@/lib/utils/chief-emails';
import {
  addResident, clearUnavailable, loadAllConfigs, loadResidents, loadRotationConfig, loadUnavailability, loadWeekSchedule,
  mondayOf, nextWorkday, saveWeekSchedule, setUnavailable, personTag,
  type RotationScheduleConfig, type ScheduleResident, type UnavailabilityStore, type WeekSchedule,
} from '@/lib/utils/schedule-builder';
import {
  dayRoster, loadMasterSchedule, loadSeedMasterIfNeeded, readMasterScheduleFile, sameName, saveMasterSchedule, teamOn, weekendCallFor, type MasterSchedule,
} from '@/lib/utils/master-schedule';
import { chiefServices, missingFromRoster, plannerPeople } from '@/lib/utils/team-sync';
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
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [rotationTeams, setRotationTeams] = useState<RotationTeam[]>([]);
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
    loadSeedMasterIfNeeded().then((m) => { if (m) setMaster(m); });
    setSavedNames(Object.keys(loadAllConfigs()));
    setServiceName(localStorage.getItem(STORAGE_KEYS.SELECTED_SERVICE) ?? '');
    setDateIso(nextWorkday());
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !service || !dateIso) return;
    setConfig(loadRotationConfig(service.name));
    setWeek(loadWeekSchedule(service.name, mondayOf(dateIso)));
  }, [mounted, service, dateIso]);

  const team = useMemo(
    () => (master && service && dateIso ? teamOn(master, dateIso, service.masterRotations) : null),
    [master, service, dateIso],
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

  // The team she set for this rotation wins over the master schedule's week-by-week team.
  const rotTeam = service && dateIso ? teamFor(rotationTeams, service.name, dateIso) : undefined;
  const suggestion = useMemo(() => {
    if (!service || !dateIso) return null;
    const block = master ? blocksFor(master, service).find((b) => b.start <= dateIso && dateIso <= b.end) : null;
    return startTeam(service.name, dateIso, roster, block);
  }, [master, service, dateIso, roster]);

  function saveRotTeam(t: RotationTeam) {
    const next = upsertTeam(rotationTeams, t);
    saveRotationTeams(next);
    setRotationTeams(next);
  }

  const savedPlanJson = week && dateIso ? JSON.stringify(week.dayPlans?.[dateIso] ?? {}) : '';
  const people = useMemo(
    () => (rotTeam && !showEveryone
      ? roster.filter((r) => rotTeam.memberIds.includes(r.id) || savedPlanJson.includes(r.id))
      : plannerPeople(roster, showEveryone ? null : team?.team ?? null, savedPlanJson)),
    [roster, team, rotTeam, showEveryone, savedPlanJson],
  );

  // This week's team as roster ids, and who may be carried into a new day (team + students + PAs).
  const teamIds = useMemo(
    () => (rotTeam
      ? roster.filter((r) => rotTeam.memberIds.includes(r.id) && (!r.role || r.role === 'resident')).map((r) => r.id)
      : team ? roster.filter((r) => team.team.some((t) => sameName(t.name, r.name))).map((r) => r.id) : []),
    [team, rotTeam, roster],
  );
  const allowedIds = useMemo(
    () => (rotTeam ? new Set(rotTeam.memberIds) : team ? new Set(plannerPeople(roster, team.team, '').map((r) => r.id)) : undefined),
    [team, rotTeam, roster],
  );
  const onVacation = useMemo(() => team?.onVacation ?? [], [team]);

  const weekendCall = master && dateIso ? weekendCallFor(master, dateIso) : null;
  // This team's people with a call shift on this day (Fri/Sun, Sat/Mon), and the sheet's holiday note.
  const today = useMemo(() => (master && dateIso ? dayRoster(master, dateIso) : null), [master, dateIso]);
  const teamOnCall = today && team
    ? today.people.filter((p) => p.call.length && (team.team.some((t) => sameName(t.name, p.name)) || team.onVacation.some((v) => sameName(v, p.name))))
    : [];
  const weekendText = weekendCall?.lines.join('\n') ?? '';
  // Monday: whoever had Sunday call is post-call.
  const postCallIds = useMemo(() => {
    if (!master || !dateIso || new Date(dateIso + 'T12:00:00').getDay() !== 1) return [];
    const fri = new Date(dateIso + 'T12:00:00');
    fri.setDate(fri.getDate() - 3);
    const iso = `${fri.getFullYear()}-${String(fri.getMonth() + 1).padStart(2, '0')}-${String(fri.getDate()).padStart(2, '0')}`;
    return sundayCallIds(weekendCallFor(master, iso)?.lines ?? [], roster);
  }, [master, dateIso, roster]);
  const weekendInEmail = !!week?.header?.weekendCall && week.header.weekendCall === weekendText;

  function chooseService(name: string) {
    setServiceName(name);
    localStorage.setItem(STORAGE_KEYS.SELECTED_SERVICE, name);
  }

  function putWeekendCall() {
    if (!week || !weekendText) return;
    const updated = { ...week, header: { ...(week.header ?? {}), weekendCall: weekendText } };
    saveWeekSchedule(updated);
    setWeek(updated);
    toast.success("Weekend call added. It prints in Friday's email.");
  }

  async function onMasterFile(file: File | undefined) {
    if (!file) return;
    try {
      const parsed = await readMasterScheduleFile(file);
      saveMasterSchedule(parsed);
      setMaster(parsed);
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
    a.download = `chief-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const markOut = useCallback((id: string) => setUnavailabilityState(setUnavailable(id, dateIso)), [dateIso]);
  const clearOut = useCallback((id: string) => setUnavailabilityState(clearUnavailable(id, dateIso)), [dateIso]);

  // The weekly email the team sends (e.g. "IHC Gyn 11/4-12/30"): fills the week for this service.
  const parsedWeek = useMemo(() => {
    if (!pasted.trim() || !config) return null;
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return parseServiceEmail(pasted, roster, servicesOf(config), todayIso);
  }, [pasted, roster, config]);

  function applyServiceEmail() {
    if (!parsedWeek || !service) return;
    const target = loadWeekSchedule(service.name, parsedWeek.monday);
    const replacing = Object.keys(parsedWeek.days).filter((d) => target.dayPlans?.[d] && !isEmptyPlan(target.dayPlans[d]));
    if (replacing.length && !window.confirm(`Replace the plans already saved for ${replacing.length} day${replacing.length === 1 ? '' : 's'} that week?`)) return;
    const updated = {
      ...target,
      header: { ...(target.header ?? {}), ...parsedWeek.header },
      dayPlans: { ...(target.dayPlans ?? {}), ...parsedWeek.days },
    };
    saveWeekSchedule(updated);
    saveAddressBook({ ...loadAddressBook(), ...parsedWeek.addresses });
    const first = Object.keys(parsedWeek.days).sort()[0];
    if (mondayOf(dateIso) === parsedWeek.monday) setWeek(updated);
    setDateIso(first);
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

      {suggestion && (
        <RotationTeamCard
          service={service.name}
          team={rotTeam}
          roster={roster}
          suggestion={suggestion}
          onStart={() => saveRotTeam(suggestion)}
          onChange={saveRotTeam}
          onRoster={setRoster}
        />
      )}

      <section className="space-y-1.5 text-sm">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <CalendarDays className="h-3.5 w-3.5" /> From the master schedule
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
            <p>
              <span className="text-muted-foreground">{service.masterRotations.join(' / ')} team, week of {shortDate(mondayOf(dateIso))}: </span>
              {team.team.length ? team.team.map((t) => `${t.name} (R${t.pgy})`).join(', ') : 'nobody listed'}
              {team.onVacation.length > 0 && <span className="text-amber-600 dark:text-amber-400"> · On vacation: {team.onVacation.join(', ')}</span>}
            </p>
            {teamOnCall.length > 0 && (
              <p className="text-xs">
                <span className="text-muted-foreground">On call {shortDate(dateIso)}: </span>
                {teamOnCall.map((p) => `${p.name} (${p.call.join(', ')})`).join('; ')}
              </p>
            )}
            {today && today.callNotes.length > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">Call sheet: {today.callNotes.join(' ')}</p>
            )}
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={showEveryone} onChange={(e) => setShowEveryone(e.target.checked)} />
              Offer everyone on the roster, not just this team
            </label>
          </>
        )}
        {weekendCall && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Weekend call for Fri {shortDate(weekendCall.friday)} is on the call sheet.</span>
            {weekendInEmail
              ? <span className="text-primary">It is in Friday&apos;s email.</span>
              : <Button variant="outline" size="sm" className="h-6 text-xs" onClick={putWeekendCall}>Put it in Friday&apos;s email</Button>}
          </div>
        )}
      </section>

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
              </div>
            ) : <p className="text-xs text-muted-foreground">No day headings like &quot;Mon 11/30&quot; found yet.</p>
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
        onMarkOut={markOut}
        onClearOut={clearOut}
        teamIds={teamIds}
        allowedIds={allowedIds}
        onVacation={onVacation}
        weekendCallText={weekendText}
        standing={rotTeam?.standing}
        postCallIds={postCallIds}
      />
    </div>
  );
}
