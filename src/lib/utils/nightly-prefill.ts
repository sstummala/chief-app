/**
 * Prefill for the nightly plan (2026-12-06, her ask: "prefill, compact, and
 * week grid ... live email preview and the remember defaults").
 *
 * An empty day starts from the last planned workday (rounding, team, pagers,
 * clinic, OR rooms without cases), drops anyone marked out, takes the rounding
 * attending set for that weekday, and fills each service's usual time and
 * place. She then edits only what changed.
 *
 * The master schedule lists residents, vacations and weekend call — not
 * attendings or pagers — so those come from yesterday or the week settings.
 */
import { emptyDayPlan, type DayPlan, type ScheduleResident, type ServiceDay, type WeekHeader } from './schedule-builder';
import { isEmptyPlan, startFrom } from './nightly-plan';
import { isAutoVacationLine, vacationLine } from './team-list';
import { STORAGE_KEYS } from './storage-keys';

/** Her usual rounding time and place for one service. */
export interface ServiceDefault { time?: string; location?: string }
/** rotation name → service → usual time and place. */
export type ServiceDefaults = Record<string, Record<string, ServiceDefault>>;

export interface PrefillInput {
  /** The last planned workday's plan, if any. */
  prev: DayPlan | null;
  services: string[];
  /** This rotation's usual time and place per service. */
  defaults: Record<string, ServiceDefault>;
  /** Week settings: the rounding attending set for this weekday (first service). */
  weekdayAttending?: string;
  /** Roster ids of this week's team from the master schedule (empty without one). */
  teamIds: string[];
  /** Roster ids marked out that day. */
  outIds: Set<string>;
  /** Who may be carried over: this week's team plus students and PAs. Omit to keep everyone. */
  allowedIds?: Set<string>;
  /** That day's conferences (conferenceNote in nightly-draft.ts). Never starts a plan by itself. */
  conference?: string;
}

export interface Prefill {
  plan: DayPlan;
  /** What was filled, in words, for the note above the plan. */
  filled: string[];
}

const keep = (ids: string[] | undefined, allowed: (id: string) => boolean) => (ids ?? []).filter(allowed);

export function prefillDay(input: PrefillInput): Prefill {
  const { prev, services, defaults, weekdayAttending, teamIds, outIds, allowedIds, conference } = input;
  const filled: string[] = [];
  const allowed = (id: string) => !outIds.has(id);

  let plan: DayPlan = emptyDayPlan();
  if (prev && !isEmptyPlan(prev)) {
    plan = startFrom(prev);
    // startFrom leaves pagers blank; carry the holder and backup too.
    for (const [svc, s] of Object.entries(prev.services ?? {})) {
      plan.services![svc] = { ...plan.services![svc], pagerId: s.pagerId ?? null, pagerPmId: s.pagerPmId ?? null, pagerBackupId: s.pagerBackupId ?? null, pagerNote: s.pagerNote };
    }
    plan.overnightId = undefined; // overnight alternates nights; suggested, not carried
    filled.push('rounding, pagers, clinic and OR rooms');
  }

  // Drop anyone out today, or no longer on this team (a new week's rotation).
  const ok = (id: string) => allowed(id) && (!allowedIds || allowedIds.has(id));
  const svcs: Record<string, ServiceDay> = {};
  for (const svc of services) {
    const s: ServiceDay = { ...(plan.services?.[svc] ?? {}) };
    s.teamIds = keep(s.teamIds, ok);
    if (s.pagerId && !ok(s.pagerId)) s.pagerId = null;
    if (s.pagerPmId && !ok(s.pagerPmId)) s.pagerPmId = null;
    if (s.pagerBackupId && !ok(s.pagerBackupId)) s.pagerBackupId = null;
    const d = defaults[svc] ?? {};
    if (!s.time && d.time) s.time = d.time;
    if (!s.location && d.location) s.location = d.location;
    svcs[svc] = s;
  }
  plan.services = svcs;
  plan.clinic = plan.clinic.map((b) => ({ ...b, residentIds: keep(b.residentIds, ok) }));
  plan.or = plan.or.map((b) => ({ ...b, residentIds: keep(b.residentIds, ok) }));

  // With one service, everyone on this week's team rounds on it.
  if (services.length === 1 && teamIds.length > 0) {
    const first = svcs[services[0]];
    const missing = teamIds.filter((id) => allowed(id) && !first.teamIds!.includes(id));
    if (missing.length) {
      first.teamIds = [...first.teamIds!, ...missing];
      filled.push('the team');
    }
  }

  if (weekdayAttending?.trim() && services[0]) {
    svcs[services[0]].attending = weekdayAttending.trim();
    filled.push("this weekday's rounding attending");
  }
  if (services.some((svc) => defaults[svc]?.time || defaults[svc]?.location)) filled.push('usual rounding time and place');

  if (conference && !isEmptyPlan(plan)) {
    plan.conference = conference;
    filled.push('the conference');
  }

  return { plan, filled: isEmptyPlan(plan) ? [] : filled };
}

