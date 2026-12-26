'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { CalendarSync, Copy, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  calendarDifferences, loadCalendar, missingCalendars, readCalendars, refreshCalendar, saveCalendar, type CalendarStatus,
} from '@/lib/utils/call-calendar';
import { CALENDAR_SCRIPT } from '@/lib/utils/calendar-link';
import { loadExportedSchedule } from '@/lib/utils/master-schedule';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * The program's Google call and coverage calendars on This week: linking them
 * once, when they were last read, and where they differ from the master
 * schedule export. Closed, it shows only a problem reading them.
 */
export function CalendarLink({ status, today, open, onOpen, onClose, onChange }: {
  status: CalendarStatus; today: string; open: boolean;
  onOpen: () => void; onClose: () => void; onChange: (s: CalendarStatus) => void;
}) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const snap = loadCalendar();

  if (!open) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm dark:border-amber-900 dark:bg-amber-950/20">
        <span className="min-w-0 flex-1">{status.problem}{snap && ` Showing call and vacation as of ${when(snap.fetchedAt)}.`}</span>
        <Button size="sm" variant="ghost" onClick={onOpen}>Details</Button>
      </p>
    );
  }

  async function post(value: string) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link: value }) });
      const json = await res.json() as { error?: string };
      if (!res.ok) { setError(json.error ?? 'That did not work. Try again.'); return; }
      if (!value) {
        saveCalendar(null);
        const s = await refreshCalendar(true);
        onChange(s);
        toast.success(s.copyFrom ? `Unlinked. Call and vacation come from the copy of ${when(s.copyFrom)}.` : 'Unlinked. Call and vacation come from the master schedule again.');
        return;
      }
      const calendars = readCalendars(json);
      if (!calendars?.some((c) => c.events.length)) {
        setError('The link works, but no "UT ObGyn" calendars came back. Was the script made in the Google account that has them?');
        return;
      }
      saveCalendar({ fetchedAt: new Date().toISOString(), calendars });
      setLink('');
      onChange({ linked: true });
      toast.success('Linked. Call and vacation now come from the calendars.');
    } catch {
      setError('That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function again() {
    setBusy(true);
    onChange(await refreshCalendar(true));
    setBusy(false);
  }

  const exported = loadExportedSchedule();
  const differences = snap && exported ? calendarDifferences(exported, snap, today) : [];
  const missing = snap ? missingCalendars(snap) : [];

  const details = (
    <>
      {missing.length > 0 && <p className="text-amber-600 dark:text-amber-400">Nothing from: {missing.join(', ')}. The master schedule is used for those.</p>}
      {differences.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">{differences.length} differences from the master schedule export (the calendar is used)</summary>
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-[13px] text-muted-foreground">
            {differences.map((d) => <li key={d}>{d}</li>)}
          </ul>
        </details>
      )}
    </>
  );

  const steps = (
    <>
      <ol className="list-decimal space-y-3 pl-5">
        <li>
          <p>Copy the script, then open a new one in the Google account that has the UT ObGyn calendars.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm" variant="outline"
              onClick={() => navigator.clipboard.writeText(CALENDAR_SCRIPT).then(() => toast.success('Script copied.'), () => toast.error('Copying did not work. Try again.'))}
            >
              <Copy className="h-3.5 w-3.5" />Copy the script
            </Button>
            <a href="https://script.new" target="_blank" rel="noreferrer" className={buttonVariants({ size: 'sm', variant: 'outline' })}>
              <ExternalLink className="h-3.5 w-3.5" />Open Google Apps Script
            </a>
          </div>
        </li>
        <li>Delete what is in the editor, paste, and save (⌘S).</li>
        <li>Press Deploy, New deployment. Next to &ldquo;Select type&rdquo; press the gear and pick Web app. Set &ldquo;Execute as&rdquo; to Me and &ldquo;Who has access&rdquo; to Anyone, then Deploy.</li>
        <li>Google asks for permission, and may say the app isn&apos;t verified, because you just made it. Press Advanced, then &ldquo;Go to&rdquo; the project, then Allow. The permission may mention editing calendars; the script only reads.</li>
        <li>
          <p>Copy the Web app URL and paste it here.</p>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); post(link); }}>
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" aria-label="Web app URL" />
            <Button type="submit" size="sm" disabled={busy || !link.trim()}>{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Link</Button>
          </form>
        </li>
      </ol>
      <p className="text-[13px] text-muted-foreground">
        Anyone who has that URL can see the names and dates on those calendars, so don&apos;t share it. The app keeps it on this Mac only.
      </p>
    </>
  );

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm shadow-[var(--shadow-card)]">
      <div className="flex items-start justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold"><CalendarSync className="h-5 w-5 text-primary" />Call and vacation calendars</h2>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></Button>
      </div>

      {status.linked ? (
        <>
          <p>
            Call and vacation come from the program&apos;s Google calendars, rotations from the master schedule.
            {snap && <span className="text-muted-foreground"> Last read {when(snap.fetchedAt)}.</span>}
          </p>
          {status.problem && <p className="text-amber-600 dark:text-amber-400">{status.problem}</p>}
          {details}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={again}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}Read them now
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => post('')}>Unlink</Button>
          </div>
        </>
      ) : (
        <>
          {status.copyFrom ? (
            <>
              <p>
                Call and vacation come from the program&apos;s Google calendars, rotations from the master schedule.
                <span className="text-muted-foreground"> Last read {when(status.copyFrom)}.</span>
              </p>
              <p>Claude reads the calendars and saves them on this Mac, so there is nothing to set up. To pick up later changes, ask Claude to refresh them.</p>
              {details}
              <details>
                <summary className="cursor-pointer text-muted-foreground">Optional: have the app read them itself, every few minutes</summary>
                <div className="mt-3 space-y-3">{steps}</div>
              </details>
            </>
          ) : (
            <>
              <p>Link them once and call and vacation stay up to date by themselves. It takes about five minutes.</p>
              {steps}
            </>
          )}
        </>
      )}
      {error && <p className="text-amber-600 dark:text-amber-400">{error}</p>}
    </section>
  );
}
