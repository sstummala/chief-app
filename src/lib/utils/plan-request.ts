/**
 * The request box on This week (2026-12-24): she types "Swap Alder and Birch
 * Thursday", Claude answers with edits from a fixed list (request-schema.ts),
 * and this file checks them, applies them to a copy, and saves only when she
 * approves.
 *
 * `requestPayload` is everything that leaves her Mac besides her sentence.
 * Never add OR case lines, pre-rounding, people's notes, reasons for being out
 * or anything from or-paste.ts to it.
 */
import {
  isUnavailable, clearUnavailable, loadResidents, loadRotationConfig, loadUnavailability, loadWeekSchedule, mondayOf, personTag, saveWeekSchedule, setUnavailable,
  unavailabilityKey, type DayPlan, type ScheduleResident, type UnavailabilityStore,
} from './schedule-builder';
import type { MasterSchedule } from './master-schedule';
import { changedLines, isEmptyPlan, pagerServicesOf, serviceDay, servicesOf, weekdayName, weekdayOf } from './nightly-plan';
import { draftNight, nightTeam, type NightDraft } from './nightly-draft';
import { placesFor, placesOf, togglePlace, type Place, type RotationTeam } from './rotation-team';
import type { ChiefService } from './team-sync';
import { loadTodoDone, saveTodoDone } from './this-week';
import { requestProblem, type Change, type Payload } from './request-schema';

export { requestProblem, type Change, type Payload } from './request-schema';

const DAYS_OFFERED = 10;

/** The tick on This week for one night's email. */
export const nightKeyFor = (service: string, dateIso: string) => `email-night::${service}::${dateIso}`;