/** Remember the latest time and place she typed for a service. */
export function learnDefault(all: ServiceDefaults, rotation: string, svc: string, fields: Partial<ServiceDay>): ServiceDefaults {
  const cur = all[rotation]?.[svc] ?? {};
  const next: ServiceDefault = { ...cur };
  if (fields.time?.trim()) next.time = fields.time.trim();
  if (fields.location?.trim()) next.location = fields.location.trim();
  if (next.time === cur.time && next.location === cur.location) return all;
  return { ...all, [rotation]: { ...(all[rotation] ?? {}), [svc]: next } };
}

export function loadServiceDefaults(): ServiceDefaults {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.SERVICE_DEFAULTS) ?? '{}') as ServiceDefaults; } catch { return {}; }
}

export function saveServiceDefaults(d: ServiceDefaults): void {
  localStorage.setItem(STORAGE_KEYS.SERVICE_DEFAULTS, JSON.stringify(d));
}

/**
 * Week settings for a new week: the sign-off and the attending call row names
 * carry over from last week (names in the rows are left blank); vacation and
 * weekend call come from the master schedule. A field she has set, or cleared
 * to blank, is left alone.
 */
export function prefillHeader(
  header: WeekHeader,
  lastWeek: WeekHeader | null,
  onVacation: string[],
  weekendCall: string,
  /** Away → who she picked to cover. */
  cover: Record<string, string> = {},
): { header: WeekHeader; changed: boolean } {
  const h: WeekHeader = { ...header };
  if (h.signOff === undefined && lastWeek?.signOff) h.signOff = lastWeek.signOff;
  if (h.onCall === undefined && lastWeek?.onCall?.length) h.onCall = lastWeek.onCall.map((r) => ({ label: r.label, byDay: {} }));
  // The app's own line follows her coverage picks; one she typed stays.
  if (onVacation.length && (h.vacation === undefined || isAutoVacationLine(h.vacation, onVacation))) h.vacation = vacationLine(onVacation, cover);
  if (h.weekendCall === undefined && weekendCall) h.weekendCall = weekendCall;
  const changed = JSON.stringify(h) !== JSON.stringify(header);
  return { header: h, changed };
}

// ── Short text for the week grid and the folded rows ──────────────────────────

export function namesOf(ids: string[] | undefined | null, byId: Map<string, ScheduleResident>): string {
  return (ids ?? []).map((id) => byId.get(id)?.name).filter(Boolean).join(', ');
}

/** One line for a service, e.g. "Dood · 0700 HCH pre-op · Alpha, Bravo · pager Bravo". */
export function serviceSummary(s: ServiceDay, byId: Map<string, ScheduleResident>, fallbackAttending?: string): string {
  const when = [s.time, s.location].filter(Boolean).join(' ');
  const nameOf = (id: string) => byId.get(id)?.name ?? '?';
  const who = s.pagerId && s.pagerPmId && s.pagerPmId !== s.pagerId ? `${nameOf(s.pagerId)} AM, ${nameOf(s.pagerPmId)} PM` : s.pagerId ? nameOf(s.pagerId) : '';
  const pager = who ? `pager ${who}${s.pagerBackupId ? ` (assist ${nameOf(s.pagerBackupId)})` : ''}` : '';
  return [s.attending || fallbackAttending, when, namesOf(s.teamIds, byId), s.census, pager].filter(Boolean).join(' · ');
}
