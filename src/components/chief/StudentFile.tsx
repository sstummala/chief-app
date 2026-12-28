'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { localToday, loadResidents } from '@/lib/utils/schedule-builder';
import { dayRange, weekdayBack, weekdayFrom } from '@/lib/utils/team-list';
import { planStudentList, readStudentFile, saveStudentList, type StudentList, type StudentPlan } from '@/lib/utils/student-list';
import type { MasterSchedule } from '@/lib/utils/master-schedule';
import type { ChiefService } from '@/lib/utils/team-sync';

/** Reads the coordinator's student schedule and shows what it would add before anything is saved. */
export function StudentFile({ services, master, onSaved }: { services: ChiefService[]; master: MasterSchedule | null; onSaved: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<{ list: StudentList; plan: StudentPlan } | null>(null);
  const [problem, setProblem] = useState('');

  async function open(file: File | undefined) {
    if (!file) return;
    setFound(null);
    setProblem('');
    try {
      const list = await readStudentFile(file, localToday());
      if ('problem' in list) setProblem(list.problem);
      else setFound({ list, plan: planStudentList(list, services, master, loadResidents()) });
    } catch {
      setProblem('That file could not be read. It should be the .xlsx the coordinator sends.');
    }
  }

  function save() {
    if (!found) return;
    saveStudentList(found.list, found.plan);
    setFound(null);
    onSaved();
    toast.success('Saved. Students are on the team list for their dates.');
  }

  const numbers = found ? Object.keys(found.plan.phones).length : 0;
  const noNumber = found ? found.list.students.filter((s) => !s.phone).length : 0;
  const total = found ? new Set(found.list.stays.map((s) => s.name)).size : 0;

  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept=".xlsx,.xls" className="hidden" aria-label="Student schedule file" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} />
      <Button size="sm" variant="outline" onClick={() => input.current?.click()}><FileSpreadsheet className="h-4 w-4" />Load student schedule (.xlsx)</Button>
      {problem && <p role="alert" className="text-sm text-[var(--soon)]">{problem}</p>}
      {found && (
        <section aria-label="Student schedule preview" className="space-y-3 rounded-2xl border border-primary/30 bg-card p-4 text-sm">
          <h3 className="font-semibold">
            {found.list.start ? `${dayRange(found.list.start, found.list.end)}: ${total} student${total === 1 ? '' : 's'}` : 'Contact list only, no student dates'}
          </h3>
          {services.map((s) => {
            const on = found.plan.on.filter((x) => x.service === s.name).sort((a, b) => a.stay.start.localeCompare(b.stay.start));
            return on.length > 0 && (
              <div key={s.name}>
                <p className="font-medium">{s.name}</p>
                <ul className="text-muted-foreground">{on.map(({ stay }) => <li key={`${stay.name}${stay.start}`}>{dayRange(weekdayFrom(stay.start), weekdayBack(stay.end))} {stay.name}</li>)}</ul>
              </div>
            );
          })}
          <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
            {found.plan.elsewhere.length > 0 && <li>Weeks on {found.plan.elsewhere.join(', ')} are left out: not one of your services.</li>}
            {numbers > 0 && <li>{numbers} cell number{numbers === 1 ? '' : 's'} to add. They replace the ones saved for the same people.</li>}
            {noNumber > 0 && <li className="text-[var(--soon)]">{noNumber === found.list.students.length ? 'The file has no cell numbers for the students.' : `No cell number for ${noNumber} students.`} Type them on the team list.</li>}
            {found.plan.unmatched.length > 0 && <li className="text-[var(--soon)]">Not matched to the master schedule, so left out: {found.plan.unmatched.join(', ')}.</li>}
            {found.list.remarks.map((r) => <li key={r}>Also in the file: {r}</li>)}
          </ul>
          <div className="flex gap-2">
            <Button size="sm" onClick={save}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setFound(null)}>Cancel</Button>
          </div>
          <p className="text-xs text-muted-foreground">Read on this Mac only. Student ID numbers are not kept.</p>
        </section>
      )}
    </div>
  );
}
