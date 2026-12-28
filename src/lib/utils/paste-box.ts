/**
 * The paste side of the box on This week (2026-12-25, her pick): she pastes
 * anything she would otherwise carry to another page, the app says what it is,
 * and files it when she presses Add. Everything is read here in the browser:
 * no AI, no server call. `readPaste` only reads; the `apply…` functions save.
 *
 * What it knows, most specific first: the coordinator's Pre-Op and M&M email, a
 * service's weekly email, an Epic OR schedule, and names with email addresses.
 * A text that fits two is offered both ways. An Epic list with patients in it is
 * never offered as a weekly email, because that reader keeps unknown lines as
 * notes for the day.
 */
import { sameName, teamOn, type MasterSchedule } from './master-schedule';
import { loadConferences, mergeEvents, parseAssignmentEmail, saveConferences, type ConferenceEvent } from './conferences';
import { hasTypedText, isEmptyPlan, servicesOf } from './nightly-plan';
import { draftNight } from './nightly-draft';
import { loadOrPhi, mentionsPatient, readOrPaste, saveOrPhi, tagCases, untagCases, keepTagsFor, casesNotIn, withSavedNames, type PastedCase } from './or-paste';
import { addressesIn, loadAddressBook, saveAddressBook, type AddressBook } from './outlook';
import type { RotationTeam } from './rotation-team';
import {
  addResident, loadAllWeeks, loadDayPlan, loadResidents, loadRotationConfig, loadWeekSchedule, mondayOf, saveWeekSchedule,
  type ScheduleResident,
} from './schedule-builder';
import { parseServiceEmail, type ServiceEmailWeek } from './service-email';
import { missingFromRoster, type ChiefService } from './team-sync';

export type Paste =
  | { kind: 'conferences'; events: ConferenceEvent[] }
  | { kind: 'service'; service: ChiefService; week: ServiceEmailWeek }
  | { kind: 'or'; cases: PastedCase[]; canceled: PastedCase[]; unread: string[]; date: string | null; /** Every workday the text names. */ days: string[] }
  | { kind: 'addresses'; addresses: AddressBook };

export interface PasteContext {
  today: string;
  roster: ScheduleResident[];
  master: MasterSchedule | null;
  services: ChiefService[];
  /** The service it is for when the text does not say. */
  service: ChiefService;
}

/** More than a to-do: several lines, a copied table row, or a name with its address. */
export function looksPasted(text: string): boolean {
  const t = text.trim();
  return /\n/.test(t) || /\t/.test(t) || Object.keys(addressesIn(t)).length > 0;
}

/** Everything the text could be, best first. Empty when it is nothing the app knows. */
export function readPaste(text: string, ctx: PasteContext, service?: ChiefService): Paste[] {
  const events = parseAssignmentEmail(text, ctx.today);
  if (events.length) return [{ kind: 'conferences', events }];

  const out: Paste[] = [];
  const staff = [...ctx.roster, ...(ctx.master?.people ?? [])].map((p) => p.name);
  if (!mentionsPatient(text, staff)) {
    const svc = service ?? namedService(text, ctx.services) ?? ctx.service;
    const week = readServiceWeek(text, svc, ctx);
    if (week) out.push({ kind: 'service', service: svc, week });
  }
  const { cases, canceled, unread } = readOrPaste(text);
  if (cases.length) out.push({ kind: 'or', cases, canceled, unread, date: dateIn(text, ctx.today), days: datesIn(text, ctx.today) });
  if (out.length) return out;

  const addresses = addressesIn(text);
  return Object.keys(addresses).length ? [{ kind: 'addresses', addresses }] : [];
}

/** The service a weekly email is about, from its first lines ("Subject: IHC Gyn 11/4-12/30"). */
function namedService(text: string, services: ChiefService[]): ChiefService | undefined {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const top = lines.find((l) => /^\s*subject:/i.test(l)) ?? lines.slice(0, 3).filter((l) => !/@/.test(l)).join(' ');
  const find = (re: RegExp) => services.find((s) => re.test(s.name));
  if (/\b(IHC|IMED|IMC|LDS)\b/i.test(top)) return find(/IHC/);
  if (/\bonc\b|gyn-?onc/i.test(top)) return find(/GynOnc/);
  if (/\bbeeper\b|\bUU ?Gyn\b/i.test(top)) return find(/Beeper/);
  return undefined;
}

