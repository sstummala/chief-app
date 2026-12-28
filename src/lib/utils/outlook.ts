/**
 * "Open in Outlook" (2026-12-06, her ask): she sends everything from Outlook
 * on her university account, which cannot be connected here. Two ways:
 *   • 'desktop' — a mailto: link, which opens Outlook for Mac when Outlook
 *     is the Mac's default email app (Outlook: Settings, General, Make default).
 *   • 'web' — Outlook on the web's compose deeplink
 *     (outlook.office.com/mail/deeplink/compose?to=&subject=&body=).
 * Very long bodies can be cut by some mail apps, so past LONG characters the
 * body is put on the clipboard and the message opens with a one-line note to
 * paste it.
 *
 * Recipients come from a small address book of colleagues' work emails,
 * filled from the "To/Cc" lines of emails she pastes (names → addresses only;
 * phone numbers in them are not kept) and from the coordinator's student file.
 */
import { bestMatch, hasInitial } from './master-schedule';
import { STORAGE_KEYS } from './storage-keys';

export type OutlookMode = 'desktop' | 'web';
export interface Draft { to?: string[]; subject: string; body: string }

export const LONG = 6000;
export const PASTE_NOTE = '(The message is on your clipboard: press ⌘V here.)';

/** Name as written (usually last name) → work email. */
export type AddressBook = Record<string, string>;

export function outlookHref(d: Draft, mode: OutlookMode, bodyOverride?: string): string {
  const body = bodyOverride ?? d.body;
  const to = (d.to ?? []).filter(Boolean).join(',');
  if (mode === 'web') {
    const q = new URLSearchParams({ ...(to ? { to } : {}), subject: d.subject, body });
    // Outlook on the web reads '+' literally; spaces must be %20.
    return `https://outlook.office.com/mail/deeplink/compose?${q.toString().replace(/\+/g, '%20')}`;
  }
  return `mailto:${encodeURIComponent(to).replace(/%2C/g, ',').replace(/%40/g, '@')}?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(body)}`;
}

/** Is the body too long to send inside the link? */
export const tooLong = (d: Draft) => encodeURIComponent(d.body).length > LONG;

/** "Zoe Stukenberg <Zoe.Stukenberg@x.edu>" or "Stukenberg, Zoe <…>" pairs anywhere in pasted text → book keyed by last name. */
export function addressesIn(text: string): AddressBook {
  const out: AddressBook = {};
  // Two people with one last name: keeping either could send her email to the wrong one.
  const twoPeople = new Set<string>();
  const add = (last: string, email: string) => {
    if (out[last] && out[last].toLowerCase() !== email.toLowerCase()) twoPeople.add(last);
    out[last] = email;
  };
  const re = /([A-Z][A-Za-z'’-]+(?: [A-Z][A-Za-z'’.-]+)+)\s*<([^<>@\s]+@[^<>\s]+)>/g;
  for (const m of text.matchAll(re)) {
    add(m[1].trim().split(/\s+/).pop()!, m[2]);
  }
  // "Last, First M. <…>" at the start of an entry.
  for (const m of text.matchAll(/(?:^|[;:\n])\s*"?([A-Z][A-Za-z'’-]+(?: [A-Z][A-Za-z'’-]+)?),\s*[A-Z][A-Za-z'’-]+(?: [A-Z][A-Za-z'’-]*\.?)?"?\s*<([^<>@\s]+@[^<>\s]+)>/g)) {
    add(m[1].trim().split(/\s+/).pop()!, m[2]);
  }
  for (const k of twoPeople) delete out[k];
  return out;
}

/** Students are kept under their whole name: a resident can share the last name. */
export const addressKey = (fullName: string) => fullName.trim().replace(/\s+/g, ' ');

/** Work emails for these names (last names, as the schedules write them). Unknown names are skipped. */
export function addressesFor(names: string[], book: AddressBook): string[] {
  const out: string[] = [];
  for (const n of names) {
    const whole = book[addressKey(n)];
    if (whole) { if (!out.includes(whole)) out.push(whole); continue; }
    // "T. Alder" is not the Alder in the book.
    const name = hasInitial(n) ? n : n.trim().split(/\s+/).pop() ?? n;
    const hit = bestMatch(Object.entries(book), name, ([k]) => k);
    if (hit && !out.includes(hit[1])) out.push(hit[1]);
  }
  return out;
}

/** Names with no work email known yet. */
export function missingAddresses(names: string[], book: AddressBook): string[] {
  return names.filter((n) => !addressesFor([n], book).length);
}

export function loadAddressBook(): AddressBook {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.ADDRESSES) ?? '{}') as AddressBook; } catch { return {}; }
}
export function saveAddressBook(b: AddressBook): void {
  localStorage.setItem(STORAGE_KEYS.ADDRESSES, JSON.stringify(b));
}
export function loadOutlookMode(): OutlookMode {
  return (typeof window !== 'undefined' && localStorage.getItem(STORAGE_KEYS.OUTLOOK_MODE) === 'web') ? 'web' : 'desktop';
}
export function saveOutlookMode(m: OutlookMode): void {
  localStorage.setItem(STORAGE_KEYS.OUTLOOK_MODE, m);
}
