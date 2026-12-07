/**
 * The team for a rotation, entered once at its start (2026-12-07, her ask:
 * "enter the names of the respective R1, R2 or R3(s) at the start of the
 * rotation … and be moved around within each week's schedule").
 *
 * A team is a service, a date range and the roster ids on it (residents,
 * students, PAs). It starts from the master schedule block that holds the date;
 * she adds students and PAs and edits from there. While a team covers a date,
 * the nightly planner offers only those people and prefills from them.
 *
 * `placesFor` / `togglePlace` are the "tap a name, pick where" moves: rounding,
 * pager, an OR room, a clinic, overnight.
 */
import { STORAGE_KEYS } from './storage-keys';
import { sameName } from './master-schedule';
import { serviceDay } from './nightly-plan';
import type { DayPlan, ScheduleResident } from './schedule-builder';

export interface RotationTeam {
  id: string;
  service: string;
  start: string;
  /** Last day, inclusive. */
  end: string;
  memberIds: string[];
  /** The repeating week: weekday (1 = Monday) → e.g. "Pre-op conference 0700", "Didactics PM". */
  standing?: Record<number, string>;
}

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function mondayOf(dateIso: string): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  return addDays(dateIso, -((d.getUTCDay() + 6) % 7));
}

export function loadRotationTeams(): RotationTeam[] {
  if (typeof window === 'undefined') return [];
  try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.ROTATION_TEAMS) ?? '[]') as RotationTeam[]; } catch { return []; }
}

export function saveRotationTeams(teams: RotationTeam[]): void {
  localStorage.setItem(STORAGE_KEYS.ROTATION_TEAMS, JSON.stringify(teams));
}

/** The team covering this date on this service (the latest-starting one if two overlap). */
export function teamFor(teams: RotationTeam[], service: string, dateIso: string): RotationTeam | undefined {
  return teams
    .filter((t) => t.service === service && t.start <= dateIso && dateIso <= t.end)
    .sort((a, b) => b.start.localeCompare(a.start))[0];
}

/** Replace the team with the same id, or add it. */
export function upsertTeam(teams: RotationTeam[], team: RotationTeam): RotationTeam[] {
  return teams.some((t) => t.id === team.id) ? teams.map((t) => (t.id === team.id ? team : t)) : [...teams, team];
}

/**
 * A new team for the date: the master schedule block's dates and residents when
 * there is one, else four weeks from that Monday and nobody yet.
 */
export function startTeam(
  service: string,
  dateIso: string,
  roster: ScheduleResident[],
  block?: { start: string; end: string; team: { name: string }[] } | null,
): RotationTeam {
  const start = block?.start ?? mondayOf(dateIso);
  const end = block?.end ?? addDays(start, 27);
  const memberIds = (block?.team ?? [])
    .map((t) => roster.find((r) => sameName(r.name, t.name))?.id)
    .filter((id): id is string => !!id);
  return { id: `${service}|${start}`, service, start, end, memberIds: [...new Set(memberIds)] };
}

/** Members in the order a team list reads: R4, R3, R2, R1, students, PAs. */
export function orderedMembers(team: RotationTeam, roster: ScheduleResident[]): ScheduleResident[] {
  const rank = (r: ScheduleResident) => (r.role === 'student' ? 5 : r.role === 'pa' ? 6 : 4 - r.pgyLevel);
  return team.memberIds
    .map((id) => roster.find((r) => r.id === id))
    .filter((r): r is ScheduleResident => !!r)
    .sort((a, b) => rank(a) - rank(b));
}

// ── Tap a name, pick where ─────────────────────────────────────────────────────

export interface Place { key: string; label: string }

/** Everywhere a person can be put today. */
export function placesFor(plan: DayPlan, services: string[], pagerServices: string[], overnight: boolean): Place[] {
  const multi = services.length > 1;
  const out: Place[] = [];
  for (const s of services) out.push({ key: `round:${s}`, label: `Rounding${multi ? ` (${s})` : ''}` });
  for (const s of pagerServices) out.push({ key: `pager:${s}`, label: `Pager${pagerServices.length > 1 ? ` (${s})` : ''}` });
  plan.or.forEach((b, i) => out.push({ key: `or:${b.id}`, label: [b.label || `OR ${i + 1}`, b.room].filter(Boolean).join(' ') }));
  plan.clinic.forEach((b, i) => out.push({ key: `clinic:${b.id}`, label: `${b.label || `Clinic ${i + 1}`}${/clinic/i.test(b.label) ? '' : ' clinic'}` }));
  if (overnight) out.push({ key: 'overnight', label: 'Overnight PRN' });
  return out;
}

/** The places this person holds today. */
export function placesOf(plan: DayPlan, id: string, places: Place[]): string[] {
  return places.filter((p) => isAt(plan, p.key, id)).map((p) => p.key);
}

function isAt(plan: DayPlan, key: string, id: string): boolean {
  const [kind, ref] = [key.slice(0, key.indexOf(':') < 0 ? key.length : key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (kind === 'round') return !!serviceDay(plan, ref).teamIds?.includes(id);
  if (kind === 'pager') return serviceDay(plan, ref).pagerId === id;
  if (kind === 'or') return !!plan.or.find((b) => b.id === ref)?.residentIds.includes(id);
  if (kind === 'clinic') return !!plan.clinic.find((b) => b.id === ref)?.residentIds.includes(id);
  if (kind === 'overnight') return plan.overnightId === id;
  return false;
}

/** Put the person there, or take them off if they already are. A pager or overnight has one holder, so it moves to them. */
export function togglePlace(plan: DayPlan, key: string, id: string): DayPlan {
  const on = isAt(plan, key, id);
  const colon = key.indexOf(':');
  const kind = colon < 0 ? key : key.slice(0, colon);
  const ref = key.slice(colon + 1);
  const flip = (ids: string[] = []) => (on ? ids.filter((x) => x !== id) : [...ids, id]);
  if (kind === 'round' || kind === 'pager') {
    const s = serviceDay(plan, ref);
    const next = kind === 'round' ? { ...s, teamIds: flip(s.teamIds) } : { ...s, pagerId: on ? null : id };
    return { ...plan, services: { ...(plan.services ?? {}), [ref]: next } };
  }
  if (kind === 'or') return { ...plan, or: plan.or.map((b) => (b.id === ref ? { ...b, residentIds: flip(b.residentIds) } : b)) };
  if (kind === 'clinic') return { ...plan, clinic: plan.clinic.map((b) => (b.id === ref ? { ...b, residentIds: flip(b.residentIds) } : b)) };
  if (kind === 'overnight') return { ...plan, overnightId: on ? null : id };
  return plan;
}
