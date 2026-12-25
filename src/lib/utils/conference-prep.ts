/**
 * Prep checklists for each conference, counted back from its date.
 *
 * Each kind (Pre-Op, M&M, journal club, other) has a template of steps, each
 * a number of days before the conference. She edits the templates; ticks are
 * kept per conference. "Due this week" lists every unticked step falling due
 * in the next seven days (and anything overdue), across all conferences.
 *
 * Default steps come from her own notes (2026-12-06):
 *   • Gyn Onc pre-op conference: the list covers all onc and major cases for
 *     the next 2 weeks — initials, age and parity, working diagnosis, planned
 *     procedure, workup, comorbidities, VTE prophylaxis and antibiotics.
 *   • Gyn M&M: cases are picked against the inclusion criteria; a resident on
 *     vacation reviews the list with the moderator and carries important cases
 *     to the next M&M (coordinator's email).
 * The patient lists themselves are built in the case conference app, which
 * de-identifies them. Nothing about patients is stored here.
 */

import { STORAGE_KEYS } from './storage-keys';
import { sameName } from './master-schedule';
import type { ConferenceEvent, ConferenceKind } from './conferences';

export interface PrepStep {
  /** Days before the conference (0 = the day of). */
  daysBefore: number;
  text: string;
}

export type PrepTemplates = Record<ConferenceKind, PrepStep[]>;

export const DEFAULT_TEMPLATES: PrepTemplates = {
  'M&M': [
    { daysBefore: 10, text: 'Pull the cases since the last M&M from the team list and sign-out' },
    { daysBefore: 7, text: 'Pick cases against the M&M inclusion criteria; agree the split with your co-presenter' },
    { daysBefore: 4, text: 'Build the list in the case conference app (de-identified)' },
    { daysBefore: 2, text: 'Send the list to the moderator' },
    { daysBefore: 1, text: 'Read up on the teaching points for each case' },
  ],
  'Pre-Op': [
    { daysBefore: 7, text: 'Article: pick it and send it to the group' },
    { daysBefore: 5, text: 'Get the OR schedule for the next 2 weeks (all onc and major cases)' },
    { daysBefore: 3, text: 'Build the pre-op list in the case conference app: diagnosis, procedure, workup, comorbidities, VTE prophylaxis, antibiotics' },
    { daysBefore: 1, text: 'Send the list to faculty' },
  ],
  'Journal club': [
    { daysBefore: 21, text: 'Choose the article and confirm with the faculty mentor' },
    { daysBefore: 14, text: 'Send the article to the residents' },
    { daysBefore: 3, text: 'Finish the critical appraisal and slides' },
    { daysBefore: 1, text: 'Send a reminder with the article attached' },
  ],
  Other: [
    { daysBefore: 7, text: 'Confirm who is presenting' },
    { daysBefore: 1, text: 'Send a reminder' },
  ],
};

/** "-7 Send the list" or "7 Send the list" → step. One per line. */
export function parseTemplate(text: string): PrepStep[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^-?\s*(\d+)\s*(?:d(?:ays?)?)?\s*[:|-]?\s+(.+)$/i);
    return m ? { daysBefore: Number(m[1]), text: m[2].trim() } : { daysBefore: 0, text: l };
  }).sort((a, b) => b.daysBefore - a.daysBefore);
}

export function templateText(steps: PrepStep[]): string {
  return steps.map((s) => `${s.daysBefore} ${s.text}`).join('\n');
}

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Saturday/Sunday due dates move back to the Friday before. */
export function workdayOnOrBefore(dateIso: string): string {
  const day = new Date(dateIso + 'T12:00:00Z').getUTCDay();
  return day === 6 ? addDays(dateIso, -1) : day === 0 ? addDays(dateIso, -2) : dateIso;
}

export interface PrepTask {
  eventId: string;
  stepKey: string;
  due: string;
  text: string;
  done: boolean;
}

/** `${eventId}::${stepText}` → true. Keyed on the text so editing a template's days keeps ticks. */
export type PrepDone = Record<string, boolean>;

export const stepKey = (eventId: string, text: string) => `${eventId}::${text}`;

export function tasksFor(event: ConferenceEvent, templates: PrepTemplates, done: PrepDone): PrepTask[] {
  if (event.replacedBy) return [];
  const steps = [...(templates[event.kind] ?? [])];
  // A presenter marked on vacation for M&M: the coordinator's rule.
  if (event.kind === 'M&M') {
    for (const p of event.people.filter((x) => x.onVacation)) {
      steps.push({ daysBefore: 7, text: `${p.name} is on vacation: review their list with the moderator; important cases go to the next M&M` });
    }
  }
  return steps.map((s) => {
    const key = stepKey(event.id, s.text);
    return { eventId: event.id, stepKey: key, due: workdayOnOrBefore(addDays(event.date, -s.daysBefore)), text: s.text, done: !!done[key] };
  }).sort((a, b) => a.due.localeCompare(b.due));
}

