'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, ClipboardPaste, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/chief/PageHeader';
import {
  eventLine, loadConferences, mergeEvents, parseAssignmentEmail, parsePeople, saveConferences,
  type ConferenceEvent, type ConferenceKind,
} from '@/lib/utils/conferences';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const KINDS: ConferenceKind[] = ['Journal club', 'Pre-Op', 'M&M', 'Other'];

export default function ConferencesPage() {
  const [mounted, setMounted] = useState(false);
  const [events, setEvents] = useState<ConferenceEvent[]>([]);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [showPast, setShowPast] = useState(false);
  const [draft, setDraft] = useState({ date: '', kind: 'Journal club' as ConferenceKind, title: '', people: '' });

  useEffect(() => {
    setEvents(loadConferences());
    setMounted(true);
  }, []);

  const preview = useMemo(() => (pasted.trim() ? parseAssignmentEmail(pasted, todayIso()) : []), [pasted]);
  const today = todayIso();
  const shown = events.filter((e) => showPast || e.date >= today);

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

  if (!mounted) return null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Conferences"
        icon={CalendarDays}
        description="Pre-Op, M&M and journal club dates and who is on each. Names only, never patients."
        primary={<Button size="sm" onClick={() => setPasting((v) => !v)}><ClipboardPaste className="h-4 w-4" />Paste assignment email</Button>}
      />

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
            {shown.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>{eventLine(e)}</span>
                <button type="button" aria-label="Delete" className="text-muted-foreground hover:text-destructive" onClick={() => save(events.filter((x) => x.id !== e.id))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
