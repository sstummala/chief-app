/**
 * The nightly plan: one day's assignments, written the night before and sent
 * as an email. Built on the 'onc-daily' DayPlan in schedule-builder.ts.
 *
 * Everything here is a suggestion or a warning, never a block — the chief
 * decides. Rules come from Shilpa (2026-10-19):
 *   • GynOnc OR: at least a PGY3 or PGY4 plus a second learner (PGY1 or student).
 *     PGY2s are usually not on GynOnc cases.
 *   • PGY1s on their own take only basic benign cases (basic hysteroscopy,
 *     basic laparoscopy, robot bedside assist).
 *   • Someone holds each service's pager at all times; the R3 is default first call.
 *   • Didactics every Thursday from 12:30 (pagers forwarded).
 *   • IHC: an R3/R4 takes overnight onc PRN home call, alternating nights.
 *   • Built-in continuity clinic half days and regular days off are respected.
 *
 * Two email layouts, matching the emails she shared:
 *   • 'sections' — UUMC GynOnc and Beeper: Rounds / Conference / Clinic / Pager
 *     / OR rooms with cases / call.
 *   • 'by-person' — IHC: rounding per service with census, one line per person
 *     listing their day, ORs grouped by hospital, then the call lines.
 * Case lines are procedures only. Patient names never go in the app.
 */

import { endsMidWord } from './case-names';
import { readableLine } from './case-wording';
import { minutesOf } from './or-paste';
import {
  attendingsOf, loadWeekSchedule, mondayOf, previousWorkdays, unavailableResidentIdsOn, emptyDayPlan, orName, personTag,
  clinicDaysOf, clinicHalfOf, clinicHalvesOn, clinicName, emailName, halvesText, withEmailNames,
  type DayPlan, type AssignmentBlock, type ScheduleResident, type UnavailabilityStore, type WeekHeader,
  type RotationScheduleConfig, type ServiceDay,
} from './schedule-builder';
import { fridayOfWeek, sameName, weekendCallByDate } from './master-schedule';
import { STORAGE_KEYS } from './storage-keys';
import { rowText, type TeamRow } from './team-list';

export const DIDACTICS_LINE = 'Afternoon didactics, forward pagers at 1230';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekdayOf(dateIso: string): number {
  return new Date(dateIso + 'T12:00:00').getDay();
}

export function weekdayName(dateIso: string): string {
  return WEEKDAY_NAMES[weekdayOf(dateIso)];
}

export function servicesOf(config: Pick<RotationScheduleConfig, 'services'>): string[] {
  return config.services?.length ? config.services : ['Onc'];
}

export function pagerServicesOf(config: Pick<RotationScheduleConfig, 'services' | 'pagers'>): string[] {
  return config.pagers ?? servicesOf(config);
}

const isOncService = (name: string) => /onc/i.test(name);

/** The saved plan for a date (empty when nothing is saved yet). */
export function planFor(rotationName: string, dateIso: string): DayPlan {
  return loadWeekSchedule(rotationName, mondayOf(dateIso)).dayPlans?.[dateIso] ?? emptyDayPlan();
}

export function serviceDay(plan: DayPlan, service: string): ServiceDay {
  return plan.services?.[service] ?? {};
}

/** The hospital an OR is at: as she typed it, else the start of the room ("IMC OR 05" → IMC). */
export function siteOf(block: Pick<AssignmentBlock, 'site' | 'room'>): string {
  return block.site?.trim() || block.room?.match(/^\s*(.*?)\s*\bOR\b/)?.[1]?.trim() || '';
}

/** Which service an OR block belongs to: its own setting, else the rotation's first service. */
export function blockService(block: AssignmentBlock, config: Pick<RotationScheduleConfig, 'services'>): string {
  if (block.service) return block.service;
  // "LDS OR 3" is the LDS service's, when the rotation has one.
  const site = siteOf(block).toLowerCase();
  const services = servicesOf(config);
  return services.find((s) => s.toLowerCase() === site) ?? services[0];
}

/** A GynOnc room for sure. With several services (IHC) a room nobody placed is not: `blockService` only defaults to the first. */
function needsSenior(block: AssignmentBlock, config: Pick<RotationScheduleConfig, 'services'>): boolean {
  if (!block.service && servicesOf(config).length > 1) return false;
  return isOncService(blockService(block, config));
}

/**
 * Her rule for an R1 without an older resident: basic hysteroscopy, basic
 * laparoscopy or robot bedside assist. Read narrowly from the case names; no
 * cases yet counts as basic, because nothing says otherwise.
 */
const BASIC = /hysterosc|\bd\s*&\s*c\b|curettage|diagnostic|tubal|steriliz|salpingectomy|\bbs\b|\blsc\b|laparoscop|\biud\b|intrauterine device|\beua\b|exam under/i;
/** Everything a basic case can say. A name with any other word in it (a septum, a cerclage, an appendix) is not one. */
const BASIC_WORDS = new Set(`hysteroscopy hysteroscopic laparoscopy laparoscopic lsc diagnostic operative surgical dilation dilatation dilatations dilation curettage curettages suction d&c d c d&e evacuation
  endometrial endometrium endocervical biopsy biopsies sampling ablation novasure minerva myosure truclear polypectomy polypectomies polyp polyps removal insertion placement replacement exchange iud iuds intrauterine device mirena
  nexplanon implant salpingectomy salpingectomies bs tubal tubals ligation sterilization sterilisation occlusion clips clip filshie bilateral left right unilateral partial complete exam examination under anesthesia eua cystoscopy
  chromopertubation chromotubation peritoneal washings pap smear vaginal vagina vulvar vulva cervical cervix uterus uterine perineum ectopic pregnancy retained products ultrasound guidance guided pediatric rectal pelvic
  and with w of the for via to under in or possible poss a on n foreign body`.split(/\s+/));
export const basicCase = (line: string): boolean => {
  if (!line.trim()) return true;
  const name = line.replace(/^\s*(?:\d{1,2}[:.]?\d{0,2}\s*(?:[AP]M\b)?|TF\b)[\s:-]*/i, '').replace(/\([^()]*\)/g, ' ')
    // A cut last word says nothing.
    .replace(/[A-Za-z]*\s*(\.{2,}|…)\s*$/, ' ');
  return BASIC.test(line) && name.toLowerCase().split(/[^a-z&]+/).filter(Boolean).every((w) => BASIC_WORDS.has(w));
};
/** How big a room's biggest case is, to give the seniors there are to the biggest first. */
const BIGGEST = /debulk|hipec|hypertherm|cytoreduc|exenterat|staging|radical\W+(?:\w+\W+){0,3}hysterectomy|hysterectomy\W+(?:\w+\W+){0,3}radical/i;
const BIG = /radical|(?:hysterectomy|\bt[lav]h\b|\brta?lh\b).*(?:lymph|\bnodes?\b)|(?:lymphadenectomy|node dissection).*hysterectomy/i;
/** A hysterectomy, a pelvic floor repair from above or a robotic case is bigger than a cystectomy or a myomectomy through the scope. */
const MAJOR = /hysterectomy|\br?-?t[lav]h\b|\blavh\b|\blsh\b|sacrocolpo|sacrohyst|robot|\bra-|laparotomy|\bex lap\b|\bxl\b|abdominal myomectomy|myomectomy, abdominal|debulk/i;
const NOT_SMALL = /hysterectomy|\br?-?t[lav]h\b|\blavh\b|\blsh\b|robot|\bra-|myomectomy|pexy|colpo(?!scopy)|sling|fistula|radical|debulk|staging|laparotomy|\bxl\b|\bex lap\b|exenteration|lymph|endometriosis|vulvectomy|cesarean|ooph|\bbso\b|cystectomy|adhesion|\bloa\b|laparoscop|\blsc\b|septum|isthmocele|abdominal cerclage|cerclage, abdominal/i;
const SMALL = /\bleep\b|loop electro|coni[sz]|\bckc\b|biops|\beua\b|exam under|\bd\s*&\s*[ce]\b|curettage|lesion|\biud\b|brachy|tandem|hysteroscop|\bports?\b|catheter|ablation|cerclage|labi[ao]plasty|bartholin|marsupial|polypectomy/i;
const caseSize = (c: string): number => (BIGGEST.test(c) ? 3 : BIG.test(c) ? 2.5 : basicCase(c) || (SMALL.test(c) && !NOT_SMALL.test(c)) ? 1 : MAJOR.test(c) ? 2.2 : 2);
const roomSize = (b: AssignmentBlock): number => Math.max(0, ...(b.cases ?? []).filter((c) => c.trim()).map(caseSize));
const basicRoom = (b: AssignmentBlock): boolean => (b.cases ?? []).every(basicCase);

/** Nobody and nothing is assigned yet. A day can be empty and still hold a line she typed: `hasTypedText`. */
export function isEmptyPlan(p: DayPlan): boolean {
  const svc = Object.values(p.services ?? {});
  return p.or.length === 0 && p.clinic.length === 0 && !p.overnightId && !p.roundingAttending
    && svc.every((s) => !s.pagerId && !s.attending && !s.time && !(s.teamIds?.length));
}

const TEXT_LINES = ['conference', 'roundsNote', 'preRounding', 'floorConsults', 'extraNote'] as const;
const SERVICE_TEXT = ['census', 'location', 'pagerNote'] as const;

/** Did she type a line on this day (conference, a note, the census …)? */
export function hasTypedText(p: DayPlan): boolean {
  return TEXT_LINES.some((k) => p[k]?.trim())
    || Object.values(p.personNotes ?? {}).some((n) => n.trim())
    || Object.values(p.services ?? {}).some((s) => SERVICE_TEXT.some((k) => s[k]?.trim()));
}

