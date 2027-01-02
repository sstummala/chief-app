/**
 * The team for a rotation. Residents come from the master schedule for each
 * day (2026-12-25, her ask: "can't you see … who is on my team already"), so a
 * change of intern mid-block needs nothing from her. A saved team holds only
 * what she changed on top: students, PAs or anyone else she added, anyone she
 * took off, and the repeating week. It lasts for her whole block.
 *
 * `placesFor` / `togglePlace` are the "tap a name, pick where" moves: rounding,
 * pager, an OR room, a clinic, overnight.
 */
import { STORAGE_KEYS } from './storage-keys';
import { blocksFor } from './chief-emails';
import { myBlocks } from './evaluations';
import { rotationMatches, sameName, type MasterSchedule } from './master-schedule';
import { serviceDay } from './nightly-plan';
import { clinicName, orName, type DayPlan, type ScheduleResident } from './schedule-builder';
import type { ChiefService } from './team-sync';

export interface RotationTeam {
  id: string;
  service: string;
  start: string;
  /** Last day, inclusive. */
  end: string;
  /** Who she added. In a team saved before `live`, everyone: see `liveTeam`. */
  memberIds: string[];
  /** On the schedule, but she took them off. */
  removedIds?: string[];
  /** Residents are read from the schedule, not copied in. */
  live?: true;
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

/** The dates a team lasts: her own block when she is on this service, else the service's block. */
export function teamBlock(
  service: ChiefService, dateIso: string, master: MasterSchedule | null, myName: string,
): { start: string; end: string } | null {
  if (!master) return null;
  const on = (b: { start: string; end: string }) => b.start <= dateIso && dateIso <= b.end;
  const b = myBlocks(master, myName).find((x) => on(x) && rotationMatches(x.rotation, service.masterRotations))
    ?? blocksFor(master, service).find(on);
  return b ? { start: b.start, end: b.end } : null;
}

/** A team with nothing changed yet: the block's dates, else four weeks from that Monday. */
export function startTeam(service: string, dateIso: string, block?: { start: string; end: string } | null): RotationTeam {
  const start = block?.start ?? mondayOf(dateIso);
  return { id: `${service}|${start}`, service, start, end: block?.end ?? addDays(start, 27), memberIds: [], live: true };
}

/** A team saved when residents were copied in: those on the schedule now come from it, the rest are her additions. */
export function liveTeam(team: RotationTeam, roster: ScheduleResident[], master: MasterSchedule | null): RotationTeam {
  if (team.live) return team;
  const fromSchedule = (id: string) => {
    const r = roster.find((x) => x.id === id);
    return !!r && (!r.role || r.role === 'resident') && !!master?.people.some((p) => sameName(p.name, r.name));
  };
  return { ...team, memberIds: team.memberIds.filter((id) => !fromSchedule(id)), live: true };
}

/** Roster ids on the team that day: the schedule's, plus who she added, less who she took off. */
export function membersOn(team: RotationTeam | undefined, scheduleIds: string[]): string[] {
  return [...new Set([...scheduleIds, ...(team?.memberIds ?? [])])].filter((id) => !team?.removedIds?.includes(id));
}

/** In the order a team list reads: R4, R3, R2, R1, students, PAs. */
export function orderedMembers(ids: string[], roster: ScheduleResident[]): ScheduleResident[] {
  const rank = (r: ScheduleResident) => (r.role === 'student' ? 5 : r.role === 'pa' ? 6 : 4 - r.pgyLevel);
  return ids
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
  for (const s of pagerServices) {
    const which = pagerServices.length > 1 ? ` (${s})` : '';
    const { pagerPmId, pagerId } = serviceDay(plan, s);
    out.push({ key: `pager:${s}`, label: `${pagerPmId && pagerPmId !== pagerId ? 'AM pager' : 'Pager'}${which}` });
    out.push({ key: `pagerpm:${s}`, label: `PM pager${which}` }, { key: `pagerassist:${s}`, label: `Pager assist${which}` });
  }
  plan.or.forEach((b, i) => out.push({ key: `or:${b.id}`, label: b.label || b.room ? orName(b) : `OR ${i + 1}` }));
  plan.clinic.forEach((b, i) => out.push({ key: `clinic:${b.id}`, label: clinicName(b, plan.clinic.length > 1 ? `Clinic ${i + 1}` : 'Clinic') }));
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
  if (kind === 'pagerpm') return serviceDay(plan, ref).pagerPmId === id && serviceDay(plan, ref).pagerId !== id;
  if (kind === 'pagerassist') return serviceDay(plan, ref).pagerBackupId === id;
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
  const spot = ({ pager: 'pagerId', pagerpm: 'pagerPmId', pagerassist: 'pagerBackupId' } as const)[kind as 'pager' | 'pagerpm' | 'pagerassist'];
  if (kind === 'round' || spot) {
    const s = serviceDay(plan, ref);
    let next = { ...s, ...(kind === 'round' ? { teamIds: flip(s.teamIds) } : {}) };
    if (spot) {
      // One part of a pager per person: picking another part moves them to it.
      for (const k of ['pagerId', 'pagerPmId', 'pagerBackupId'] as const) if (next[k] === id) next = { ...next, [k]: null };
      if (!on) next = { ...next, [spot]: id };
    }
    return { ...plan, services: { ...(plan.services ?? {}), [ref]: next } };
  }
  if (kind === 'or') return { ...plan, or: plan.or.map((b) => (b.id === ref ? { ...b, residentIds: flip(b.residentIds) } : b)) };
  if (kind === 'clinic') return { ...plan, clinic: plan.clinic.map((b) => (b.id === ref ? { ...b, residentIds: flip(b.residentIds) } : b)) };
  if (kind === 'overnight') return { ...plan, overnightId: on ? null : id };
  return plan;
}
