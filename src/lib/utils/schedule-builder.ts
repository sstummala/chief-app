/**
 * Weekly OR / rounding schedule builder — a personal drafting tool, not a shared
 * system of record. Everything lives in this browser's localStorage; the output is
 * a plain-text block the user copies into their own email.
 *
 * PGY-level rules in real rotations aren't rigid (case complexity, attending
 * judgment, chief discretion all matter) — `autoFillWeek` is a starting-point
 * suggestion that respects who's *eligible* for a slot and spreads assignments
 * fairly, not an authoritative solver. Every cell stays hand-editable.
 */

import { readableLine } from './case-wording';
import { STORAGE_KEYS } from './storage-keys';
import { loadVersioned, saveVersioned, isPlainObject } from './migration';

const RESIDENTS_VERSION      = 1;
const CONFIGS_VERSION        = 1;
const WEEKS_VERSION          = 1;
const UNAVAILABILITY_VERSION = 1;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ScheduleResident {
  id: string;
  name: string;
  /** For students and PAs this is a placeholder; `role` decides how they count. */
  pgyLevel: 1 | 2 | 3 | 4;
  /** Absent = resident. Students (MS2–MS4, sub-Is) and PAs share the team but not resident rules. */
  role?: 'resident' | 'student' | 'pa';
  /** Built-in half day each week, e.g. R1 Wednesday PM continuity clinic. Weekday 1 = Monday. Older single entry; see `clinicDays`. */
  continuity?: ClinicDay;
  /** Recurring clinic half days, as many as she sets (2026-12-31, her ask: juniors have more than one). Read both through `clinicDaysOf`. */
  clinicDays?: ClinicDay[];
  /** Weekdays this person is regularly off (e.g. a PA off Wednesdays). 1 = Monday. */
  offWeekdays?: number[];
  /** Students: the dates they are on a service, and on no other day (theirs change on another calendar than the residents'). */
  stints?: { service: string; start: string; end: string; /** From the coordinator's file; a newer file replaces it. */ fromList?: true }[];
}

/** One recurring clinic half day. Weekday 1 = Monday. */
export interface ClinicDay { weekday: 1 | 2 | 3 | 4 | 5; half: 'AM' | 'PM' }