/** A day the app filled in, with every line she had already typed kept as she wrote it. */
export function keepTyped(filled: DayPlan, typed: DayPlan): DayPlan {
  if (!hasTypedText(typed)) return filled;
  const out: DayPlan = { ...filled };
  for (const k of TEXT_LINES) if (typed[k]?.trim()) out[k] = typed[k];
  if (typed.personNotes) out.personNotes = { ...(filled.personNotes ?? {}), ...typed.personNotes };
  for (const [svc, s] of Object.entries(typed.services ?? {})) {
    const own = Object.fromEntries(SERVICE_TEXT.filter((k) => s[k]?.trim()).map((k) => [k, s[k]]));
    if (Object.keys(own).length) out.services = { ...(out.services ?? {}), [svc]: { ...(out.services?.[svc] ?? {}), ...own } };
  }
  return out;
}

// ── Who is doing what ────────────────────────────────────────────────────────

const isResident = (r: ScheduleResident) => !r.role || r.role === 'resident';
const isSenior = (r: ScheduleResident) => isResident(r) && r.pgyLevel >= 3;
const isJuniorLearner = (r: ScheduleResident) => r.role === 'student' || (isResident(r) && r.pgyLevel === 1);

function idsIn(blocks: AssignmentBlock[]): Set<string> {
  return new Set(blocks.flatMap((b) => b.residentIds));
}

function pagerHolders(plan: DayPlan): string[] {
  return Object.values(plan.services ?? {}).flatMap((s) => [s.pagerId, s.pagerPmId]).filter((id): id is string => !!id);
}

// ── Fairness ─────────────────────────────────────────────────────────────────

export interface Tally { or: number; clinic: number; pager: number; night: number; days: number }

/**
 * Per person over the last `workdays` weekdays before `dateIso`: OR days,
 * clinic days, pager days (any service) and overnight PRN nights, from the
 * saved plans. `days` is how many of those weekdays had a saved plan at all.
 */
export function tallyRecent(
  rotationName: string,
  dateIso: string,
  residents: ScheduleResident[],
  workdays = 10,
): Map<string, Tally> {
  const tally = new Map<string, Tally>(residents.map((r) => [r.id, { or: 0, clinic: 0, pager: 0, night: 0, days: 0 }]));
  for (const day of previousWorkdays(dateIso, workdays)) {
    const plan = planFor(rotationName, day);
    const planned = !isEmptyPlan(plan);
    const inOr = idsIn(plan.or);
    const inClinic = idsIn(plan.clinic);
    const pagers = pagerHolders(plan);
    for (const r of residents) {
      const t = tally.get(r.id)!;
      if (planned) t.days += 1;
      if (inOr.has(r.id)) t.or += 1;
      if (inClinic.has(r.id)) t.clinic += 1;
      if (pagers.includes(r.id)) t.pager += 1;
      if (plan.overnightId === r.id) t.night += 1;
    }
  }
  return tally;
}

// ── Availability ─────────────────────────────────────────────────────────────

/** Why someone can't take a new assignment on this day, or null when they can. */
export function unavailableReason(
  r: ScheduleResident,
  dateIso: string,
  unavailability: UnavailabilityStore,
): string | null {
  if (unavailableResidentIdsOn(unavailability, dateIso).has(r.id)) return 'marked out';
  if (r.offWeekdays?.includes(weekdayOf(dateIso))) return `off ${weekdayName(dateIso)}s`;
  return null;
}

// ── Suggestions ──────────────────────────────────────────────────────────────

function fewest(people: ScheduleResident[], score: (r: ScheduleResident) => number): ScheduleResident | null {
  if (people.length === 0) return null;
  return people.reduce((best, r) => (score(r) < score(best) ? r : best));
}

/**
 * Pager holder for one service: a resident who is in, preferably not in the
 * OR, not in continuity clinic that day and not already holding another
 * pager, with the fewest recent pager days. GynOnc ties go R3 (default first
 * call), then R4, then R2; benign pagers go to the R2, then the R1, then seniors.
 */
export function suggestPager(
  plan: DayPlan,
  service: string,
  dateIso: string,
  residents: ScheduleResident[],
  unavailability: UnavailabilityStore,
  tally: Map<string, Tally>,
): ScheduleResident | null {
  const otherPagers = new Set(Object.entries(plan.services ?? {}).filter(([k]) => k !== service).flatMap(([, s]) => [s.pagerId, s.pagerPmId]));
  const onc = isOncService(service);
  const pool = residents.filter((r) => isResident(r) && (onc ? r.pgyLevel >= 2 : true)
    && !unavailableReason(r, dateIso, unavailability) && !otherPagers.has(r.id));
  const inOr = idsIn(plan.or);
  const notOperating = pool.filter((r) => !inOr.has(r.id));
  const candidates = notOperating.length > 0 ? notOperating : pool;
  const order = onc ? [3, 4, 2] : [2, 1, 3, 4];
  const rank = (r: ScheduleResident) => order.indexOf(r.pgyLevel) + (clinicHalvesOn(r, weekdayOf(dateIso)).length ? 5 : 0);
  return fewest(candidates, (r) => (tally.get(r.id)?.pager ?? 0) * 10 + rank(r));
}

/**
 * A team for one OR block. GynOnc rooms get a senior (R3/R4) plus a second
 * learner (R1 or student); other rooms get the free resident with the fewest
 * recent OR days plus a student when one is free. People already in clinic,
 * another OR, out, or on their continuity half day are skipped.
 */
export function suggestOrTeam(
  plan: DayPlan,
  blockId: string,
  config: Pick<RotationScheduleConfig, 'services'>,
  dateIso: string,
  residents: ScheduleResident[],
  unavailability: UnavailabilityStore,
  tally: Map<string, Tally>,
  /** A room added to a day that is already planned: whoever holds a pager is asked last. */
  keepPagersFree = false,
): string[] {
  const block = plan.or.find((b) => b.id === blockId);
  const busy = new Set([
    ...idsIn(plan.clinic),
    ...plan.or.filter((b) => b.id !== blockId).flatMap((b) => b.residentIds),
  ]);
  const weekday = weekdayOf(dateIso);
  const free = residents.filter((r) =>
    !busy.has(r.id) && !unavailableReason(r, dateIso, unavailability) && clinicHalvesOn(r, weekday).length === 0);
  const holding = new Set(keepPagersFree ? pagerHolders(plan) : []);
  const orDays = (r: ScheduleResident) => (tally.get(r.id)?.or ?? 0) + (holding.has(r.id) ? 1000 : 0);

  if (block && needsSenior(block, config)) {
    const lead = fewest(free.filter(isSenior), orDays);
    // No R3 or R4 left: the room stays open and is flagged, rather than given to a student or R1 alone.
    if (!lead) return [];
    const second = fewest(free.filter((r) => isJuniorLearner(r) && r.id !== lead?.id), orDays);
    return [lead, second].filter((r): r is ScheduleResident => !!r).map((r) => r.id);
  }
  const unsure = !!block && isOncService(blockService(block, config));
  const bigger = !!block && !basicRoom(block);
  const leadFrom = (who: ScheduleResident[], anyone: boolean) => (unsure && fewest(who.filter(isSenior), orDays)) || (bigger && fewest(who.filter((r) => isResident(r) && r.pgyLevel >= 2), orDays)) || (anyone ? fewest(who.filter(isResident), orDays) : null);
  // Someone without a pager who can lead this room, before the pager holder.
  const lead = leadFrom(free.filter((r) => !holding.has(r.id)), !bigger) || leadFrom(free, true);
  if (!lead) return [];
  const student = fewest(free.filter((r) => r.role === 'student'), orDays);
  return [lead, student].filter((r): r is ScheduleResident => !!r).map((r) => r.id);
}

/**
 * Overnight onc PRN (IHC): an R3/R4 who is in, preferring whoever did not take
 * last night, then the fewest recent nights.
 */
export function suggestOvernight(
  rotationName: string,
  dateIso: string,
  residents: ScheduleResident[],
  unavailability: UnavailabilityStore,
  tally: Map<string, Tally>,
): ScheduleResident | null {
  const lastNight = planFor(rotationName, previousWorkdays(dateIso, 1)[0]).overnightId;
  const pool = residents.filter((r) => isSenior(r) && !unavailableReason(r, dateIso, unavailability));
  return fewest(pool, (r) => (r.id === lastNight ? 100 : 0) + (tally.get(r.id)?.night ?? 0));
}

/**
 * Tomorrow, started from the last saved day: same rounding attendings, places,
 * times and teams; same clinic and OR blocks (attending, room, people). Cases,
 * pagers and the overnight are left empty because they change every day.
 */
export function startFrom(prev: DayPlan): DayPlan {
  const services: Record<string, ServiceDay> = {};
  for (const [k, s] of Object.entries(prev.services ?? {})) {
    services[k] = { attending: s.attending, time: s.time, location: s.location, teamIds: s.teamIds };
  }
  return {
    ...emptyDayPlan(),
    services,
    roundsNote: prev.roundsNote,
    clinic: prev.clinic.map((b) => ({ ...b, id: crypto.randomUUID() })),
    or: prev.or.map((b) => ({ ...b, id: crypto.randomUUID(), cases: [] })),
  };
}

/**
 * A day started from the last one: who was up overnight comes out of the ORs
 * and clinics, and a room without someone to lead it is emptied, so
 * suggestDay fills it again. Rounding is left to her.
 */
export function restPostCall(plan: DayPlan, config: Pick<RotationScheduleConfig, 'services'>, residents: ScheduleResident[], postCallIds: string[]): DayPlan {
  const byId = new Map(residents.map((r) => [r.id, r]));
  const rest = (ids: string[]) => ids.filter((id) => !postCallIds.includes(id));
  return {
    ...plan,
    clinic: plan.clinic.map((b) => ({ ...b, residentIds: rest(b.residentIds) })),
    or: plan.or.map((b) => {
      const left = rest(b.residentIds);
      const led = left.some((id) => { const r = byId.get(id); return !!r && (needsSenior(b, config) ? isSenior(r) : isResident(r) && (r.pgyLevel >= 2 || basicRoom(b))); });
      return { ...b, residentIds: led ? left : [] };
    }),
  };
}

