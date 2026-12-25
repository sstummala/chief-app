/**
 * The conference calendar: Pre-Op, M&M, journal club and anything else she
 * adds. Filled by pasting the program coordinator's assignment email, which
 * lists every date through June, then edited by hand.
 *
 * The coordinator's email (Dec 2026) reads as one value per line:
 *   Pre Op
 *   Date / Faculty Members / Article / Lists Gyn/Onc / General/ONC / Gyn/Onc   (headings)
 *   16-Dec / Steffen, Vranes / Hunt-Smith / Lewis, Jaquillard                   (4 lines a date)
 *   17-Mar / CASSC Grand Rounds / - / -                                         (replaced that day)
 *   M&M - Please note if you are on vacation …
 *   10-Dec / GYN UU & HCI / Raef, Laury                                         (3 lines a date)
 * "(vacay)" after a name marks that resident on vacation for it.
 * Days carry no year: each is the next such date, counting from a month before the day it is pasted.
 *
 * Names of residents and faculty only. No patient information belongs here.
 */

import { STORAGE_KEYS } from './storage-keys';

export type ConferenceKind = 'Pre-Op' | 'M&M' | 'Journal club' | 'Other';

export interface ConferencePerson {
  name: string;
  /** Marked "(vacay)" in the assignment email. */
  onVacation?: boolean;
}

export interface ConferenceEvent {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  kind: ConferenceKind;
  /** e.g. "GYN UU & HCI", "OB", or the journal club article. */
  title?: string;
  /** Residents responsible: M&M list owners, Pre-Op list residents, journal club presenters. */
  people: ConferencePerson[];
  /** Pre-Op: faculty. */
  faculty?: string[];
  /** Pre-Op: who presents the article. */
  article?: string;
  /** Replaced that day, e.g. "CASSC Grand Rounds". */
  replacedBy?: string;
  notes?: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "16-Dec" → YYYY-MM-DD, the next such date from a month before `today`. Null when not a date. */
export function parseDayMonth(s: string, today: string): string | null {
  const m = s.trim().match(/^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*\.?$/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase());
  if (month < 0) return null;
  const day = Number(m[1]);
  // Assignment emails look ahead: take the first such date from a month ago onward.
  const floor = new Date(today + 'T12:00:00Z').getTime() - 31 * 86400000;
  const year = new Date(today + 'T12:00:00Z').getUTCFullYear();
  let best = '';
  for (const y of [year - 1, year, year + 1]) {
    const d = new Date(Date.UTC(y, month, day, 12));
    if (d.getTime() >= floor) { best = d.toISOString().slice(0, 10); break; }
  }
  return best;
}

export function parsePeople(s: string): ConferencePerson[] {
  return s.split(/[,;]/).map((x) => x.trim()).filter((x) => x && x !== '-' && !/^n\/?a$/i.test(x)).map((x) => {
    const onVacation = /\((vacay|vacation|vac)\)/i.test(x);
    return { name: x.replace(/\(.*?\)/g, '').trim(), ...(onVacation ? { onVacation } : {}) };
  });
}

const isDash = (s: string) => /^[-–—]?$/.test(s.trim()) || /^n\/?a$/i.test(s.trim());

/** Reads the coordinator's assignment email. Unknown lines are skipped, never guessed at. */
export function parseAssignmentEmail(text: string, today: string): ConferenceEvent[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ConferenceEvent[] = [];
  let section: 'Pre-Op' | 'M&M' | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^pre[\s-]?op\b/i.test(line)) { section = 'Pre-Op'; continue; }
    if (/^m\s*&\s*m\b/i.test(line)) { section = 'M&M'; continue; }
    if (!section) continue;
    const date = parseDayMonth(line, today);
    if (!date) continue;

