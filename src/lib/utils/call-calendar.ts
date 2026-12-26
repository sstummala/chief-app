/**
 * The program's Google calendars ("UT ObGyn: R1 / R2/R3 / R4 Call Schedule" and
 * "UT ObGyn: Coverage") laid over the master schedule. Her rule (2026-12-24):
 * the calendars are the source of truth for call and vacation, because the
 * program keeps them up to date after the export. Rotations still come from
 * the master schedule.
 *
 * How the calendars are written:
 *   • R4 and R1: one all-day event per call day, titled with the name.
 *   • R2/R3: "UU:Name", "IMC:Name", "HOME:Name" (home call is one event over the
 *     whole weekend). Shared days: "A (day) & B (night)", "A Day & B Night", "A/B".
 *   • Coverage: "Name (Service)", Monday to Friday: who is away, and the service
 *     they are away from. Checked against the master schedule's vacation row.
 *
 * A calendar speaks for the days from its first to its last event. Inside that
 * range it replaces the export, even where it lists nobody; outside it the
 * export stands.
 *
 * Reading only. The events come from this app's own /api/calendar.
 */

import { STORAGE_KEYS } from './storage-keys';
import { callDayOffsets, sameName, type MasterSchedule, type WeekendCall } from './master-schedule';

/** `end` is the day after the last day, as Google writes all-day events. */
export interface CalEvent { title: string; start: string; end: string }
export interface CalendarSnapshot {
  /** When the calendars were last read (ISO time). */
  fetchedAt: string;
  calendars: { name: string; events: CalEvent[] }[];
  /** From data/calendar-copy.json, not read through her link. */
  copy?: true;
}

type Series = 'R4' | 'R2-R3' | 'R1';
type Kind = Series | 'away';

/** Which calendar this is, from its name; null for one the app does not use. */
export function calendarKind(name: string): Kind | null {
  if (/coverage/i.test(name)) return 'away';
  if (!/call/i.test(name)) return null;
  if (/R2\s*[/-]\s*R?3/i.test(name)) return 'R2-R3';
  if (/\bR4\b/i.test(name)) return 'R4';
  if (/\bR1\b/i.test(name)) return 'R1';
  return null;
}

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'R4', label: 'R4 call' }, { kind: 'R2-R3', label: 'R2/R3 call' },
  { kind: 'R1', label: 'R1 call' }, { kind: 'away', label: 'Coverage (who is away)' },
];

/** Calendars the app expects and did not get any events from. */
export function missingCalendars(snap: CalendarSnapshot): string[] {
  return KINDS.filter(({ kind }) => !eventsOf(snap, kind).length).map((k) => k.label);
}

function addDays(iso: string, n: number): string {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}
const weekday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);

function eventsOf(snap: CalendarSnapshot, kind: Kind): CalEvent[] {
  return snap.calendars.filter((c) => calendarKind(c.name) === kind).flatMap((c) => c.events);
}

/** First and last day a set of events covers, or null when there are none. */
function rangeOf(events: CalEvent[]): { from: string; to: string } | null {
  if (!events.length) return null;
  return {
    from: events.map((e) => e.start).sort()[0],
    to: addDays(events.map((e) => e.end).sort().pop()!, -1),
  };
}

/** The Friday of the weekend a call day belongs to: holiday Mondays (and Tuesdays) go back, Wednesdays and Thursdays go forward. */
export function callFriday(dateIso: string): string {
  const back = [2, 3, 4][weekday(dateIso)]; // Sun, Mon, Tue
  if (back !== undefined) return addDays(dateIso, -back);
  return addDays(dateIso, 5 - weekday(dateIso));
}

// ── Reading a title ───────────────────────────────────────────────────────────

const SITES: Record<string, string> = { uu: 'UUMC', uumc: 'UUMC', imc: 'IMC', home: 'Home' };

/** "IMC:Elm (day) & Fir (night)" → site IMC, Elm (day), Fir (night). */
export function readCallTitle(title: string): { site: string; people: { name: string; part: string }[] } {
  const m = title.trim().match(/^([A-Za-z]+)\s*:\s*(.*)$/);
  const site = m ? SITES[m[1].toLowerCase()] ?? m[1].toUpperCase() : '';
  const people = (m ? m[2] : title).split(/\s*[/,&+]\s*|\s+and\s+/i).map((s) => {
    const p = s.trim().match(/^(.*?)\s*\(?\b(day|night|am|pm)\)?$/i);
    return p && p[1] ? { name: p[1].trim(), part: p[2].toLowerCase() } : { name: s.trim(), part: '' };
  }).filter((p) => p.name);
  return { site, people };
}

