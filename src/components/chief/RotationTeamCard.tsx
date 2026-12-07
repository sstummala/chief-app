'use client';

import { useState } from 'react';
import { Users, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addResident, personTag, updateResident, type ScheduleResident } from '@/lib/utils/schedule-builder';
import { orderedMembers, type RotationTeam } from '@/lib/utils/rotation-team';
import { KINDS, RegularDays, fieldsFor, kindLabel, scheduleNote, type Kind } from './ScheduleRosterPanel';

function shortDate(iso: string): string {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * "Team for this rotation" (2026-12-07): enter the R4/R3/R2/R1, students and PAs
 * once, with their clinic half day and days off; every day of the rotation then
 * offers just them. Starts from the master schedule block when there is one.
 */
export function RotationTeamCard({
  service, team, roster, suggestion, onStart, onChange, onRoster,
}: {
  service: string;
  team: RotationTeam | undefined;
  roster: ScheduleResident[];
  /** What starting now would give (master schedule block, or empty four weeks). */
  suggestion: RotationTeam;
  onStart: () => void;
  onChange: (team: RotationTeam) => void;
  onRoster: (roster: ScheduleResident[]) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('MS');

  if (!team) {
    const names = suggestion.memberIds.map((id) => roster.find((r) => r.id === id)).filter((r): r is ScheduleResident => !!r);
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 p-4 text-sm">
        <Users className="h-4 w-4 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">Set the {service} team once for the rotation</p>
          <p className="text-xs text-muted-foreground">
            {names.length
              ? `${shortDate(suggestion.start)}–${shortDate(suggestion.end)} from the master schedule: ${names.map((r) => `${r.name} (${personTag(r)})`).join(', ')}. Add students and PAs after.`
              : `${shortDate(suggestion.start)}–${shortDate(suggestion.end)}. Add the residents, students and PAs; each day then offers just them.`}
          </p>
        </div>
        <Button size="sm" onClick={onStart}>Set the team</Button>
      </section>
    );
  }

  const members = orderedMembers(team, roster);
  const addable = roster.filter((r) => !team.memberIds.includes(r.id));
  const add = (id: string) => onChange({ ...team, memberIds: [...team.memberIds, id] });

  function addNew(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const { pgyLevel, role } = fieldsFor(kind);
    const updated = addResident(n, pgyLevel, { role });
    onRoster(updated);
    add(updated[updated.length - 1].id);
    setName('');
  }

  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Users className="h-4 w-4 text-muted-foreground" />
        <h2 className="font-semibold">{service} team</h2>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          <input type="date" aria-label="Team starts" value={team.start} onChange={(e) => e.target.value && onChange({ ...team, start: e.target.value })} className="h-6 rounded border border-input bg-transparent px-1 text-xs text-foreground" />
          to
          <input type="date" aria-label="Team ends" value={team.end} onChange={(e) => e.target.value && onChange({ ...team, end: e.target.value })} className="h-6 rounded border border-input bg-transparent px-1 text-xs text-foreground" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {members.map((r) => (
          <span key={r.id} className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 text-xs text-primary">
            <button type="button" onClick={() => setEditing(editing === r.id ? null : r.id)} className="py-0.5 pl-2 pr-1 hover:underline" title="Clinic half day and days off">
              {r.name} ({personTag(r)}){scheduleNote(r) ? ` · ${scheduleNote(r)}` : ''}
            </button>
            <button type="button" aria-label={`Take ${r.name} off the team`} onClick={() => onChange({ ...team, memberIds: team.memberIds.filter((x) => x !== r.id) })} className="rounded-full p-0.5 pr-1.5 hover:bg-primary/15">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {members.length === 0 && <span className="text-xs text-muted-foreground">Nobody yet.</span>}
      </div>
      {editing && roster.find((r) => r.id === editing) && (
        <RegularDays r={roster.find((r) => r.id === editing)!} onChange={(p) => onRoster(updateResident(editing, p))} />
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
      <p className="text-xs text-muted-foreground">Every day from {shortDate(team.start)} to {shortDate(team.end)} offers just these people. Tap a name for their clinic half day and days off; those and the Every lines go into each day&apos;s email by themselves.</p>
    </section>
  );
}
