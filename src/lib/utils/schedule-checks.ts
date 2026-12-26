/**
 * Checks across the master schedule and the conference calendar, shown as
 * heads-up lines on the This week page.
 *
 * Conflicts (from the master schedule):
 *   • call during the person's vacation week (the call Friday falls in it)
 *   • the same person on two call lines the same weekend
 *   • call three weekends in a row (rest and duty-hour risk; two in a row is
 *     routine here)
 *   • a conference presenter on vacation that week, not marked "(vacay)"
 * Balance: weekend calls and conference presentations per resident, compared
 * within each class. Someone 2+ above or below the class median is flagged.
 * Counts only; nothing here judges why.
 *
 * Each conflict can carry a one-click fix (`fix`): a call shift handed to a
 * classmate who is free (`suggestCover`), or the presenter marked on vacation
 * for that conference (which adds the M&M vacation step).
 */

import { awayOn, isExact, sameName, weekIndexOf, type CallSwap, type MasterSchedule } from './master-schedule';
import type { ConferenceEvent } from './conferences';

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const md = (iso: string) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

/** "R4 Fri/Sun: Alder" → { shift: "R4 Fri/Sun", names: ["Alder"] }. Notes are skipped. */
export function callLine(line: string): { shift: string; names: string[] } | null {
  const i = line.lastIndexOf(': ');
  if (i < 0) return null;
  const shift = line.slice(0, i).trim();
  if (/\bnote$/i.test(shift)) return null;
  const names = line.slice(i + 2).split(/[,/&]|\band\b/).map((s) => s.replace(/\s*\((day|night|am|pm)\)$/i, '').trim()).filter((s) => s && !/^(tbd|-|n\/a)$/i.test(s));
  return names.length ? { shift, names } : null;
}

/** "R2-R3 IMC Saturday" → "R2-R3 IMC". */
const placeOf = (shift: string) => shift.replace(/\s+\S*day\b.*$/i, '');

/** "R2-R3 UUMC Fri/Sun chief" → "R2-R3 UUMC Fri/Sun". */
const baseShift = (shift: string) => shift.replace(/ chief$/, '');

/** Who has call each weekend: Friday → names (with the shift each is on). */
function callByFriday(master: MasterSchedule): Map<string, { name: string; shift: string }[]> {
  const out = new Map<string, { name: string; shift: string }[]>();
  for (const c of master.call) {
    const list = out.get(c.friday) ?? [];
    for (const l of c.lines) {
      const parsed = callLine(l);
      if (!parsed) continue;
      // The calendar lists each day, so one person can fill a line per day at the
      // same place ("IMC Saturday", "IMC Sunday/Monday"): that is one weekend of call.
      const place = isExact(c, parsed.shift) ? placeOf(parsed.shift) : null;
      for (const n of parsed.names) {
        // Interns from other programs share the R1 call calendar; they are not hers to check.
        if (/^R1\b/.test(parsed.shift) && !master.people.some((p) => sameName(p.name, n))) continue;
        // The chief of a shift who is also listed on it is on that one shift.
        if (list.some((x) => sameName(x.name, n) && baseShift(x.shift) === baseShift(parsed.shift))) continue;
        if (place && list.some((x) => sameName(x.name, n) && placeOf(x.shift) === place)) continue;
        list.push({ name: n, shift: parsed.shift });
      }
    }
    out.set(c.friday, list);
  }
  return out;
}

/** Does the Coverage calendar cover this date, so time away is known by the day and not the week? */
const knowsDays = (master: MasterSchedule, dateIso: string) => !!master.away && master.away.from <= dateIso && dateIso <= master.away.to;

const awayText = (master: MasterSchedule, dateIso: string) => (knowsDays(master, dateIso) ? 'away then' : 'on vacation that week');

function onVacation(master: MasterSchedule, name: string, dateIso: string): boolean {
  if (awayOn(master, dateIso).some((v) => sameName(v, name))) return true;
  if (knowsDays(master, dateIso)) return false; // the Coverage calendar gives the exact days
  const w = weekIndexOf(master, dateIso);
  if (w < 0) return false;
  return (master.vacations[master.weeks[w]] ?? []).some((v) => sameName(v, name));
}

/** A one-click fix: hand a call shift to someone else, or mark a presenter on vacation for a conference. */
export type ConflictFix =
  | { kind: 'swap'; swap: CallSwap; label: string }
  | { kind: 'vacay'; eventId: string; name: string; label: string };

export interface Conflict { date: string; text: string; fix?: ConflictFix }