const NEW = 'new:';

/**
 * A service's weekly email, or null. Residents on the master schedule who are
 * not on the roster yet are matched too, with a stand-in id that
 * `applyServiceWeek` turns into a real one.
 */
export function readServiceWeek(text: string, service: ChiefService, ctx: Pick<PasteContext, 'today' | 'roster' | 'master'>): ServiceEmailWeek | null {
  const roster = [
    ...ctx.roster,
    ...missingFromRoster((ctx.master?.people ?? []).map((p) => ({ name: p.name, pgy: p.pgy, rotation: '' })), ctx.roster)
      .map((p) => ({ id: `${NEW}${p.pgy}:${p.name}`, name: p.name, pgyLevel: p.pgy })),
  ];
  const week = parseServiceEmail(text, roster, servicesOf(loadRotationConfig(service.name)), ctx.today);
  if (!week) return null;
  const days = Object.fromEntries(Object.entries(week.days).filter(([, p]) => !isEmptyPlan(p) || hasTypedText(p)));
  if (!Object.keys(days).length && !Object.keys(week.header).length) return null;
  return { ...week, days };
}

/** Days this would write over. */
export function daysReplaced(p: { service: ChiefService; week: ServiceEmailWeek }): string[] {
  const saved = loadWeekSchedule(p.service.name, p.week.monday);
  return Object.keys(p.week.days).filter((d) => { const p = loadDayPlan(saved, d); return !isEmptyPlan(p) || hasTypedText(p); }).sort();
}