/** Every recurring clinic half day this person has, Monday AM first. */
export function clinicDaysOf(r: Pick<ScheduleResident, 'continuity' | 'clinicDays'>): ClinicDay[] {
  const all = [...(r.continuity ? [r.continuity] : []), ...(r.clinicDays ?? [])];
  const seen = new Set<string>();
  return all
    .filter((d) => { const k = `${d.weekday}-${d.half}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.weekday - b.weekday || (a.half === b.half ? 0 : a.half === 'AM' ? -1 : 1));
}

/** The halves of a weekday this person is in recurring clinic: [], ['AM'], ['PM'] or ['AM', 'PM']. */
export function clinicHalvesOn(r: Pick<ScheduleResident, 'continuity' | 'clinicDays'>, weekday: number): ('AM' | 'PM')[] {
  return clinicDaysOf(r).filter((d) => d.weekday === weekday).map((d) => d.half);
}

/** "AM", "PM" or "AM/PM": how a clinic day reads next to a name. */
export const halvesText = (halves: ('AM' | 'PM')[]) => halves.join('/');

/**
 * The name a person goes by in the emails. Residents are written as the
 * schedule writes them (last names). Students come from the coordinator's file
 * with their full name, so they are written by last name too (2026-12-31, her
 * ask), with a first initial when two people on the team share it.
 */
export function emailName(r: ScheduleResident, team: ScheduleResident[]): string {
  const parts = r.name.trim().split(/\s+/);
  if (r.role !== 'student' || parts.length < 2) return r.name;
  const last = parts[parts.length - 1];
  const lastOf = (p: ScheduleResident) => p.name.trim().split(/\s+/).pop()!.toLowerCase();
  const shared = team.some((p) => p.id !== r.id && lastOf(p) === last.toLowerCase());
  return shared ? `${parts[0][0]}. ${last}` : last;
}

/** The team with students under their email names; everything else unchanged. */
export function withEmailNames(team: ScheduleResident[]): ScheduleResident[] {
  return team.map((r) => (r.role === 'student' ? { ...r, name: emailName(r, team) } : r));
}

/** "R3", "MS" or "PA" — the tag shown next to a name. */
export function personTag(r: ScheduleResident): string {
  if (r.role === 'student') return 'MS';
  if (r.role === 'pa') return 'PA';
  return `R${r.pgyLevel}`;
}

export interface ScheduleSlot {
  id: string;
  label: string;          // "IMED OR", "LDS OR", "Home Call", "Clinic"
  eligiblePgy: number[];  // which PGY levels can staff this slot
  primaryPgy?: number;    // preferred/lead level for auto-fill
}

export interface RotationScheduleConfig {
  rotationName: string;
  slots: ScheduleSlot[];
  /**
   * 'slots' (default, absent = same) is the fixed day×slot grid. 'onc-daily'
   * switches to the richer real-email-shaped template (Rounding/Conference/
   * Floor-Consults + variable attending-named Clinic/OR blocks) — see
   * `DayPlan` below. `slots` is unused when style is 'onc-daily'.
   */
  style?: 'slots' | 'onc-daily';
  /** Nightly plan: services covered, each with its own rounding and pager, e.g. ['Onc', 'Benign', 'LDS']. Absent = ['Onc']. */
  services?: string[];
  /** Nightly plan email layout: UUMC-style sections, or IHC-style one line per person. Absent = 'sections'. */
  emailStyle?: 'sections' | 'by-person';
  /** Services that carry a pager. Absent = every service. */
  pagers?: string[];
  /** IHC: an R3/R4 takes overnight onc PRN home call, alternating nights. */
  overnight?: boolean;
}

/** Starting points for the three services she plans as chief (2026-10-19). */
export const NIGHTLY_PRESETS: { id: string; label: string; config: Pick<RotationScheduleConfig, 'services' | 'emailStyle' | 'pagers' | 'overnight'> }[] = [
  { id: 'uu-onc',    label: 'UUMC GynOnc',             config: { services: ['Onc'], emailStyle: 'sections', overnight: false } },
  { id: 'uu-beeper', label: 'UUMC Beeper (benign)',    config: { services: ['Beeper'], emailStyle: 'sections', overnight: false } },
  { id: 'ihc',       label: 'IHC / IMED Gyn',          config: { services: ['Onc', 'Benign', 'LDS'], pagers: ['Onc', 'Benign'], emailStyle: 'by-person', overnight: true } },
];

/** dayIso -> slotId -> residentId | null */
export type WeekAssignments = Record<string, Record<string, string | null>>;

export interface OrCase {
  id: string;
  label: string;                                          // e.g. "TLH/BSO — sentinel LN mapping"
  complexity: 'straightforward' | 'moderate' | 'complex' | 'unknown';
  attending?: string;
  residentId: string | null;
}

/** A named, repeatable coverage block within a day — an OR room/attending or a clinic site. */
export interface AssignmentBlock {
  id: string;
  label: string;          // e.g. "Dood OR", "Tondo-Steele Farmington"
  residentIds: string[];  // 1+ residents, in display order
  note?: string;          // free text, e.g. "AM only"
  /** Clinic blocks: the half day, printed as "AM Clinic: …" (2026-12-31). Absent = read from the note, else all day. */
  half?: 'AM' | 'PM';
  /** OR blocks: the room, e.g. "HCH OR 07". */
  room?: string;
  /** OR blocks: one line per case as it reads in the email, e.g. "7.2 XL, interval debulk, HIPEC". */
  cases?: string[];
  /** OR blocks: which service the room belongs to (decides which staffing rule applies). */
  service?: string;
  /** OR blocks: hospital heading it prints under in the by-person email, e.g. "IMC", "LDS". */
  site?: string;
}

/** A clinic block's half day: as she set it, else "AM"/"PM" in its note or name ("AM only"), else none (all day). */
export function clinicHalfOf(block: Pick<AssignmentBlock, 'half' | 'note' | 'label'>): 'AM' | 'PM' | undefined {
  if (block.half) return block.half;
  const text = `${block.note ?? ''} ${block.label}`;
  const am = /\bAM\b/i.test(text), pm = /\bPM\b/i.test(text);
  return am && !pm ? 'AM' : pm && !am ? 'PM' : undefined;
}

/** A clinic by name with its half day: "Zinnia PM clinic", "PM clinic"; `unnamed` when it has neither. */
export function clinicName(block: Pick<AssignmentBlock, 'half' | 'note' | 'label'>, unnamed: string): string {
  const half = clinicHalfOf(block);
  const where = block.label.replace(/\b(clinic|AM|PM)\b/gi, '').replace(/\s+/g, ' ').trim();
  return where || half ? [where, half, 'clinic'].filter(Boolean).join(' ') : unnamed;
}

/** The attendings an OR block is for: "Dood OR" → Dood; "Quill / Marsh OR" → both. */
export function attendingsOf(block: Pick<AssignmentBlock, 'label'>): string[] {
  return block.label.replace(/\s*\bOR\s*$/, '').split('/').map((s) => s.trim()).filter(Boolean);
}

/** An OR as it is written everywhere: the room first, then whose it is. "HCH OR 07 (Quill)"; "Quill OR" while the room is unknown. */
export function orName(block: Pick<AssignmentBlock, 'label' | 'room'>): string {
  const typed = block.room?.trim();
  const room = typed && /^\d+[a-z]?$/i.test(typed) ? `OR ${typed}` : typed;
  const who = attendingsOf(block).join(' / ');
  return room ? `${room}${who ? ` (${who})` : ''}` : block.label.trim() || 'OR';
}

/** One service's rounding and pager for a day. */
export interface ServiceDay {
  attending?: string;          // rounding attending
  time?: string;               // e.g. "0700"
  location?: string;           // e.g. "HCH pre-op"
  teamIds?: string[];          // who rounds on this service
  census?: string;             // e.g. "3 in house"
  /** Holds the pager all day, or in the morning when `pagerPmId` is set. */
  pagerId?: string | null;
  /** Holds it in the afternoon (2026-12-31, her ask: AM vs PM). */
  pagerPmId?: string | null;
  /** The pager assist (shown as "assist"; was called backup). */
  pagerBackupId?: string | null;
  /** Handoff or split, printed after the holder, e.g. "AM > Tummala PM". */
  pagerNote?: string;
}

/** One day's real-template plan for 'onc-daily' rotations. */
export interface DayPlan {
  roundingAttending?: string;  // free text, e.g. "Dood" or "Tondo-Steele vs Dood"
  /** Rounding and pager per service, keyed by service name. */
  services?: Record<string, ServiceDay>;
  roundsNote?: string;         // e.g. "Meet as a team at 0645 in KFK pre-op"
  /** Pre-rounding split, one line each, e.g. "5501 - BK/ZS". Room numbers, not names. */
  preRounding?: string;
  /** IHC: R3/R4 on overnight onc PRN home call. */
  overnightId?: string | null;
  /** Per-person extra for the day, e.g. "AM interview until ~1030". */
  personNotes?: Record<string, string>;
  conference?: string;         // free text; empty renders as "None" in the email
  floorConsults?: string;      // free text, e.g. "Passarelli AM > Eging/Raef PM"
  extraNote?: string;          // occasional ad hoc line, e.g. "RAW Time: Passarelli PM"
  clinic: AssignmentBlock[];
  or: AssignmentBlock[];
}

export interface WeekSchedule {
  weekMonday: string;
  rotationName: string;
  assignments: WeekAssignments;
  /** dateIso -> that day's OR cases, imported from a photo or entered by hand */
  cases?: Record<string, OrCase[]>;
  /** dateIso -> that day's plan, used when the rotation's config style is 'onc-daily' */
  dayPlans?: Record<string, DayPlan>;
  /** Set once a week; printed in every nightly email. */
  header?: WeekHeader;
}

export interface WeekHeader {
  /** Rounding attending by weekday (1 = Monday), the default for the first service each day. */
  roundingByWeekday?: Record<number, string>;
  /** Attending call rows, e.g. "Onc", "Gyn unassigned", "Gyn WG"; byDay keyed 0–6 (0 = Sunday). */
  onCall?: { label: string; byDay: Record<number, string> }[];
  /** Night resident (e.g. UUMC Gyn Nights), printed every night when set. */
  nights?: string;
  /** Free text lines, e.g. "UofU Fri/Sun: Kieffer, Bryan". Printed in Friday's email. */
  weekendCall?: string;
  /** Free text, e.g. "Favaloro on vacation — Tummala covering". Printed every night when set. */
  vacation?: string;
  /** Her sign-off line(s), printed at the end of each nightly email. */
  signOff?: string;
  /**
   * The rotation's repeating week (2026-12-07): weekday (1 = Monday) → what happens
   * every week, e.g. 3 → "Pre-op conference 0700", 4 → "Didactics PM". Used as the
   * day's conference line when none is typed. Comes from the rotation team, not saved per week.
   */
  standing?: Record<number, string>;
}

/** `${residentId}__${dateIso}` -> reason (may be an empty string) */
export type UnavailabilityStore = Record<string, string>;

// ── Week date helpers ───────────────────────────────────────────────────────────

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

const WEEKDAY_FULL_NAMES: Record<typeof WEEKDAY_LABELS[number], string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday',
};

export function weekDaysFrom(mondayIso: string): { label: string; dateIso: string }[] {
  const mon = new Date(mondayIso + 'T12:00:00');
  return WEEKDAY_LABELS.map((label, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    return { label, dateIso: localIsoDate(d) };
  });
}

export function shiftWeek(mondayIso: string, weeks: number): string {
  const d = new Date(mondayIso + 'T12:00:00');
  d.setDate(d.getDate() + weeks * 7);
  return localIsoDate(d);
}

function localIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Monday (YYYY-MM-DD) of the week a date falls in. */
export function mondayOf(dateIso: string): string {
  const d = new Date(dateIso + 'T12:00:00');
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return localIsoDate(d);
}

/** Today on her clock, not in UTC (after 5 PM in Utah those differ). */
export const localToday = () => localIsoDate(new Date());

/** The weekday a plan is written for tonight: tomorrow, or Monday when tomorrow is the weekend. */
export function nextWorkday(from: Date = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12);
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
  return localIsoDate(d);
}

/** Weekday dates before `dateIso`, nearest first, `count` of them. */
export function previousWorkdays(dateIso: string, count: number): string[] {
  const d = new Date(dateIso + 'T12:00:00');
  const out: string[] = [];
  while (out.length < count) {
    d.setDate(d.getDate() - 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(localIsoDate(d));
  }
  return out;
}

// ── Residents ─────────────────────────────────────────────────────────────────

export function loadResidents(): ScheduleResident[] {
  return loadVersioned<ScheduleResident[]>(STORAGE_KEYS.SCHEDULE_RESIDENTS, [], RESIDENTS_VERSION, {
    detectLegacy: (raw) => (Array.isArray(raw) ? (raw as ScheduleResident[]) : null),
  });
}

function saveResidents(residents: ScheduleResident[]): void {
  saveVersioned(STORAGE_KEYS.SCHEDULE_RESIDENTS, residents, RESIDENTS_VERSION);
}

export function addResident(
  name: string,
  pgyLevel: 1 | 2 | 3 | 4,
  extra: Pick<ScheduleResident, 'role' | 'continuity' | 'clinicDays' | 'offWeekdays' | 'stints'> = {},
): ScheduleResident[] {
  const residents = loadResidents();
  const updated = [...residents, { id: crypto.randomUUID(), name, pgyLevel, ...extra }];
  saveResidents(updated);
  return updated;
}

export function updateResident(id: string, patch: Partial<Omit<ScheduleResident, 'id'>>): ScheduleResident[] {
  const updated = loadResidents().map((r) => (r.id === id ? { ...r, ...patch } : r));
  saveResidents(updated);
  return updated;
}

export function removeResident(id: string): ScheduleResident[] {
  const updated = loadResidents().filter((r) => r.id !== id);
  saveResidents(updated);
  return updated;
}

// ── Rotation slot configs ────────────────────────────────────────────────────

function defaultSlotsFor(rotationName: string): ScheduleSlot[] {
  // "Beeper" rotations (e.g. chief-year "Beeper (Benign GYN)") are a single
  // pager-holder consult/coverage service, not an OR service — a one-slot
  // default fits better than the OR-day model below. PGY eligibility here is
  // a guess (no real rules on file yet) — adjust once known.
  if (/beeper/i.test(rotationName)) {
    return [
      { id: crypto.randomUUID(), label: 'Beeper (Consult Coverage)', eligiblePgy: [2, 3, 4] },
    ];
  }

  // Seeded from the real IHC Gyn Onc rotation-expectations email on file: the R4
  // leads the service and is in the Gyn Onc ORs at IMED in general; the R3 covers
  // LDS OR/inpatient; a R3/R4 splits home call (LDS Night coverage); R1/R2
  // participate in clinic and cases as available. Freely editable per rotation.
  return [
    { id: crypto.randomUUID(), label: 'IMED Day (OR/Inpatient)', eligiblePgy: [3, 4], primaryPgy: 4 },
    { id: crypto.randomUUID(), label: 'LDS Day (OR/Inpatient)',  eligiblePgy: [3, 4], primaryPgy: 3 },
    { id: crypto.randomUUID(), label: 'Home Call (LDS Night)',   eligiblePgy: [3, 4] },
    { id: crypto.randomUUID(), label: 'Clinic',                  eligiblePgy: [1, 2, 3, 4] },
  ];
}

export function loadAllConfigs(): Record<string, RotationScheduleConfig> {
  return loadVersioned<Record<string, RotationScheduleConfig>>(
    STORAGE_KEYS.SCHEDULE_ROTATION_CONFIGS, {}, CONFIGS_VERSION,
    { detectLegacy: (raw) => (isPlainObject(raw) ? (raw as unknown as Record<string, RotationScheduleConfig>) : null) },
  );
}

/** The nightly-plan preset a rotation name suggests (IHC/IMED, Beeper, else GynOnc). */
export function presetForRotation(rotationName: string): (typeof NIGHTLY_PRESETS)[number] {
  const id = /\b(ihc|imed|imc|lds|intermountain)\b/i.test(rotationName) ? 'ihc'
    : /beeper|benign|uu gyn/i.test(rotationName) ? 'uu-beeper'
    : 'uu-onc';
  return NIGHTLY_PRESETS.find((p) => p.id === id)!;
}

/**
 * The config for a rotation. As chief she plans every rotation night by night,
 * so the nightly plan is the default (2026-10-19): only a rotation she has set
 * to the slot grid on purpose (style 'slots') keeps it. A rotation with no
 * services yet gets them from its name.
 */
export function loadRotationConfig(rotationName: string): RotationScheduleConfig {
  const all = loadAllConfigs();
  const saved = all[rotationName] ?? { rotationName, slots: defaultSlotsFor(rotationName) };
  if (!all[rotationName]) {
    all[rotationName] = saved;
    saveVersioned(STORAGE_KEYS.SCHEDULE_ROTATION_CONFIGS, all, CONFIGS_VERSION);
  }
  if (saved.style === 'slots') return saved;
  return {
    ...saved,
    style: 'onc-daily',
    ...(saved.services?.length ? {} : presetForRotation(rotationName).config),
  };
}

export function saveRotationConfig(config: RotationScheduleConfig): void {
  const all = loadAllConfigs();
  all[config.rotationName] = config;
  saveVersioned(STORAGE_KEYS.SCHEDULE_ROTATION_CONFIGS, all, CONFIGS_VERSION);
}

// ── Week schedules ────────────────────────────────────────────────────────────

function weekKey(rotationName: string, weekMonday: string): string {
  return `${rotationName}__${weekMonday}`;
}

export function loadAllWeeks(): Record<string, WeekSchedule> {
  const weeks = loadVersioned<Record<string, WeekSchedule>>(
    STORAGE_KEYS.SCHEDULE_WEEKS, {}, WEEKS_VERSION,
    { detectLegacy: (raw) => (isPlainObject(raw) ? (raw as unknown as Record<string, WeekSchedule>) : null) },
  );
  return Object.fromEntries(Object.entries(weeks).map(([k, w]) => [k, inNormalWording(w)]));
}
/** Weeks saved while case names were still in Epic's capitals read like the ones saved now. */
const inNormalWording = (w: WeekSchedule): WeekSchedule => (w?.dayPlans ? {
  ...w, dayPlans: Object.fromEntries(Object.entries(w.dayPlans).map(([d, p]) => [d, Array.isArray(p?.or) ? { ...p, or: p.or.map((b) => (b.cases ? { ...b, cases: b.cases.map((l) => readableLine(l, attendingsOf(b))) } : b)) } : p])),
} : w);

export function loadWeekSchedule(rotationName: string, weekMonday: string): WeekSchedule {
  const all = loadAllWeeks();
  return all[weekKey(rotationName, weekMonday)] ?? { weekMonday, rotationName, assignments: {} };
}

export function saveWeekSchedule(schedule: WeekSchedule): void {
  const all = loadAllWeeks();
  all[weekKey(schedule.rotationName, schedule.weekMonday)] = schedule;
  saveVersioned(STORAGE_KEYS.SCHEDULE_WEEKS, all, WEEKS_VERSION);
}

// ── Unavailability (post-call, clinic elsewhere, vacation, etc.) ────────────────
//
// Keyed by resident and date, independent of rotation — if someone's out on a
// given day, they're out no matter which rotation's grid you're looking at.

export function unavailabilityKey(residentId: string, dateIso: string): string {
  return `${residentId}__${dateIso}`;
}

export function loadUnavailability(): UnavailabilityStore {
  return loadVersioned<UnavailabilityStore>(STORAGE_KEYS.SCHEDULE_UNAVAILABILITY, {}, UNAVAILABILITY_VERSION, {
    detectLegacy: (raw) => (isPlainObject(raw) ? (raw as unknown as UnavailabilityStore) : null),
  });
}

export function isUnavailable(store: UnavailabilityStore, residentId: string, dateIso: string): boolean {
  return unavailabilityKey(residentId, dateIso) in store;
}

/** Marks a resident unavailable for one date. `reason` is freeform and optional. */
export function setUnavailable(residentId: string, dateIso: string, reason: string = ''): UnavailabilityStore {
  const store = loadUnavailability();
  store[unavailabilityKey(residentId, dateIso)] = reason;
  saveVersioned(STORAGE_KEYS.SCHEDULE_UNAVAILABILITY, store, UNAVAILABILITY_VERSION);
  return store;
}

export function clearUnavailable(residentId: string, dateIso: string): UnavailabilityStore {
  const store = loadUnavailability();
  delete store[unavailabilityKey(residentId, dateIso)];
  saveVersioned(STORAGE_KEYS.SCHEDULE_UNAVAILABILITY, store, UNAVAILABILITY_VERSION);
  return store;
}

/** Resident IDs marked unavailable on a given date, across the whole store. */
export function unavailableResidentIdsOn(store: UnavailabilityStore, dateIso: string): Set<string> {
  const ids = new Set<string>();
  for (const key of Object.keys(store)) {
    const sep = key.lastIndexOf('__');
    if (key.slice(sep + 2) === dateIso) ids.add(key.slice(0, sep));
  }
  return ids;
}

// ── Auto-fill ─────────────────────────────────────────────────────────────────

/**
 * Fills empty day×slot cells with an eligible resident, preferring `primaryPgy`
 * when set and round-robining by running assignment count so coverage spreads
 * evenly across the week. Never touches a cell the user already assigned.
 */
export function autoFillWeek(
  config: RotationScheduleConfig,
  residents: ScheduleResident[],
  weekMonday: string,
  existing: WeekAssignments,
  unavailable: UnavailabilityStore = {},
): WeekAssignments {
  const days = weekDaysFrom(weekMonday);
  const counts = new Map<string, number>(residents.map((r) => [r.id, 0]));
  // Seed counts from existing assignments so auto-fill stays fair around
  // cells the user already hand-picked.
  for (const dayMap of Object.values(existing)) {
    for (const residentId of Object.values(dayMap)) {
      if (residentId) counts.set(residentId, (counts.get(residentId) ?? 0) + 1);
    }
  }

  const next: WeekAssignments = {};
  for (const { dateIso } of days) {
    const dayAssignments = { ...(existing[dateIso] ?? {}) };
    const assignedToday = new Set(Object.values(dayAssignments).filter(Boolean));
    const outToday = unavailableResidentIdsOn(unavailable, dateIso);

    for (const slot of config.slots) {
      if (dayAssignments[slot.id]) continue; // already filled — leave it alone

      const eligible = residents.filter(
        (r) => slot.eligiblePgy.includes(r.pgyLevel) && !assignedToday.has(r.id) && !outToday.has(r.id),
      );
      if (eligible.length === 0) { dayAssignments[slot.id] = null; continue; }

      const pool = slot.primaryPgy
        ? eligible.filter((r) => r.pgyLevel === slot.primaryPgy)
        : [];
      const candidates = pool.length > 0 ? pool : eligible;

      // Least-recently-used by running count = fairest spread.
      const pick = candidates.reduce((best, r) =>
        (counts.get(r.id) ?? 0) < (counts.get(best.id) ?? 0) ? r : best,
      );

      dayAssignments[slot.id] = pick.id;
      assignedToday.add(pick.id);
      counts.set(pick.id, (counts.get(pick.id) ?? 0) + 1);
    }

    next[dateIso] = dayAssignments;
  }

  return next;
}

// ── OR cases (per-day, individual case assignment) ─────────────────────────────

export function setDayCases(week: WeekSchedule, dateIso: string, cases: OrCase[]): WeekSchedule {
  const updated: WeekSchedule = { ...week, cases: { ...(week.cases ?? {}), [dateIso]: cases } };
  saveWeekSchedule(updated);
  return updated;
}

// ── Day plans (real-template 'onc-daily' rotations) ─────────────────────────────

export function emptyDayPlan(): DayPlan {
  return { clinic: [], or: [] };
}

export function loadDayPlan(week: WeekSchedule, dateIso: string): DayPlan {
  return week.dayPlans?.[dateIso] ?? emptyDayPlan();
}

/** Saves one day. The rest of the week is read again first: `week` can be a page's old copy. */
export function setDayPlan(week: WeekSchedule, dateIso: string, plan: DayPlan): WeekSchedule {
  const now = loadWeekSchedule(week.rotationName, week.weekMonday);
  const updated: WeekSchedule = { ...now, dayPlans: { ...(now.dayPlans ?? {}), [dateIso]: plan } };
  saveWeekSchedule(updated);
  return updated;
}

/** Saves a few of the week's settings, the same way. */
export function setWeekHeader(week: WeekSchedule, fields: Partial<WeekHeader>): WeekSchedule {
  const now = loadWeekSchedule(week.rotationName, week.weekMonday);
  const updated: WeekSchedule = { ...now, header: { ...(now.header ?? {}), ...fields } };
  saveWeekSchedule(updated);
  return updated;
}

const COMPLEXITY_PREFERRED_PGY: Record<OrCase['complexity'], number[]> = {
  complex:         [4],
  moderate:        [3],
  straightforward: [1, 2],
  unknown:         [],
};

/**
 * Suggests a resident for each case not already assigned, preferring the PGY
 * level typical for that complexity tier (falling back to any eligible level
 * if nobody at the preferred tier is on the roster) and spreading fairly by
 * running per-resident case count — same least-assigned-first approach as
 * `autoFillWeek`. Never touches a case that already has a `residentId`.
 */
export function assignCasesByLevel(cases: OrCase[], residents: ScheduleResident[]): OrCase[] {
  if (residents.length === 0) return cases;

  const counts = new Map<string, number>(residents.map((r) => [r.id, 0]));
  for (const c of cases) {
    if (c.residentId) counts.set(c.residentId, (counts.get(c.residentId) ?? 0) + 1);
  }

  return cases.map((c) => {
    if (c.residentId) return c;

    const preferredLevels = COMPLEXITY_PREFERRED_PGY[c.complexity];
    const preferred = preferredLevels.length > 0
      ? residents.filter((r) => preferredLevels.includes(r.pgyLevel))
      : [];
    const candidates = preferred.length > 0 ? preferred : residents;

    const pick = candidates.reduce((best, r) =>
      (counts.get(r.id) ?? 0) < (counts.get(best.id) ?? 0) ? r : best,
    );

    counts.set(pick.id, (counts.get(pick.id) ?? 0) + 1);
    return { ...c, residentId: pick.id };
  });
}

// ── Email formatting ──────────────────────────────────────────────────────────

function residentLabel(residentId: string | null, residentById: Map<string, ScheduleResident>): string {
  const resident = residentId ? residentById.get(residentId) : null;
  return resident ? `${resident.name} (${personTag(resident)})` : 'Unassigned';
}

/** The "Cases: ..." line for a day, or null when there are no cases to report. */
function formatCasesLine(dayCases: OrCase[], residentById: Map<string, ScheduleResident>): string | null {
  if (dayCases.length === 0) return null;
  const caseParts = dayCases.map((c) => `${c.label} — ${residentLabel(c.residentId, residentById)}`);
  return `      Cases: ${caseParts.join(' · ')}`;
}

function formatAssignmentBlock(block: AssignmentBlock, residentById: Map<string, ScheduleResident>): string {
  const names = block.residentIds.length > 0
    ? block.residentIds.map((id) => residentLabel(id, residentById)).join(', ')
    : 'Unassigned';
  return `    ${block.label}: ${names}${block.note ? ` (${block.note})` : ''}`;
}

export function formatWeekAsEmail(
  config: RotationScheduleConfig,
  residents: ScheduleResident[],
  week: WeekSchedule,
  headerTitle?: string,
): string {
  if (config.style === 'onc-daily') {
    return formatOncWeekAsEmail(config, residents, week, headerTitle);
  }

  const residentById = new Map(residents.map((r) => [r.id, r]));
  const days = weekDaysFrom(week.weekMonday);
  const dateLabel = new Date(week.weekMonday + 'T12:00:00')
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  const lines: string[] = [];
  lines.push(`${headerTitle ?? config.rotationName} — Week of ${dateLabel}`);
  lines.push('');

  for (const { label, dateIso } of days) {
    const dayAssignments = week.assignments[dateIso] ?? {};
    const parts = config.slots.map((slot) => {
      const who = residentLabel(dayAssignments[slot.id] ?? null, residentById);
      return `${slot.label}: ${who}`;
    });
    lines.push(`${label.padEnd(5)} ${parts.join('   ')}`);

    const casesLine = formatCasesLine(week.cases?.[dateIso] ?? [], residentById);
    if (casesLine) lines.push(casesLine);
  }

  return lines.join('\n');
}

/**
 * Matches the structure of the real weekly-plan email on file: full uppercased
 * weekday names, "Conference:"/"Floor/consults:"/"Clinic:"/"OR:" section
 * labels, "None" for anything empty (matching how Thursday/Friday read in the
 * real email), and a variable number of attending-named blocks under
 * Clinic/OR rather than fixed columns.
 */
function formatOncWeekAsEmail(
  config: RotationScheduleConfig,
  residents: ScheduleResident[],
  week: WeekSchedule,
  headerTitle?: string,
): string {
  const residentById = new Map(residents.map((r) => [r.id, r]));
  const days = weekDaysFrom(week.weekMonday);
  const dateLabel = new Date(week.weekMonday + 'T12:00:00')
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  const lines: string[] = [];
  lines.push(`${headerTitle ?? config.rotationName} — Week of ${dateLabel}`);
  lines.push('');

  for (const { label, dateIso } of days) {
    const plan = loadDayPlan(week, dateIso);
    // Derived from the same `label` the day cards use (not recomputed from
    // `dateIso` independently) so the email can never disagree with the UI.
    const weekdayName = WEEKDAY_FULL_NAMES[label].toUpperCase();

    const firstService = config.services?.[0] ?? 'Onc';
    const attending = plan.services?.[firstService]?.attending || plan.roundingAttending
      || week.header?.roundingByWeekday?.[new Date(dateIso + 'T12:00:00').getDay()];
    lines.push(`${weekdayName}:${attending ? ` ${attending} rounding` : ''}`);
    lines.push(`  Conference: ${plan.conference?.trim() || 'None'}`);
    lines.push(`  Floor/consults: ${plan.floorConsults?.trim() || 'None'}`);

    lines.push('  Clinic:' + (plan.clinic.length === 0 ? ' None' : ''));
    for (const block of plan.clinic) lines.push(formatAssignmentBlock(block, residentById));

    lines.push('  OR:' + (plan.or.length === 0 ? ' None' : ''));
    for (const block of plan.or) lines.push(formatAssignmentBlock(block, residentById));

    if (plan.extraNote?.trim()) lines.push(`  ${plan.extraNote.trim()}`);

    const casesLine = formatCasesLine(week.cases?.[dateIso] ?? [], residentById);
    if (casesLine) lines.push(casesLine);

    lines.push('');
  }

  return lines.join('\n').trimEnd();
}