const dayName = (d: string) => `${weekdayName(d)} ${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export interface RequestDay {
  dateIso: string;
  /** The day as it stands: her plan, or the draft the app would start it from. */
  draft: NightDraft;
  places: Place[];
  people: ScheduleResident[];
  out: string[];
  /** The saved plan and marks when this was read, to notice a change before she approves. */
  stamp: string;
}

const stampOf = (service: string, dateIso: string) => JSON.stringify([
  loadWeekSchedule(service, mondayOf(dateIso)).dayPlans?.[dateIso] ?? null,
  Object.entries(loadUnavailability()).filter(([k]) => k.endsWith(`__${dateIso}`)).sort(),
]);

function workdaysFrom(dateIso: string, count: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(dateIso + 'T12:00:00Z'); out.length < count; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (weekdayOf(d) !== 0 && weekdayOf(d) !== 6) out.push(d);
  }
  return out;
}

/** Today and the next workdays, ten in all. A day nothing is known about is left out. */
export function requestDays(service: ChiefService, todayIso: string, master: MasterSchedule | null, rotationTeams: RotationTeam[]): RequestDay[] {
  const roster = loadResidents();
  const config = loadRotationConfig(service.name);
  const unavailability = loadUnavailability();
  return workdaysFrom(todayIso, DAYS_OFFERED).flatMap((dateIso) => {
    const draft = draftNight(service, dateIso, master, rotationTeams);
    if (!draft) return [];
    const people = nightTeam(service, dateIso, roster, master, rotationTeams, JSON.stringify(draft.plan)).people;
    return [{
      dateIso, draft, people,
      places: placesFor(draft.plan, servicesOf(config), pagerServicesOf(config), !!config.overnight),
      out: people.filter((r) => isUnavailable(unavailability, r.id, dateIso)).map((r) => r.id),
      stamp: stampOf(service.name, dateIso),
    }];
  });
}

/** Everyone on any of the days, in a fixed order: p1, p2, … in the payload. */
function peopleOf(days: RequestDay[]): ScheduleResident[] {
  return [...new Map(days.flatMap((d) => d.people).map((r) => [r.id, r])).values()];
}

/**
 * Students' names never leave her Mac (she approved residents' names only):
 * they go as "Student 1" and are put back in the answer. A last or first name
 * that is also a resident's or another student's is not swapped by itself.
 */
export function studentMask(days: RequestDay[]): { hide: (t: string) => string; show: (t: string) => string } {
  const people = peopleOf(days);
  const students = people.filter((r) => r.role === 'student');
  const words = (r: ScheduleResident) => r.name.toLowerCase().split(/\s+/);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pairs = students.flatMap((r, i) => [r.name, ...r.name.split(/\s+/).filter((w) => w.length > 2 && !people.some((o) => o.id !== r.id && words(o).includes(w.toLowerCase())))]
    .map((find) => ({ find, label: `Student ${i + 1}` }))).sort((a, b) => b.find.length - a.find.length);
  return {
    hide: (t) => pairs.reduce((s, { find, label }) => s.replace(new RegExp(`(?<![\\w-])${esc(find)}(?![\\w-])`, 'gi'), label), t),
    show: (t) => t.replace(/\bStudent (\d+)\b/g, (m, n) => students[Number(n) - 1]?.name ?? m),
  };
}

/** What is sent to Claude besides her sentence. A line that looks like patient details is left out. */
export function requestPayload(service: ChiefService, todayIso: string, days: RequestDay[]): Payload {
  const people = peopleOf(days);
  const ref = (id: string) => `p${people.findIndex((r) => r.id === id) + 1}`;
  const { hide } = studentMask(days);
  const clean = (t?: string) => (t && !requestProblem(t) ? hide(t).slice(0, 500) : '');
  const services = servicesOf(loadRotationConfig(service.name));
  return {
    service: service.name,
    today: `${dayName(todayIso)} (${todayIso})`,
    people: people.map((r) => ({ id: ref(r.id), name: r.role === 'student' ? hide(r.name) : r.name, level: personTag(r) })),
    days: days.map((d) => {
      const { plan, header } = d.draft;
      return {
        date: d.dateIso, day: dayName(d.dateIso), planned: d.draft.planned,
        out: d.out.map(ref),
        // Short keys: the app's own room ids are long random strings that can look like an MRN.
        places: d.places.map((p, i) => ({
          key: `place${i + 1}`, label: clean(p.label) || 'Room',
          people: d.people.filter((r) => placesOf(plan, r.id, [p]).length).map((r) => ref(r.id)),
          ...(clean(blockAt(plan, p.key)?.note) ? { note: clean(blockAt(plan, p.key)?.note) } : {}),
        })),
        rounding: services.map((name, i) => {
          const s = serviceDay(plan, name);
          const usual = i === 0 ? plan.roundingAttending || header.roundingByWeekday?.[weekdayOf(d.dateIso)] : '';
          return { service: name, attending: clean(s.attending || usual), time: clean(s.time), location: clean(s.location), census: clean(s.census) };
        }),
        text: { conference: clean(plan.conference), roundsNote: clean(plan.roundsNote), floorConsults: clean(plan.floorConsults), extraNote: clean(plan.extraNote) },
      };
    }),
  };
}

function blockAt(plan: DayPlan, key: string) {
  const id = key.slice(key.indexOf(':') + 1);
  return key.startsWith('or:') ? plan.or.find((b) => b.id === id) : key.startsWith('clinic:') ? plan.clinic.find((b) => b.id === id) : undefined;
}

// ── Applying edits to a copy ─────────────────────────────────────────────────

/** Give every spot held by one person to another; null leaves the spot empty. */
function reassign(plan: DayPlan, to: (id: string) => string | null): DayPlan {
  const many = (ids: string[]) => {
    const next = ids.map(to).filter((id): id is string => !!id);
    // Both on the same list: nothing changes, so keep the order.
    return next.length === ids.length && next.every((id) => ids.includes(id)) ? ids : next;
  };
  const one = (id?: string | null) => (id ? to(id) : id);
  const blocks = (bs: DayPlan['or']) => bs.map((b) => ({ ...b, residentIds: many(b.residentIds) }));
  return {
    ...plan,
    or: blocks(plan.or),
    clinic: blocks(plan.clinic),
    ...(plan.overnightId ? { overnightId: one(plan.overnightId) } : {}),
    ...(plan.services ? {
      services: Object.fromEntries(Object.entries(plan.services).map(([k, s]) => [k, {
        ...s,
        ...(s.teamIds ? { teamIds: many(s.teamIds) } : {}),
        ...(s.pagerId ? { pagerId: one(s.pagerId) } : {}),
        ...(s.pagerPmId ? { pagerPmId: one(s.pagerPmId) } : {}),
        ...(s.pagerBackupId ? { pagerBackupId: one(s.pagerBackupId) } : {}),
      }])),
    } : {}),
  };
}

export interface DayPreview {
  dateIso: string;
  label: string;
  before: RequestDay;
  after: NightDraft;
  /** Email lines that go away, and the ones that replace them. */
  was: string[];
  now: string[];
  /** Problems this change brings, and typed text it did not touch. */
  check: string[];
  /** The day had no plan yet: approving saves this as its plan. */
  newPlan: boolean;
}

export interface RequestPreview { service: string; did: string[]; days: DayPreview[]; outMarks: { person: string; dateIso: string; out: boolean }[] }

export type PreviewResult = { ok: true; preview: RequestPreview } | { ok: false; problem: string };

const TEXT_LABEL = { conference: 'Conference', roundsNote: 'Rounds note', floorConsults: 'Floor/consults', extraNote: 'Note at the end' } as const;

class Refused extends Error {}

/** Check Claude's edits and show what they would do. Saves nothing. One bad edit refuses them all. */
export function previewRequest(service: ChiefService, days: RequestDay[], changes: Change[], master: MasterSchedule | null, rotationTeams: RotationTeam[]): PreviewResult {
  try {
    return { ok: true, preview: build(service, days, changes, master, rotationTeams) };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, problem: e.message };
    throw e;
  }
}

function build(service: ChiefService, days: RequestDay[], changes: Change[], master: MasterSchedule | null, rotationTeams: RotationTeam[]): RequestPreview {
  const refuse = (why: string): never => { throw new Refused(why); };
  const everyone = peopleOf(days);
  const personAt = (ref: string): ScheduleResident => (/^p\d+$/.test(ref) && everyone[Number(ref.slice(1)) - 1]) || refuse('That names someone who is not on this team. Use the nightly page for them.');
  const plans = new Map<string, DayPlan>();
  const unavailability: UnavailabilityStore = { ...loadUnavailability() };
  const outMarks: RequestPreview['outMarks'] = [];
  const moved = new Map<string, Set<ScheduleResident>>();
  const retyped = new Set<string>();
  const did: string[] = [];

  for (const c of changes) {
    const day = days.find((d) => d.dateIso === c.date) ?? refuse('That is about a day outside the next ten workdays.');
    const plan = plans.get(c.date) ?? day.draft.plan;
    const on = dayName(c.date);
    const place = (key: string) => (/^place\d+$/.test(key) && day.places[Number(key.slice(5)) - 1]) || refuse(`That names a room or place that is not on ${on}'s plan. Add it on the nightly page first.`);
    const text = (v: string) => {
      const problem = requestProblem(v);
      return problem ? refuse(problem) : v.trim();
    };
    const touch = (...rs: ScheduleResident[]) => { const s = moved.get(c.date) ?? new Set(); rs.forEach((r) => s.add(r)); moved.set(c.date, s); };
    const said = (what: string, v: string) => did.push(v ? `${on}: ${what} is now "${v}"` : `${on}: ${what} cleared`);
    const mark = (r: ScheduleResident, out: boolean) => {
      const key = unavailabilityKey(r.id, c.date);
      if (key in unavailability === out) return;
      if (out) unavailability[key] = ''; else delete unavailability[key];
      outMarks.push({ person: r.id, dateIso: c.date, out });
    };
    let next = plan;

    switch (c.type) {
      case 'swap': {
        const a = personAt(c.a), b = personAt(c.b);
        if (a.id === b.id) refuse('That swaps someone with themselves. Name two people.');
        next = reassign(plan, (id) => (id === a.id ? b.id : id === b.id ? a.id : id));
        touch(a, b);
        did.push(`${on}: ${a.name} and ${b.name} swapped`);
        break;
      }
      case 'place': {
        const r = personAt(c.person), p = place(c.place);
        if ((placesOf(plan, r.id, [p]).length > 0) !== c.on) {
          next = togglePlace(plan, p.key, r.id);
          did.push(`${on}: ${r.name} ${c.on ? 'on' : 'off'} ${p.label}`);
        }
        if (!c.on) touch(r);
        break;
      }
      case 'out': {
        const r = personAt(c.person);
        next = reassign(plan, (id) => (id === r.id ? null : id));
        mark(r, true);
        touch(r);
        did.push(`${on}: ${r.name} marked out`);
        break;
      }
      case 'back': {
        const r = personAt(c.person);
        mark(r, false);
        did.push(`${on}: ${r.name} no longer marked out`);
        break;
      }
      case 'text': {
        const v = text(c.value);
        next = { ...plan, [c.field]: v };
        retyped.add(`${c.date} ${c.field}`);
        said(TEXT_LABEL[c.field], v);
        break;
      }
      case 'rounding': {
        if (!servicesOf(loadRotationConfig(service.name)).includes(c.service)) refuse('That names a service that is not on this plan.');
        const v = text(c.value);
        next = { ...plan, services: { ...(plan.services ?? {}), [c.service]: { ...serviceDay(plan, c.service), [c.field]: v } } };
        said(`${c.service} rounding ${c.field}`, v);
        break;
      }
      case 'note': {
        const r = personAt(c.person), v = text(c.value);
        next = { ...plan, personNotes: { ...(plan.personNotes ?? {}), [r.id]: v } };
        said(`${r.name}'s note`, v);
        break;
      }
      case 'roomNote': {
        const p = place(c.place), v = text(c.value), block = blockAt(plan, p.key);
        if (!block) refuse('Only OR rooms and clinics can have a room note.');
        const set = (bs: DayPlan['or']) => bs.map((b) => (b === block ? { ...b, note: v } : b));
        next = { ...plan, or: set(plan.or), clinic: set(plan.clinic) };
        said(`${p.label} note`, v);
        break;
      }
    }
    plans.set(c.date, next);
  }

  const previews = [...plans].sort(([a], [b]) => a.localeCompare(b)).flatMap(([dateIso, plan]): DayPreview[] => {
    const before = days.find((d) => d.dateIso === dateIso)!;
    const marked = outMarks.some((m) => m.dateIso === dateIso);
    if (JSON.stringify(plan) === JSON.stringify(before.draft.plan) && !marked) return [];
    if (isEmptyPlan(plan)) refuse(`That would leave ${dayName(dateIso)} empty. Change it on the nightly page.`);
    const after = draftNight(service, dateIso, master, rotationTeams, { plan, unavailability })!;
    return [{
      dateIso, label: dayName(dateIso), before, after,
      was: changedLines(after.body, before.draft.body),
      now: changedLines(before.draft.body, after.body),
      check: [
        ...after.needs.filter((n) => !before.draft.needs.includes(n)),
        ...stillNamed(plan, [...(moved.get(dateIso) ?? [])], (field) => retyped.has(`${dateIso} ${field}`)),
      ],
      newPlan: !before.draft.planned,
    }];
  });
  if (!previews.length) refuse('The plan is already that way, so there is nothing to change.');
  return { service: service.name, did, days: previews, outMarks };
}

