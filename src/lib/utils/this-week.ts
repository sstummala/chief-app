/**
 * The This week page: one list of what she has to do, from every part of the
 * app, so she does not have to visit each page to find out.
 *   • conference prep steps (her conferences only, once her name is set)
 *   • evaluations (evaluations.ts)
 *   • emails to send: the weekly email (due the Friday before each week on the
 *     master schedule, dropped once the week starts) and
 *     each start-of-rotation email (due 3 days before the block, on a workday)
 *   • her own to-dos and follow-ups with people (todos.ts)
 * Items are due in the next 7 days or overdue by up to 14 days; the next 7
 * days after that are shown as "Coming up".
 */

import type { MasterSchedule } from './master-schedule';
import type { ScheduleResident, WeekSchedule } from './schedule-builder';
import type { ConferenceEvent } from './conferences';
import { involves, tasksFor, workdayOnOrBefore, type PrepDone, type PrepTemplates } from './conference-prep';
import { blocksFor, startOfRotationEmail, weeklyEmail, type ChiefEmailSettings } from './chief-emails';
import { evalsDue } from './evaluations';
import type { ChiefService } from './team-sync';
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
  /** For her own to-dos: who it is a follow-up with. */
  person?: string;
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
}

function itemsBetween(input: WeekInput, from: string, to: string): TodoItem[] {
  const { master, conferences, emailSettings, todoDone } = input;
  const out: TodoItem[] = [];

  for (const e of conferences) {
    if (e.date < from || !involves(e, input.myName)) continue;
    for (const t of tasksFor(e, input.templates, input.prepDone)) {
      if (t.due < from || t.due > to) continue;
      const what = e.title ? `${e.kind} ${md(e.date)} (${e.title})` : `${e.kind} ${md(e.date)}`;
      out.push({ key: t.stepKey, due: t.due, text: `${what}: ${t.text}`, source: 'conference', done: t.done });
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
    const key = `email-weekly::${monday}`;
    out.push({
      key, due, source: 'email', done: !!todoDone[key],
      text: `Send the weekly email (week of ${md(monday)})`,
      email: weeklyEmail(monday, master, services, conferences, emailSettings),
    });
  }

  if (master) {
    for (const s of services) {
      for (const b of blocksFor(master, s)) {
        const due = workdayOnOrBefore(addDays(b.start, -3));
        if (due < from || due > to || b.start <= input.today) continue;
        const key = `email-start::${s.name}::${b.start}`;
        out.push({
          key, due, source: 'email', done: !!todoDone[key],
          text: `Send the ${s.name} start-of-rotation email (starts ${md(b.start)})`,
          email: startOfRotationEmail(b, s, master, conferences, emailSettings),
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