/** Benign rooms: a resident in every room before a second one anywhere. The most junior extra moves. */
export function spreadResidents(plan: DayPlan, config: Pick<RotationScheduleConfig, 'services'>, residents: ScheduleResident[]): DayPlan {
  const byId = new Map(residents.map((r) => [r.id, r]));
  const or = plan.or.map((b) => ({ ...b, residentIds: [...b.residentIds] }));
  const inRoom = (b: AssignmentBlock) => b.residentIds.map((id) => byId.get(id)).filter((r): r is ScheduleResident => !!r && isResident(r));
  const benign = or.filter((b) => !needsSenior(b, config));
  for (const b of benign) {
    if (inRoom(b).length) continue;
    const from = benign.filter((x) => inRoom(x).length > 1).sort((x, y) => inRoom(y).length - inRoom(x).length)[0];
    if (!from) break;
    const byLevel = inRoom(from).sort((x, y) => x.pgyLevel - y.pgyLevel);
    // The most junior goes, unless the empty room has a bigger case and someone older can be spared.
    const extra = (!basicRoom(b) && byLevel.slice(0, basicRoom(from) ? undefined : -1).find((r) => r.pgyLevel >= 2)) || byLevel[0];
    from.residentIds = from.residentIds.filter((id) => id !== extra.id);
    b.residentIds.unshift(extra.id);
  }
  // The seniors there are go to the biggest cases: a team carried over to a LEEP moves to the debulking no one has.
  const led = (b: AssignmentBlock) => inRoom(b).some(isSenior);
  const seniorRooms = or.filter((b) => needsSenior(b, config));
  for (const b of [...seniorRooms].sort((x, y) => roomSize(y) - roomSize(x))) {
    if (led(b)) continue;
    const from = seniorRooms.filter((x) => led(x) && !x.note && roomSize(x) < roomSize(b)).sort((x, y) => roomSize(x) - roomSize(y))[0];
    if (from) [b.residentIds, from.residentIds] = [from.residentIds, b.residentIds];
  }
  // An R1 alone on a bigger case changes places with an R2 or above alone on a basic or smaller one.
  const alone = (b: AssignmentBlock) => (inRoom(b).length === 1 ? inRoom(b)[0] : undefined);
  for (const b of benign.filter((x) => !basicRoom(x) && alone(x)?.pgyLevel === 1)) {
    const other = benign.filter((x) => (basicRoom(x) || roomSize(x) < roomSize(b)) && (alone(x)?.pgyLevel ?? 0) >= 2).sort((x, y) => roomSize(x) - roomSize(y))[0];
    if (!other) break;
    const [r1, older] = [alone(b)!.id, alone(other)!.id];
    b.residentIds = b.residentIds.map((id) => (id === r1 ? older : id));
    other.residentIds = other.residentIds.map((id) => (id === older ? r1 : id));
  }
  // Not enough people for every room: the R1 has the basic one, and the bigger one is the one left to ask about.
  for (const b of benign.filter((x) => !basicRoom(x) && alone(x)?.pgyLevel === 1)) {
    const basic = benign.find((x) => x.cases?.some((c) => c.trim()) && basicRoom(x) && !inRoom(x).length);
    if (!basic) break;
    const r1 = alone(b)!.id;
    b.residentIds = b.residentIds.filter((id) => id !== r1);
    basic.residentIds.unshift(r1);
  }
  return { ...plan, or };
}

// ── Checks ───────────────────────────────────────────────────────────────────

export interface PlanCheck { level: 'warn' | 'info'; text: string }

export function checkDay(
  plan: DayPlan,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers' | 'overnight'>,
  dateIso: string,
  residents: ScheduleResident[],
  unavailability: UnavailabilityStore,
  /** Who was up overnight: yesterday's overnight PRN, or Sunday's weekend call on a Monday. */
  postCallIds: string[] = [],
): PlanCheck[] {
  const checks: PlanCheck[] = [];
  const byId = new Map(residents.map((r) => [r.id, r]));
  const weekday = weekdayOf(dateIso);
  const people = (ids: string[]) => ids.map((id) => byId.get(id)).filter((r): r is ScheduleResident => !!r);

  for (const svc of pagerServicesOf(config)) {
    const holder = byId.get(serviceDay(plan, svc).pagerId ?? '');
    if (!serviceDay(plan, svc).pagerId) checks.push({ level: 'warn', text: `No one is holding the ${svc} pager${serviceDay(plan, svc).pagerPmId ? ' in the AM' : ''}.` });
    else if (holder) {
      const free = betterPager(plan, svc, dateIso, residents.filter((r) => !postCallIds.includes(r.id)), unavailability, new Map());
      const operating = plan.or.some((b) => b.residentIds.includes(holder.id));
      const halves = pagerClinic(plan, svc, holder, weekday);
      const busy = operating ? 'is in the OR' : halves.length ? `has ${halvesText(halves)} clinic` : '';
      if (free && busy) checks.push({ level: 'warn', text: `${holder.name} has the ${svc} pager and ${busy}. ${free.name} is ${operating ? 'not in an OR' : 'free'}.` });
      else if (operating) {
        // Free, but not someone the app would give this pager to (an R1 and the Onc pager): she decides.
        const taken = new Set([...plan.or, ...plan.clinic].flatMap((b) => b.residentIds));
        const spare = residents.filter((r) => isResident(r) && !taken.has(r.id) && !postCallIds.includes(r.id) && clinicHalvesOn(r, weekday).length === 0
          && !unavailableReason(r, dateIso, unavailability) && !Object.values(plan.services ?? {}).some((s) => s.pagerId === r.id || s.pagerPmId === r.id));
        if (spare.length) checks.push({ level: 'warn', text: `${holder.name} has the ${svc} pager and is in the OR. ${spare.map((r) => `${r.name} (R${r.pgyLevel})`).join(' and ')} ${spare.length > 1 ? 'have' : 'has'} no OR or clinic.` });
      }
    }
  }
  if (config.overnight && !plan.overnightId) checks.push({ level: 'warn', text: 'No R3/R4 on overnight onc PRN.' });

  // Lines as the email prints them, so a warning names a case the way she sees it.
  plan = { ...plan, or: plan.or.map((b) => (b.cases ? { ...b, cases: b.cases.map((c) => readableLine(c, attendingsOf(b))) } : b)) };
  for (const block of plan.or) {
    const team = people(block.residentIds);
    const name = block.label || block.room ? orName(block) : 'An OR';
    if (/^\s*OR\s*$/i.test(block.room ?? '') && (block.cases ?? []).some((c) => c.trim())) checks.push({ level: 'warn', text: `${name}: no room yet for "${block.cases!.find((c) => c.trim())!.trim()}".` });
    for (const a of attendingsOf(block)) if (/(\.{2,}|…)/.test(a)) checks.push({ level: 'warn', text: `${name}: the attending's name is cut off. Fill in the rest.` });
    for (const c of block.cases ?? []) {
      if (/(\.{2,}|…)(\s*\([^()]*\))?\s*$/.test(c)) checks.push({ level: 'warn', text: `${name}: "${c.trim()}" is cut off. Fill in the rest of the name.` });
      else if (endsMidWord(c.replace(/\s*\([^()]*\)\s*$/, ''))) checks.push({ level: 'warn', text: `${name}: "${c.trim()}" may be cut off or misspelled at the end. Check it in Epic.` });
    }
    const timed = (block.cases ?? []).filter((c) => c.trim()).map((c) => ({ c: c.trim(), at: c.match(/^\s*(\d{1,2}:?\d{2})\b\s*([AP]M)?/i)?.[0].trim().toUpperCase() }));
    if (timed.some((t) => t.at)) {
      for (const t of timed) {
        if (!t.at && !/^(TF|to follow|\d+\.\d+)\b/i.test(t.c)) checks.push({ level: 'warn', text: `${name}: "${t.c}" has no time.` });
      }
      const twice = timed.find((t, i) => t.at && timed.findIndex((x) => x.at === t.at) < i);
      if (twice) checks.push({ level: 'warn', text: `${name} has two cases at ${twice.at}. Check that one isn't the same case twice.` });
    }
    const onc = needsSenior(block, config);
    if (team.length === 0) { checks.push({ level: 'warn', text: `${name} has no one assigned.` }); continue; }
    if (onc) {
      if (!team.some(isSenior)) checks.push({ level: 'warn', text: `${name} has no R3 or R4.` });
      else if (team.length < 2) checks.push({ level: 'warn', text: `${name} has only one person (usual minimum is a senior plus an R1 or student).` });
      for (const r of team) {
        if (isResident(r) && r.pgyLevel === 2) checks.push({ level: 'info', text: `${r.name} (R2) is on ${name}; R2s usually aren't on GynOnc cases.` });
      }
    } else {
      const residentsHere = team.filter(isResident);
      if (residentsHere.length > 0 && residentsHere.every((r) => r.pgyLevel === 1)) {
        // The biggest one is named, so the line says what the room is about.
        const big = (block.cases ?? []).filter((c) => !basicCase(c)).sort((x, y) => caseSize(y) - caseSize(x))[0];
        const robot = big && /robot|\bra-/i.test(big);
        checks.push(robot ? { level: 'warn', text: `${name} has only an R1, and "${big.trim()}" is robotic. An R1 alone is fine there only as bedside assist.` } : big ? { level: 'warn', text: `${name} has only an R1, and "${big.trim()}" is not a basic case.` } : { level: 'info', text: `${name} has only an R1. Fine for basic hysteroscopy, basic laparoscopy or robot bedside assist — check the case list.` });
      }
    }
  }

  // An attending in the heading with no case in that room.
  for (const b of plan.or) {
    const whose = attendingsOf(b);
    const lines = (b.cases ?? []).map((c) => c.trim()).filter(Boolean);
    if (whose.length < 2 || !lines.length || !lines.every((l) => whose.some((a) => l.endsWith(` (${a})`)))) continue;
    for (const a of whose) if (!lines.some((l) => l.endsWith(` (${a})`))) checks.push({ level: 'warn', text: `${orName(b)}: ${a} has no case there. Take the name out if they aren't operating in that room.` });
  }

  // One OR or one case listed twice.
  const numbered = plan.or.filter((b) => /\d/.test(b.room ?? ''));
  const same = (x: AssignmentBlock) => x.room!.toLowerCase().replace(/\s+/g, ' ').replace(/\b0+(?=\d)/g, '').trim();
  for (const [i, b] of numbered.entries()) {
    if (numbered.findIndex((x) => same(x) === same(b)) < i) checks.push({ level: 'warn', text: `${b.room} is listed twice. Keep one, with everyone's cases under it.` });
  }

  for (const b of numbered) {
    const other = numbered.find((x) => same(b).endsWith(` ${same(x)}`));
    if (other) checks.push({ level: 'warn', text: `${b.room} and ${other.room} may be the same OR. If so, put the cases under one of them.` });
  }

  // Double-booked or unavailable people.
  const placements = new Map<string, string[]>();
  for (const [b, where] of [...plan.or.map((b) => [b, orName(b)] as const), ...plan.clinic.map((b) => [b, b.label || 'a clinic'] as const)]) {
    for (const id of b.residentIds) placements.set(id, [...(placements.get(id) ?? []), where]);
  }
  for (const [id, where] of placements) {
    const r = byId.get(id);
    if (!r) continue;
    const noted = [...plan.or, ...plan.clinic].some((b) => b.residentIds.includes(id) && b.note) || !!plan.personNotes?.[id];
    if (where.length > 1 && !noted) checks.push({ level: 'warn', text: `${r.name} is double-booked: ${where.join(' and ')}. Add a note (e.g. "AM only") if that's a split day.` });
    const inOr = plan.or.some((b) => b.residentIds.includes(id));
    const halves = clinicHalvesOn(r, weekday);
    if (inOr && halves.length && !noted) {
      const fix = halves.length === 1 ? `Mark the room "${halves[0] === 'PM' ? 'AM' : 'PM'} only" or swap.` : 'Swap, or add a note.';
      checks.push({ level: 'warn', text: `${r.name} has ${halvesText(halves)} clinic ${weekdayName(dateIso)}s but is in the OR. ${fix}` });
    }
    if (postCallIds.includes(id)) checks.push({ level: 'warn', text: `${r.name} is post-call today but assigned to ${where.join(' and ')}.` });
    const why = unavailableReason(r, dateIso, unavailability);
    if (why) checks.push({ level: 'warn', text: `${r.name} is assigned but ${why}.` });
  }
  for (const [svc, s] of Object.entries(plan.services ?? {})) {
    const holder = s.pagerId ? byId.get(s.pagerId) : undefined;
    const why = holder && unavailableReason(holder, dateIso, unavailability);
    if (holder && why) checks.push({ level: 'warn', text: `${holder.name} holds the ${svc} pager but is ${why}.` });
    if (holder && postCallIds.includes(holder.id)) checks.push({ level: 'warn', text: `${holder.name} holds the ${svc} pager but is post-call today.` });
    const pm = s.pagerPmId ? byId.get(s.pagerPmId) : undefined;
    const pmHalves = pm && s.pagerPmId !== s.pagerId ? clinicHalvesOn(pm, weekday) : [];
    if (pm && pmHalves.includes('PM')) checks.push({ level: 'warn', text: `${pm.name} has the ${svc} pager in the PM and has PM clinic.` });
    const pmWhy = pm && unavailableReason(pm, dateIso, unavailability);
    if (pm && pmWhy) checks.push({ level: 'warn', text: `${pm.name} holds the ${svc} pager in the PM but is ${pmWhy}.` });
    if (pm && postCallIds.includes(pm.id)) checks.push({ level: 'warn', text: `${pm.name} holds the ${svc} pager in the PM but is post-call today.` });
    const backup = s.pagerBackupId ? byId.get(s.pagerBackupId) : undefined;
    const backupWhy = backup && unavailableReason(backup, dateIso, unavailability);
    if (backup && backupWhy) checks.push({ level: 'warn', text: `${backup.name} is the ${svc} pager assist but is ${backupWhy}.` });
    for (const r of people(s.teamIds ?? [])) {
      const gone = unavailableReason(r, dateIso, unavailability);
      if (gone && !placements.has(r.id)) checks.push({ level: 'warn', text: `${r.name} is rounding on ${svc} but is ${gone}.` });
    }
  }
  const overnight = plan.overnightId ? byId.get(plan.overnightId) : undefined;
  const overnightWhy = overnight && unavailableReason(overnight, dateIso, unavailability);
  if (overnight && overnightWhy) checks.push({ level: 'warn', text: `${overnight.name} is on overnight onc PRN but is ${overnightWhy}.` });

  // Recurring clinic prints on the clinic line (clinicLines); days off by themselves (standingNotes / dutiesFor).

  // Thursday didactics.
  if (weekday === 4 && !/didactic/i.test(plan.conference ?? '')) {
    const pa = residents.find((r) => r.role === 'pa');
    checks.push({
      level: 'info',
      text: `Thursday: didactics from 1230 aren't on the plan yet. Pagers get forwarded${pa ? ` (${pa.name} can cover)` : ''}.`,
    });
  }

  return checks;
}