/** Typed lines are never reworded, so point out the ones that still name someone who moved. */
function stillNamed(plan: DayPlan, people: ScheduleResident[], retyped: (field: string) => boolean): string[] {
  if (!people.length) return [];
  const lines: [string, string | undefined][] = [
    ...(Object.keys(TEXT_LABEL) as (keyof typeof TEXT_LABEL)[]).filter((f) => !retyped(f)).map((f): [string, string | undefined] => [TEXT_LABEL[f], plan[f]]),
    ...Object.entries(plan.services ?? {}).map(([name, s]): [string, string | undefined] => [`${name} pager note`, s.pagerNote]),
  ];
  const last = (r: ScheduleResident) => (r.name.trim().split(/\s+/).pop() ?? r.name).toLowerCase();
  const out = lines.flatMap(([label, t]) => people.filter((r) => t?.toLowerCase().includes(last(r))).map((r) => `${label} still names ${r.name}: "${t!.trim()}"`));
  if (plan.preRounding?.trim()) out.push('Pre-rounding is typed by hand and was not changed.');
  return out;
}

// ── Saving ───────────────────────────────────────────────────────────────────

/** Save what she approved. False, with nothing saved, when a day changed since the preview. */
export function approveRequest(p: RequestPreview): boolean {
  if (p.days.some((d) => stampOf(p.service, d.dateIso) !== d.before.stamp)) return false;
  const done = loadTodoDone();
  for (const d of p.days) {
    const week = loadWeekSchedule(p.service, mondayOf(d.dateIso));
    saveWeekSchedule({ ...week, ...(d.newPlan ? { header: d.after.header } : {}), dayPlans: { ...(week.dayPlans ?? {}), [d.dateIso]: d.after.plan } });
    // An email already ticked as sent is out of date now.
    delete done[nightKeyFor(p.service, d.dateIso)];
  }
  for (const m of p.outMarks) (m.out ? setUnavailable : clearUnavailable)(m.person, m.dateIso);
  saveTodoDone(done);
  return true;
}
