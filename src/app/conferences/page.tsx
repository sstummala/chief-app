'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { copyText } from '@/lib/copy';
import {
  CalendarDays, Check, ChevronDown, ChevronRight, ClipboardPaste, Copy, ExternalLink, History, Link2, ListChecks, Plus, Trash2, BellRing,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/chief/PageHeader';
import {
  eventLine, loadConferences, loadSeedConferencesIfEmpty, mergeEvents, parseAssignmentEmail, parsePeople, saveConferences,
  type ConferenceEvent, type ConferenceKind,
} from '@/lib/utils/conferences';
import {
  loadDone, loadMyName, loadTemplates, parseTemplate, saveDone, saveTemplates, tasksFor, templateText,
  type PrepDone, type PrepTemplates,
} from '@/lib/utils/conference-prep';
import { OutlookButton } from '@/components/chief/OutlookButton';
import { conferenceName, countdown, forMyTeam, whoToRemind, groupLabel, remindersFor, roles, type Reminder } from '@/lib/utils/conference-reminders';
import { loadMasterSchedule, type MasterSchedule } from '@/lib/utils/master-schedule';
import { loadEmailSettings } from '@/lib/utils/chief-emails';
import {
  applyListDone, listLinkFor, listMadeText, loadCaseConferenceUrl, loadListStatus, parseListDone, saveCaseConferenceUrl, saveListStatus,
  type ListStatus,
} from '@/lib/utils/case-conference-link';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const KINDS: ConferenceKind[] = ['Journal club', 'Pre-Op', 'M&M', 'Other'];
const KIND_TAG: Record<ConferenceKind, string> = { 'M&M': 'conference', 'Pre-Op': 'email', 'Journal club': 'eval', Other: 'todo' };

const dayShort = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

function KindTag({ kind }: { kind: ConferenceKind }) {
  const v = KIND_TAG[kind];
  return (
    <span className="rounded-full px-2 py-px text-[11.5px] font-semibold" style={{ background: `var(--tag-${v})`, color: `var(--tag-${v}-ink)` }}>
      {kind}
    </span>
  );
}

function DateBlock({ iso, muted }: { iso: string; muted?: boolean }) {
  const d = new Date(iso + 'T12:00:00Z');
  return (
    <div className={cn('flex w-14 shrink-0 flex-col items-center rounded-xl border py-1.5 leading-none', muted ? 'border-border/50 text-muted-foreground' : 'border-border bg-background')}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span>
      <span className="py-0.5 text-2xl font-semibold" style={{ fontFamily: "var(--font-heading-chief)" }}>{d.getUTCDate()}</span>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</span>
    </div>
  );
}

export default function ConferencesPage() {
  const [mounted, setMounted] = useState(false);
  const [events, setEvents] = useState<ConferenceEvent[]>([]);
  const [templates, setTemplates] = useState<PrepTemplates | null>(null);
  const [done, setDone] = useState<PrepDone>({});
  const [myName, setMyName] = useState('');
  const [signOff, setSignOff] = useState('');
  const [panel, setPanel] = useState<'paste' | 'add' | 'timelines' | null>(null);
  const [pasted, setPasted] = useState('');
  const [showPast, setShowPast] = useState(false);
  const [master, setMaster] = useState<MasterSchedule | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [draft, setDraft] = useState({ date: '', kind: 'Journal club' as ConferenceKind, title: '', people: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, string>>({});
  const [lists, setLists] = useState<ListStatus>({});
  const [ccUrl, setCcUrl] = useState('');

  useEffect(() => {
    setEvents(loadConferences());
    const t = loadTemplates();
    setTemplates(t);
    setTemplateDrafts(Object.fromEntries(KINDS.map((k) => [k, templateText(t[k])])));
    setDone(loadDone());
    setMyName(loadMyName());
    setMaster(loadMasterSchedule());
    setSignOff(loadEmailSettings().signOff);
    setCcUrl(loadCaseConferenceUrl());
    // Back from the case conference app with a finished list: tick its list steps.
    const back = parseListDone(window.location.search);
    let listStatus = loadListStatus();
    if (back) {
      window.history.replaceState(null, '', window.location.pathname);
      const r = applyListDone(back, loadConferences(), t, loadDone(), listStatus, todayIso());
      if (r) {
        saveDone(r.prepDone);
        setDone(r.prepDone);
        saveListStatus(r.lists);
        listStatus = r.lists;
        setOpen(r.event.id);
        const next = tasksFor(r.event, t, r.prepDone).find((x) => !x.done);
        toast.success(`${conferenceName(r.event)} ${dayShort(r.event.date)}: list made.${next ? ` Next: ${next.text.toLowerCase()} by ${dayShort(next.due)}.` : ''}`);
      } else {
        toast.error('That conference is no longer in the calendar, so nothing was ticked.');
      }
    }
    setLists(listStatus);
    setMounted(true);
    loadSeedConferencesIfEmpty(todayIso()).then((n) => {
      if (n > 0) {
        setEvents(loadConferences());
        toast.success(`Added ${n} conference${n === 1 ? '' : 's'} kept on this Mac.`);
      }
    });
  }, []);

  const today = todayIso();
  const preview = useMemo(() => (pasted.trim() ? parseAssignmentEmail(pasted, today) : []), [pasted, today]);

  const shown = events.filter((e) => (showPast ? true : e.date >= today));
  // Only her team's conferences (now or by the conference), unless she asks for everyone.
  const reminders = useMemo(() => {
    if (!templates) return [];
    const all = events.filter((e) => e.date >= today).flatMap((e) => remindersFor(e, templates, signOff, myName));
    return everyone ? all : forMyTeam(all, master, myName);
  }, [events, templates, signOff, myName, today, master, everyone]);
  const remindersOf = (id: string) => reminders.filter((r) => r.event.id === id);
  const dueNow = reminders.filter((r) => !done[r.key] && r.due <= addDays(today, 6)).sort((a, b) => a.due.localeCompare(b.due));
  const nextLater = reminders.filter((r) => !done[r.key] && r.due > addDays(today, 6)).sort((a, b) => a.due.localeCompare(b.due))[0];

  const groups = useMemo(() => {
    const out: { label: string; items: ConferenceEvent[] }[] = [];
    for (const e of shown) {
      const label = e.date < today ? 'Past' : groupLabel(e.date, today);
      const g = out[out.length - 1];
      if (g?.label === label) g.items.push(e); else out.push({ label, items: [e] });
    }
    return out;
  }, [shown, today]);

  function setTick(key: string, value: boolean) {
    const next = { ...loadDone() }; // another tab may have ticked something since
    if (value) next[key] = true; else delete next[key];
    setDone(next);
    saveDone(next);
  }

  async function copy(r: Reminder) {
    await copyText(`Subject: ${r.email.subject}\n\n${r.email.body}`, 'Message copied. Paste it into Outlook, then tick it as sent.');
  }

  function setCaseConferenceAddress() {
    const v = window.prompt('Address of the case conference app on this Mac', ccUrl);
    if (v === null) return;
    saveCaseConferenceUrl(v);
    setCcUrl(loadCaseConferenceUrl());
  }

  function save(next: ConferenceEvent[]) {
    setEvents(next);
    saveConferences(next);
  }

  function importPasted() {
    if (!preview.length) return;
    save(mergeEvents(loadConferences(), preview));
    toast.success(`Added ${preview.length} conferences.`);
    setPasted('');
    setPanel(null);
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
    save(mergeEvents(loadConferences(), [e]));
    setDraft({ ...draft, title: '', people: '' });
    toast.success(`Added ${conferenceName(e)} ${dayShort(e.date)}.`);
  }

  function saveTemplate(kind: ConferenceKind, text: string) {
    if (!templates) return;
    setTemplateDrafts({ ...templateDrafts, [kind]: text });
    const next = { ...templates, [kind]: parseTemplate(text) };
    setTemplates(next);
    saveTemplates(next);
  }

  if (!mounted || !templates) return null;
  const togglePanel = (p: typeof panel) => setPanel((cur) => (cur === p ? null : p));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Conferences"
        icon={CalendarDays}
        description={everyone ? "What's coming up, who's on it, and reminders for every conference." : "What's coming up, who's on it, and reminders for your team: the service you're chief on now or next."}
        more={[
          { label: 'Add a conference (journal club, grand rounds…)', icon: Plus, onClick: () => togglePanel('add') },
          { label: "Paste a new coordinator's email", icon: ClipboardPaste, onClick: () => togglePanel('paste') },
          { label: "Edit presenters' timelines", icon: ListChecks, onClick: () => togglePanel('timelines') },
          { label: showPast ? 'Hide past conferences' : 'Show past conferences', icon: History, onClick: () => setShowPast((v) => !v) },
          { label: everyone ? 'Reminders for my team only' : 'Reminders for every conference', icon: BellRing, onClick: () => setEveryone((v) => !v) },
          { label: 'Case conference app address', icon: Link2, onClick: setCaseConferenceAddress },
        ]}
      />

      {panel === 'add' && (
        <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Add a conference</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="h-8 rounded-md border border-input bg-background px-2 text-sm" aria-label="Date" />
            <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ConferenceKind })} className="h-8 rounded-md border border-input bg-background px-2 text-sm" aria-label="Kind">
              {KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
            <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title or article" className="h-8 w-48" />
            <Input value={draft.people} onChange={(e) => setDraft({ ...draft, people: e.target.value })} placeholder="Presenters, comma separated" className="h-8 w-56" />
            <Button size="sm" onClick={addOne}><Plus className="h-4 w-4" />Add</Button>
          </div>
        </section>
      )}

      {panel === 'paste' && (
        <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Paste the coordinator&apos;s email</h2>
          <p className="text-xs text-muted-foreground">When a new &quot;Pre Op and M&amp;M assignments&quot; email comes out. Dates you already have are updated; anything you added by hand stays.</p>
          <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={6} placeholder="Pre Op&#10;Date&#10;…" />
          {pasted.trim() && (
            <div className="space-y-1 text-sm">
              <p className="text-xs text-muted-foreground">{preview.length ? `Found ${preview.length}:` : 'Nothing recognised yet.'}</p>
              <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">{preview.map((e) => <li key={e.id}>{eventLine(e)}</li>)}</ul>
              <Button size="sm" disabled={!preview.length} onClick={importPasted}>Add {preview.length} conferences</Button>
            </div>
          )}
        </section>
      )}

      {panel === 'timelines' && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Presenters&apos; timelines</h2>
          <p className="text-xs text-muted-foreground">These go inside your early reminder so presenters know what is due when. One step per line: days before, then the step, e.g. <code>2 Send the list to the moderator</code>.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {KINDS.map((k) => (
              <label key={k} className="block space-y-1 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{k}</span>
                <Textarea value={templateDrafts[k] ?? ''} onChange={(e) => saveTemplate(k, e.target.value)} rows={5} className="text-xs" />
              </label>
            ))}
          </div>
        </section>
      )}

      {/* ── Reminders to send ── */}
      <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
          <BellRing className="h-4 w-4 text-primary" />Reminders to send this week
          {dueNow.length > 0 && <span className="rounded-full bg-primary/15 px-2 text-xs font-semibold text-primary">{dueNow.length}</span>}
        </h2>
        {dueNow.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {events.length === 0
              ? 'No conferences yet. Paste the coordinator\'s email from the ⋯ menu.'
              : nextLater ? `You're all caught up. Next: ${nextLater.text}, on ${dayShort(nextLater.due)}.` : "You're all caught up."}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {dueNow.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-2 py-2">
                <span className={cn('w-24 shrink-0 text-xs font-semibold', r.due < today ? 'text-[var(--late)]' : r.due === today ? 'text-[var(--soon)]' : 'text-muted-foreground')}>
                  {r.due < today ? `Was due ${dayShort(r.due)}` : r.due === today ? 'Today' : dayShort(r.due)}
                </span>
                <span className="min-w-0 flex-1 text-sm">{r.text}</span>
                <div className="flex shrink-0 gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => copy(r)}><Copy className="h-3.5 w-3.5" />Copy</Button>
                  <OutlookButton draft={r.email} names={whoToRemind(r.event, myName)} label="Outlook" />
                  <Button size="sm" variant="ghost" onClick={() => setTick(r.key, true)}><Check className="h-3.5 w-3.5" />Mark sent</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Timeline ── */}
      {groups.map((g) => (
        <section key={g.label} className="space-y-2">
          <h2 className="text-lg font-semibold">{g.label}</h2>
          <ul className="space-y-2">
            {g.items.map((e) => {
              const past = e.date < today;
              if (e.replacedBy) {
                return (
                  <li key={e.id} className="flex items-center gap-3 rounded-2xl border border-dashed border-border/70 px-3 py-2 text-sm text-muted-foreground">
                    <DateBlock iso={e.date} muted />
                    <span>No {e.kind}: {e.replacedBy}</span>
                  </li>
                );
              }
              const rs = remindersOf(e.id);
              const steps = tasksFor(e, templates, {});
              const listLink = listLinkFor(e, ccUrl, window.location.origin, events);
              const made = lists[e.id];
              const isOpen = open === e.id;
              return (
                <li key={e.id} className={cn('rounded-2xl border border-border bg-card p-3 shadow-sm', past && 'opacity-60')}>
                  <div className="flex gap-3">
                    <DateBlock iso={e.date} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <KindTag kind={e.kind} />
                        {e.title && <span className="text-sm font-medium">{e.title}</span>}
                        <span className="ml-auto text-xs text-muted-foreground">{countdown(e.date, today)}</span>
                      </div>
                      <dl className="space-y-0.5 text-sm">
                        {roles(e).map((r) => (
                          <div key={r.role} className="flex gap-2">
                            <dt className="w-20 shrink-0 text-muted-foreground">{r.role}</dt>
                            <dd>
                              {r.names.join(', ') || '—'}
                              {r.vacation?.length ? <span className="text-[var(--soon)]"> · {r.vacation.join(', ')} on vacation</span> : null}
                            </dd>
                          </div>
                        ))}
                        {roles(e).length === 0 && <div className="text-muted-foreground">Nobody listed yet</div>}
                      </dl>
                      {!past && rs.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {rs.map((r) => {
                            const sent = !!done[r.key];
                            const late = !sent && r.due <= today;
                            return (
                              <span key={r.key} className="inline-flex items-center overflow-hidden rounded-full border border-border text-xs">
                                <button
                                  type="button"
                                  onClick={() => setTick(r.key, !sent)}
                                  title={sent ? 'Mark not sent' : 'Mark sent'}
                                  className={cn(
                                    'inline-flex min-h-7 items-center gap-1 px-2.5',
                                    sent ? 'text-[var(--ok)]' : late ? 'text-[var(--soon)]' : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {sent ? <Check className="h-3 w-3" /> : <BellRing className="h-3 w-3" />}
                                  {r.stage === 'early' ? 'Reminder' : 'Final nudge'} {sent ? 'sent' : late ? '· send now' : `· ${dayShort(r.due)}`}
                                </button>
                                {!sent && (
                                  <button type="button" onClick={() => copy(r)} title="Copy the message" aria-label="Copy the message" className="flex min-h-7 min-w-7 items-center justify-center border-l border-border text-muted-foreground hover:text-foreground">
                                    <Copy className="h-3 w-3" />
                                  </button>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {listLink && (made || !past) && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {made && <span className="inline-flex items-center gap-1 font-medium text-[var(--ok)]"><Check className="h-3 w-3" />{listMadeText(made)}</span>}
                          {!past && (
                            <a href={listLink} target="_blank" rel="noreferrer" className="inline-flex min-h-7 items-center gap-1 text-muted-foreground hover:text-foreground">
                              <ExternalLink className="h-3 w-3" />{made ? 'Open the list in Case Conference' : 'Build the list in Case Conference'}
                            </a>
                          )}
                        </div>
                      )}
                      {steps.length > 0 && (
                        <button type="button" onClick={() => setOpen(isOpen ? null : e.id)} aria-expanded={isOpen} className="inline-flex min-h-7 items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                          {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}Their timeline
                        </button>
                      )}
                      {isOpen && (
                        <ul className="space-y-0.5 pl-4 text-xs text-muted-foreground">
                          {steps.map((t) => <li key={t.stepKey}><span className="font-medium text-foreground/80">{dayShort(t.due)}</span> {t.text}</li>)}
                        </ul>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete ${conferenceName(e)} on ${dayShort(e.date)}`}
                      className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center self-start text-muted-foreground hover:text-destructive"
                      onClick={() => { if (window.confirm(`Delete ${conferenceName(e)} on ${dayShort(e.date)}?`)) save(loadConferences().filter((x) => x.id !== e.id)); }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