/** The same checks for every planned day of the week, before the whole-week email goes out. Days with nothing to say are left out. */
export function checkWeek(
  days: { dateIso: string; plan: DayPlan; postCallIds?: string[] }[],
  config: RotationScheduleConfig,
  residents: ScheduleResident[],
  unavailability: UnavailabilityStore,
): { dateIso: string; checks: PlanCheck[] }[] {
  const planned = days.filter((d) => !isEmptyPlan(d.plan));
  // One screenshot put on two days: the same case list twice in a week is never right.
  const listOf = (p: DayPlan) => p.or.flatMap((b) => (b.cases ?? []).filter((c) => c.trim()).map((c) => `${b.room ?? ''}|${readableLine(c.trim(), attendingsOf(b))}`)).sort();
  return planned.map(({ dateIso, plan, postCallIds }, i) => {
    const checks = checkDay(plan, config, dateIso, residents, unavailability, postCallIds);
    const mine = listOf(plan);
    const twin = mine.length > 1 ? planned.slice(0, i).find((d) => listOf(d.plan).join('\n') === mine.join('\n')) : undefined;
    if (twin) checks.unshift({ level: 'warn', text: `The OR cases are the same as ${weekdayName(twin.dateIso)}'s. Check that the right screenshot is on each day.` });
    const seen = new Set<string>();
    return { dateIso, checks: checks.filter((c) => !seen.has(c.text) && !!seen.add(c.text)) };
  }).filter((d) => d.checks.length > 0);
}

// ── Email ────────────────────────────────────────────────────────────────────

function names(ids: string[] | undefined, byId: Map<string, ScheduleResident>): string {
  return (ids ?? []).map((id) => byId.get(id)?.name).filter(Boolean).join(', ');
}

/** "Elm", "Elm AM, Fir PM", then any note, then "; Oak assist" (2026-12-31: AM/PM split and an assist). */
export function pagerLine(s: ServiceDay, byId: Map<string, ScheduleResident>): string {
  const holder = s.pagerId ? byId.get(s.pagerId)?.name : undefined;
  const pm = s.pagerPmId && s.pagerPmId !== s.pagerId ? byId.get(s.pagerPmId)?.name : undefined;
  const assist = s.pagerBackupId ? byId.get(s.pagerBackupId)?.name : undefined;
  const who = pm ? `${holder ?? 'TBD'} AM, ${pm} PM` : holder ?? 'TBD';
  return [who, s.pagerNote?.trim()].filter(Boolean).join(' ') + (assist ? `; ${assist} assist` : '');
}

function orBlockLines(b: AssignmentBlock, byId: Map<string, ScheduleResident>, indent: string): string[] {
  const who = names(b.residentIds, byId) || 'Unassigned';
  const out = [`${indent}${orName(b)}: ${who}${b.note ? ` (${b.note})` : ''}`];
  for (const c of b.cases ?? []) if (c.trim()) out.push(`${indent}  ${readableLine(c.trim(), attendingsOf(b))}`);
  return out;
}

function callLines(dateIso: string, header: WeekHeader, overnightName?: string): string[] {
  const weekday = weekdayOf(dateIso);
  const out: string[] = [];
  for (const row of header.onCall ?? []) {
    const who = row.byDay?.[weekday]?.trim();
    if (row.label.trim() && who) out.push(`${row.label.trim()} on call: ${who}`);
  }
  if (overnightName) out.push(`Overnight onc PRN: ${overnightName}`);
  const nights = header.nights?.replace(/^\s*gyn nights\s*:\s*/i, '').trim();
  if (nights) out.push(`Gyn Nights: ${nights}`);
  if (header.vacation?.trim()) out.push(`Coverage: ${header.vacation.trim()}`);
  if (weekday === 5 && header.weekendCall?.trim()) out.push('', 'Weekend call:', ...weekendCallByDate(dateIso, header.weekendCall.split('\n')));
  return out;
}

/** Each person's regular day off that falls on this date: "Heath off". Recurring clinic is on the clinic line (clinicLines). */
export function standingNotes(residents: ScheduleResident[], dateIso: string, plan: DayPlan, unavailability: UnavailabilityStore = {}): string[] {
  const weekday = weekdayOf(dateIso);
  const away = unavailableResidentIdsOn(unavailability, dateIso);
  const out: string[] = [];
  for (const r of residents) {
    if (away.has(r.id)) continue; // someone who is out has no clinic that day
    const last = r.name.trim().split(/\s+/).pop() ?? r.name;
    const listed = (t?: string) => !!t && t.toLowerCase().includes(last.toLowerCase());
    if (r.offWeekdays?.includes(weekday) && !listed(plan.extraNote)) out.push(`${r.name} off`);
  }
  return out;
}

