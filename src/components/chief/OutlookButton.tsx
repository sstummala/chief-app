'use client';

import { toast } from 'sonner';
import { copyText } from '@/lib/copy';
import { loadMyName } from '@/lib/utils/conference-prep';
import { sameName } from '@/lib/utils/master-schedule';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { addressesFor, missingAddresses, loadAddressBook, loadOutlookMode, outlookHref, PASTE_NOTE, tooLong, type Draft } from '@/lib/utils/outlook';

/**
 * Opens the message in Outlook with recipients (when their work emails are
 * known), subject and body filled in. Long bodies go on the clipboard first.
 * `names` are looked up in the address book; `draft.to` is used as given.
 */
export function OutlookButton({
  draft, names = [], size = 'sm', variant = 'outline', label = 'Open in Outlook', onOpen, sensitive = false, html,
}: {
  draft: Draft;
  names?: string[];
  size?: 'sm' | 'default';
  variant?: 'outline' | 'default' | 'ghost';
  label?: string;
  /** Called when she opens the message (e.g. to remember what went out). */
  onOpen?: () => void;
  /** Holds patient initials/MRNs: the text goes by clipboard only, never inside a link. */
  sensitive?: boolean;
  /** The formatted copy, when the message has its own layout (the whole-week email). */
  html?: (text: string) => string;
}) {
  async function open() {
    onOpen?.();
    // It is her email: she is not one of the people it goes to.
    const me = loadMyName();
    const people = names.filter((n) => !sameName(n, me));
    const book = loadAddressBook();
    const to = [...(draft.to ?? []), ...addressesFor(people, book)];
    const d = { ...draft, to };
    const mode = loadOutlookMode();
    let href = outlookHref(d, mode);
    if (sensitive || tooLong(d)) {
      if (!await copyText(d.body, sensitive
        ? 'It has patient initials and MRNs, so it is on your clipboard. Press ⌘V in Outlook, and send it encrypted.'
        : 'It is too long for a link, so it is on your clipboard. Press ⌘V in Outlook.', html)) return;
      href = outlookHref(d, mode, PASTE_NOTE);
    }
    const missing = missingAddresses(people, book);
    if (missing.length) toast.message(`No email address yet for ${missing.join(', ')}. Add ${missing.length === 1 ? 'it' : 'them'} in Outlook's To line.`);
    if (mode === 'web') window.open(href, '_blank', 'noopener');
    else window.location.href = href;
  }
  return (
    <Button size={size} variant={variant} onClick={open}>
      <Mail className="h-3.5 w-3.5" />{label}
    </Button>
  );
}
