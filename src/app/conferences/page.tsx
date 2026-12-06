'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, ChevronDown, ChevronRight, ClipboardPaste, Copy, ListChecks, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/chief/PageHeader';
import {
  eventLine, loadConferences, mergeEvents, parseAssignmentEmail, parsePeople, saveConferences,
  type ConferenceEvent, type ConferenceKind,
} from '@/lib/utils/conferences';
import {
  dueSoon, involves, loadDone, loadMyName, loadTemplates, parseTemplate, reminderEmail, saveDone, saveMyName, saveTemplates,
  tasksFor, templateText, type PrepDone, type PrepTemplates,
} from '@/lib/utils/conference-prep';
import { loadEmailSettings } from '@/lib/utils/chief-emails';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const KINDS: ConferenceKind[] = ['Journal club', 'Pre-Op', 'M&M', 'Other'];

const shortDue = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

export default function ConferencesPage() {
  const [mounted, setMounted] = useState(false);
  const [events, setEvents] = useState<ConferenceEvent[]>([]);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [showPast, setShowPast] = useState(false);
  const [draft, setDraft] = useState({ date: '', kind: 'Journal club' as ConferenceKind, title: '', people: '' });
  const [templates, setTemplates] = useState<PrepTemplates | null>(null);
  const [done, setDone] = useState<PrepDone>({});
  const [myName, setMyName] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setEvents(loadConferences());
    const t = loadTemplates();
    setTemplates(t);
    setTemplateDrafts(Object.fromEntries(KINDS.map((k) => [k, templateText(t[k])])));
    setDone(loadDone());
    const n = loadMyName();
    setMyName(n);
    setOnlyMine(!!n);
    setMounted(true);
  }, []);

  function toggle(key: string) {
    const next = { ...done, [key]: !done[key] };
    if (!next[key]) delete next[key];
    setDone(next);
    saveDone(next);
  }

  function saveTemplate(kind: ConferenceKind, text: string) {
    if (!templates) return;
    setTemplateDrafts({ ...templateDrafts, [kind]: text });
    const next = { ...templates, [kind]: parseTemplate(text) };
    setTemplates(next);
    saveTemplates(next);
  }

  async function copyReminder(e: ConferenceEvent) {
    if (!templates) return;
    const r = reminderEmail(e, templates, loadEmailSettings().signOff);
    await navigator.clipboard.writeText(`Subject: ${r.subject}\n\n${r.body}`);
    toast.success('Reminder copied. Paste it into Outlook.');
  }

  const preview = useMemo(() => (pasted.trim() ? parseAssignmentEmail(pasted, todayIso()) : []), [pasted]);
  const today = todayIso();
  const mineName = onlyMine ? myName : '';
  const shown = events.filter((e) => (showPast || e.date >= today) && involves(e, mineName));
  const due = templates ? dueSoon(events, templates, done, today, 7, mineName) : [];

  function save(next: ConferenceEvent[]) {
    setEvents(next);
    saveConferences(next);
  }

  function importPasted() {
    if (!preview.length) return;
    save(mergeEvents(events, preview));
    toast.success(`Added ${preview.length} conferences.`);
    setPasted('');
    setPasting(false);
  }

  function addOne() {
    if (!draft.date) { toast.error('Pick a date.'); return; }
    const e: ConferenceEvent = {
      id: `${draft.kind.toLowerCase().replace(/\W+/g, '-')}-${draft.date}-${crypto.randomUUID().slice(0, 6)}`,
      date: draft.date,
      kind: draft.kind,
      title: draft.title.trim() || undefined,
      people: parsePeople(draft.people),
    };
    save(mergeEvents(events, [e]));
    setDraft({ ...draft, title: '', people: '' });
  }

  if (!mounted || !templates) return null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Conferences"
        icon={CalendarDays}
        description="Pre-Op, M&M and journal club dates and who is on each. Names only, never patients."
        primary={<Button size="sm" onClick={() => setPasting((v) => !v)}><ClipboardPaste className="h-4 w-4" />Paste assignment email</Button>}
        more={[{ label: editing ? 'Close checklist editor' : 'Edit prep checklists', icon: ListChecks, onClick: () => setEditing((v) => !v) }]}
      >
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Your name as the schedules write it</span>
            <Input value={myName} onChange={(e) => { setMyName(e.target.value); saveMyName(e.target.value); }} placeholder="e.g. Tummala" className="h-8 w-36" />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={onlyMine} disabled={!myName.trim()} onChange={(e) => setOnlyMine(e.target.checked)} />
            Only conferences I&apos;m on
          </label>
        </div>
      </PageHeader>

      {editing && (
        <section className="space-y-3">
          <p className="text-sm text-muted-foreground">One step per line: days before the conference, then the step, e.g. <code>2 Send the list to the moderator</code>. Weekend due dates move to the Friday before.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {KINDS.map((k) => (
              <label key={k} className="block space-y-1 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{k}</span>
                <Textarea value={templateDrafts[k] ?? ''} onChange={(e) => saveTemplate(k, e.target.value)} rows={6} className="text-xs" />
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Due in the next 7 days ({due.length})</h2>
        {due.length === 0 ? (
          <p className="text-sm text-muted-foreground">{events.length ? 'Nothing due this week.' : 'Paste the assignment email to start.'}</p>
        ) : (
          <ul className="space-y-1">
            {due.map((d) => (
              <li key={d.stepKey} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={false} onChange={() => toggle(d.stepKey)} aria-label="Done" />
                <span className={d.due < today ? 'font-medium text-destructive' : 'font-medium'}>{d.due < today ? 'Overdue ' : ''}{shortDue(d.due)}</span>
                <span className="flex-1">{d.text} <span className="text-muted-foreground">· {eventLine(d.event)}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pasting && (
        <section className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Paste the coordinator&apos;s &quot;Pre Op and M&amp;M assignments&quot; email as it is. Dates you already have are replaced; anything you added by hand stays.
          </p>
          <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} placeholder="Pre Op&#10;Date&#10;…" />
          {pasted.trim() && (
            <div className="space-y-1 text-sm">
              <p className="text-xs text-muted-foreground">{preview.length ? `Found ${preview.length}:` : 'Nothing recognised yet.'}</p>
              <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs">
                {preview.map((e) => <li key={e.id}>{eventLine(e)}</li>)}
              </ul>
              <Button size="sm" disabled={!preview.length} onClick={importPasted}>Add {preview.length} conferences</Button>
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Add one (journal club, grand rounds…)</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="h-8 rounded-md border border-input bg-background px-2 text-sm" aria-label="Date" />
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ConferenceKind })} className="h-8 rounded-md border border-input bg-background px-2 text-sm" aria-label="Kind">
            {KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
          <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title or article" className="h-8 w-56" />
          <Input value={draft.people} onChange={(e) => setDraft({ ...draft, people: e.target.value })} placeholder="Presenters, comma separated" className="h-8 w-56" />
          <Button size="sm" variant="outline" onClick={addOne}><Plus className="h-4 w-4" />Add</Button>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{showPast ? 'All' : 'Upcoming'} ({shown.length})</h2>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Show past
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No conferences yet. Paste the coordinator&apos;s assignment email to fill in Pre-Op and M&amp;M through June.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {shown.map((e) => {
              const tasks = tasksFor(e, templates, done);
              const left = tasks.filter((t) => !t.done).length;
              const isOpen = open === e.id;
              return (
                <li key={e.id} className="px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <button type="button" className="flex flex-1 items-center gap-1.5 text-left" onClick={() => setOpen(isOpen ? null : e.id)}>
                      {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                      <span>{eventLine(e)}</span>
                      {tasks.length > 0 && <span className="ml-1 text-xs text-muted-foreground">{left ? `${left} to do` : 'ready'}</span>}
                    </button>
                    <button type="button" aria-label="Delete" className="text-muted-foreground hover:text-destructive" onClick={() => save(events.filter((x) => x.id !== e.id))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {isOpen && (
                    <div className="mt-2 space-y-1 pl-6">
                      {tasks.map((t) => (
                        <label key={t.stepKey} className="flex items-start gap-2">
                          <input type="checkbox" className="mt-1" checked={t.done} onChange={() => toggle(t.stepKey)} />
                          <span className={t.done ? 'text-muted-foreground line-through' : ''}><span className="font-medium">{shortDue(t.due)}</span> {t.text}</span>
                        </label>
                      ))}
                      {tasks.length > 0 && (
                        <Button size="sm" variant="outline" className="mt-1" onClick={() => copyReminder(e)}><Copy className="h-4 w-4" />Copy reminder email to the residents</Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
