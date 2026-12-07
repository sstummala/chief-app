'use client';

import { toast } from 'sonner';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { addressesFor, loadAddressBook, loadOutlookMode, outlookHref, PASTE_NOTE, tooLong, type Draft } from '@/lib/utils/outlook';

/**
 * Opens the message in Outlook with recipients (when their work emails are
 * known), subject and body filled in. Long bodies go on the clipboard first.
 * `names` are looked up in the address book; `draft.to` is used as given.
 */
export function OutlookButton({
  draft, names = [], size = 'sm', variant = 'outline', label = 'Open in Outlook', onOpen, sensitive = false,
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
}) {
  async function open() {
    onOpen?.();
    const to = [...(draft.to ?? []), ...addressesFor(names, loadAddressBook())];
    const d = { ...draft, to };
    const mode = loadOutlookMode();
    let href = outlookHref(d, mode);
    if (sensitive || tooLong(d)) {
      await navigator.clipboard.writeText(d.body);
      href = outlookHref(d, mode, PASTE_NOTE);
      toast.message(`${sensitive ? 'It has patient initials and MRNs, so it' : 'Long message: it'} is on your clipboard. Press ⌘V in Outlook, and send it encrypted.`);
    }
    const missing = names.length - addressesFor(names, loadAddressBook()).length;
    if (names.length && missing > 0) toast.message(`${missing === names.length ? 'No' : 'Some'} email addresses known yet: add them in Outlook's To line.`);
    if (mode === 'web') window.open(href, '_blank', 'noopener');
    else window.location.href = href;
  }
  return (
    <Button size={size} variant={variant} onClick={open}>
      <Mail className="h-3.5 w-3.5" />{label}
    </Button>
  );
}
