'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { checkForPhi } from '@/lib/utils/phi-check';
import { sameName } from '@/lib/utils/master-schedule';
import {
  NOTE_KINDS, addNote, lastCheckIn, notesFor, removeNote, savePeopleNotes,
  type NoteKind, type PeopleNotes,
} from '@/lib/utils/people-notes';
import type { Todo } from '@/lib/utils/todos';

const short = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** One card per person: notes for 1:1s (feedback, wellness, follow-ups) and their open to-dos. */
export function PeopleSection({
  people, notes, setNotes, todos, today,
}: {
  people: { name: string; tag: string }[];
  notes: PeopleNotes;
  setNotes: (n: PeopleNotes) => void;
  todos: Todo[];
  today: string;
}) {
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<NoteKind>('Feedback');
  const [text, setText] = useState('');

  const shown = useMemo(
    () => people.filter((p) => !filter.trim() || p.name.toLowerCase().includes(filter.trim().toLowerCase())),
    [people, filter],
  );
  const phi = checkForPhi(text);

  function save(name: string) {
    if (!text.trim()) return;
    const next = addNote(notes, name, { id: crypto.randomUUID(), date: today, kind, text: text.trim() });
    savePeopleNotes(next);
    setNotes(next);
    setText('');
    toast.success(`Saved to ${name}'s card`);
  }

  function del(name: string, id: string) {
    const key = Object.keys(notes).find((k) => sameName(k, name)) ?? name;
    const next = removeNote(notes, key, id);
    savePeopleNotes(next);
    setNotes(next);
  }

  if (!people.length) {
    return <p className="py-3 text-sm text-muted-foreground">Load the master schedule and everyone on it gets a card here.</p>;
  }

  return (
    <div className="space-y-2 py-3">
      <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a person" className="h-9" />
      <ul className="divide-y divide-border">
        {shown.map((p) => {
          const mine = notesFor(notes, p.name);
          const last = lastCheckIn(mine);
          const openTodos = todos.filter((t) => !t.done && t.person && sameName(t.person, p.name));
          const isOpen = open === p.name;
          return (
            <li key={p.name}>
              <button
                onClick={() => { setOpen(isOpen ? null : p.name); setText(''); }}
                className="flex w-full items-center gap-2 py-2.5 text-left"
              >
                {isOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                <span className="flex-1 font-medium">{p.name} <span className="text-xs font-normal text-muted-foreground">{p.tag}</span></span>
                <span className="text-xs text-muted-foreground">
                  {[
                    openTodos.length ? `${openTodos.length} follow-up${openTodos.length === 1 ? '' : 's'}` : '',
                    last ? `check-in ${short(last)}` : mine.length ? `${mine.length} note${mine.length === 1 ? '' : 's'}` : '',
                  ].filter(Boolean).join(' · ')}
                </span>
              </button>
              {isOpen && (
                <div className="mb-3 space-y-3 rounded-xl bg-muted/60 p-3">
                  <div className="flex flex-wrap gap-1">
                    {NOTE_KINDS.map((k) => (
                      <Button key={k} size="sm" variant={k === kind ? 'default' : 'outline'} className={cn(k !== kind && 'bg-card')} onClick={() => setKind(k)}>{k}</Button>
                    ))}
                  </div>
                  <Textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={2}
                    placeholder={`${kind} for ${p.name}. About them, never about patients.`}
                    className="bg-card"
                  />
                  {phi.hasPhi && (
                    <p className="flex items-center gap-1.5 text-xs text-[var(--soon)]">
                      <AlertTriangle className="h-3.5 w-3.5" />This looks like it may hold patient details ({phi.warnings.map((w) => w.description).join(', ')}). Take them out before saving.
                    </p>
                  )}
                  <Button size="sm" disabled={!text.trim() || phi.hasPhi} onClick={() => save(p.name)}>Save note</Button>

                  {openTodos.length > 0 && (
                    <div className="space-y-1 text-sm">
                      <p className="text-xs font-medium text-muted-foreground">Open follow-ups (from your to-do list)</p>
                      {openTodos.map((t) => <p key={t.id}>{short(t.due)}: {t.text}</p>)}
                    </div>
                  )}
                  {mine.length > 0 && (
                    <ul className="space-y-1.5 text-sm">
                      {mine.map((n) => (
                        <li key={n.id} className="group flex items-start gap-2">
                          <span className="w-14 shrink-0 text-xs text-muted-foreground">{short(n.date)}</span>
                          <span className="min-w-0 flex-1"><span className="text-xs font-medium text-primary">{n.kind}</span> {n.text}</span>
                          <button onClick={() => del(p.name, n.id)} aria-label="Delete note" className="flex h-7 w-7 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
