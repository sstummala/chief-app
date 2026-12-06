'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, BookOpen, CalendarCheck, CalendarPlus, ChevronDown, ChevronRight, Copy, Mail, Plus, Scale, X } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/chief/PageHeader';
import { loadAllConfigs, loadAllWeeks, loadResidents, nextWorkday } from '@/lib/utils/schedule-builder';
import { loadMasterSchedule } from '@/lib/utils/master-schedule';
import { loadConferences } from '@/lib/utils/conferences';
import { loadDone, loadMyName, loadTemplates, saveDone, saveMyName, type PrepDone } from '@/lib/utils/conference-prep';
import { loadEmailSettings, mondayOfIso, teachingTopic } from '@/lib/utils/chief-emails';
import { balance, scheduleConflicts } from '@/lib/utils/schedule-checks';
import { calendarFile } from '@/lib/utils/ics';
import { teamOn } from '@/lib/utils/master-schedule';
import { chiefServices } from '@/lib/utils/team-sync';
import { loadTodos, parseQuickAdd, saveTodos } from '@/lib/utils/todos';
import { buildWeek, loadTodoDone, saveTodoDone, upcoming, type TodoDone, type TodoItem, type WeekInput } from '@/lib/utils/this-week';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const dayLabel = (iso: string, today: string) => {
  if (iso === today) return 'Today';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
};

const TAG: Record<TodoItem['source'], string> = { conference: 'Conference', eval: 'Eval', email: 'Email', todo: 'To-do' };

