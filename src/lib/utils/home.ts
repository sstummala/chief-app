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

/** The line under the greeting: short, warm, never nagging. */
export function summaryLine(hour: number, today: number, week: number): string {
  const things = (n: number) => `${n} thing${n === 1 ? '' : 's'}`;
  if (week === 0) return 'Nothing due this week. Enjoy it.';
  if (today === 0) return `You're clear today. ${things(week)} later this week.`;
  if (hour >= 17 || hour < 5) return `Long day? Just ${things(today)} left today, ${week} this week.`;
  if (today <= 2) return `A calm one: ${things(today)} today, ${week} this week.`;
  return `${things(today)} today and ${week} this week. One at a time.`;
}

/** The line under "Today". */
export function todayNote(items: TodoItem[], today: string): string | undefined {
  const open = items.filter((i) => !i.done);
  if (!open.length) return items.length ? 'All done for today. 🎉' : undefined;
  const late = open.filter((i) => i.due < today).length;
  if (late) return `Start with the ${late === 1 ? 'one that slipped' : `${late} that slipped`}, then you're clear.`;
  return open.length === 1 ? 'Just one today.' : `${open.length} for today.`;
}
