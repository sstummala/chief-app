/**
 * Tonight's email, drafted without opening the nightly page (2026-12-24, her
 * pick: built-in rules, no AI). Used by the "Ready for you" card on This week.
 *
 * `draftNight` only reads. `saveNightDraft` writes the draft as that day's
 * plan, and is called when she reviews, copies or opens it, never before.
 * A day she already planned is used as it is: no prefill, no suggestions.
 *
 * `nightTeam`, `lastPlannedDay`, `postCallOn` and `withWeekChanges` are shared
 * with the nightly page and planner so both always show the same email.
 */
import {
  loadDayPlan, loadResidents, loadRotationConfig, loadUnavailability, loadWeekSchedule, mondayOf, previousWorkdays,
  saveWeekSchedule, shiftWeek,
  type DayPlan, type RotationScheduleConfig, type ScheduleResident, type UnavailabilityStore, type WeekHeader,
} from './schedule-builder';
import { callFriday } from './call-calendar';
import { conferencesOn, loadConferences } from './conferences';
import { dayRoster, holidayCall, isExact, rotationMatches, sameName, weekendCallFor, type MasterSchedule, type TeamOnDate } from './master-schedule';
import {
  checkDay, DIDACTICS_LINE, formatNightEmail, freePagers, hasTypedText, isEmptyPlan, keepTyped, planFor, serviceDay, servicesOf, suggestDay, suggestOvernight, unavailableReason, whatChanged,
  restPostCall, spreadResidents, sundayCallIds, tallyRecent, weekdayName, weekdayOf, weekSentPlan,
} from './nightly-plan';
import { addCases, type PastedCase } from './or-paste';
import { loadServiceDefaults, prefillDay, prefillHeader } from './nightly-prefill';
import { liveTeam, membersOn, teamFor, type RotationTeam } from './rotation-team';
import { coverFor, loadCovers, onStint, teamWithCover, type Covers } from './team-list';
import { plannerPeople, type ChiefService } from './team-sync';

const mmdd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

// ── Shared with the nightly page ──────────────────────────────────────────────

export interface NightTeam {
  /** The master schedule's team that week (null outside the schedule). */
  team: TeamOnDate | null;
  /** What she changed on top of the schedule for this rotation. */
  rotTeam: RotationTeam | undefined;
  /** Everyone on the team that day, as roster ids. */
  memberIds: string[];
  /** Those who are there without her adding them: the schedule's residents, whoever covers, students on their dates. */
  scheduleIds: string[];
  /** Away that day → who she picked to cover. */
  cover: Record<string, string>;
  /** Who the planner offers. */
  people: ScheduleResident[];
  /** This week's residents as roster ids. */
  teamIds: string[];
  /** Who may be carried into a new day (team, students, PAs); undefined = anyone. */
  allowedIds: Set<string> | undefined;
}

export function nightTeam(
  service: ChiefService, dateIso: string, roster: ScheduleResident[], master: MasterSchedule | null,
  rotationTeams: RotationTeam[], savedPlanJson: string, showEveryone = false, covers: Covers = loadCovers(),
): NightTeam {
  const team = master ? teamWithCover(master, dateIso, service.masterRotations, covers) : null;
  const saved = teamFor(rotationTeams, service.name, dateIso);
  // Off the schedule there are no residents to read, so an older team keeps its own.
  const rotTeam = saved && team ? liveTeam(saved, roster, master) : saved;
  const isResident = (r: ScheduleResident) => !r.role || r.role === 'resident';
  const scheduleIds = roster
    .filter((r) => (isResident(r) && !!team?.team.some((t) => sameName(t.name, r.name))) || onStint(r, service.name, dateIso))
    .map((r) => r.id);
  const memberIds = membersOn(rotTeam, scheduleIds);
  // A student with dates is offered on those days only; one without, as before.
  const here = roster.filter((r) => r.role !== 'student' || !r.stints || memberIds.includes(r.id));
  const cover = Object.fromEntries((team?.onVacation ?? []).flatMap((n) => { const c = coverFor(master, n, dateIso, covers); return c ? [[n, c]] : []; }));
  return {
    scheduleIds,
    cover,
    team,
    rotTeam,
    memberIds,
    people: rotTeam && !showEveryone
      ? roster.filter((r) => memberIds.includes(r.id) || savedPlanJson.includes(r.id))
      : showEveryone ? roster
      : [...new Set([...plannerPeople(here, team?.team ?? null, savedPlanJson), ...roster.filter((r) => savedPlanJson.includes(r.id))])],
    teamIds: roster.filter((r) => memberIds.includes(r.id) && isResident(r)).map((r) => r.id),
    allowedIds: rotTeam ? new Set(memberIds) : team ? new Set(plannerPeople(here, team.team, '').map((r) => r.id)) : undefined,
  };
}