function Row({ item, today, onToggle, onDelete }: { item: TodoItem; today: string; onToggle: () => void; onDelete?: () => void }) {
  const overdue = !item.done && item.due < today;
  async function copy() {
    if (!item.email) return;
    await navigator.clipboard.writeText(item.email.body);
    toast.success('Copied. Paste it into Outlook.');
  }
  return (
    <li className="flex items-start gap-3 py-2.5">
      <input type="checkbox" checked={item.done} onChange={onToggle} className="mt-1 h-4 w-4 shrink-0 accent-primary" aria-label="Done" />
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm', item.done && 'text-muted-foreground line-through')}>{item.text}</p>
        <p className="text-xs text-muted-foreground">
          <span className={cn(overdue && 'font-medium text-destructive')}>{overdue ? `Overdue, ${dayLabel(item.due, today)}` : dayLabel(item.due, today)}</span>
          {' · '}{item.person ? `Follow-up with ${item.person}` : TAG[item.source]}
        </p>
      </div>
      {item.email && !item.done && (
        <div className="flex shrink-0 gap-1">
          <Button size="sm" variant="outline" onClick={copy}><Copy className="h-3.5 w-3.5" />Copy</Button>
          <a
            href={`mailto:?subject=${encodeURIComponent(item.email.subject)}&body=${encodeURIComponent(item.email.body)}`}
            className={buttonVariants({ size: 'sm', variant: 'ghost' })}
            title="Open in your mail app"
          >
            <Mail className="h-3.5 w-3.5" />
          </a>
        </div>
      )}
      {onDelete && (
        <Button size="icon-sm" variant="ghost" onClick={onDelete} aria-label="Delete" title="Delete">
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </li>
  );
}

export default function ThisWeekPage() {
  const [input, setInput] = useState<WeekInput | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [showLater, setShowLater] = useState(false);
  const [quick, setQuick] = useState('');
  const [showBalance, setShowBalance] = useState(false);

  useEffect(() => {
    setInput({
      today: todayIso(),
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
    });
  }, []);

  const week = useMemo(() => (input ? buildWeek(input) : null), [input]);
  const conflicts = useMemo(() => (input ? scheduleConflicts(input.master, input.conferences, input.today) : []), [input]);
  const bal = useMemo(() => (input ? balance(input.master, input.conferences) : { rows: [], flags: [] }), [input]);
  if (!input || !week) return null;

  const in4Weeks = new Date(Date.parse(input.today + 'T12:00:00Z') + 28 * 86400000).toISOString().slice(0, 10);
  const soonConflicts = conflicts.filter((c) => c.date <= in4Weeks);
  const teaching = input.services
    .filter((s) => !input.master || (teamOn(input.master, mondayOfIso(input.today), s.masterRotations)?.team.length ?? 0) > 0)
    .map((s) => ({ service: s.name, topic: teachingTopic(input.emailSettings, s.name, input.today) }))
    .filter((t): t is { service: string; topic: string } => !!t.topic);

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

  function addQuick() {
    if (!input) return;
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

  const tomorrow = nextWorkday();
  const open = week.now.filter((i) => !i.done).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="This week"
        icon={CalendarCheck}
        description={open ? `${open} thing${open === 1 ? '' : 's'} to do in the next 7 days.` : 'Nothing due in the next 7 days.'}
        primary={
          <Link href="/nightly" className={buttonVariants({ size: 'sm' })}>
            <Mail className="h-4 w-4" />Tonight&apos;s email ({dayLabel(tomorrow, '')})
          </Link>
        }
        more={[
          { label: 'Download calendar file (Google Calendar)', icon: CalendarPlus, onClick: downloadCalendar },
          { label: 'Edit teaching topics', icon: BookOpen, href: '/emails' },
        ]}
      />

      {(soonConflicts.length > 0 || bal.flags.length > 0 || teaching.length > 0) && (
        <section className="space-y-1.5 rounded-lg border border-border bg-card p-3 text-sm">
          {teaching.map((t) => (
            <p key={t.service} className="flex gap-2"><BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><span className="text-muted-foreground">Teach on {t.service}:</span> {t.topic}</span></p>
          ))}
          {soonConflicts.map((c, i) => (
            <p key={`c${i}`} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />{c.text}</p>
          ))}
          {bal.flags.map((f, i) => (
            <p key={`b${i}`} className="flex gap-2"><Scale className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />{f.text}</p>
          ))}
        </section>
      )}

      {!input.myName && (
        <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
          <span className="text-muted-foreground">Your name as it appears on the master schedule:</span>
          <Input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} className="h-8 w-48" placeholder="e.g. Tummala" />
          <Button size="sm" type="submit" disabled={!nameDraft.trim()}>Save</Button>
        </form>
      )}
      {!input.master && (
        <p className="text-sm text-muted-foreground">
          Load the master schedule once (Nightly plan, ⋯ menu) and your evals and start-of-rotation emails will appear here.
        </p>
      )}

      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addQuick(); }}>
        <Input
          value={quick}
          onChange={(e) => setQuick(e.target.value)}
          placeholder="Add a to-do, e.g. Check in with Alder about feedback fri"
          aria-label="Add a to-do"
        />
        <Button type="submit" variant="outline" disabled={!quick.trim()}><Plus className="h-4 w-4" />Add</Button>
      </form>

      {week.now.length > 0 ? (
        <ul className="divide-y divide-border">
          {week.now.map((i) => <Row key={i.key} item={i} today={input.today} onToggle={() => toggle(i)} onDelete={i.source === 'todo' ? () => remove(i) : undefined} />)}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">You&apos;re clear for the next 7 days.</p>
      )}

      {week.comingUp.length > 0 && (
        <section>
          <button onClick={() => setShowLater((v) => !v)} className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
            {showLater ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            Coming up ({week.comingUp.length})
          </button>
          {showLater && (
            <ul className="divide-y divide-border">
              {week.comingUp.map((i) => <Row key={i.key} item={i} today={input.today} onToggle={() => toggle(i)} onDelete={i.source === 'todo' ? () => remove(i) : undefined} />)}
            </ul>
          )}
        </section>
      )}

      {bal.rows.length > 0 && (
        <section>
          <button onClick={() => setShowBalance((v) => !v)} className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
            {showBalance ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            Balance: calls and presentations per resident{conflicts.length > soonConflicts.length ? `, and ${conflicts.length - soonConflicts.length} later conflicts` : ""}
          </button>
          {showBalance && (
            <table className="mt-2 w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="py-1 font-medium">Resident</th><th className="font-medium">Class</th><th className="font-medium">Weekend calls</th><th className="font-medium">Presentations</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bal.rows.map((r) => (
                  <tr key={r.name} className={cn(bal.flags.some((f) => f.name === r.name) && 'font-medium')}>
                    <td className="py-1">{r.name}</td><td>R{r.pgy}</td><td>{r.calls}</td><td>{r.presentations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {showBalance && conflicts.length > soonConflicts.length && (
            <p className="mt-2 text-xs text-muted-foreground">{conflicts.length - soonConflicts.length} more schedule conflict(s) after the next 4 weeks:</p>
          )}
          {showBalance && conflicts.slice(soonConflicts.length).map((c, i) => (
            <p key={i} className="text-xs text-muted-foreground">{c.text}</p>
          ))}
        </section>
      )}
    </div>
  );
}
