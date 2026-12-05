'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FolderInput, Mail, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/chief/PageHeader';
import { NightlyPlanner } from '@/components/chief/NightlyPlanner';
import { ScheduleRosterPanel } from '@/components/chief/ScheduleRosterPanel';
import {
  addResident, clearUnavailable, loadAllConfigs, loadResidents, loadRotationConfig, loadUnavailability, loadWeekSchedule,
  mondayOf, nextWorkday, saveWeekSchedule, setUnavailable, personTag,
  type RotationScheduleConfig, type ScheduleResident, type UnavailabilityStore, type WeekSchedule,
} from '@/lib/utils/schedule-builder';
import {
  loadMasterSchedule, readMasterScheduleFile, saveMasterSchedule, teamOn, weekendCallFor, type MasterSchedule,
} from '@/lib/utils/master-schedule';
import { chiefServices, missingFromRoster, plannerPeople } from '@/lib/utils/team-sync';
import { backupEntries, makeBackup } from '@/lib/utils/backup';
import { STORAGE_KEYS } from '@/lib/utils/storage-keys';

function shortDate(dateIso: string): string {
  return new Date(dateIso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function shiftDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  const xlsxInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);

  const services = useMemo(() => chiefServices(savedNames), [savedNames]);
  const service = services.find((s) => s.name === serviceName) ?? services[0];

  // Everything lives in this browser; read it once mounted.
  useEffect(() => {
    setRoster(loadResidents());
    setUnavailabilityState(loadUnavailability());
    setMaster(loadMasterSchedule());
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

  const savedPlanJson = week && dateIso ? JSON.stringify(week.dayPlans?.[dateIso] ?? {}) : '';
  const people = useMemo(
    () => plannerPeople(roster, showEveryone ? null : team?.team ?? null, savedPlanJson),
    [roster, team, showEveryone, savedPlanJson],
  );

  const weekendCall = master && dateIso ? weekendCallFor(master, dateIso) : null;
  const weekendText = weekendCall?.lines.join('\n') ?? '';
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

  if (!mounted || !service || !config || !week) return null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Nightly plan"
        icon={Mail}
        description={`Tomorrow's assignments for ${service.name}, written as the email you send.`}
        more={[
          { label: master ? 'Replace master schedule (.xlsx)' : 'Load master schedule (.xlsx)', icon: FileSpreadsheet, onClick: () => xlsxInput.current?.click() },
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
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Button variant="outline" size="sm" onClick={() => setDateIso(shiftDays(dateIso, -7))} aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></Button>
          <input
            type="date"
            value={dateIso}
            onChange={(e) => e.target.value && setDateIso(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            aria-label="Day to plan"
          />
          <Button variant="outline" size="sm" onClick={() => setDateIso(shiftDays(dateIso, 7))} aria-label="Next week"><ChevronRight className="h-4 w-4" /></Button>
          {dateIso !== nextWorkday() && (
            <Button variant="ghost" size="sm" onClick={() => setDateIso(nextWorkday())}>Next workday</Button>
          )}
        </div>
      </PageHeader>

      <input ref={xlsxInput} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { onMasterFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={backupInput} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { onBackupFile(e.target.files?.[0]); e.target.value = ''; }} />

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
          <p className="text-muted-foreground">{shortDate(dateIso)} is outside the master schedule ({shortDate(master.weeks[0])} to {shortDate(master.weeks[master.weeks.length - 1])}). Everyone on the roster is shown.</p>
        ) : (
          <>
            <p>
              <span className="text-muted-foreground">{service.masterRotations.join(' / ')} team, week of {shortDate(mondayOf(dateIso))}: </span>
              {team.team.length ? team.team.map((t) => `${t.name} (R${t.pgy})`).join(', ') : 'nobody listed'}
              {team.onVacation.length > 0 && <span className="text-amber-600 dark:text-amber-400"> · On vacation: {team.onVacation.join(', ')}</span>}
            </p>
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
      />
    </div>
  );
}