/**
 * Monday: whoever had Sunday call is post-call. The call calendar also has
 * holiday shifts (a Monday, a Thursday), so the day after one of those counts
 * too. Home call never does.
 */
export function sundayPostCall(master: MasterSchedule | null, dateIso: string, roster: ScheduleResident[]): string[] {
  if (!master) return [];
  const monday = weekdayOf(dateIso) === 1;
  const yesterday = new Date(Date.parse(dateIso + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  const call = master.call.find((c) => c.friday === callFriday(yesterday));
  if (!call) return [];
  const lines = call.lines.filter((l) => {
    const shift = l.slice(0, l.indexOf(': '));
    return !/ Home\b/.test(shift) && (monday || isExact(call, shift));
  });
  return sundayCallIds(lines, roster, weekdayName(yesterday).slice(0, 3));
}

/** Everyone post-call that day: Sunday call on a Monday, or last night's overnight PRN. */
export function postCallOn(rotationName: string, dateIso: string, sundayIds: string[]): string[] {
  const last = weekdayOf(dateIso) !== 1 ? planFor(rotationName, previousWorkdays(dateIso, 1)[0]).overnightId : null;
  return [...sundayIds, ...(last ? [last] : [])];
}

/** Not in that day: marked out, or their regular day off. */
export function notInOn(roster: ScheduleResident[], unavailability: UnavailabilityStore, dateIso: string): Set<string> {
  return new Set(roster.filter((r) => unavailableReason(r, dateIso, unavailability)).map((r) => r.id));
}

/** The most recent planned workday in the last seven. */
export function lastPlannedDay(rotationName: string, dateIso: string): { date: string; plan: DayPlan } | null {
  for (const date of previousWorkdays(dateIso, 7)) {
    const plan = planFor(rotationName, date);
    if (!isEmptyPlan(plan)) return { date, plan };
  }
  return null;
}

/** Puts what differs from the whole-week email at the top, when that day went out in one. */
export function withWeekChanges(
  text: string, rotationName: string, config: RotationScheduleConfig, dateIso: string,
  residents: ScheduleResident[], header: WeekHeader, unavailability: UnavailabilityStore,
): string {
  const sent = weekSentPlan(rotationName, dateIso);
  if (!sent) return text;
  const before = formatNightEmail(sent, config, dateIso, residents, header, unavailability);
  const changes = whatChanged(before, text).filter((l) => !/^(monday|tuesday|wednesday|thursday|friday)\b/i.test(l));
  return changes.length
    ? `Changes from the weekly plan:\n${changes.map((c) => `- ${c}`).join('\n')}\n\n${text}`
    : `No changes from the weekly plan.\n\n${text}`;
}

/**
 * The conference line for a new day: the conference calendar, didactics on a
 * Thursday, and the rotation's repeating item. Undefined when there is nothing
 * beyond the repeating item, which prints by itself.
 */
export function conferenceNote(dateIso: string, standing?: string): string | undefined {
  const known = [conferencesOn(loadConferences(), dateIso)];
  if (weekdayOf(dateIso) === 4 && !/didactic/i.test(standing ?? '')) known.push(DIDACTICS_LINE);
  const parts = known.filter(Boolean);
  return parts.length ? [standing?.trim(), ...parts].filter(Boolean).join('. ') : undefined;
}

/** The next day she writes a nightly email for: weekdays the holiday call team covers are skipped. */
export function nextEmailDay(master: MasterSchedule | null, firstWorkday: string): string {
  let d = firstWorkday;
  while (holidayCall(master, d).length) {
    do d = new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10); while ([0, 6].includes(weekdayOf(d)));
  }
  return d;
}

// ── The draft ────────────────────────────────────────────────────────────────

/** Which service's email she writes for this date, or null when there is none to write. */
export function serviceForNight(
  services: ChiefService[], dateIso: string, master: MasterSchedule | null, myName: string,
  rotationTeams: RotationTeam[], lastUsed: string | null,
): ChiefService | null {
  const used = services.find((s) => s.name === lastUsed) ?? null;
  const me = myName.trim() && master ? dayRoster(master, dateIso).people.find((p) => sameName(p.name, myName)) : undefined;
  if (me?.onVacation) return null;
  const rotation = me?.rotation && !/holiday/i.test(me.rotation) ? me.rotation : '';
  const mine = rotation && services.find((s) => rotationMatches(rotation, s.masterRotations));
  if (mine) return mine;
  const set = services.filter((s) => teamFor(rotationTeams, s.name, dateIso));
  if (set.length) return used && set.includes(used) ? used : set[0];
  // On another rotation, or a holiday week: nothing to write.
  if (me?.rotation) return null;
  return used;
}

export interface NightDraft {
  service: string;
  dateIso: string;
  subject: string;
  /** Without patient initials or MRNs: the page adds those at display only (withPhi). */
  body: string;
  /** Residents on the email, to look up addresses. */
  names: string[];
  /** She already planned this day. */
  planned: boolean;
  /** "Wednesday 12/23", when the day was carried over. */
  startedFrom: string | null;
  /** What the rules picked, e.g. "Onc pager: Bravo". */
  picked: string[];
  /** What it could not fill. */
  needs: string[];
  plan: DayPlan;
  header: WeekHeader;
}

/** A plan to try instead of the saved one: the request box previews with this. */
export interface WhatIf { plan: DayPlan; unavailability: UnavailabilityStore }

export function draftNight(
  service: ChiefService, dateIso: string, master: MasterSchedule | null, rotationTeams: RotationTeam[], whatIf?: WhatIf,
  /** Epic's cases to put on the day (paste-box.ts). */
  cases?: PastedCase[],
  /** They are the day's whole list, so cases not among them go. */
  replace = false,
): NightDraft | null {
  const name = service.name;
  const roster = loadResidents();
  const config = loadRotationConfig(name);
  const unavailability = whatIf?.unavailability ?? loadUnavailability();
  const week = loadWeekSchedule(name, mondayOf(dateIso));
  const saved = whatIf?.plan ?? loadDayPlan(week, dateIso);
  const planned = !isEmptyPlan(saved);
  const { team, rotTeam, people, cover, teamIds, allowedIds } = nightTeam(service, dateIso, roster, master, rotationTeams, JSON.stringify(saved));
  const services = servicesOf(config);
  const weekday = weekdayOf(dateIso);

  const lastWeek = loadWeekSchedule(name, shiftWeek(week.weekMonday, -1)).header ?? null;
  const { header } = prefillHeader(week.header ?? {}, lastWeek, team?.onVacation ?? [], (master && weekendCallFor(master, dateIso)?.lines.join('\n')) ?? '', cover);
  const postCall = postCallOn(name, dateIso, sundayPostCall(master, dateIso, roster));

  let plan = saved;
  let startedFrom: string | null = null;
  const picked: string[] = [];
  if (!planned) {
    const last = lastPlannedDay(name, dateIso);
    plan = prefillDay({
      prev: last?.plan ?? null, services, defaults: loadServiceDefaults()[name] ?? {},
      weekdayAttending: header.roundingByWeekday?.[weekday], teamIds,
      outIds: notInOn(roster, unavailability, dateIso), allowedIds,
      conference: conferenceNote(dateIso, rotTeam?.standing?.[weekday]),
    }).plan;
    // Nothing known about this day: no draft rather than an empty one.
    if (!last && !teamIds.length && !cases && !hasTypedText(saved)) return null;
    plan = keepTyped(plan, saved);
    // Epic says which rooms run today, so a carried-over room with no case goes.
    if (cases) plan = { ...plan, or: addCases(plan.or, cases).filter((b) => b.cases?.length) };
    if (last) startedFrom = `${weekdayName(last.date)} ${mmdd(last.date)}`;
    const tally = tallyRecent(name, dateIso, people);
    const s = suggestDay(restPostCall(plan, config, people, postCall), config, dateIso, people, unavailability, tally, postCall);
    const pagers = freePagers(spreadResidents(s.plan, config, people), config, dateIso, people, unavailability, tally, postCall);
    plan = pagers.plan;
    picked.push(...s.filled, ...pagers.filled);
    if (config.overnight && !plan.overnightId) {
      const r = suggestOvernight(name, dateIso, people, unavailability, tally);
      if (r) { plan = { ...plan, overnightId: r.id }; picked.push(`Overnight onc PRN: ${r.name}`); }
    }
  } else if (cases) {
    const had = new Set(plan.or.map((b) => b.id));
    // A day that only filled itself from the last one: its rooms were a guess, and Epic says which run.
    const before = plan.or.some((b) => b.cases?.some((c) => c.trim())) ? [] : lastPlannedDay(name, dateIso)?.plan.or ?? [];
    const guessed = (b: DayPlan['or'][number]) => !b.note && before.some((x) => x.label === b.label && (x.room ?? '') === (b.room ?? ''));
    const guesses = new Set(plan.or.filter(guessed).map((b) => b.id));
    plan = { ...plan, or: addCases(plan.or, cases, replace).filter((b) => b.cases?.some((c) => c.trim()) || !guesses.has(b.id)) };
    const staffed = suggestDay(plan, config, dateIso, people, unavailability, tallyRecent(name, dateIso, people), postCall, true).plan.or;
    plan = { ...plan, or: plan.or.map((b) => (had.has(b.id) ? b : staffed.find((s) => s.id === b.id) ?? b)) };
  }

  const standing = rotTeam?.standing;
  const emailHeader = { ...header, standing };
  const needs: string[] = [];
  if (!plan.or.some((b) => b.cases?.some((c) => c.trim()))) needs.push('OR cases: paste them from Epic, if there are any.');
  if (!serviceDay(plan, services[0]).attending && !plan.roundingAttending && !header.roundingByWeekday?.[weekday]) needs.push('Rounding attending.');
  const blankCall = (header.onCall ?? []).filter((r) => r.label.trim() && !r.byDay?.[weekday]?.trim()).map((r) => r.label.trim());
  if (blankCall.length) needs.push(`Attending on call: ${blankCall.join(', ')}.`);
  for (const c of checkDay({ ...plan, conference: plan.conference || standing?.[weekday] }, config, dateIso, people, unavailability, postCall)) {
    if (c.level === 'warn' || /didactics/i.test(c.text)) needs.push(c.text);
  }

  return {
    service: name, dateIso, planned, startedFrom, picked, needs, plan, header,
    subject: `${name} ${mmdd(dateIso)}`,
    body: withWeekChanges(formatNightEmail(plan, config, dateIso, people, emailHeader, unavailability), name, config, dateIso, people, emailHeader, unavailability),
    names: people.filter((r) => !r.role || r.role === 'resident').map((r) => r.name),
  };
}

/** Save the draft as that day's plan. A day planned in the meantime is left alone. */
export function saveNightDraft(d: NightDraft): void {
  const week = loadWeekSchedule(d.service, mondayOf(d.dateIso));
  const saved = loadDayPlan(week, d.dateIso);
  if (!isEmptyPlan(saved)) return;
  saveWeekSchedule({ ...week, header: d.header, dayPlans: { ...(week.dayPlans ?? {}), [d.dateIso]: keepTyped(d.plan, saved) } });
}
