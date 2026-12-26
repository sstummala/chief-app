/**
 * Notes on the people she leads, for 1:1s: feedback, wellness check-ins and
 * follow-ups. Kept on this Mac only. About the person, never about patients:
 * the page warns when a note looks like it holds patient details.
 */

import { bestMatch } from './master-schedule';
import { STORAGE_KEYS } from './storage-keys';

export type NoteKind = 'Feedback' | 'Wellness' | 'Follow-up' | 'Note';
export const NOTE_KINDS: NoteKind[] = ['Feedback', 'Wellness', 'Follow-up', 'Note'];

export interface PersonNote { id: string; date: string; kind: NoteKind; text: string }

/** Person name → notes, newest first. */
export type PeopleNotes = Record<string, PersonNote[]>;

/** The card a name's notes are on. */
const keyFor = (all: PeopleNotes, name: string) => bestMatch(Object.keys(all), name, (k) => k);

export function addNote(all: PeopleNotes, name: string, note: PersonNote): PeopleNotes {
  const key = keyFor(all, name) ?? name;
  return { ...all, [key]: [note, ...(all[key] ?? [])] };
}

export function removeNote(all: PeopleNotes, name: string, id: string): PeopleNotes {
  const key = keyFor(all, name);
  if (!key) return all;
  const list = all[key].filter((n) => n.id !== id);
  const next = { ...all };
  if (list.length) next[key] = list; else delete next[key];
  return next;
}

export function notesFor(all: PeopleNotes, name: string): PersonNote[] {
  const key = keyFor(all, name);
  return key ? all[key] : [];
}

/** Date of the last wellness check-in, or null when there is none. */
export function lastCheckIn(notes: PersonNote[]): string | null {
  return notes.find((n) => n.kind === 'Wellness')?.date ?? null;
}

export function loadPeopleNotes(): PeopleNotes {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.PEOPLE_NOTES) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

export function savePeopleNotes(n: PeopleNotes): void {
  localStorage.setItem(STORAGE_KEYS.PEOPLE_NOTES, JSON.stringify(n));
}