/** Classes a call shift is for, from its sheet label: "R4 Fri/Sun" → [4]; "R2-R3 IMC Sat" → [2, 3]. */
export function shiftClasses(shift: string): number[] {
  const m = /\bR(\d)(?:\s*-\s*R?(\d))?/i.exec(shift);
  if (!m) return [];
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/**
 * Who could take this shift: same class as the shift, not on vacation that
 * week, not on any call that weekend or the weekends either side; fewest
 * weekend calls first.
 */
export function suggestCover(master: MasterSchedule, friday: string, shift: string, from: string): string | null {
  const classes = shiftClasses(shift);
  const calls = callByFriday(master);
  const onCall = (f: string, n: string) => (calls.get(f) ?? []).some((c) => sameName(c.name, n));
  const counts = new Map<string, number>();
  for (const list of calls.values()) for (const { name } of list) {
    const p = master.people.find((x) => sameName(x.name, name));
    if (p) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  }
  const options = master.people
    .filter((p) => classes.includes(p.pgy) && !sameName(p.name, from))
    .filter((p) => !onVacation(master, p.name, friday))
    .filter((p) => ![friday, addDays(friday, -7), addDays(friday, 7)].some((f) => onCall(f, p.name)))
    .sort((a, b) => (counts.get(a.name) ?? 0) - (counts.get(b.name) ?? 0) || a.name.localeCompare(b.name));
  return options[0]?.name ?? null;
}

function swapFix(master: MasterSchedule, friday: string, shift: string, from: string): ConflictFix | undefined {
  const to = suggestCover(master, friday, shift, from);
  return to ? { kind: 'swap', swap: { friday, shift, from, to }, label: `Give ${shift} on ${md(friday)} to ${to}` } : undefined;
}

/** Conflicts on or after `from`, by date. */
export function scheduleConflicts(master: MasterSchedule | null, conferences: ConferenceEvent[], from: string): Conflict[] {
  if (!master) return [];
  const out: Conflict[] = [];
  const calls = callByFriday(master);
  const fridays = [...calls.keys()].sort();

  for (const friday of fridays) {
    if (friday < from) continue;
    const list = calls.get(friday) ?? [];
    const seen: string[] = [];
    for (const { name, shift } of list) {
      if (onVacation(master, name, friday)) {
        out.push({ date: friday, text: `${name} has ${shift} call on ${md(friday)} but is ${awayText(master, friday)}`, fix: swapFix(master, friday, shift, name) });
      }
      if (seen.some((s) => sameName(s, name))) {
        out.push({ date: friday, text: `${name} is on two call lines the weekend of ${md(friday)}`, fix: swapFix(master, friday, shift, name) });
      } else seen.push(name);
    }
    // Back-to-back weekends are routine in this program (44 in Jan–Jun 2027), so only three in a row is flagged.
    const prev = calls.get(addDays(friday, -7)) ?? [];
    const prev2 = calls.get(addDays(friday, -14)) ?? [];
    for (const name of seen) {
      if (prev.some((p) => sameName(p.name, name)) && prev2.some((p) => sameName(p.name, name))) {
        const mine = (calls.get(friday) ?? []).find((c) => sameName(c.name, name));
        out.push({
          date: friday,
          text: `${name} has call three weekends in a row (${md(addDays(friday, -14))}, ${md(addDays(friday, -7))}, ${md(friday)})`,
          fix: mine ? swapFix(master, friday, mine.shift, name) : undefined,
        });
      }
    }
  }

  for (const e of conferences) {
    if (e.date < from || e.replacedBy) continue;
    const presenters = [...e.people.filter((p) => !p.onVacation).map((p) => p.name), ...(e.article ? [e.article] : [])];
    for (const n of presenters) {
      if (onVacation(master, n, e.date)) {
        const listed = e.people.some((p) => sameName(p.name, n));
        out.push({
          date: e.date, text: `${n} is on ${e.kind} ${md(e.date)} but ${awayText(master, e.date)}`,
          fix: listed ? { kind: 'vacay', eventId: e.id, name: n, label: `Mark ${n} on vacation for it` } : undefined,
        });
      }
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface BalanceRow { name: string; pgy: number; calls: number; presentations: number }
export interface BalanceFlag { name: string; text: string }

/** Weekend calls and presentations per resident on the master schedule, whole schedule. */
export function balance(master: MasterSchedule | null, conferences: ConferenceEvent[]): { rows: BalanceRow[]; flags: BalanceFlag[] } {
  if (!master) return { rows: [], flags: [] };
  const rows: BalanceRow[] = master.people.map((p) => ({ name: p.name, pgy: p.pgy, calls: 0, presentations: 0 }));
  const find = (n: string) => rows.find((r) => sameName(r.name, n));
  for (const list of callByFriday(master).values()) for (const { name } of list) { const r = find(name); if (r) r.calls++; }
  for (const e of conferences) {
    if (e.replacedBy) continue;
    for (const p of e.people) { if (p.onVacation) continue; const r = find(p.name); if (r) r.presentations++; }
    if (e.article) { const r = find(e.article); if (r) r.presentations++; }
  }

  const flags: BalanceFlag[] = [];
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
  for (const pgy of [1, 2, 3, 4]) {
    const cls = rows.filter((r) => r.pgy === pgy);
    if (cls.length < 3) continue;
    for (const key of ['calls', 'presentations'] as const) {
      const m = median(cls.map((r) => r[key]));
      for (const r of cls) {
        const what = `${key === 'calls' ? 'weekend call' : 'presentation'}${r[key] === 1 ? '' : 's'}`;
        if (r[key] >= m + 2) flags.push({ name: r.name, text: `${r.name} (R${pgy}) has ${r[key]} ${what}; most of the class has ${m}` });
        else if (r[key] <= m - 2) flags.push({ name: r.name, text: `${r.name} (R${pgy}) has ${r[key]} ${what}; most of the class has ${m}` });
      }
    }
  }
  rows.sort((a, b) => b.pgy - a.pgy || a.name.localeCompare(b.name));
  return { rows, flags };
}
