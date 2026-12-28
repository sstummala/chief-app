/**
 * The This week page: one list of what she has to do, from every part of the
 * app, so she does not have to visit each page to find out.
 *   • conference reminders she sends (early, and a final nudge 2 days before), for every conference
 *   • conference prep steps (her conferences only, once her name is set)
 *   • evaluations (evaluations.ts)
 *   • emails to send, only for the service she is on, addressed to her team: the weekly email (due the Friday before each week on the
 *     master schedule, dropped once the week starts) and
 *     each start-of-rotation email (due 3 days before the block, on a workday)
 *   • her own to-dos and follow-ups with people (todos.ts)
 * Items are due in the next 7 days or overdue by up to 14 days; the next 7
 * days after that are shown as "Coming up".
 */

import type { MasterSchedule } from './master-schedule';
import type { ScheduleResident, WeekSchedule } from './schedule-builder';
import { eventLine, eventsBetween, type ConferenceEvent } from './conferences';
import { sameName } from './master-schedule';
import { callLine, scheduleConflicts } from './schedule-checks';
import { involves, myTasksFor, workdayOnOrBefore, type PrepDone, type PrepTemplates } from './conference-prep';
import { forMyTeam, remindersFor, whoToRemind } from './conference-reminders';
import { blocksFor, myServices, startOfRotationEmail, teachingTopic, weeklyEmail, type ChiefEmailSettings } from './chief-emails';
import { evalsDue } from './evaluations';
import type { ChiefService } from './team-sync';
import { mailNames, teamRows, type TeamData } from './team-list';
import { STORAGE_KEYS } from './storage-keys';
import type { Todo } from './todos';

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const md = (iso: string) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

export type TodoSource = 'conference' | 'eval' | 'email' | 'todo';

export interface TodoItem {
  key: string;
  due: string;
  text: string;
  source: TodoSource;
  done: boolean;
  /** For emails: the text to copy. */
  email?: { subject: string; body: string };
  /** Who the email goes to (names as the schedules write them), for Open in Outlook. */
  to?: string[];
  /** For her own to-dos: who it is a follow-up with. */
  person?: string;
  /** For conference prep steps: the conference, so a list step can open the case conference app. */
  eventId?: string;
}

/** Ticks for evals and emails. Conference steps keep their own ticks (PrepDone). */
export type TodoDone = Record<string, boolean>;

export interface WeekInput {
  today: string;
  myName: string;
  master: MasterSchedule | null;
  weeks: WeekSchedule[];
  roster: ScheduleResident[];
  conferences: ConferenceEvent[];
  templates: PrepTemplates;
  prepDone: PrepDone;
  todoDone: TodoDone;
  services: ChiefService[];
  emailSettings: ChiefEmailSettings;
  todos: Todo[];
  /** Her changes to rotation teams and her coverage picks, for the team lists. */
  rotationTeams?: TeamData['rotationTeams'];
  covers?: TeamData['covers'];
  phones?: TeamData['phones'];
}

function itemsBetween(input: WeekInput, from: string, to: string): TodoItem[] {
  const { master, conferences, emailSettings, todoDone } = input;
  const out: TodoItem[] = [];
  const data: TeamData = { roster: input.roster, rotationTeams: input.rotationTeams ?? [], covers: input.covers ?? {}, phones: input.phones ?? {} };
  const others = (names: string[]) => names.filter((n) => !sameName(n, input.myName));
  const onSchedule = !!master?.people.some((p) => sameName(p.name, input.myName));

  for (const e of conferences) {
    if (e.date < input.today) continue;
    // Her reminders to whoever is on it, when they are on her team (now or by the conference).
    const reminders = forMyTeam(remindersFor(e, input.templates, emailSettings.signOff, input.myName), master, input.myName);
    // Once the final nudge is due, an early reminder that never went out is moot.
    const nudgeDue = reminders.some((r) => r.stage === 'final' && r.due <= input.today);
    for (const r of reminders) {
      if (r.stage === 'early' && nudgeDue && !input.prepDone[r.key]) continue;
      if (r.due < from || r.due > to) continue;
      out.push({ key: r.key, due: r.due, text: r.text, source: 'conference', done: !!input.prepDone[r.key], email: r.email, to: whoToRemind(e, input.myName) });
    }
    // Her own prep steps, only for conferences she is on (needs her name).
    if (!input.myName.trim() || !involves(e, input.myName)) continue;
    for (const t of myTasksFor(e, input.templates, input.prepDone, input.myName)) {
      if (t.due < from || t.due > to) continue;
      const what = e.title ? `${e.kind} ${md(e.date)} (${e.title})` : `${e.kind} ${md(e.date)}`;
      out.push({ key: t.stepKey, due: t.due, text: `${what}: ${t.text}`, source: 'conference', done: t.done, eventId: e.id });
    }
  }

  for (const ev of evalsDue(master, input.myName, input.weeks, input.roster, from, to)) {
    out.push({ key: ev.key, due: ev.due, text: ev.text, source: 'eval', done: !!todoDone[ev.key] });
  }

  // Weekly email: for each Monday whose Friday-before falls in the window.
  const services = input.services.filter((s) => s.masterRotations.length);
  for (let monday = nextMonday(from); addDays(monday, -3) <= to; monday = addDays(monday, 7)) {
    const due = addDays(monday, -3);
    // Only weeks of her chief year (on the master schedule), and not once the week has started.
    if (due < from || monday <= input.today || !master?.weeks.includes(monday)) continue;
    const mine = myServices(master, services, input.myName, monday);
    if (!mine.length) continue;
    const key = `email-weekly::${monday}`;
    out.push({
      key, due, source: 'email', done: !!todoDone[key],
      text: `Send the weekly email (week of ${md(monday)})`,
      email: weeklyEmail(monday, master, mine, conferences, emailSettings, data),
      to: others(mine.flatMap((s) => mailNames(teamRows(s, monday, addDays(monday, 6), master, data)))),
    });
  }

  if (master) {
    for (const s of services) {
      for (const b of blocksFor(master, s)) {
        const due = workdayOnOrBefore(addDays(b.start, -3));
        if (due < from || due > to || b.start <= input.today) continue;
        if (onSchedule && !b.team.some((p) => sameName(p.name, input.myName))) continue;
        const key = `email-start::${s.name}::${b.start}`;
        out.push({
          key, due, source: 'email', done: !!todoDone[key],
          text: `Send the ${s.name} start-of-rotation email (starts ${md(b.start)})`,
          email: startOfRotationEmail(b, s, master, conferences, emailSettings, input.myName, data),
          to: others(mailNames(teamRows(s, b.start, b.end, master, data))),
        });
      }
    }
  }

  return out.sort((a, b) => a.due.localeCompare(b.due) || a.source.localeCompare(b.source));
}

