'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Trash2, Plus } from 'lucide-react';
import {
  loadResidents,
  addResident,
  removeResident,
  updateResident,
  clinicDaysOf,
  type ClinicDay,
  type ScheduleResident,
} from '@/lib/utils/schedule-builder';

export type Kind = 1 | 2 | 3 | 4 | 'MS' | 'PA';
export const KINDS: Kind[] = [4, 3, 2, 1, 'MS', 'PA'];
const WEEKDAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

function kindOf(r: ScheduleResident): Kind {
  if (r.role === 'student') return 'MS';
  if (r.role === 'pa') return 'PA';
  return r.pgyLevel;
}

export function kindLabel(k: Kind): string {
  return typeof k === 'number' ? `R${k}` : k;
}

export function fieldsFor(k: Kind): Pick<ScheduleResident, 'pgyLevel' | 'role'> {
  if (k === 'MS') return { pgyLevel: 1, role: 'student' };
  if (k === 'PA') return { pgyLevel: 1, role: 'pa' };
  return { pgyLevel: k, role: 'resident' };
}

/** "Tue AM, Wed PM clinic · off Fri" — what the planner works around for this person. */
export function scheduleNote(r: ScheduleResident): string {
  const clinics = clinicDaysOf(r);
  return [
    clinics.length ? `${clinics.map((c) => `${WEEKDAY_SHORT[c.weekday]} ${c.half}`).join(', ')} clinic` : '',
    r.offWeekdays?.length ? `off ${r.offWeekdays.map((d) => WEEKDAY_SHORT[d]).join(', ')}` : '',
  ].filter(Boolean).join(' · ');
}

/** Recurring clinic half days (as many as needed) and regular days off, edited inline on a roster row. */
export function RegularDays({ r, onChange }: { r: ScheduleResident; onChange: (patch: Partial<ScheduleResident>) => void }) {
  const clinics = clinicDaysOf(r);
  const has = (d: number, h: 'AM' | 'PM') => clinics.some((c) => c.weekday === d && c.half === h);
  const flip = (d: ClinicDay['weekday'], h: 'AM' | 'PM') => {
    const next = has(d, h) ? clinics.filter((c) => !(c.weekday === d && c.half === h)) : [...clinics, { weekday: d, half: h }];
    // Everything moves to clinicDays; the older single entry is cleared.
    onChange({ continuity: undefined, clinicDays: next.length ? clinicDaysOf({ clinicDays: next }) : undefined });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1.5 text-xs text-muted-foreground">
      <span className="flex flex-wrap items-center gap-1">
        Clinic every week
        {([1, 2, 3, 4, 5] as const).flatMap((d) => (['AM', 'PM'] as const).map((h) => {
          const on = has(d, h);
          return (
            <button
              key={`${d}-${h}`}
              type="button"
              aria-pressed={on}
              onClick={() => flip(d, h)}
              className={'rounded border px-1.5 py-0.5 ' + (on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:text-foreground')}
            >
              {WEEKDAY_SHORT[d]} {h}
            </button>
          );
        }))}
      </span>
      <span className="flex items-center gap-1">
        Off
        {[1, 2, 3, 4, 5].map((d) => {
          const on = r.offWeekdays?.includes(d) ?? false;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ offWeekdays: on ? r.offWeekdays!.filter((x) => x !== d) : [...(r.offWeekdays ?? []), d] })}
              className={'rounded border px-1.5 py-0.5 ' + (on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:text-foreground')}
            >
              {WEEKDAY_SHORT[d]}
            </button>
          );
        })}
      </span>
    </div>
  );
}

export function ScheduleRosterPanel({ onChange }: { onChange?: (r: ScheduleResident[]) => void }) {
  const [residents, setResidents] = useState<ScheduleResident[]>([]);
  const [mounted, setMounted] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>(1);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadResidents();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResidents(loaded);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  function commit(updated: ScheduleResident[]) {
    setResidents(updated);
    onChange?.(updated);
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { pgyLevel, role } = fieldsFor(kind);
    commit(addResident(name.trim(), pgyLevel, { role }));
    setName(''); setKind(1); setAdding(false);
  }

  if (!mounted) return null;

  const groups = KINDS.map((k) => ({ k, people: residents.filter((r) => kindOf(r) === k) })).filter((g) => g.people.length > 0);

  return (
    <div className="space-y-3">
      {adding && (
        <form onSubmit={handleAdd} className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
          <Input
            placeholder="Name as it should read in the email, e.g. Elm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-8 text-sm"
            autoFocus
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {KINDS.map((k) => (
              <button
                key={kindLabel(k)}
                type="button"
                onClick={() => setKind(k)}
                className={
                  'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ' +
                  (kind === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground')
                }
              >
                {kindLabel(k)}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!name.trim()} className="h-7 text-xs">Add</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)} className="h-7 text-xs">Cancel</Button>
          </div>
        </form>
      )}

      {residents.length === 0 && !adding && (
        <p className="text-xs text-muted-foreground">No one yet. Add your residents, students and PA.</p>
      )}

      {groups.map(({ k, people }) => (
        <div key={kindLabel(k)} className="space-y-1.5">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{kindLabel(k)}</p>
          {people.map((r) => (
            <div key={r.id} className="rounded-lg border border-border/50 px-3 py-1.5">
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setEditing(editing === r.id ? null : r.id)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm">{r.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{scheduleNote(r) || 'Set clinic days or days off'}</span>
                </button>
                <button onClick={() => commit(removeResident(r.id))} title="Remove from roster" className="shrink-0 text-muted-foreground transition-colors hover:text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {editing === r.id && <RegularDays r={r} onChange={(p) => commit(updateResident(r.id, p))} />}
            </div>
          ))}
        </div>
      ))}

      {!adding && (
        <Button size="sm" variant="outline" onClick={() => setAdding(true)} className="h-7 gap-1 text-xs">
          <Plus className="h-3.5 w-3.5" />Add person
        </Button>
      )}
    </div>
  );
}