    if (section === 'Pre-Op') {
      const [faculty = '', article = '', lists = ''] = lines.slice(i + 1, i + 4);
      if ([faculty, article, lists].some((l) => parseDayMonth(l, today))) continue;
      i += 3;
      const replaced = isDash(article) && isDash(lists);
      out.push({
        id: `preop-${date}`,
        date,
        kind: 'Pre-Op',
        people: replaced ? [] : parsePeople(lists),
        ...(replaced ? { replacedBy: faculty } : { faculty: parsePeople(faculty).map((p) => p.name), article: isDash(article) ? undefined : article }),
      });
    } else {
      const [title = '', names = ''] = lines.slice(i + 1, i + 3);
      if ([title, names].some((l) => parseDayMonth(l, today))) continue;
      i += 2;
      out.push({ id: `mm-${date}`, date, kind: 'M&M', title, people: parsePeople(names) });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Adds parsed events, replacing ones with the same id (same kind and date) and keeping everything added by hand. */
export function mergeEvents(existing: ConferenceEvent[], incoming: ConferenceEvent[]): ConferenceEvent[] {
  const ids = new Set(incoming.map((e) => e.id));
  return [...existing.filter((e) => !ids.has(e.id)), ...incoming].sort((a, b) => a.date.localeCompare(b.date));
}

export function eventsBetween(events: ConferenceEvent[], from: string, to: string): ConferenceEvent[] {
  return events.filter((e) => e.date >= from && e.date <= to);
}

const shortDay = (iso: string) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

const names = (people: ConferencePerson[]) =>
  people.map((p) => (p.onVacation ? `${p.name} (on vacation)` : p.name)).join(', ');

/** One line per event, as it reads in an email. */
export function eventLine(e: ConferenceEvent): string {
  const day = shortDay(e.date);
  if (e.replacedBy) return `${day} ${e.kind}: none (${e.replacedBy})`;
  if (e.kind === 'Pre-Op') {
    const parts = [
      e.people.length && `lists ${names(e.people)}`,
      e.article && `article ${e.article}`,
      e.faculty?.length && `faculty ${e.faculty.join(', ')}`,
    ].filter(Boolean);
    return `${day} Pre-Op: ${parts.join('; ')}`;
  }
  const what = e.title ? `${e.kind} (${e.title})` : e.kind;
  return `${day} ${what}${e.people.length ? `: ${names(e.people)}` : ''}${e.notes ? ` · ${e.notes}` : ''}`;
}

/** That day's conferences without the date, for the nightly email's conference line. */
export function conferencesOn(events: ConferenceEvent[], dateIso: string): string {
  return events.filter((e) => e.date === dateIso && !e.replacedBy)
    .map((e) => eventLine(e).slice(shortDay(e.date).length + 1)).join('. ');
}

// ── Storage ───────────────────────────────────────────────────────────────────

export function loadConferences(): ConferenceEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONFERENCES);
    return raw ? (JSON.parse(raw) as ConferenceEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveConferences(events: ConferenceEvent[]): void {
  localStorage.setItem(STORAGE_KEYS.CONFERENCES, JSON.stringify(events));
}

/**
 * Loads what is kept on the Mac (see /api/seed/conferences): the coordinator's
 * email when this browser has no conferences yet, and any extra conferences
 * not added before. Returns how many were added.
 */
export async function loadSeedConferencesIfEmpty(today: string): Promise<number> {
  try {
    const res = await fetch('/api/seed/conferences', { cache: 'no-store' });
    if (!res.ok) return 0;
    const { text, extras = [] } = (await res.json()) as { text: string | null; extras?: ConferenceEvent[] };
    let added = 0;
    let events = loadConferences();
    if (events.length === 0 && text) {
      const parsed = parseAssignmentEmail(text, today);
      events = parsed;
      added += parsed.length;
    }
    // Extras are added once each, so one she deletes stays deleted.
    const seeded = new Set<string>(JSON.parse(localStorage.getItem(STORAGE_KEYS.SEEDED_EXTRAS) ?? '[]'));
    const fresh = extras.filter((e) => e?.id && e.date && e.kind && Array.isArray(e.people) && !seeded.has(e.id));
    if (fresh.length) {
      events = mergeEvents(events, fresh);
      fresh.forEach((e) => seeded.add(e.id));
      localStorage.setItem(STORAGE_KEYS.SEEDED_EXTRAS, JSON.stringify([...seeded]));
      added += fresh.length;
    }
    if (added) saveConferences(events);
    return added;
  } catch {
    return 0;
  }
}