/** "Alder (IHC Gyn)" → Alder, IHC Gyn. */
export function readAwayTitle(title: string): { names: string[]; service: string } {
  const m = title.trim().match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
  return { names: (m?.[1] ?? title).split(/\s*[/,&]\s*/).map((s) => s.trim()).filter(Boolean), service: m?.[2]?.trim() ?? '' };
}

// ── Over the master schedule ──────────────────────────────────────────────────

const DAY_NAME: Record<number, string> = { [-2]: 'Wednesday', [-1]: 'Thursday', 0: 'Friday', 1: 'Saturday', 2: 'Sunday', 3: 'Monday', 4: 'Tuesday' };

/** The days as the emails show them. Home call Friday to Sunday is the usual, so it names no days. */
function dayWords(offsets: number[], site: string): string {
  const o = [...offsets].sort((a, b) => a - b);
  if (site !== 'Home') return o.map((x) => DAY_NAME[x]).join('/');
  if (o.join() === '0,1,2') return '';
  const run = o.every((x, i) => !i || x === o[i - 1] + 1);
  return run && o.length > 2 ? `${DAY_NAME[o[0]]} to ${DAY_NAME[o[o.length - 1]]}` : o.map((x) => DAY_NAME[x]).join('/');
}

const SITE_ORDER = ['', 'IMC', 'Home', 'UUMC'];

function callLines(series: Series, events: CalEvent[], people: { name: string }[]): Map<string, string[]> {
  const known = (n: string) => people.find((p) => sameName(p.name, n))?.name ?? n;
  // weekend → "site|person as written in the email" → days
  const weekends = new Map<string, Map<string, { site: string; who: string; days: Set<number> }>>();
  for (const e of events) {
    const { site, people: on } = readCallTitle(e.title);
    for (let d = e.start; d < e.end; d = addDays(d, 1)) {
      const friday = callFriday(d);
      const w = weekends.get(friday) ?? new Map();
      weekends.set(friday, w);
      for (const p of on) {
        const who = known(p.name) + (p.part ? ` (${p.part})` : '');
        const key = `${site}|${who}`;
        const entry = w.get(key) ?? { site, who, days: new Set<number>() };
        entry.days.add(daysBetween(friday, d));
        w.set(key, entry);
      }
    }
  }
  const out = new Map<string, string[]>();
  for (const [friday, w] of weekends) {
    // People on the same days share a line, as on the call sheets.
    const byShift = new Map<string, { site: string; first: number; names: string[] }>();
    for (const { site, who, days } of w.values()) {
      const shift = [series, site, dayWords([...days], site)].filter(Boolean).join(' ');
      const s = byShift.get(shift) ?? { site, first: Math.min(...days), names: [] };
      s.names.push(who);
      byShift.set(shift, s);
    }
    const rank = (s: string) => { const i = SITE_ORDER.indexOf(s); return i < 0 ? SITE_ORDER.length : i; };
    out.set(friday, [...byShift.entries()]
      .sort(([, a], [, b]) => rank(a.site) - rank(b.site) || a.first - b.first)
      .map(([shift, s]) => `${shift}: ${s.names.join(' / ')}`));
  }
  return out;
}

const seriesOf = (line: string): Series | null => {
  const m = line.match(/^(R4|R2-R3|R1)\b/);
  return m ? (m[1] as Series) : null;
};