export function applyServiceWeek(serviceName: string, week: ServiceEmailWeek): void {
  let days = JSON.stringify(week.days);
  for (const id of new Set([...days.matchAll(/"(new:[1-4]:[^"]+)"/g)].map((m) => m[1]))) {
    const [, pgy, name] = id.match(/^new:([1-4]):(.+)$/)!;
    const known = loadResidents().find((r) => sameName(r.name, name)) ?? addResident(name, Number(pgy) as 1 | 2 | 3 | 4).at(-1)!;
    days = days.replaceAll(JSON.stringify(id), JSON.stringify(known.id));
  }
  const saved = loadWeekSchedule(serviceName, week.monday);
  saveWeekSchedule({
    ...saved,
    header: { ...(saved.header ?? {}), ...week.header },
    dayPlans: { ...(saved.dayPlans ?? {}), ...JSON.parse(days) },
  });
  applyAddresses(week.addresses);
}

export function applyAddresses(addresses: AddressBook): void {
  saveAddressBook({ ...loadAddressBook(), ...addresses });
}

export function applyConferences(events: ConferenceEvent[]): void {
  saveConferences(mergeEvents(loadConferences(), events));
}

/** Monday to Friday of the week a date is in. */
export function workdaysFrom(dateIso: string): string[] {
  const monday = Date.parse(mondayOf(dateIso) + 'T12:00:00Z');
  return [0, 1, 2, 3, 4].map((i) => new Date(monday + i * 86_400_000).toISOString().slice(0, 10));
}

/** Mondays a week of screenshots can be for: this week until Friday, then the next three. */
export function weeksToFill(today: string): string[] {
  const at = (n: number) => new Date(Date.parse(today + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
  const first = [0, 6].includes(new Date(today + 'T12:00:00Z').getUTCDay()) ? mondayOf(at(2)) : mondayOf(today);
  return [0, 7, 14, 21].map((n) => new Date(Date.parse(first + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10));
}

/** Last names of attendings in her saved plans, to check a screenshot's surgeons against. */
export function knownSurgeons(): string[] {
  const found = new Set<string>();
  const add = (s?: string) => { for (const w of s?.match(/\b[A-Z][A-Za-z'’-]{2,}/g) ?? []) if (!/^(OR|AM|PM|Dr|Gyn|Onc|Room|Clinic|Area|Robot\w*|Add|Case|TBD|None|Unassigned)$/i.test(w)) found.add(w); };
  for (const w of Object.values(loadAllWeeks())) {
    Object.values(w.header?.roundingByWeekday ?? {}).forEach(add);
    for (const p of Object.values(w.dayPlans ?? {})) {
      add(p.roundingAttending);
      Object.values(p.services ?? {}).forEach((s) => add(s.attending));
      for (const b of p.or) if (/\S\s+OR$/.test(b.label)) add(b.label.replace(/\s+OR$/, ''));
    }
  }
  return [...found];
}

/** The hospitals of the rooms in her saved plans ("KFK OR 04" → KFK), to tell a misread one in a screenshot. */
export function knownPlaces(): string[] {
  const rooms = Object.values(loadAllWeeks()).flatMap((w) => Object.values(w.dayPlans ?? {})).flatMap((p) => p.or.map((b) => b.room ?? ''));
  return [...new Set(rooms.map((r) => r.match(/^\s*(\S.*?)\s*OR\s*\d+[A-Z]?\s*$/)?.[1] ?? '').filter(Boolean))];
}

/** The one workday in the next two weeks the text names, if there is exactly one. */
export function dateIn(text: string, today: string): string | null {
  const days = datesIn(text, today);
  return days.length === 1 ? days[0] : null;
}

/** Before a pasted list goes on `date`: does it name several days, or another one? */
export function dayProblem(days: string[], date: string): 'several' | 'other' | null {
  if (days.length > 1) return 'several';
  return days.length && days[0] !== date ? 'other' : null;
}

/** Every workday in the next two weeks the text names. Birth dates are in the past. */
export function datesIn(text: string, today: string): string[] {
  const last = new Date(Date.parse(today + 'T12:00:00Z') + 14 * 86_400_000).toISOString().slice(0, 10);
  const found = new Set<string>();
  const add = (y: number, m: string, d: string) => {
    const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const t = new Date(iso + 'T12:00:00Z');
    if (Number.isNaN(t.getTime()) || iso < today || iso > last || [0, 6].includes(t.getUTCDay())) return;
    found.add(iso);
  };
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g)) add(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), m[1], m[2]);
  for (const m of text.matchAll(/\b(?:mon|tue|wed|thu|fri)[a-z]*\.?,?\s+(\d{1,2})\/(\d{1,2})\b(?!\/)/gi)) {
    for (const y of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) add(y, m[1], m[2]);
  }
  // "January 5, 2027", "Tue Jan 5"
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b)?/gi)) {
    const month = String(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase()) + 1);
    for (const y of m[3] ? [Number(m[3])] : [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) add(y, month, m[2]);
  }
  return [...found].sort();
}

/**
 * Put Epic's cases on a day. On a day with no plan yet, the app's draft becomes
 * the plan, rooms carried over that have no case today go, and rooms with
 * nobody are staffed. On a planned day the cases are added, and only a room
 * that is new to the day is staffed.
 */
export function applyOrCases(
  service: ChiefService, dateIso: string, found: PastedCase[],
  opts: { master: MasterSchedule | null; teams: RotationTeam[]; today: string; withPatients: boolean; /** The list is the whole day: cases that are not on it go. */ replace?: boolean },
): void {
  const cases = withSavedNames(savedOr(service.name, dateIso), found);
  const team = opts.master ? teamOn(opts.master, dateIso, service.masterRotations) : null;
  if (team) for (const p of missingFromRoster(team.team, loadResidents())) addResident(p.name, p.pgy);
  const draft = draftNight(service, dateIso, opts.master, opts.teams, undefined, cases, opts.replace)!;
  const week = loadWeekSchedule(service.name, mondayOf(dateIso));
  saveWeekSchedule({
    ...week,
    ...(draft.planned ? {} : { header: draft.header }),
    dayPlans: { ...(week.dayPlans ?? {}), [dateIso]: draft.plan },
  });
  const phi = loadOrPhi(opts.today);
  saveOrPhi(keepTagsFor(opts.withPatients ? tagCases(phi, dateIso, cases) : untagCases(phi, dateIso, cases), dateIso, draft.plan.or));
}

/** Cases already on that day which this list does not have. She decides whether they go. */
export function leftOver(service: string, dateIso: string, cases: PastedCase[]): { room: string; line: string }[] {
  const or = savedOr(service, dateIso);
  return casesNotIn(or, withSavedNames(or, cases));
}

/** The ORs already on that day. */
export const savedOr = (service: string, dateIso: string) => loadDayPlan(loadWeekSchedule(service, mondayOf(dateIso)), dateIso).or;
