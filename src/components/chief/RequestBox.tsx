'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { copyText } from '@/lib/copy';
import { AlertTriangle, Check, Copy, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OutlookButton } from '@/components/chief/OutlookButton';
import type { MasterSchedule } from '@/lib/utils/master-schedule';
import { loadOrPhi, withPhi } from '@/lib/utils/or-paste';
import { approveRequest, previewRequest, requestDays, requestPayload, requestProblem, studentMask, type DayPreview, type RequestPreview } from '@/lib/utils/plan-request';
import type { Reply } from '@/lib/utils/request-schema';
import { loadRotationTeams } from '@/lib/utils/rotation-team';
import type { ChiefService } from '@/lib/utils/team-sync';

/**
 * Type a change to the plan, see it, approve it (plan-request.ts). Hidden until
 * the server has a key. Patient initials and MRNs join the approved email here
 * only, as in ReadyNight; they are never part of a request.
 */
export function RequestBox({ service, today, master, onSaved }: {
  service: ChiefService; today: string; master: MasterSchedule | null; onSaved: () => void;
}) {
  const [on, setOn] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<RequestPreview | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch('/api/request').then((r) => r.json()).then((r: { on?: boolean }) => setOn(!!r.on)).catch(() => setOn(false));
  }, []);
  if (!on) return null;

  function clear() {
    setPreview(null);
    setSaved(false);
    setMessage('');
  }

  async function ask() {
    clear();
    const problem = requestProblem(text);
    if (problem) { setMessage(problem); return; }
    setBusy(true);
    try {
      const teams = loadRotationTeams();
      const days = requestDays(service, today, master, teams);
      const mask = studentMask(days);
      const res = await fetch('/api/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: mask.hide(text.trim()), payload: requestPayload(service, today, days) }),
      });
      // Student names go back in here, on this Mac.
      const reply = JSON.parse(JSON.stringify(await res.json()), (_, v) => (typeof v === 'string' ? mask.show(v) : v)) as Partial<Reply> & { error?: string };
      if (!res.ok || !reply.changes) { setMessage(reply.error ?? 'That did not work. Try again.'); return; }
      if (!reply.changes.length) { setMessage(reply.reply || 'Nothing to change.'); return; }
      const result = previewRequest(service, days, reply.changes, master, teams);
      if ('problem' in result) { setMessage(result.problem); return; }
      setPreview(result.preview);
      setMessage(reply.reply ?? '');
    } catch {
      setMessage('That did not work. Is the app still running?');
    } finally {
      setBusy(false);
    }
  }

  function approve() {
    if (!preview) return;
    if (!approveRequest(preview)) {
      clear();
      setMessage('The plan changed since this was worked out, so nothing was saved. Ask again.');
      return;
    }
    setSaved(true);
    setMessage('');
    setText('');
    onSaved();
    toast.success('Saved to the plan.');
  }

  return (
    <div className="space-y-3 border-t border-border py-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) ask(); }}>
        <Input
          value={text} onChange={(e) => setText(e.target.value)} disabled={busy} maxLength={1000}
          aria-label="Ask for a change to the plan" placeholder="Ask for a change, e.g. Swap Alder and Birch Thursday"
          className="h-10 bg-card"
        />
        <Button type="submit" className="h-10" disabled={busy || !text.trim()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{busy ? 'Working' : 'Ask'}
        </Button>
      </form>
      <p className="text-[12.5px] text-muted-foreground">
        {service.name}, next ten workdays. Uses Claude: residents&apos; names and assignments are sent; students&apos; names and OR cases are not. Never type a patient&apos;s name.
      </p>

      {message && <p role="status" className="rounded-xl bg-muted px-3 py-2 text-[14px]">{message}</p>}

      {preview && (
        <div className="space-y-4 rounded-2xl border border-primary/30 p-4">
          <p className="flex items-center gap-2 font-semibold">
            {saved && <Check className="h-4 w-4" style={{ color: 'var(--ok)' }} />}{saved ? 'Saved' : 'Not saved yet'}
          </p>
          <ul className="list-disc space-y-0.5 pl-5 text-[14px]">{preview.did.map((d, i) => <li key={i}>{d}</li>)}</ul>
          {preview.days.map((d) => <DayChange key={d.dateIso} day={d} saved={saved} today={today} />)}
          <div className="flex gap-2">
            {saved
              ? <Button size="sm" variant="outline" onClick={clear}>Close</Button>
              : <><Button size="sm" onClick={approve}><Check className="h-3.5 w-3.5" />Approve</Button><Button size="sm" variant="ghost" onClick={clear}>Discard</Button></>}
          </div>
        </div>
      )}
    </div>
  );
}

function DayChange({ day, saved, today }: { day: DayPreview; saved: boolean; today: string }) {
  const body = withPhi(day.after.body, day.dateIso, loadOrPhi(today));
  async function copy() {
    await copyText(body);
  }
  return (
    <div className="space-y-2 border-t border-border pt-3 text-[13.5px]">
      <p className="font-semibold">{day.label}</p>
      {day.was.map((l, i) => <p key={`w${i}`} className="text-muted-foreground"><span className="inline-block w-10 font-medium">Was</span><span className="line-through">{l}</span></p>)}
      {day.now.map((l, i) => <p key={`n${i}`}><span className="inline-block w-10 font-medium text-primary">Now</span>{l}</p>)}
      {day.newPlan && !saved && <p className="text-muted-foreground">This day had no plan yet. Approving saves the app&apos;s draft, with this change, as its plan.</p>}
      {day.check.length > 0 && (
        <div className="rounded-xl px-3 py-2 text-[13px]" style={{ background: 'color-mix(in srgb, var(--soon) 10%, transparent)' }}>
          <p className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--soon)' }}><AlertTriangle className="h-3.5 w-3.5" />Check</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{day.check.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      )}
      <details>
        <summary className="cursor-pointer font-medium text-primary">Read the new email</summary>
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 font-sans text-[13px] leading-relaxed">{body}</pre>
      </details>
      {saved && (
        <div className="flex flex-wrap gap-2">
          <OutlookButton draft={{ subject: day.after.subject, body }} names={day.after.names} sensitive={body !== day.after.body} />
          <Button size="sm" variant="ghost" onClick={copy}><Copy className="h-3.5 w-3.5" />Copy</Button>
        </div>
      )}
    </div>
  );
}