/** The master schedule with the calendars' call and time away in place of its own. */
export function applyCalendar(m: MasterSchedule, snap: CalendarSnapshot | null): MasterSchedule {
  if (!snap) return m;
  const byFriday = new Map<string, WeekendCall>(m.call.map((c) => [c.friday, { ...c, lines: [...c.lines] }]));

  for (const series of ['R4', 'R2-R3', 'R1'] as const) {
    const events = eventsOf(snap, series);
    const range = rangeOf(events);
    if (!range) continue;
    const from = callFriday(range.from), to = callFriday(range.to);
    // The sheet's own lines go, holiday notes too (the calendar has the actual days).
    // It keeps the "chief" lines, which the calendars don't have.
    for (const c of byFriday.values()) {
      if (c.friday < from || c.friday > to) continue;
      c.lines = c.lines.filter((l) => seriesOf(l) !== series || / chief: /.test(l));
      c.fromCalendar = [...(c.fromCalendar ?? []), series];
    }
    for (const [friday, lines] of callLines(series, events, m.people)) {
      const c = byFriday.get(friday) ?? { friday, lines: [], fromCalendar: [series] };
      c.lines.push(...lines);
      byFriday.set(friday, c);
    }
  }
  const rank = (l: string) => ['R4', 'R2-R3', 'R1'].indexOf(seriesOf(l) ?? '');
  const call = [...byFriday.values()]
    .filter((c) => c.lines.length)
    .sort((a, b) => a.friday.localeCompare(b.friday))
    .map((c) => (c.fromCalendar ? { ...c, lines: [...c.lines].sort((a, b) => rank(a) - rank(b)) } : c));

  const awayEvents = eventsOf(snap, 'away');
  const range = rangeOf(awayEvents);
  if (!range) return { ...m, call };
  const known = (n: string) => m.people.find((p) => sameName(p.name, n))?.name ?? n;
  const list = awayEvents.flatMap((e) => {
    const { names } = readAwayTitle(e.title);
    return names.map((n) => ({ name: known(n), start: e.start, end: e.end }));
  });
  const vacations = { ...m.vacations };
  for (const week of m.weeks) {
    const end = addDays(week, 7);
    if (end <= range.from || week > range.to) continue;
    const names = [...new Set(list.filter((a) => a.start < end && a.end > week).map((a) => a.name))];
    if (names.length) vacations[week] = names;
    else delete vacations[week];
  }
  return { ...m, call, vacations, away: { ...range, list } };
}

// ── What differs from the export ──────────────────────────────────────────────

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Call days as "date|R4" → names, for one schedule. */
function callDays(m: MasterSchedule): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const c of m.call) for (const l of c.lines) {
    const series = seriesOf(l);
    const i = l.indexOf(': ');
    if (!series || i < 0 || / (note|chief)$/.test(l.slice(0, i))) continue;
    const shift = l.slice(0, i);
    const site = SITE_ORDER.slice(1).find((s) => shift.includes(` ${s}`)) ?? '';
    for (const o of callDayOffsets(shift, !!c.fromCalendar?.includes(series))) {
      const key = `${addDays(c.friday, o)}|${[series, site].filter(Boolean).join(' ')}`;
      const set = out.get(key) ?? new Set<string>();
      for (const n of l.slice(i + 2).split(/\s*\/\s*|\s*,\s*/)) set.add(n.replace(/\s*\(.*\)\s*$/, '').trim());
      out.set(key, set);
    }
  }
  return out;
}

/**
 * Where the calendars and the export disagree from `from` on, in plain lines.
 * Only the classes the export has call sheets for are compared.
 */
export function calendarDifferences(exported: MasterSchedule, snap: CalendarSnapshot, from: string): string[] {
  const merged = applyCalendar(exported, snap);
  const a = callDays(exported), b = callDays(merged);
  const onSheets = new Set(exported.call.flatMap((c) => c.lines.map(seriesOf)));
  const text = (s: Set<string> | undefined) => (s?.size ? [...s].sort().join(', ') : 'nobody');
  const out: { date: string; line: string }[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const [date, shift] = key.split('|');
    if (date < from || !onSheets.has(seriesOf(shift)) || text(a.get(key)) === text(b.get(key))) continue;
    out.push({ date, line: `${DOW[weekday(date)]} ${md(date)}, ${shift} call: ${text(b.get(key))} (export: ${text(a.get(key))})` });
  }
  for (const week of exported.weeks) {
    if (addDays(week, 6) < from) continue;
    const was = exported.vacations[week] ?? [], now = merged.vacations[week] ?? [];
    const added = now.filter((n) => !was.some((w) => sameName(w, n)));
    const gone = was.filter((n) => !now.some((w) => sameName(w, n)));
    if (added.length) out.push({ date: week, line: `Week of ${md(week)}, away: ${added.join(', ')} (not on the export)` });
    if (gone.length) out.push({ date: week, line: `Week of ${md(week)}, no longer away: ${gone.join(', ')}` });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date)).map((x) => x.line);
}

