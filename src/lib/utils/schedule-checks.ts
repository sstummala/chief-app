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
 */

import { sameName, weekIndexOf, type MasterSchedule } from './master-schedule';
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
  const names = line.slice(i + 2).split(/[,/&]|\band\b/).map((s) => s.trim()).filter((s) => s && !/^(tbd|-|n\/a)$/i.test(s));
  return names.length ? { shift, names } : null;
}

/** Who has call each weekend: Friday → names (with the shift each is on). */
function callByFriday(master: MasterSchedule): Map<string, { name: string; shift: string }[]> {
  const out = new Map<string, { name: string; shift: string }[]>();
  for (const c of master.call) {
    const list = out.get(c.friday) ?? [];
    for (const l of c.lines) {
      const parsed = callLine(l);
      if (parsed) for (const n of parsed.names) list.push({ name: n, shift: parsed.shift });
    }
    out.set(c.friday, list);
  }
  return out;
}

function onVacation(master: MasterSchedule, name: string, dateIso: string): boolean {
  const w = weekIndexOf(master, dateIso);
  if (w < 0) return false;
  return (master.vacations[master.weeks[w]] ?? []).some((v) => sameName(v, name));
}

export interface Conflict { date: string; text: string }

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
      if (onVacation(master, name, friday)) out.push({ date: friday, text: `${name} has ${shift} call on ${md(friday)} but is on vacation that week` });
      if (seen.some((s) => sameName(s, name))) {
        out.push({ date: friday, text: `${name} is on two call lines the weekend of ${md(friday)}` });
      } else seen.push(name);
    }
    // Back-to-back weekends are routine in this program (44 in Jan–Jun 2027), so only three in a row is flagged.
    const prev = calls.get(addDays(friday, -7)) ?? [];
    const prev2 = calls.get(addDays(friday, -14)) ?? [];
    for (const name of seen) {
      if (prev.some((p) => sameName(p.name, name)) && prev2.some((p) => sameName(p.name, name))) {
        out.push({ date: friday, text: `${name} has call three weekends in a row (${md(addDays(friday, -14))}, ${md(addDays(friday, -7))}, ${md(friday)})` });
      }
    }
  }

  for (const e of conferences) {
    if (e.date < from || e.replacedBy) continue;
    const presenters = [...e.people.filter((p) => !p.onVacation).map((p) => p.name), ...(e.article ? [e.article] : [])];
    for (const n of presenters) {
      if (onVacation(master, n, e.date)) out.push({ date: e.date, text: `${n} is on ${e.kind} ${md(e.date)} but on vacation that week` });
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
    for (const p of e.people) { const r = find(p.name); if (r) r.presentations++; }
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
        const what = key === 'calls' ? 'weekend calls' : 'presentations';
        if (r[key] >= m + 2) flags.push({ name: r.name, text: `${r.name} (R${pgy}) has ${r[key]} ${what}; most of the class has ${m}` });
        else if (r[key] <= m - 2) flags.push({ name: r.name, text: `${r.name} (R${pgy}) has ${r[key]} ${what}; most of the class has ${m}` });
      }
    }
  }
  rows.sort((a, b) => b.pgy - a.pgy || a.name.localeCompare(b.name));
  return { rows, flags };
}
