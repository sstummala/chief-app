/**
 * The link between this app and the case conference app (2026-12-06).
 *
 * Patient lists are built and kept in the case conference app, which
 * de-identifies them. This app only tracks the task: "build the list" and
 * whether it is done. Nothing about patients crosses over.
 *
 *   chief → case conference: a list step opens the Conference Lists page with
 *     the right template and the conference date set, plus `chief` (the
 *     conference id here) and `back` (this app's address). For an M&M, `since`
 *     is the day after the last M&M of the same kind, so the list starts with
 *     the cases logged since then already ticked.
 *   case conference → chief: "Done, back to the chief app" there opens
 *     /conferences?listDone=<id>&cases=<n>. This app ticks the conference's
 *     list steps and remembers when the list was made and how many cases.
 *
 * The two apps run on the same Mac on different ports, so they cannot read
 * each other's storage; the link carries only the conference id and a count.
 */

import { STORAGE_KEYS } from './storage-keys';
import { stepKey, type PrepDone, type PrepTemplates } from './conference-prep';
import type { ConferenceEvent } from './conferences';

export const DEFAULT_CASE_CONFERENCE_URL = 'http://localhost:3000';

export type ListTemplate = 'preop' | 'mm-gyn' | 'mm-ob';

/** Which Conference Lists template a conference uses; none for journal club and others. */
export function listTemplateFor(e: ConferenceEvent): ListTemplate | null {
  if (e.replacedBy) return null;
  if (e.kind === 'Pre-Op') return 'preop';
  if (e.kind === 'M&M') return /\bOB\b|obstet/i.test(e.title ?? '') ? 'mm-ob' : 'mm-gyn';
  return null;
}

/** A prep step that happens in the case conference app (its text says so). */
export const isListStep = (text: string) => /case conference app/i.test(text);

const label = (e: ConferenceEvent) => (e.title ? `${e.kind} (${e.title})` : e.kind);

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** M&M only: the day after the last M&M with the same list (GYN or OB), or null when none is on the calendar. */
export function casesSince(e: ConferenceEvent, events: ConferenceEvent[]): string | null {
  const template = listTemplateFor(e);
  if (template !== 'mm-gyn' && template !== 'mm-ob') return null;
  const prev = events
    .filter((x) => x.id !== e.id && x.date < e.date && listTemplateFor(x) === template)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return prev ? addDays(prev.date, 1) : null;
}

/** The Conference Lists address for this conference, or null when it has no list. */
export function listLinkFor(e: ConferenceEvent, caseConferenceUrl: string, chiefUrl: string, events: ConferenceEvent[] = []): string | null {
  const template = listTemplateFor(e);
  if (!template) return null;
  const since = casesSince(e, events);
  const q = new URLSearchParams({ template, date: e.date, title: label(e), chief: e.id, back: chiefUrl, ...(since ? { since } : {}) });
  return `${caseConferenceUrl.replace(/\/+$/, '')}/dashboard/lists?${q}`;
}

export interface ListMade { madeOn: string; cases?: number }
/** Conference id → when its list was made. */
export type ListStatus = Record<string, ListMade>;

/** `?listDone=<id>&cases=<n>` from the case conference app, or null. */
export function parseListDone(search: string): { eventId: string; cases?: number } | null {
  const q = new URLSearchParams(search);
  const eventId = q.get('listDone')?.trim();
  if (!eventId) return null;
  const n = Number(q.get('cases'));
  return Number.isInteger(n) && n >= 0 && q.get('cases') !== null ? { eventId, cases: n } : { eventId };
}

/**
 * Record a finished list: tick every case-conference-app step of that
 * conference and keep the date and count. Unknown ids change nothing.
 */
export function applyListDone(
  done: { eventId: string; cases?: number },
  events: ConferenceEvent[], templates: PrepTemplates, prepDone: PrepDone, lists: ListStatus, today: string,
): { event: ConferenceEvent; prepDone: PrepDone; lists: ListStatus } | null {
  const event = events.find((e) => e.id === done.eventId);
  if (!event) return null;
  const ticks = { ...prepDone };
  for (const s of templates[event.kind] ?? []) if (isListStep(s.text)) ticks[stepKey(event.id, s.text)] = true;
  const made: ListMade = done.cases === undefined ? { madeOn: today } : { madeOn: today, cases: done.cases };
  return { event, prepDone: ticks, lists: { ...lists, [event.id]: made } };
}

/** "List made 12/12 · 6 cases" */
export function listMadeText(m: ListMade): string {
  const d = new Date(m.madeOn + 'T12:00:00Z');
  const cases = m.cases === undefined ? '' : ` · ${m.cases} case${m.cases === 1 ? '' : 's'}`;
  return `List made ${d.getUTCMonth() + 1}/${d.getUTCDate()}${cases}`;
}

// ── Storage ───────────────────────────────────────────────────────────────────

export function loadListStatus(): ListStatus {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.CONFERENCE_LISTS) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

export function saveListStatus(s: ListStatus): void {
  localStorage.setItem(STORAGE_KEYS.CONFERENCE_LISTS, JSON.stringify(s));
}

export function loadCaseConferenceUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_CASE_CONFERENCE_URL;
  return localStorage.getItem(STORAGE_KEYS.CASE_CONFERENCE_URL)?.trim() || DEFAULT_CASE_CONFERENCE_URL;
}

export function saveCaseConferenceUrl(url: string): void {
  const u = url.trim();
  if (u) localStorage.setItem(STORAGE_KEYS.CASE_CONFERENCE_URL, u);
  else localStorage.removeItem(STORAGE_KEYS.CASE_CONFERENCE_URL);
}
