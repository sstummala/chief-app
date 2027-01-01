/**
 * What she uses (2027-01-01, her pick: trim what she doesn't use). For a
 * while, the app counts which pages she opens and which buttons, links and
 * menu items she presses, by their wording, in this browser only. Nothing is
 * sent anywhere. "What you used" in the This week ⋯ menu shows the counts and
 * copies a summary she can send, so the unused parts can be folded away.
 *
 * Only an element's own wording is kept, and never wording that could hold
 * someone's details: anything with a digit, a person's name from the roster,
 * initials (two or three capitals that are not a known word), or anything
 * inside an element marked data-usage-skip (the Epic screens).
 */
import { STORAGE_KEYS } from './storage-keys';

export interface UsageLog {
  since: string;
  /** "Nightly email · Copy" → times used and the last day. */
  counts: Record<string, { n: number; last: string }>;
}

const WORDS_OK = new Set(['OR', 'AM', 'PM', 'MS', 'PA', 'OB', 'IHC', 'UU', 'UUMC', 'HCI', 'LDS', 'IMC', 'IMED', 'PD', 'ICS', 'CSV', 'PRN', 'TBD', 'MRN', 'AI', 'URL', 'ID', 'OK']);
const MAX = 48;

/** The wording to count for an element, or null when it should not be kept. */
export function usageLabel(text: string, names: string[]): string | null {
  const label = text.replace(/\s+/g, ' ').trim();
  if (!label || label.length > MAX || /\d/.test(label) || /[@<>]/.test(label)) return null;
  const caps = label.match(/\b[A-Z]{2,3}\b/g) ?? [];
  if (caps.some((w) => !WORDS_OK.has(w))) return null;
  const words = new Set(label.toLowerCase().split(/[^a-z'-]+/).filter(Boolean));
  if (names.some((n) => n.length > 1 && words.has(n.toLowerCase()))) return null;
  return label;
}

export function loadUsage(): UsageLog | null {
  try {
    const u = JSON.parse(localStorage.getItem(STORAGE_KEYS.USAGE) ?? 'null');
    return u && typeof u.since === 'string' && u.counts ? u : null;
  } catch {
    return null;
  }
}

export function countUse(key: string, today: string): void {
  const log = loadUsage() ?? { since: today, counts: {} };
  const c = log.counts[key] ?? { n: 0, last: today };
  log.counts[key] = { n: c.n + 1, last: today };
  localStorage.setItem(STORAGE_KEYS.USAGE, JSON.stringify(log));
}

export function resetUsage(today: string): void {
  localStorage.setItem(STORAGE_KEYS.USAGE, JSON.stringify({ since: today, counts: {} }));
}

/** Most used first, grouped by page. */
export function usageRows(log: UsageLog): { page: string; items: { what: string; n: number; last: string }[] }[] {
  const pages = new Map<string, { what: string; n: number; last: string }[]>();
  for (const [key, c] of Object.entries(log.counts)) {
    const [page, ...rest] = key.split(' · ');
    const what = rest.join(' · ') || '(opened the page)';
    pages.set(page, [...(pages.get(page) ?? []), { what, ...c }]);
  }
  return [...pages].map(([page, items]) => ({ page, items: items.sort((a, b) => b.n - a.n || a.what.localeCompare(b.what)) }))
    .sort((a, b) => b.items.reduce((s, i) => s + i.n, 0) - a.items.reduce((s, i) => s + i.n, 0));
}

/** Plain text to paste to Claude: what was used and how often, since when. No names or details. */
export function usageSummary(log: UsageLog, today: string): string {
  const lines = [`Chief app use, ${log.since} to ${today}:`];
  for (const { page, items } of usageRows(log)) {
    lines.push('', page);
    for (const i of items) lines.push(`- ${i.what}: ${i.n}`);
  }
  return lines.join('\n');
}
