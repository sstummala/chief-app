'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Copy, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OutlookButton } from '@/components/chief/OutlookButton';
import { cn } from '@/lib/utils';
import type { NightDraft } from '@/lib/utils/nightly-draft';
import { loadOrPhi, withPhi } from '@/lib/utils/or-paste';
import { STORAGE_KEYS } from '@/lib/utils/storage-keys';

/**
 * Tonight's email on This week, already drafted (nightly-draft.ts). `onUse`
 * saves the draft as that day's plan; it runs when she reviews, copies or
 * opens it. Patient initials and MRNs join the text here only, as on the
 * nightly page.
 */
export function ReadyNight({ draft, done, today, onToggle, onUse }: {
  draft: NightDraft; done: boolean; today: string; onToggle: () => void; onUse: () => void;
}) {
  const [show, setShow] = useState(false);
  const phi = loadOrPhi(today);
  const body = withPhi(draft.body, draft.dateIso, phi);
  const sensitive = body !== draft.body;
  const day = new Date(draft.dateIso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

  async function copy() {
    onUse();
    await navigator.clipboard.writeText(body);
    toast.success('Copied. Paste it into Outlook.');
  }

  function review() {
    onUse();
    localStorage.setItem(STORAGE_KEYS.SELECTED_SERVICE, draft.service);
    window.location.href = '/nightly';
  }

  return (
    <div className="flex items-start gap-3 py-3.5">
      <button
        onClick={onToggle}
        aria-label={done ? 'Mark not sent' : 'Mark sent'}
        className={cn(
          'mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          done ? 'chief-pop text-white' : 'border-[var(--color-border-strong)] hover:border-primary',
        )}
        style={done ? { background: 'var(--ok)', borderColor: 'var(--ok)' } : undefined}
      >
        {done && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1 space-y-2">
        <p className={cn('leading-snug', done && 'text-muted-foreground line-through')}>
          Nightly email for {day} · {draft.service}
        </p>
        {!done && (
          <>
            {!draft.planned && (
              <p className="text-[13px] text-muted-foreground">
                {draft.startedFrom ? `Started from ${draft.startedFrom}.` : 'Started from the team list.'}
                {draft.picked.length > 0 && ` Picked for you: ${draft.picked.join('; ')}.`}
              </p>
            )}
            {draft.needs.length > 0 && (
              <div className="rounded-xl px-3 py-2 text-[13px]" style={{ background: 'color-mix(in srgb, var(--soon) 10%, transparent)' }}>
                <p className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--soon)' }}><AlertTriangle className="h-3.5 w-3.5" />Still needed</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {draft.needs.map((n) => <li key={n}>{n}</li>)}
                </ul>
              </div>
            )}
            <button onClick={() => setShow((v) => !v)} aria-expanded={show} className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
              {show ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{show ? 'Hide the email' : 'Read the email'}
            </button>
            {show && <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 font-sans text-[13px] leading-relaxed">{body}</pre>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={draft.needs.length ? 'default' : 'outline'} onClick={review}><Pencil className="h-3.5 w-3.5" />Review and edit</Button>
              <OutlookButton draft={{ subject: draft.subject, body }} names={draft.names} variant={draft.needs.length ? 'outline' : 'default'} onOpen={onUse} sensitive={sensitive} />
              <Button size="sm" variant="ghost" onClick={copy}><Copy className="h-3.5 w-3.5" />Copy</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