/** Is this person on the event? With no name set, every event counts. */
export function involves(event: ConferenceEvent, myName: string): boolean {
  if (!myName.trim()) return true;
  return event.people.some((p) => sameName(p.name, myName)) || (!!event.article && sameName(event.article, myName));
}

/**
 * Her own steps on a conference. A Pre-Op's article and its lists belong to
 * different people, so each sees only their half.
 */
export function myTasksFor(event: ConferenceEvent, templates: PrepTemplates, done: PrepDone, myName: string): PrepTask[] {
  const tasks = tasksFor(event, templates, done);
  if (!myName.trim() || event.kind !== 'Pre-Op' || !event.article) return tasks;
  const article = sameName(event.article, myName);
  const lists = event.people.some((p) => sameName(p.name, myName));
  return tasks.filter((t) => (/^article\b/i.test(t.text) ? article : lists));
}

export interface DueItem extends PrepTask { event: ConferenceEvent }

/** Unticked steps due by `today + days`, overdue ones included, for conferences not yet past. */
export function dueSoon(
  events: ConferenceEvent[], templates: PrepTemplates, done: PrepDone, today: string, days = 7, myName = '',
): DueItem[] {
  const until = addDays(today, days);
  return events
    .filter((e) => e.date >= today && involves(e, myName))
    .flatMap((e) => myTasksFor(e, templates, done, myName).map((t) => ({ ...t, event: e })))
    .filter((t) => !t.done && t.due <= until)
    .sort((a, b) => a.due.localeCompare(b.due) || a.event.date.localeCompare(b.event.date));
}

const longDay = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * A short nudge to the residents on a conference, for when she wants to send
 * one as chief. Her email rule: direct, conversational, bullets fine.
 */
export function reminderEmail(event: ConferenceEvent, templates: PrepTemplates, signOff: string): { subject: string; body: string } {
  const who = event.people.filter((p) => !p.onVacation).map((p) => p.name);
  if (event.kind === 'Pre-Op' && event.article && !who.some((n) => sameName(n, event.article!))) who.push(event.article);
  const what = event.title ? `${event.kind} (${event.title})` : event.kind;
  const steps = tasksFor(event, templates, {}).map((t) => `- By ${longDay(t.due)}: ${t.text}`);
  const article = event.kind === 'Pre-Op' && event.article ? `\n\n${event.article}, you have the article.` : '';
  return {
    subject: `${what} ${longDay(event.date)}`,
    body: [
      `Hi ${who.join(', ') || 'all'},`,
      `Quick reminder that you're on ${what} on ${longDay(event.date)}.${article}`,
      steps.length ? `Timeline\n${steps.join('\n')}` : '',
      signOff.trim(),
    ].filter(Boolean).join('\n\n'),
  };
}

// ── Storage ───────────────────────────────────────────────────────────────────

export function loadTemplates(): PrepTemplates {
  if (typeof window === 'undefined') return DEFAULT_TEMPLATES;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PREP_TEMPLATES);
    return raw ? { ...DEFAULT_TEMPLATES, ...(JSON.parse(raw) as Partial<PrepTemplates>) } : DEFAULT_TEMPLATES;
  } catch {
    return DEFAULT_TEMPLATES;
  }
}

export function saveTemplates(t: PrepTemplates): void {
  localStorage.setItem(STORAGE_KEYS.PREP_TEMPLATES, JSON.stringify(t));
}

export function loadDone(): PrepDone {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.PREP_DONE) ?? '{}') as PrepDone;
  } catch {
    return {};
  }
}

export function saveDone(d: PrepDone): void {
  localStorage.setItem(STORAGE_KEYS.PREP_DONE, JSON.stringify(d));
}

/** Her name as the schedules write it (last name). She asked for this to be set for her (2026-12-06). */
export const DEFAULT_MY_NAME = 'Tummala';

/** Her saved name; empty or her first name (which no schedule uses) becomes the default. */
export function loadMyName(): string {
  if (typeof window === 'undefined') return '';
  const saved = (localStorage.getItem(STORAGE_KEYS.MY_NAME) ?? '').trim();
  if (saved && !/^shilpa$/i.test(saved)) return saved;
  localStorage.setItem(STORAGE_KEYS.MY_NAME, DEFAULT_MY_NAME);
  return DEFAULT_MY_NAME;
}

export function saveMyName(n: string): void {
  localStorage.setItem(STORAGE_KEYS.MY_NAME, n);
}