/**
 * The clinic lines (2026-12-31, her ask): one line per half day, "AM Clinic:
 * Elm, Fir" and "PM Clinic: Oak", then "Clinic: …" for anything all day.
 * Clinic blocks she placed come first, then everyone's recurring clinic that
 * falls on this date (not when they are out, already in a clinic block, or
 * already written into the day's note). Nothing at all: "Clinic: None".
 */
export function clinicLines(plan: DayPlan, residents: ScheduleResident[], dateIso: string, unavailability: UnavailabilityStore = {}): string[] {
  const byId = new Map(residents.map((r) => [r.id, r]));
  const weekday = weekdayOf(dateIso);
  const away = unavailableResidentIdsOn(unavailability, dateIso);
  const groups = new Map<string, string[]>([['AM', []], ['PM', []], ['', []]]);
  /** The half days each person already has from a clinic block. */
  const placed = new Map<string, Set<string>>();
  for (const b of plan.clinic) {
    for (const id of b.residentIds) placed.set(id, new Set([...(placed.get(id) ?? []), ...(clinicHalfOf(b) ? [clinicHalfOf(b)!] : ['AM', 'PM'])]));
    // The site, without the words the line already says: "Zinnia clinic" → Zinnia, "PM Clinic" → nothing.
    const where = b.label.replace(/\b(clinic|AM|PM)\b/gi, '').replace(/\s+/g, ' ').replace(/^[\s,:;-]+|[\s,:;-]+$/g, '');
    const note = (b.note ?? '').replace(/\b(AM|PM)\b( only)?/gi, '').replace(/^[\s,;]+|[\s,;]+$/g, '');
    const extra = [where, note].filter(Boolean).join(', ');
    groups.get(clinicHalfOf(b) ?? '')!.push(`${names(b.residentIds, byId) || 'No resident/student'}${extra ? ` (${extra})` : ''}`);
  }
  for (const r of residents) {
    if (away.has(r.id)) continue;
    const halves = clinicHalvesOn(r, weekday).filter((h) => !placed.get(r.id)?.has(h));
    if (!halves.length) continue;
    const last = r.name.trim().split(/\s+/).pop() ?? r.name;
    const written = (t?: string) => !!t && t.toLowerCase().includes(last.toLowerCase()) && /clinic/i.test(t);
    if (written(plan.extraNote)) continue;
    groups.get(halves.length === 1 ? halves[0] : '')!.push(r.name);
  }
  const out = [...groups].filter(([, who]) => who.length).map(([half, who]) => `${half ? `${half} ` : ''}Clinic: ${who.join(', ')}`);
  return out.length ? out : ['Clinic: None'];
}

/** The conference line: what she typed, else the rotation's repeating item for that weekday. */
function conferenceOf(plan: DayPlan, dateIso: string, header: WeekHeader): string {
  return plan.conference?.trim() || header.standing?.[weekdayOf(dateIso)]?.trim() || '';
}

function dateHeading(dateIso: string): string {
  const [, m, d] = dateIso.split('-');
  return `${weekdayName(dateIso)} ${Number(m)}/${Number(d)}`;
}

/** The nightly email for one day, laid out like the team's current emails. */
export function formatNightEmail(
  plan: DayPlan,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers' | 'emailStyle' | 'overnight'>,
  dateIso: string,
  residents: ScheduleResident[],
  header: WeekHeader = {},
  unavailability: UnavailabilityStore = {},
): string {
  const team = withEmailNames(residents);
  return config.emailStyle === 'by-person'
    ? formatByPerson(plan, config, dateIso, team, header, unavailability)
    : formatSections(plan, config, dateIso, team, header, unavailability);
}

/** UUMC GynOnc / Beeper layout. */
function formatSections(
  plan: DayPlan,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers'>,
  dateIso: string,
  residents: ScheduleResident[],
  header: WeekHeader,
  unavailability: UnavailabilityStore,
): string {
  const byId = new Map(residents.map((r) => [r.id, r]));
  const services = servicesOf(config);
  const multi = services.length > 1;
  const lines: string[] = [dateHeading(dateIso)];

  for (const svc of services) {
    const s = serviceDay(plan, svc);
    const attending = s.attending || (svc === services[0] ? plan.roundingAttending || header.roundingByWeekday?.[weekdayOf(dateIso)] : undefined);
    const team = names(s.teamIds, byId);
    const rounds = [
      team && `(${team})`,
      attending && `w/ ${attending}`,
      s.time && `at ${s.time}`,
      s.location && `in ${s.location}`,
    ].filter(Boolean).join(' ');
    if (rounds || s.census) lines.push(`Rounds${multi ? ` (${svc})` : ''}: ${rounds}${s.census ? ` — ${s.census}` : ''}`);
  }
  if (plan.roundsNote?.trim()) lines.push(plan.roundsNote.trim());
  if (plan.preRounding?.trim()) lines.push(...plan.preRounding.trim().split('\n').map((l) => l.trim()).filter(Boolean));

  lines.push('', `Conference: ${conferenceOf(plan, dateIso, header) || 'None'}`);
  lines.push(...clinicLines(plan, residents, dateIso, unavailability));

  for (const svc of pagerServicesOf(config)) {
    lines.push(`Pager${pagerServicesOf(config).length > 1 ? ` (${svc})` : ''}: ${pagerLine(serviceDay(plan, svc), byId)}`);
  }
  if (plan.floorConsults?.trim()) lines.push(`Floor/consults: ${plan.floorConsults.trim()}`);

  lines.push('', 'OR:' + (plan.or.length === 0 ? ' None' : ''));
  for (const b of plan.or) lines.push(...orBlockLines(b, byId, '  '));

  const notes = Object.entries(plan.personNotes ?? {}).filter(([id, n]) => byId.has(id) && n.trim());
  if (notes.length > 0) lines.push('', ...notes.map(([id, n]) => `${byId.get(id)!.name}: ${n.trim()}`));

  const standing = standingNotes(residents, dateIso, plan, unavailability);
  if (standing.length > 0) lines.push('', ...standing);

  const call = callLines(dateIso, header);
  if (call.length > 0) lines.push('', ...call);
  if (plan.extraNote?.trim()) lines.push('', plan.extraNote.trim());
  if (header.signOff?.trim()) lines.push('', header.signOff.trim());
  return lines.join('\n');
}

/** One person's day as a short list, e.g. "Onc rounding/pager, Straubhar OR". */
export function dutiesFor(
  r: ScheduleResident,
  plan: DayPlan,
  services: string[],
  dateIso: string,
  unavailability: UnavailabilityStore,
): string[] {
  const out: string[] = [];
  const why = unavailableReason(r, dateIso, unavailability);
  if (why) out.push(why === 'marked out' ? 'out' : why);
  for (const svc of services) {
    const s = serviceDay(plan, svc);
    const rounds = s.teamIds?.includes(r.id);
    const split = !!s.pagerPmId && s.pagerPmId !== s.pagerId;
    const pager = s.pagerId === r.id ? (split ? `${svc} AM pager` : `${svc} pager`) : s.pagerPmId === r.id ? `${svc} PM pager` : '';
    if (rounds && pager === `${svc} pager`) out.push(`${svc} rounding/pager`);
    else {
      if (rounds) out.push(`${svc} rounding`);
      if (pager) out.push(pager);
    }
    if (s.pagerBackupId === r.id) out.push(`${svc} pager assist`);
  }
  for (const b of plan.clinic) if (b.residentIds.includes(r.id)) out.push(clinicHalfOf(b) ? clinicName(b, 'clinic') : b.label || 'clinic');
  for (const b of plan.or) if (b.residentIds.includes(r.id)) out.push(orName(b));
  const halves = clinicHalvesOn(r, weekdayOf(dateIso)).filter((h) => !plan.clinic.some((b) => b.residentIds.includes(r.id) && (clinicHalfOf(b) ?? h) === h));
  if (!why && halves.length) out.push(`${halvesText(halves)} clinic`);
  if (plan.overnightId === r.id) out.push('overnight onc PRN');
  const note = plan.personNotes?.[r.id]?.trim();
  if (note) out.push(note);
  return out;
}

/** IHC layout. */
function formatByPerson(
  plan: DayPlan,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers'>,
  dateIso: string,
  residents: ScheduleResident[],
  header: WeekHeader,
  unavailability: UnavailabilityStore,
): string {
  const byId = new Map(residents.map((r) => [r.id, r]));
  const services = servicesOf(config);
  const lines: string[] = [dateHeading(dateIso)];
  const roundingAt = lines.push('Rounding:') - 1;

  for (const svc of services) {
    const s = serviceDay(plan, svc);
    const attending = s.attending || (svc === services[0] ? plan.roundingAttending || header.roundingByWeekday?.[weekdayOf(dateIso)] : undefined);
    const inside = [attending, names(s.teamIds, byId)].filter(Boolean).join('; ');
    const when = [s.time && `at ${s.time}`, s.location && `in ${s.location}`].filter(Boolean).join(' ');
    if (!inside && !when && !s.census) continue;
    lines.push(`  ${svc}${inside ? ` (${inside})` : ''}${when ? ` ${when}` : ''}${s.census ? `: ${s.census}` : ''}`);
  }
  if (lines.length === roundingAt + 1) lines.pop(); // no service has rounding info yet
  if (plan.roundsNote?.trim()) lines.push(plan.roundsNote.trim());

  const conf = conferenceOf(plan, dateIso, header);
  if (conf) lines.push('', `Conference: ${conf}`);
  lines.push('', ...clinicLines(plan, residents, dateIso, unavailability));

  lines.push('');
  const order = [...residents].sort((a, b) => (b.role === 'resident' || !b.role ? b.pgyLevel : 0) - (a.role === 'resident' || !a.role ? a.pgyLevel : 0));
  for (const r of order) {
    const d = dutiesFor(r, plan, services, dateIso, unavailability);
    if (d.length === 0) continue;
    lines.push(`${personTag(r)}: ${r.name} - ${d.join(', ')}`);
  }

  // ORs grouped by hospital heading.
  const sites = [...new Set(plan.or.map(siteOf))];
  for (const site of sites) {
    lines.push('', `${site ? `${site} ` : ''}OR:`);
    for (const b of plan.or.filter((x) => siteOf(x) === site)) lines.push(...orBlockLines(b, byId, '  '));
  }

  const onc = serviceDay(plan, services[0]);
  const overnight = plan.overnightId ? byId.get(plan.overnightId)?.name : undefined;
  const call = [
    ...(onc.attending || header.roundingByWeekday?.[weekdayOf(dateIso)]
      ? [`${services[0]} attending rounding: ${onc.attending || header.roundingByWeekday?.[weekdayOf(dateIso)]}`]
      : []),
    ...callLines(dateIso, header, overnight),
  ];
  if (call.length > 0) lines.push('', ...call);
  if (plan.extraNote?.trim()) lines.push('', plan.extraNote.trim());
  if (header.signOff?.trim()) lines.push('', header.signOff.trim());
  return lines.join('\n');
}

