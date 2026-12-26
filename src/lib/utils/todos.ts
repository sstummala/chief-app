/**
 * Her own to-dos and follow-ups with people, added from one line on the
 * This week page: "Meet with Alder about feedback fri".
 *   • A trailing day sets the due date: today, tomorrow (tmrw), mon–sun (the
 *     next one, today counts), or m/d (this year, or next if it is more than a
 *     month past). No day = today.
 *   • A roster name in the text makes it a follow-up with that person.
 * Unfinished to-dos stay on the list until ticked, however old.
 */

import { sameName } from './master-schedule';
import { STORAGE_KEYS } from './storage-keys';

export interface Todo {
  id: string;
  text: string;
  due: string;
  person?: string;
  done?: boolean;
}

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Sunday first. Whole words only: "month", "friend" and "wedding" are not days. */
const DAYS = [
  /^sun(day)?$/, /^mon(day)?$/, /^tue(s|sday)?$/, /^wed(s|nesday)?$/, /^thu(r|rs|rsday)?$/, /^fri(day)?$/, /^sat(urday)?$/,
];

const isDate = (iso: string) => !Number.isNaN(Date.parse(iso)) && new Date(iso + 'T12:00:00Z').toISOString().slice(0, 10) === iso;

/** The due date a trailing word names, or null. */
function dueFrom(word: string, today: string): string | null {
  const w = word.toLowerCase().replace(/[.,]$/, '');
  if (w === 'today') return today;
  if (w === 'tomorrow' || w === 'tmrw') return addDays(today, 1);
  const di = DAYS.findIndex((d) => d.test(w));
  if (di >= 0) {
    const now = new Date(today + 'T12:00:00Z').getUTCDay();
    return addDays(today, (di - now + 7) % 7);
  }
  const m = /^(\d{1,2})\/(\d{1,2})$/.exec(w);
  if (m) {
    const year = Number(today.slice(0, 4));
    const pick = (y: number) => `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    const thisYear = pick(year);
    const due = thisYear < addDays(today, -31) ? pick(year + 1) : thisYear;
    return isDate(due) ? due : null; // "13/45" is not a day: leave it in the text
  }
  return null;
}

export function parseQuickAdd(input: string, today: string, people: string[]): Omit<Todo, 'id'> | null {
  let text = input.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  let due = today;
  const words = text.split(' ');
  const last = words[words.length - 1];
  const maybe = dueFrom(last, today);
  if (maybe && words.length > 1) {
    due = maybe;
    words.pop();
    if (/^(by|on|due)$/i.test(words[words.length - 1] ?? '')) words.pop();
    text = words.join(' ');
  }
  const person = people.find((p) => {
    const last = p.trim().split(/\s+/).pop() ?? p;
    return text.split(/[\s,.:;'’]+/).some((w) => w.length > 2 && sameName(w, last));
  });
  return { text, due, ...(person ? { person } : {}) };
}

export function loadTodos(): Todo[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.TODOS) ?? '[]');
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}

export function saveTodos(t: Todo[]): void {
  localStorage.setItem(STORAGE_KEYS.TODOS, JSON.stringify(t));
}
