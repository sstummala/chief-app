/**
 * Small helpers for the This week page's greeting and sections.
 */
import type { TodoItem } from './this-week';

export function greetingFor(hour: number): string {
  return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

/** Her first name from the email sign-off ("Thanks,\nShilpa" → "Shilpa"). */
export function firstNameFrom(signOff: string): string {
  const last = signOff.trim().split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '';
  return /^[A-Za-z][A-Za-z'-]*$/.test(last.split(/\s+/)[0] ?? '') && !/,$/.test(last) ? last.split(/\s+/)[0] : '';
}

/** Today = due today or overdue; this week = the rest of the next 7 days. */
export function splitWeek(items: TodoItem[], today: string): { today: TodoItem[]; thisWeek: TodoItem[] } {
  return { today: items.filter((i) => i.due <= today), thisWeek: items.filter((i) => i.due > today) };
}