const weekdayLong = (n: number) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][n];

/** A patient tag for one case line of one room on one day ("JD 1234567"), when she turned them on for that day. */
export type CaseTagFor = (dateIso: string, block: AssignmentBlock, caseLine: string) => string | undefined;

/**
 * The tentative schedule for a whole week. A GynOnc service keeps the UU Onc
 * layout (formatOncWeekEmail); every other service uses the Beeper layout she
 * sent on 2027-01-01 (formatBeeperWeekEmail). Days with nothing planned are left out.
 */
export function formatWeekEmail(
  dayPlans: Record<string, DayPlan>,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers'>,
  weekdays: string[],
  residents: ScheduleResident[],
  header: WeekHeader = {},
  unavailability: UnavailabilityStore = {},
  /** The full team list for the week (team-list.ts): people away stay on it. Without it, `residents`. */
  teamList?: TeamRow[],
  tagFor?: CaseTagFor,
): string {
  const layout = servicesOf(config).some(isOncService) ? formatOncWeekEmail : formatBeeperWeekEmail;
  return layout(dayPlans, config, weekdays, residents, header, unavailability, teamList, tagFor);
}

const RANK_UP: Record<string, number> = { R1: 0, R2: 1, R3: 2, R4: 3, R5: 4, PA: 6, MS: 7 };
/** "Ann Lark", "Ann Lark and Ben Wren", "Ann Lark, Ben Wren and Cy Reed" */
const andList = (xs: string[], and = 'and') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`);
/** The room's number for numbering its cases: "E OR 4" → 4, "HCH OR 07" → 7. */
const roomNumber = (b: AssignmentBlock): number | null => {
  const m = b.room?.trim().match(/(\d+)[a-z]?$/i);
  return m ? Number(m[1]) : null;
};
const CASE_LEAD = /^\s*(?:\d{1,2}:\d{2}|\d{4}\b|[A-Z]?\d{1,2}\.\d{1,2}|TF\b)/i;

/** "E OR 5 (Fir/Gale)": the room, then whose it is, slashes between attendings. */
function weekRoomName(b: AssignmentBlock): string {
  const typed = b.room?.trim();
  const room = typed && /^\d+[a-z]?$/i.test(typed) ? `OR ${typed}` : typed;
  const who = attendingsOf(b).join('/');
  const name = room ? `${room}${who ? ` (${who})` : ''}` : b.label.trim() || 'OR';
  return b.note?.trim() ? `${name} (${b.note.trim()})` : name;
}

const lastWord = (name: string) => name.trim().split(/\s+/).pop()!.toLowerCase();
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The people written at the end of a case, "(Elm/Wren)" or "> Elm", when they are on the team. */
function casePeople(line: string, atts: string[], teamNames: string[]): string {
  const end = line.match(/(\s>\s*\S.*|\s\(([^()]*)\))\s*$/);
  if (!end) return '';
  if (end[1].trim().startsWith('>')) return end[1];
  const text = end[2].toLowerCase();
  return !atts.includes(end[2]) && teamNames.some((t) => new RegExp(`\\b${escapeRe(lastWord(t))}\\b`).test(text)) ? end[1] : '';
}

/**
 * One case as her sample writes it: "5.2: TLH/BS – Gale (Elm/Lark)". A case
 * numbered "5.2" gets its colon; one with no number or time is numbered from the
 * room. In a room two attendings share, whose case it is follows a dash; with one
 * attending it is left off, since the room says it. The room's team goes at the
 * end unless the case already names people from the team or ends in a note of
 * hers in brackets, such as "(no resident coverage)".
 */
function weekCaseLine(b: AssignmentBlock, raw: string, index: number, team: string[], teamNames: string[]): string {
  const atts = attendingsOf(b);
  let line = readableLine(raw.trim(), atts).replace(/^([A-Z]?\d{1,2}\.\d{1,2})[\s:–-]*/i, '$1: ');
  const n = roomNumber(b);
  if (!CASE_LEAD.test(raw) && n !== null) line = `${n}.${index + 1}: ${line}`;
  const people = casePeople(line, atts, teamNames);
  if (people) line = line.slice(0, line.length - people.length).trimEnd();
  const whose = atts.find((a) => line.endsWith(` (${a})`));
  if (whose) line = line.slice(0, -whose.length - 3) + (atts.length > 1 ? ` – ${whose}` : '');
  // A case that ends in her own note, "(no resident coverage)", gets no team added.
  return people ? line + people : team.length && !/\)\s*$/.test(line) ? `${line} (${team.join('/')})` : line;
}

/** The pager as her sample writes it: "Elm", "Elm AM > Fir PM", then any note, then "; Oak assist". */
function weekPagerText(s: ServiceDay, byId: Map<string, ScheduleResident>): string {
  const holder = s.pagerId ? byId.get(s.pagerId)?.name : undefined;
  const pm = s.pagerPmId && s.pagerPmId !== s.pagerId ? byId.get(s.pagerPmId)?.name : undefined;
  const assist = s.pagerBackupId ? byId.get(s.pagerBackupId)?.name : undefined;
  const who = pm ? `${holder ?? 'TBD'} AM > ${pm} PM` : holder ?? 'TBD';
  return [who, s.pagerNote?.trim()].filter(Boolean).join(' ') + (assist ? `; ${assist} assist` : '');
}

/**
 * The Beeper week email, laid out like the sample she sent on 2027-01-01: a short
 * hello, the week's attending and students, "Our team this week:" R1 to R4 with
 * cell numbers and Gyn Nights, the students, then each day: its heading, one
 * bullet each for conference, clinics (the R1 and R2 weekly clinic days and any
 * clinic placed that day, "Fir AM Clinic"), notes such as an interview and who
 * covers, and each OR room with its cases under it, then the consult pager.
 * In the formatted copy (weekEmailHtml) the headings and top bullets are bold.
 */
function formatBeeperWeekEmail(
  dayPlans: Record<string, DayPlan>,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers'>,
  weekdays: string[],
  everyone: ScheduleResident[],
  header: WeekHeader = {},
  unavailability: UnavailabilityStore = {},
  teamList?: TeamRow[],
  tagFor?: CaseTagFor,
): string {
  const residents = withEmailNames(everyone);
  const byId = new Map(residents.map((r) => [r.id, r]));
  const services = servicesOf(config);
  const pagers = pagerServicesOf(config);
  const planned = weekdays.filter((d) => dayPlans[d] && !(isEmptyPlan(dayPlans[d]) && !hasTypedText(dayPlans[d])));
  const [, fm, fd] = (weekdays[0] ?? '').split('-');
  const out: string[] = [
    'Hi team,',
    '',
    `Here is the tentative plan for the week of ${Number(fm)}/${Number(fd)}, subject to change. Let me know if there are any questions or concerns.`,
  ];

  // The week's attending, when every planned day has the same one.
  const attOn = (d: string) => serviceDay(dayPlans[d], services[0]).attending?.trim() || dayPlans[d].roundingAttending?.trim() || header.roundingByWeekday?.[weekdayOf(d)]?.trim() || '';
  const atts = [...new Set(planned.map(attOn))];
  const weekAtt = atts.length === 1 && atts[0] ? atts[0] : '';

  const list: TeamRow[] = teamList?.length ? teamList
    : everyone.map((r) => ({ name: r.name, tag: personTag(r), away: [], person: r }));
  const students = list.filter((row) => row.tag === 'MS').map((row) => row.person?.name ?? row.name);
  const intro = [
    weekAtt && `Our attending this week will be ${/^dr\.?\s/i.test(weekAtt) ? weekAtt : `Dr. ${weekAtt}`}.`,
    students.length === 1 && `Our medical student this week is ${students[0]} – welcome!`,
    students.length > 1 && `Our medical students this week are ${andList(students)} – welcome, ${students.length === 2 ? 'both' : 'all'} of you!`,
  ].filter(Boolean).join(' ');
  if (intro) out.push('', intro);

  const team = list.filter((row) => row.tag !== 'MS').sort((a, b) => (RANK_UP[a.tag] ?? 5) - (RANK_UP[b.tag] ?? 5)).map((row) => `${row.tag}: ${rowText(row)}`);
  const nights = header.nights?.replace(/^\s*gyn nights\s*:\s*/i, '').trim();
  if (nights) team.push(`Gyn Nights: ${nights}`);
  if (team.length) out.push('', 'Our team this week:', ...team);
  if (students.length) out.push('', `Med students: ${andList(students, '&')}`);
  if (header.vacation?.trim()) out.push('', `Coverage: ${header.vacation.trim()}`);

  for (const date of planned) {
    const plan = dayPlans[date];
    const items: string[] = [];
    for (const svc of services) {
      const s = serviceDay(plan, svc);
      const att = s.attending || (svc === services[0] ? attOn(date) : undefined);
      if (att && (att !== weekAtt || s.time || s.location)) items.push(`Round${services.length > 1 ? ` (${svc})` : ''} w/ ${att}${s.time ? ` at ${s.time}` : ''}${s.location ? ` in ${s.location}` : ''}`);
    }
    const conf = conferenceOf(plan, date, header);
    if (conf) items.push(conf);
    for (const l of clinicLines(plan, residents, date, unavailability)) {
      const m = l.match(/^(?:(AM|PM) )?Clinic: (.+)$/);
      if (m && l !== 'Clinic: None') items.push(`${m[2]} ${m[1] ? `${m[1]} ` : ''}Clinic`);
    }
    for (const [id, n] of Object.entries(plan.personNotes ?? {})) if (byId.has(id) && n.trim()) items.push(`${byId.get(id)!.name}: ${n.trim()}`);
    if (plan.extraNote?.trim()) items.push(...plan.extraNote.split(';').map((n) => n.trim()).filter(Boolean));
    items.push(...standingNotes(residents, date, plan, unavailability));
    if (plan.overnightId && byId.has(plan.overnightId)) items.push(`Overnight onc PRN: ${byId.get(plan.overnightId)!.name}`);
    if (plan.floorConsults?.trim()) items.push(`Floor/consults: ${plan.floorConsults.trim()}`);
    const lines = ['', dateHeading(date), ...items.map((i) => `- ${i}`)];
    for (const b of plan.or) {
      const who = b.residentIds.map((id) => byId.get(id)?.name).filter((x): x is string => !!x);
      const cases = (b.cases ?? []).filter((c) => c.trim());
      if (!cases.length) { lines.push(`- ${weekRoomName(b)}: ${who.join('/') || 'Unassigned'}`); continue; }
      lines.push(`- ${weekRoomName(b)}`);
      const teamNames = residents.map((r) => r.name);
      cases.forEach((c, i) => {
        const tag = tagFor?.(date, b, c);
        lines.push(`   - ${weekCaseLine(b, c, i, who, teamNames)}${tag ? ` — ${tag}` : ''}`);
      });
    }
    if (pagers.length) lines.push('', ...pagers.map((svc) => `${pagers.length > 1 ? `${svc} Pager` : 'Consult Pager'}: ${weekPagerText(serviceDay(plan, svc), byId)}`));
    out.push(...lines);
  }
  if (header.weekendCall?.trim() && weekdays.length) out.push('', 'Weekend call:', ...weekendCallByDate(fridayOfWeek(weekdays[0]), header.weekendCall.split('\n')));
  out.push('', 'Please let me know if there are any questions or concerns about the above!');
  if (header.signOff?.trim()) out.push('', header.signOff.trim());
  return out.join('\n');
}

/**
 * The GynOnc week (2026-12-07), laid out like the UU Onc emails the R4 sends the
 * weekend before: one block per workday with rounding, conference, OR coverage
 * by room (cases under each), clinic, pager and notes, then the weekend team.
 */
function formatOncWeekEmail(
  dayPlans: Record<string, DayPlan>,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers'>,
  weekdays: string[],
  residents: ScheduleResident[],
  header: WeekHeader = {},
  unavailability: UnavailabilityStore = {},
  /** The full team list for the week (team-list.ts): people away stay on it. Without it, `residents`. */
  teamList?: TeamRow[],
  tagFor?: CaseTagFor,
): string {
  const everyone = residents;
  residents = withEmailNames(everyone);
  const byId = new Map(residents.map((r) => [r.id, r]));
  const services = servicesOf(config);
  const pagers = pagerServicesOf(config);
  const first = weekdays[0];
  const [, fm, fd] = first.split('-');
  const out: string[] = [
    'Hi team,',
    '',
    `Here is the tentative schedule for the week of ${Number(fm)}/${Number(fd)}. Please let me know if you anticipate any issues or needed changes.`,
  ];
  const rank = (r: ScheduleResident) => (r.role === 'student' ? 5 : r.role === 'pa' ? 6 : 4 - r.pgyLevel);
  const list: TeamRow[] = teamList?.length ? teamList.map((row) => (row.person?.role === 'student' ? { ...row, name: emailName(row.person, everyone) } : row))
    : [...residents].sort((a, b) => rank(a) - rank(b)).map((r) => ({ name: r.name, tag: personTag(r), away: [], person: r }));
  const team = list.map((row) => {
    const r = row.person;
    const extra = [
      r && clinicDaysOf(r).map((c) => `${weekdayLong(c.weekday)} ${c.half} clinic`).join(', '),
      r?.offWeekdays?.length && `off ${r.offWeekdays.map(weekdayLong).join(', ')}`,
    ].filter(Boolean).join(', ');
    return `- ${row.tag}: ${rowText(row)}${extra ? `, ${extra}` : ''}`;
  });
  if (team.length) out.push('', 'Team', ...team);
  for (const date of weekdays) {
    const plan = dayPlans[date];
    if (!plan || (isEmptyPlan(plan) && !hasTypedText(plan))) continue;
    const [, m, d] = date.split('-');
    const long = new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const lines: string[] = ['', `${long}, ${Number(m)}/${Number(d)}`];
    for (const svc of services) {
      const s = serviceDay(plan, svc);
      const att = s.attending || (svc === services[0] ? plan.roundingAttending || header.roundingByWeekday?.[weekdayOf(date)] : undefined);
      if (att) lines.push(`- Round${services.length > 1 ? ` (${svc})` : ''} w/ ${att}${s.time ? ` at ${s.time}` : ''}${s.location ? ` in ${s.location}` : ''}`);
    }
    const conf = conferenceOf(plan, date, header);
    if (conf) lines.push(`- Conference: ${conf}`);
    lines.push(`- OR Coverage${plan.or.length ? '' : ': None'}`);
    for (const b of plan.or) {
      lines.push(`   - ${orName(b)}: ${names(b.residentIds, byId) || 'Unassigned'}${b.note ? ` (${b.note})` : ''}`);
      for (const c of b.cases ?? []) {
        if (!c.trim()) continue;
        const tag = tagFor?.(date, b, c);
        lines.push(`      - ${readableLine(c.trim(), attendingsOf(b))}${tag ? ` — ${tag}` : ''}`);
      }
    }
    lines.push(...clinicLines(plan, residents, date, unavailability).filter((l) => l !== 'Clinic: None').map((l) => `- ${l}`));
    if (plan.overnightId && byId.has(plan.overnightId)) lines.push(`- Overnight onc PRN: ${byId.get(plan.overnightId)!.name}`);
    for (const svc of pagers) lines.push(`- Pager${pagers.length > 1 ? ` (${svc})` : ''}: ${pagerLine(serviceDay(plan, svc), byId)}`);
    if (plan.floorConsults?.trim()) lines.push(`- Floor/consults: ${plan.floorConsults.trim()}`);
    if (plan.extraNote?.trim()) lines.push(...plan.extraNote.split(';').map((n) => n.trim()).filter(Boolean).map((n) => `- ${n}`));
    lines.push(...standingNotes(residents, date, plan, unavailability).map((n) => `- ${n}`));
    out.push(...lines);
  }
  if (header.vacation?.trim()) out.push('', `Coverage: ${header.vacation.trim()}`);
  if (header.weekendCall?.trim()) out.push('', 'Weekend team', ...weekendCallByDate(fridayOfWeek(first), header.weekendCall.split('\n')));
  if (header.signOff?.trim()) out.push('', header.signOff.trim());
  return out.join('\n');
}

/** Names on Sunday's weekend call lines ("R4 Fri/Sun: Elm, Fir") → roster ids: post-call on Monday. `day` picks another day's call. */
export function sundayCallIds(lines: string[], residents: ScheduleResident[], day = 'sun'): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const m = l.match(/^(.*?):\s*(.+)$/);
    if (!m || !new RegExp(`\\b${day}`, 'i').test(m[1])) continue;
    for (const n of m[2].split(/[,/&]|\band\b/)) {
      if (/\(day\)/i.test(n)) continue; // the day half is home by night
      if (/^\s*[a-z]\.\s/i.test(n) && !residents.some((x) => sameName(x.name, n))) continue; // "T. Alder" is someone else
      const last = n.replace(/\([^)]*\)/g, '').trim().split(/\s+/).pop()?.toLowerCase();
      const r = last && residents.find((x) => (x.name.split(/\s+/).pop() ?? '').toLowerCase() === last);
      if (r && !out.includes(r.id)) out.push(r.id);
    }
  }
  return out;
}

/**
 * A pager carried over from the last day whose holder is operating today goes
 * to someone suitable who isn't, when there is one. Only for a day the app fills in.
 */
export function freePagers(
  plan: DayPlan, config: Pick<RotationScheduleConfig, 'services' | 'pagers'>, dateIso: string,
  residents: ScheduleResident[], unavailability: UnavailabilityStore, tally: Map<string, Tally>, postCallIds: string[] = [],
): { plan: DayPlan; filled: string[] } {
  const filled: string[] = [];
  let p = plan;
  for (const svc of pagerServicesOf(config)) {
    const better = betterPager(p, svc, dateIso, residents.filter((r) => !postCallIds.includes(r.id)), unavailability, tally);
    if (!better) continue;
    p = { ...p, services: { ...(p.services ?? {}), [svc]: { ...serviceDay(p, svc), pagerId: better.id } } };
    filled.push(`${svc} pager: ${better.name}`);
  }
  return { plan: p, filled };
}

/** The clinic halves that clash with the first holder's share of the pager: only the morning when someone else takes it at noon. */
function pagerClinic(plan: DayPlan, svc: string, r: ScheduleResident, weekday: number): ('AM' | 'PM')[] {
  const s = serviceDay(plan, svc);
  const split = !!s.pagerPmId && s.pagerPmId !== s.pagerId;
  return clinicHalvesOn(r, weekday).filter((h) => !split || h === 'AM');
}

/** Someone suitable for the pager when its holder is in an OR or has continuity clinic that day (then only someone who has neither), or is post-call or away: `residents` are the ones who can work. */
function betterPager(plan: DayPlan, svc: string, dateIso: string, residents: ScheduleResident[], unavailability: UnavailabilityStore, tally: Map<string, Tally>): ScheduleResident | null {
  const inOr = idsIn(plan.or);
  const holder = serviceDay(plan, svc).pagerId;
  if (!holder) return null;
  const there = residents.find((x) => x.id === holder);
  const away = !there || !!unavailableReason(there, dateIso, unavailability);
  const atClinic = (r: ScheduleResident) => pagerClinic(plan, svc, r, weekdayOf(dateIso)).length > 0;
  if (!away && !inOr.has(holder) && !atClinic(there!)) return null;
  const inClinic = idsIn(plan.clinic);
  const r = suggestPager(plan, svc, dateIso, residents.filter((x) => !inClinic.has(x.id)), unavailability, tally);
  return r && (away || (!inOr.has(r.id) && !atClinic(r))) ? r : null;
}

/**
 * Suggest the whole day (2026-12-07, her pick): every empty OR room gets a team
 * (suggestOrTeam), every pager without a holder gets one (suggestPager), and each
 * student not yet placed joins an OR room that has a resident and no student,
 * the room with the fewest people first. Only empty spots are filled; nothing
 * she set is changed. People post-call are left out.
 */
export function suggestDay(
  plan: DayPlan,
  config: Pick<RotationScheduleConfig, 'services' | 'pagers'>,
  dateIso: string,
  residents: ScheduleResident[],
  unavailability: UnavailabilityStore,
  tally: Map<string, Tally>,
  postCallIds: string[] = [],
  keepPagersFree = false,
): { plan: DayPlan; filled: string[] } {
  const pool = residents.filter((r) => !postCallIds.includes(r.id));
  let p: DayPlan = { ...plan, or: plan.or.map((b) => ({ ...b, residentIds: [...b.residentIds] })) };
  const filled: string[] = [];
  const nameOf = (id: string) => residents.find((r) => r.id === id)?.name ?? '';
  // Real rooms before cases whose OR isn't known yet, then bigger cases first, so an R2 or above is still free for them.
  const nowhere = (b: AssignmentBlock) => Number(!!b.cases?.length && !/\d/.test(b.room ?? ''));
  for (const b of [...p.or].sort((x, y) => nowhere(x) - nowhere(y) || Number(basicRoom(x)) - Number(basicRoom(y)) || roomSize(y) - roomSize(x))) {
    if (b.residentIds.length) continue;
    const ids = suggestOrTeam(p, b.id, config, dateIso, pool, unavailability, tally, keepPagersFree);
    if (ids.length) { b.residentIds = ids; filled.push(`${orName(b)}: ${ids.map(nameOf).join(', ')}`); }
  }
  for (const svc of pagerServicesOf(config)) {
    if (serviceDay(p, svc).pagerId) continue;
    const r = suggestPager(p, svc, dateIso, pool, unavailability, tally);
    if (r) {
      p = { ...p, services: { ...(p.services ?? {}), [svc]: { ...serviceDay(p, svc), pagerId: r.id } } };
      filled.push(`${svc} pager: ${r.name}`);
    }
  }
  const placed = new Set([...p.or, ...p.clinic].flatMap((b) => b.residentIds));
  const byId = new Map(residents.map((r) => [r.id, r]));
  for (const st of pool.filter((r) => r.role === 'student' && !placed.has(r.id) && !unavailableReason(r, dateIso, unavailability))) {
    const room = p.or
      .filter((b) => b.residentIds.some((id) => { const r = byId.get(id); return !!r && isResident(r); }) && !b.residentIds.some((id) => byId.get(id)?.role === 'student'))
      .sort((a, b) => a.residentIds.length - b.residentIds.length)[0];
    if (!room) continue;
    room.residentIds.push(st.id);
    placed.add(st.id);
    filled.push(`${st.name} with ${orName(room)}`);
  }
  return { plan: p, filled };
}

/**
 * Lines of tonight's email that are new since the week's plan went out
 * (2026-12-07, her pick: "changes only highlight"). Compares the day as it was
 * in the whole-week email with the day now, line by line; headings are skipped.
 */
export function changedLines(before: string, after: string): string[] {
  const old = new Map(emailLines(before).map((l) => [l.key, l]));
  return emailLines(after).flatMap((l) => {
    const was = old.get(l.key);
    // In a shared room the line above doesn't say which case went to the other attending.
    if (was) return l.isCase && was.by && l.by && was.by !== l.by && (was.shared || l.shared) ? [`${l.said ?? l.key} (now ${l.by})`] : [];
    return /^(OR|Clinic|Rounding):?$|^\S.*\bOR:$/.test(l.text) ? [] : [l.text];
  });
}

/** Rooms and cases that were in the first email and are not in the second. */
export function removedLines(before: string, after: string): string[] {
  const [was, now] = [emailLines(before), emailLines(after)];
  const keys = new Set(now.map((l) => l.key));
  const rooms = new Set(now.map((l) => l.room));
  const gone = was.filter((l) => l.room && !rooms.has(l.room) && !l.isCase).map((l) => `Removed: ${l.text.split(': ')[0]}`);
  return [...gone, ...was.filter((l) => l.isCase && !keys.has(l.key)).map((l) => `Removed from ${l.text}`)];
}

/**
 * Everything that differs, for the top of tonight's email. A case that only
 * changed its time or its room is one line ("0800 LEEP (was 0715)"), not
 * a case added and another taken out. Only when one case fits: same operation,
 * same attending, gone from one place and new in one other.
 */
export function whatChanged(before: string, after: string): string[] {
  const [was, now] = [emailLines(before), emailLines(after)];
  const lacks = (lines: EmailLine[]) => { const keys = new Set(lines.map((l) => l.key)); return (l: EmailLine) => !!l.isCase && !keys.has(l.key); };
  const [gone, added] = [was.filter(lacks(now)), now.filter(lacks(was))];
  const what = (l: EmailLine) => `${(l.said ?? l.text).slice(l.room!.length + 2).replace(/^\s*\d{1,2}:?\d{2}\s*(?:[AP]M\b)?[\s:-]*/i, '').trim().toLowerCase()}|${l.by ?? ''}`;
  const clock = (l: EmailLine) => l.text.slice(l.room!.length + 2).match(/^\s*(\d{1,2}:?\d{2}(?:\s*[AP]M\b)?)/i)?.[1];
  let lines = changedLines(before, after);
  let removed = removedLines(before, after);
  for (const n of added) {
    const fits = gone.filter((g) => what(g) === what(n));
    if (fits.length !== 1 || added.filter((a) => what(a) === what(n)).length !== 1) continue;
    const [g] = fits;
    const [from, to] = [clock(g), clock(n)];
    if (!from || !to) continue;
    const old = [from !== to && from, g.room !== n.room && `in ${g.room}`].filter(Boolean).join(' ');
    lines = lines.map((l) => (l === n.text ? `${l} (was ${old})` : l));
    removed = removed.filter((l) => l !== `Removed from ${g.text}`);
  }
  return [...lines, ...removed];
}

interface EmailLine { text: string; key: string; /** The case without its attending, as written. */ said?: string; room?: string; isCase?: boolean; /** The case's attending. */ by?: string; /** More than one attending in its room. */ shared?: boolean }

/** "0730 LEEP", "07:30 LEEP" and "7:30 AM LEEP" are one case. */
const sameTime = (line: string): string => { const at = minutesOf(line); return at === null ? line : `${at} ${line.replace(/^\s*\d{1,2}:?\d{2}\s*([AP]M)?[\s:-]*/i, '')}`; };

/**
 * The lines of a night's email. A case says its own room ("KFK OR 04: 0730
 * TLH"), because on its own it doesn't tell which of two rooms it is in, and
 * its patient is looked up by that room (`withPhi`).
 */
function emailLines(email: string): EmailLine[] {
  const out: EmailLine[] = [];
  let inOr = false;
  let room = '';
  let attendings: string[] = [];
  for (const raw of email.split('\n')) {
    const text = raw.replace(/^[\s\-*•]+/, '').trim();
    if (!text) continue;
    if (/^\S/.test(raw)) inOr = /^(?:\S.*\s)?OR:/.test(raw);
    if (inOr && /^ {4}\S/.test(raw) && room) {
      const whose = attendings.find((a) => text.endsWith(` (${a})`));
      out.push({ text: `${room}: ${text}`, key: `${room}: ${sameTime(whose ? text.slice(0, -whose.length - 3) : text)}`, said: `${room}: ${whose ? text.slice(0, -whose.length - 3) : text}`, room, isCase: true, by: whose ?? (attendings.length === 1 ? attendings[0] : undefined), shared: attendings.length > 1 });
      continue;
    }
    if (inOr && /^ {2}\S/.test(raw)) {
      const name = text.split(/:(?:\s|$)/)[0];
      attendings = name.match(/\(([^()]*)\)$/)?.[1].split(' / ') ?? [];
      room = name.replace(/ \([^()]*\)$/, '');
      out.push({ text, key: text, room });
      continue;
    }
    out.push({ text, key: text });
  }
  return out;
}

// ── What the week's plan said (for "changes only") ───────────────────────────

const SENT_KEY = STORAGE_KEYS.WEEK_SENT;

/** Save each day as it went out in the whole-week email. */
export function rememberWeekSent(rotationName: string, dayPlans: Record<string, DayPlan>): void {
  if (typeof window === 'undefined') return;
  let all: Record<string, DayPlan> = {};
  try { all = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}'); } catch { /* start fresh */ }
  for (const [date, plan] of Object.entries(dayPlans)) if (!isEmptyPlan(plan)) all[`${rotationName}|${date}`] = plan;
  // Keep about two months.
  const cutoff = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  for (const k of Object.keys(all)) if ((k.split('|')[1] ?? '') < cutoff) delete all[k];
  localStorage.setItem(SENT_KEY, JSON.stringify(all));
}

export function weekSentPlan(rotationName: string, dateIso: string): DayPlan | null {
  if (typeof window === 'undefined') return null;
  try { return (JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, DayPlan>)[`${rotationName}|${dateIso}`] ?? null; } catch { return null; }
}