// ── Keeping a copy in the browser ─────────────────────────────────────────────

const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** The calendars out of the link's answer, or null when it is not that. Events without a name or a real span are dropped. */
export function readCalendars(json: unknown): CalendarSnapshot['calendars'] | null {
  const list = (json as { calendars?: unknown } | null)?.calendars;
  if (!Array.isArray(list)) return null;
  return list.filter((c) => typeof c?.name === 'string' && Array.isArray(c.events) && calendarKind(c.name)).map((c) => ({
    name: c.name as string,
    events: (c.events as Partial<CalEvent>[]).filter((e) => typeof e?.title === 'string' && !!e.title.trim() && isDay(e.start) && isDay(e.end) && e.start < e.end)
      .map((e) => ({ title: e.title!, start: e.start!, end: e.end! })),
  }));
}

/** A calendar that suddenly comes back empty keeps its last copy: more likely a lost subscription than an empty year. */
export function mergeSnapshot(prev: CalendarSnapshot | null, calendars: CalendarSnapshot['calendars'], fetchedAt: string): { snap: CalendarSnapshot; kept: string[] } {
  const fresh = { fetchedAt, calendars };
  const kept = KINDS.filter(({ kind }) => !eventsOf(fresh, kind).length && prev && eventsOf(prev, kind).length);
  const old = (prev?.calendars ?? []).filter((c) => kept.some((k) => k.kind === calendarKind(c.name)));
  return { snap: { fetchedAt, calendars: [...calendars.filter((c) => c.events.length), ...old] }, kept: kept.map((k) => k.label) };
}

export function loadCalendar(): CalendarSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEYS.CALL_CALENDAR) ?? 'null') as CalendarSnapshot | null;
    return s && Array.isArray(s.calendars) ? s : null;
  } catch { return null; }
}

export function saveCalendar(s: CalendarSnapshot | null): void {
  if (s) localStorage.setItem(STORAGE_KEYS.CALL_CALENDAR, JSON.stringify(s));
  else localStorage.removeItem(STORAGE_KEYS.CALL_CALENDAR);
}

export interface CalendarStatus {
  linked: boolean;
  /** Not linked, but a copy of the calendars is in use: when it was read. */
  copyFrom?: string;
  /** What went wrong this time, in words for her. */
  problem?: string;
}

const FRESH_MS = 10 * 60_000;
/** After this, This week says when the copy was read, since later changes are not in it. */
const COPY_STALE_MS = 3 * 24 * 60 * 60_000;
export const copyIsOld = (copyFrom: string, now = Date.now()) => now - Date.parse(copyFrom) > COPY_STALE_MS;

/** Reads the calendars again unless the copy is under ten minutes old. The last good copy stays when it can't. */
export async function refreshCalendar(force = false): Promise<CalendarStatus> {
  const prev = loadCalendar();
  if (!force && prev && Date.now() - Date.parse(prev.fetchedAt) < FRESH_MS && !prev.copy) return { linked: true };
  try {
    const res = await fetch('/api/calendar', { cache: 'no-store' });
    const json = await res.json() as { linked?: boolean; error?: string; copy?: { fetchedAt: string } | null };
    if (json.linked === false) {
      const copy = json.copy ? readCalendars(json.copy) : null;
      if (!copy || !json.copy || Number.isNaN(Date.parse(json.copy.fetchedAt))) return { linked: false };
      // Never over a later reading she had from the link.
      if (!prev || prev.fetchedAt < json.copy.fetchedAt) saveCalendar({ fetchedAt: json.copy.fetchedAt, calendars: copy, copy: true });
      return { linked: false, copyFrom: loadCalendar()!.fetchedAt };
    }
    const calendars = res.ok ? readCalendars(json) : null;
    if (!calendars) return { linked: true, problem: json.error ?? 'The calendars could not be read.' };
    if (!calendars.some((c) => c.events.length)) return { linked: true, problem: 'The link works, but no "UT ObGyn" call calendars came back. Check that this Google account still has them.' };
    const { snap, kept } = mergeSnapshot(prev, calendars, new Date().toISOString());
    saveCalendar(snap);
    return { linked: true, ...(kept.length ? { problem: `Nothing came back for ${kept.join(' and ')}, so the last copy is used.` } : {}) };
  } catch {
    return { linked: true, problem: 'The calendars could not be reached.' };
  }
}
