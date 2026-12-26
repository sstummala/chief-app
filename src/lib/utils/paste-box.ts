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
import { loadOrPhi, mentionsPatient, parseOrPaste, saveOrPhi, tagCases, type PastedCase } from './or-paste';
import { addressesIn, loadAddressBook, saveAddressBook, type AddressBook } from './outlook';
import type { RotationTeam } from './rotation-team';
import {
  addResident, loadDayPlan, loadResidents, loadRotationConfig, loadWeekSchedule, mondayOf, saveWeekSchedule,
  type ScheduleResident,
} from './schedule-builder';
import { parseServiceEmail, type ServiceEmailWeek } from './service-email';
import { missingFromRoster, type ChiefService } from './team-sync';

export type Paste =
  | { kind: 'conferences'; events: ConferenceEvent[] }
  | { kind: 'service'; service: ChiefService; week: ServiceEmailWeek }
  | { kind: 'or'; cases: PastedCase[]; date: string | null }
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
  const cases = parseOrPaste(text);
  if (cases.length) out.push({ kind: 'or', cases, date: dateIn(text, ctx.today) });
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

/** The one workday in the next two weeks the text names, if there is exactly one. Birth dates are in the past. */
export function dateIn(text: string, today: string): string | null {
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
  return found.size === 1 ? [...found][0] : null;
}

/**
 * Put Epic's cases on a day. On a day with no plan yet, the app's draft becomes
 * the plan, rooms carried over that have no case today go, and rooms with
 * nobody are staffed. On a planned day only the cases are added.
 */
export function applyOrCases(
  service: ChiefService, dateIso: string, cases: PastedCase[],
  opts: { master: MasterSchedule | null; teams: RotationTeam[]; today: string; withPatients: boolean },
): void {
  const team = opts.master ? teamOn(opts.master, dateIso, service.masterRotations) : null;
  if (team) for (const p of missingFromRoster(team.team, loadResidents())) addResident(p.name, p.pgy);
  const draft = draftNight(service, dateIso, opts.master, opts.teams, undefined, cases)!;
  const week = loadWeekSchedule(service.name, mondayOf(dateIso));
  saveWeekSchedule({
    ...week,
    ...(draft.planned ? {} : { header: draft.header }),
    dayPlans: { ...(week.dayPlans ?? {}), [dateIso]: draft.plan },
  });
  if (opts.withPatients) saveOrPhi(tagCases(loadOrPhi(opts.today), dateIso, cases));
}
