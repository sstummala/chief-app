'use client';

import { useState } from 'react';
import { Users, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addResident, personTag, updateResident, type ScheduleResident } from '@/lib/utils/schedule-builder';
import { orderedMembers, type RotationTeam } from '@/lib/utils/rotation-team';
import { phoneOf, setPhone, withStint, type Phones } from '@/lib/utils/team-list';
import { KINDS, RegularDays, fieldsFor, kindLabel, scheduleNote, type Kind } from './ScheduleRosterPanel';

function shortDate(iso: string): string {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Who is on the team that day. Residents come from the master schedule by
 * themselves; she adds students and PAs, takes someone off, or sets clinic half
 * days and the repeating week. `team` carries only those changes. Closed, it is
 * one line, so the plan and the email stay near the top.
 */
export function RotationTeamCard({
  service, dateIso, team, memberIds, scheduleIds, roster, phones, onPhones, onChange, onRoster, children,
}: {
  service: string;
  /** The day shown. */
  dateIso: string;
  team: RotationTeam;
  /** Everyone on it that day. */
  memberIds: string[];
  /** Those who are there because the schedule says so. */
  scheduleIds: string[];
  roster: ScheduleResident[];
  phones: Phones;
  onPhones: (phones: Phones) => void;
  onChange: (team: RotationTeam) => void;
  onRoster: (roster: ScheduleResident[]) => void;
  /** More settings, shown when it is open. */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('MS');

  const edited = roster.find((r) => r.id === editing);
  const members = orderedMembers(memberIds, roster);
  const addable = roster.filter((r) => !memberIds.includes(r.id));
  const add = (id: string, from: ScheduleResident[] = roster) => {
    const r = from.find((x) => x.id === id);
    // A student gets dates (the block's, to change below); anyone else is on for the whole block.
    const student = r?.role === 'student' && !scheduleIds.includes(id);
    if (student) onRoster(updateResident(id, { stints: withStint(r, { service, start: team.start, end: team.end }) }));
    onChange({
      ...team,
      removedIds: (team.removedIds ?? []).filter((x) => x !== id),
      memberIds: student || scheduleIds.includes(id) ? team.memberIds : [...new Set([...team.memberIds, id])],
    });
  };
  const setStay = (r: ScheduleResident, start: string, end: string) => {
    const old = stayOf(r);
    const others = { stints: (r.stints ?? []).filter((s) => s.service !== service || s.start !== old.start) };
    onRoster(updateResident(r.id, { stints: withStint(others, { service, start, end: end < start ? start : end }) }));
    if (team.memberIds.includes(r.id)) onChange({ ...team, memberIds: team.memberIds.filter((x) => x !== r.id) });
  };
  const stayOf = (r: ScheduleResident) => r.stints?.find((s) => s.service === service && s.start <= dateIso && dateIso <= s.end) ?? { start: team.start, end: team.end };
  const takeOff = (id: string) => onChange({
    ...team,
    memberIds: team.memberIds.filter((x) => x !== id),
    removedIds: scheduleIds.includes(id) ? [...new Set([...(team.removedIds ?? []), id])] : team.removedIds,
  });

  function addNew(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const { pgyLevel, role } = fieldsFor(kind);
    const updated = addResident(n, pgyLevel, { role });
    onRoster(updated);
    add(updated[updated.length - 1].id, updated);
    setName('');
  }

  if (!open) {
    return (
      <section className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-2.5 text-sm shadow-sm">
        <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Team</span>{' '}
          {members.length
            ? members.map((r) => `${r.name} (${personTag(r)})`).join(', ')
            : <span className="text-muted-foreground">Nobody on the schedule for this day.</span>}
        </p>
        <Button size="sm" variant="outline" className="shrink-0" aria-expanded={false} onClick={() => setOpen(true)}>Edit team</Button>
      </section>
    );
  }

  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Users className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-base font-semibold">{service} team</h2>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <input type="date" aria-label="Team starts" value={team.start} onChange={(e) => e.target.value && onChange({ ...team, start: e.target.value })} className="h-6 rounded border border-input bg-transparent px-1 text-xs text-foreground" />
          to
          <input type="date" aria-label="Team ends" value={team.end} onChange={(e) => e.target.value && onChange({ ...team, end: e.target.value })} className="h-7 rounded border border-input bg-transparent px-1 text-xs text-foreground" />
        </span>
        <Button size="sm" variant="outline" className="ml-auto" aria-expanded onClick={() => setOpen(false)}>Done</Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {members.map((r) => (
          <span key={r.id} className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 text-xs text-primary">
            <button type="button" onClick={() => setEditing(editing === r.id ? null : r.id)} className="min-h-7 py-1 pl-2.5 pr-1 hover:underline" title="Cell number, dates, clinic half day and days off">
              {r.name} ({personTag(r)}){scheduleNote(r) ? ` · ${scheduleNote(r)}` : ''}
            </button>
            <button type="button" aria-label={`Take ${r.name} off the team`} onClick={() => takeOff(r.id)} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-primary/15">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {members.length === 0 && <span className="text-xs text-muted-foreground">Nobody on the schedule for this day.</span>}
      </div>
      {edited && (
        <div className="space-y-1.5 rounded-lg border border-border p-2.5">
          <p className="text-xs font-medium">{edited.name}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
            <label className="flex items-center gap-1.5">
              Cell
              <Input key={edited.id} type="tel" defaultValue={phoneOf(edited.name, phones) ?? ''} onBlur={(e) => onPhones(setPhone(edited.name, e.target.value))} placeholder="Cell number" className="h-7 w-36 text-xs text-foreground" />
            </label>
            {edited.role === 'student' && (
              <span className="flex items-center gap-1.5">
                Here
                <input type="date" aria-label={`${edited.name} starts`} value={stayOf(edited).start} onChange={(e) => e.target.value && setStay(edited, e.target.value, stayOf(edited).end)} className="h-7 rounded border border-input bg-transparent px-1 text-xs text-foreground" />
                to
                <input type="date" aria-label={`${edited.name} ends`} value={stayOf(edited).end} onChange={(e) => e.target.value && setStay(edited, stayOf(edited).start, e.target.value)} className="h-7 rounded border border-input bg-transparent px-1 text-xs text-foreground" />
              </span>
            )}
          </div>
          <RegularDays r={edited} onChange={(p) => onRoster(updateResident(edited.id, p))} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
        {addable.length > 0 && (
          <select aria-label="Add from the roster" value="" onChange={(e) => e.target.value && add(e.target.value)} className="h-7 rounded-md border border-dashed border-input bg-transparent px-1 text-xs text-muted-foreground">
            <option value="">+ add from roster</option>
            {addable.map((r) => <option key={r.id} value={r.id}>{r.name} ({personTag(r)})</option>)}
          </select>
        )}
        <form onSubmit={addNew} className="flex items-center gap-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New name (student, PA…)" className="h-7 w-44 text-xs" />
          <select aria-label="Role" value={String(kind)} onChange={(e) => setKind((/^\d$/.test(e.target.value) ? Number(e.target.value) : e.target.value) as Kind)} className="h-7 rounded-md border border-input bg-transparent px-1 text-xs">
            {KINDS.map((k) => <option key={String(k)} value={String(k)}>{kindLabel(k)}</option>)}
          </select>
          <Button type="submit" size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={!name.trim()}><Plus className="h-3 w-3" />Add</Button>
        </form>
      </div>
      <div className="grid gap-1 pt-1 sm:grid-cols-5">
        {[1, 2, 3, 4, 5].map((d) => (
          <label key={d} className="flex items-center gap-1 text-xs text-muted-foreground sm:flex-col sm:items-start">
            <span className="w-8 shrink-0 sm:w-auto">Every {['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'][d]}</span>
            <Input
              value={team.standing?.[d] ?? ''}
              onChange={(e) => onChange({ ...team, standing: { ...(team.standing ?? {}), [d]: e.target.value } })}
              placeholder={d === 4 ? 'Didactics PM' : d === 3 ? 'Pre-op 0700' : ''}
              className="h-7 text-xs"
            />
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Residents come from the master schedule and change with it. Anyone you add stays from {shortDate(team.start)} to {shortDate(team.end)}; a student&apos;s dates can be changed. Tap a name for their cell number, dates, clinic half day and days off; the last two and the Every lines go into each day&apos;s email by themselves.</p>
      {children}
    </section>
  );
}