function nextMonday(dateIso: string): string {
  const day = new Date(dateIso + 'T12:00:00Z').getUTCDay();
  return addDays(dateIso, ((8 - day) % 7) || 7);
}

const byDue = (a: TodoItem, b: TodoItem) => a.due.localeCompare(b.due) || a.source.localeCompare(b.source);

/**
 * `now`: overdue (up to 14 days; her own to-dos however old) or due in the
 * next 7 days. `comingUp`: the 7 days after, plus every later to-do of hers.
 */
export function buildWeek(input: WeekInput): { now: TodoItem[]; comingUp: TodoItem[] } {
  const { today } = input;
  const soon = addDays(today, 6);
  const todos: TodoItem[] = input.todos.map((t) => ({
    key: t.id, due: t.due, text: t.text, source: 'todo' as const, done: !!t.done, ...(t.person ? { person: t.person } : {}),
  }));
  return {
    now: [...itemsBetween(input, addDays(today, -14), soon), ...todos.filter((t) => t.due <= soon)]
      .filter((i) => !i.done || i.due >= today).sort(byDue),
    comingUp: [...itemsBetween(input, addDays(today, 7), addDays(today, 13)), ...todos.filter((t) => t.due > soon && !t.done)].sort(byDue),
  };
}

/** Everything not yet done from today through `days` ahead (for the calendar file). */
export function upcoming(input: WeekInput, days = 180): TodoItem[] {
  const to = addDays(input.today, days);
  const todos: TodoItem[] = input.todos.filter((t) => !t.done && t.due <= to)
    .map((t) => ({ key: t.id, due: t.due < input.today ? input.today : t.due, text: t.text, source: 'todo' as const, done: false }));
  return [...itemsBetween(input, input.today, to).filter((i) => !i.done), ...todos].sort(byDue);
}

const weekdayShort = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

/**
 * The Sunday preview: the week starting next Monday in a few short lines,
 * to read on Sunday evening or copy into a note. Shown on This week on
 * Sundays, and from the ⋯ menu any day.
 */
export function weekAhead(input: WeekInput): { monday: string; text: string } {
  const monday = nextMonday(input.today);
  const sunday = addDays(monday, 6);
  const parts: string[] = [`Week of ${weekdayShort(monday)}`];

  const confs = eventsBetween(input.conferences, monday, sunday).map(eventLine);
  if (confs.length) parts.push(`Conferences\n${confs.map((c) => `- ${c}`).join('\n')}`);

  const items = [
    ...itemsBetween(input, monday, sunday).filter((i) => !i.done),
    ...input.todos.filter((t) => !t.done && t.due >= monday && t.due <= sunday)
      .map((t) => ({ due: t.due, text: t.person ? `${t.text} (follow-up)` : t.text })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  if (items.length) parts.push(`To do\n${items.map((i) => `- ${weekdayShort(i.due)}: ${i.text}`).join('\n')}`);

  const friday = addDays(monday, 4);
  const myCall = input.myName
    ? (input.master?.call.find((c) => c.friday === friday)?.lines ?? [])
      .map(callLine).filter((c): c is NonNullable<typeof c> => !!c && c.names.some((n) => sameName(n, input.myName)))
      .map((c) => c.shift)
    : [];
  if (myCall.length) parts.push(`Your weekend call\n- ${myCall.join(', ')} (Fri ${md(friday)})`);

  const teach = myServices(input.master, input.services, input.myName, monday)
    .map((sv) => { const t = teachingTopic(input.emailSettings, sv.name, monday); return t ? `- ${sv.name}: ${t}` : null; })
    .filter((x): x is string => !!x);
  if (teach.length) parts.push(`Teaching\n${teach.join('\n')}`);

  const watch = scheduleConflicts(input.master, input.conferences, monday).filter((c) => c.date <= sunday).map((c) => `- ${c.text}`);
  if (watch.length) parts.push(`Watch for\n${watch.join('\n')}`);

  if (parts.length === 1) parts.push('Nothing on the list yet. A quiet week.');
  return { monday, text: parts.join('\n\n') };
}

export function loadTodoDone(): TodoDone {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.TODO_DONE) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

export function saveTodoDone(d: TodoDone): void {
  localStorage.setItem(STORAGE_KEYS.TODO_DONE, JSON.stringify(d));
}
