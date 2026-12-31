/**
 * The evaluations she has to complete, worked out from what the app already
 * knows, so there is nothing to set up:
 *   • Weekly medical student evals: every student named in that week's saved
 *     nightly plans (any service). Due Friday.
 *   • MedHub rotation eval: one per block of her own rotation on the master
 *     schedule (found by her name). Due the last workday of the block.
 *   • MedHub attending evals: same block; the attendings named in the saved
 *     nightly plans during it (rounding, service and OR attendings) are listed.
 * They show up as items to tick on the This week page.
 */

import { DEFAULT_MASTER_ROTATIONS, rotationMatches, sameName, type MasterSchedule } from './master-schedule';
import { presetForRotation, type DayPlan, type ScheduleResident, type WeekSchedule } from './schedule-builder';
import { workdayOnOrBefore } from './conference-prep';

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface MyBlock { rotation: string; start: string; end: string }

/** Her own rotation blocks: runs of weeks with the same rotation next to her name. */
export function myBlocks(master: MasterSchedule | null, myName: string): MyBlock[] {
  if (!master || !myName.trim()) return [];
  const me = master.people.find((p) => sameName(p.name, myName));
  if (!me) return [];
  const out: MyBlock[] = [];
  master.weeks.forEach((week, i) => {
    const rot = (me.rotations[i] ?? '').trim();
    const last = out[out.length - 1];
    // "ONC" one week and "Onc" the next is one block.
    if (rot && last && last.rotation.toLowerCase() === rot.toLowerCase() && last.end === addDays(week, -1)) last.end = addDays(week, 6);
    else if (rot) out.push({ rotation: rot, start: week, end: addDays(week, 6) });
  });
  return out;
}

function plansIn(weeks: WeekSchedule[], from: string, to: string): { date: string; plan: DayPlan; week: WeekSchedule }[] {
  return weeks.flatMap((w) => Object.entries(w.dayPlans ?? {})
    .filter(([date]) => date >= from && date <= to)
    .map(([date, plan]) => ({ date, plan, week: w })));
}

/** Names of students in the saved plans between two dates. */
export function studentsIn(weeks: WeekSchedule[], roster: ScheduleResident[], from: string, to: string, mine: (service: string) => boolean = () => false): string[] {
  const students = roster.filter((r) => r.role === 'student');
  if (!students.length) return [];
  const ids = new Set<string>();
  for (const { plan } of plansIn(weeks, from, to)) {
    for (const b of [...plan.or, ...plan.clinic]) b.residentIds.forEach((id) => ids.add(id));
    for (const s of Object.values(plan.services ?? {})) {
      (s.teamIds ?? []).forEach((id) => ids.add(id));
      if (s.pagerId) ids.add(s.pagerId);
      if (s.pagerPmId) ids.add(s.pagerPmId);
    }
  }
  // Or on one of her services by their dates, planned or not.
  return students.filter((s) => ids.has(s.id) || s.stints?.some((x) => x.start <= to && x.end >= from && mine(x.service))).map((s) => s.name);
}

/** "Tondo-Steele vs Dood", "Dood/Kim" → separate names. */
function splitNames(text: string | undefined): string[] {
  return (text ?? '').split(/\s+(?:vs\.?|and|&)\s+|[/,;>]/i).map((s) => s.trim()).filter(Boolean);
}

/** Attendings named in the saved plans between two dates, in first-seen order. */
export function attendingsIn(weeks: WeekSchedule[], from: string, to: string): string[] {
  const out: string[] = [];
  const add = (n: string) => { if (n && !/^(tbd|none|n\/a|or)$/i.test(n) && !out.some((x) => sameName(x, n))) out.push(n); };
  const items = plansIn(weeks, from, to).sort((a, b) => a.date.localeCompare(b.date));
  for (const { plan } of items) {
    splitNames(plan.roundingAttending).forEach(add);
    for (const s of Object.values(plan.services ?? {})) splitNames(s.attending).forEach(add);
    // OR blocks are labelled "<Attending> OR"
    for (const b of plan.or) splitNames(b.label.replace(/(^|\s+)OR\b.*$/i, '')).forEach(add);
  }
  for (const w of weeks) {
    if (!w.dayPlans || !Object.keys(w.dayPlans).some((d) => d >= from && d <= to)) continue;
    for (const n of Object.values(w.header?.roundingByWeekday ?? {})) splitNames(n).forEach(add);
  }
  return out;
}

export interface EvalItem {
  key: string;
  due: string;
  text: string;
  kind: 'student' | 'rotation' | 'attending';
}

/**
 * Evals due between `from` and `to` (inclusive). Weeks are Mondays.
 * `weeks` = every saved nightly-plan week, any service.
 */
export function evalsDue(
  master: MasterSchedule | null, myName: string, weeks: WeekSchedule[], roster: ScheduleResident[],
  from: string, to: string,
): EvalItem[] {
  const out: EvalItem[] = [];

  // Weekly student evals: every Monday whose Friday falls in the window.
  const d = new Date(from + 'T12:00:00Z');
  const back = (d.getUTCDay() + 6) % 7;
  for (let monday = addDays(from, -back); addDays(monday, 4) <= to; monday = addDays(monday, 7)) {
    const friday = addDays(monday, 4);
    if (friday < from) continue;
    const block = myBlocks(master, myName).find((b) => b.start <= friday && monday <= b.end);
    const names = studentsIn(weeks, roster, monday, addDays(monday, 6), (service) => !!block && rotationMatches(block.rotation, DEFAULT_MASTER_ROTATIONS[presetForRotation(service).id] ?? []));
    if (names.length) out.push({ key: `eval-ms::${monday}`, due: friday, kind: 'student', text: `Med student evals: ${names.join(', ')}` });
  }

  for (const b of myBlocks(master, myName)) {
    if (/holiday|vacation/i.test(b.rotation)) continue; // nobody evaluates a week off
    const due = workdayOnOrBefore(b.end);
    if (due < from || due > to) continue;
    out.push({ key: `eval-rot::${b.start}::${b.rotation}`, due, kind: 'rotation', text: `MedHub rotation eval: ${b.rotation}` });
    const att = attendingsIn(weeks, b.start, b.end);
    out.push({
      key: `eval-att::${b.start}::${b.rotation}`, due, kind: 'attending',
      text: `MedHub attending evals (${b.rotation})${att.length ? `: ${att.join(', ')}` : ''}`,
    });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}
