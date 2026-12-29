/**
 * The team list in the start-of-rotation, weekly and whole-week emails
 * (2026-12-28, her rules):
 *   • Medical students on the service are on it.
 *   • The team stays the same when someone is on vacation: they are noted as
 *     away, never dropped.
 *   • Cell numbers are on it.
 *   • Someone out usually has coverage: an R2 the R2 float; an R3 or R4 the
 *     float or someone else. An R1 has no float: it is usually another R1, to be
 *     determined that week, or the team covers it.
 *
 * "Usually" means the app only suggests. Nothing says who really covers (the
 * Coverage calendar lists who is away), so the email says "coverage
 * TBD" until she picks someone.
 *
 * Cell numbers and student names stay in this browser: localStorage only, never sent anywhere by the app.
 */
import { awayOn, bestMatch, rotationMatches, sameName, teamOn, weekIndexOf, type MasterSchedule, type TeamOnDate } from './master-schedule';
import { loadRotationTeams, teamFor, type RotationTeam } from './rotation-team';
import { loadResidents, personTag, type ScheduleResident } from './schedule-builder';
import { STORAGE_KEYS } from './storage-keys';
import type { ChiefService } from './team-sync';

function addDays(dateIso: string, n: number): string {
  return new Date(Date.parse(dateIso + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}
const dow = (dateIso: string) => new Date(dateIso + 'T12:00:00Z').getUTCDay();
const isWeekend = (dateIso: string) => dow(dateIso) === 0 || dow(dateIso) === 6;
const mondayOf = (dateIso: string) => addDays(dateIso, -((dow(dateIso) + 6) % 7));
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
export const dayRange = (start: string, end: string) => (start === end ? md(start) : `${md(start)}–${md(end)}`);

// ── Cell numbers ──────────────────────────────────────────────────────────────

/** "(555) 123-4567", "+1 555.123.4567" → "555-123-4567". Anything else is kept as typed. */
export function tidyPhone(text: string): string {
  const t = text.trim();
  const d = t.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 && !/[a-z]/i.test(t) ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : t;
}

export type Phones = Record<string, string>;

export function loadPhones(): Phones {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.PHONES) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

export function savePhones(p: Phones): void {
  localStorage.setItem(STORAGE_KEYS.PHONES, JSON.stringify(p));
}

/** Set one number on top of what is stored now; an empty one is removed. */
export function setPhone(name: string, text: string): Phones {
  const next = { ...loadPhones() };
  const old = phoneKey(name, next);
  if (old) delete next[old];
  if (text.trim()) next[name] = tidyPhone(text);
  savePhones(next);
  return next;
}

const phoneKey = (name: string, phones: Phones) => bestMatch(Object.keys(phones), name, (k) => k);
export const phoneOf = (name: string, phones: Phones): string | undefined => { const k = phoneKey(name, phones); return k && phones[k]; };

// ── Students' dates ───────────────────────────────────────────────────────────

/** Is this person on the service that day by their own dates (students change on their own calendar)? */
export const onStint = (r: ScheduleResident, service: string, dateIso: string) =>
  !!r.stints?.some((s) => s.service === service && s.start <= dateIso && dateIso <= s.end);

/** Their dates on this service with one stay set: it replaces any it overlaps. */
export function withStint(r: Pick<ScheduleResident, 'stints'>, stint: { service: string; start: string; end: string }): NonNullable<ScheduleResident['stints']> {
  return [
    ...(r.stints ?? []).filter((s) => s.service !== stint.service || s.end < stint.start || s.start > stint.end),
    stint,
  ].sort((a, b) => a.start.localeCompare(b.start));
}

// ── Time away ─────────────────────────────────────────────────────────────────

export interface AwaySpan { start: string; end: string }

/** Workdays this person is away that touch from–to, as whole stretches (a weekend in between does not split one). */
export function awaySpans(master: MasterSchedule | null, name: string, from: string, to: string): AwaySpan[] {
  if (!master) return [];
  const away = (d: string) => awayOn(master, d).some((v) => sameName(v, name));
  const step = (d: string, n: 1 | -1) => { let x = addDays(d, n); while (isWeekend(x)) x = addDays(x, n); return x; };
  const out: AwaySpan[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (isWeekend(d) || !away(d) || out.some((s) => s.start <= d && d <= s.end)) continue;
    let start = d, end = d;
    for (let p = step(d, -1), i = 0; i < 60 && away(p); p = step(p, -1), i++) start = p;
    for (let n = step(d, 1), i = 0; i < 60 && away(n); n = step(n, 1), i++) end = n;
    out.push({ start, end });
  }
  return out;
}

// ── Who covers ────────────────────────────────────────────────────────────────

/** `coverKey` → the person she picked, or TEAM. */
export type Covers = Record<string, string>;
export const TEAM = 'the team';

/** By week, so a day added to someone's time away keeps the pick. */
export const coverKey = (name: string, start: string) => `${name}|${mondayOf(start)}`;

export function loadCovers(): Covers {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.COVERS) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

/** Saves one pick on top of what is stored now; null takes it back. */
export function saveCover(name: string, start: string, who: string | null): Covers {
  const next = { ...loadCovers() };
  if (who) next[coverKey(name, start)] = who; else delete next[coverKey(name, start)];
  localStorage.setItem(STORAGE_KEYS.COVERS, JSON.stringify(next));
  return next;
}

export interface CoverOption { name: string; pgy: number; rotation: string }

/**
 * Who could cover: `floats` are on a float rotation the whole time and in the
 * class her rule names (R1 → R1, R2 → R2, R3 or R4 → either). `others` is every
 * other resident who is not away and not already on the service, same class
 * first. An empty `floats` means the schedule lists none.
 */
export function coverOptions(master: MasterSchedule, service: ChiefService, name: string, span: AwaySpan): { floats: CoverOption[]; others: CoverOption[] } {
  const pgy = bestMatch(master.people, name, (p) => p.name)?.pgy ?? 0;
  const days: string[] = [];
  for (let d = span.start; d <= span.end; d = addDays(d, 1)) if (!isWeekend(d) && weekIndexOf(master, d) >= 0) days.push(d);
  const weeks = [...new Set(days.map((d) => weekIndexOf(master, d)))];
  const awayAny = new Set(days.flatMap((d) => awayOn(master, d)));
  const floats: CoverOption[] = [], others: CoverOption[] = [];
  for (const p of master.people) {
    if (sameName(p.name, name) || [...awayAny].some((v) => sameName(v, p.name))) continue;
    const rots = [...new Set(weeks.map((w) => p.rotations[w] ?? ''))];
    if (rots.some((r) => rotationMatches(r, service.masterRotations))) continue;
    const option = { name: p.name, pgy: p.pgy, rotation: rots.filter(Boolean).join(', then ') };
    const fits = pgy >= 3 ? p.pgy >= 3 : p.pgy === pgy;
    (fits && rots.length > 0 && rots.every((r) => /\bfloat\b/i.test(r)) ? floats : others).push(option);
  }
  const near = (o: CoverOption) => Math.abs(o.pgy - pgy);
  const sort = (a: CoverOption, b: CoverOption) => near(a) - near(b) || a.name.localeCompare(b.name);
  return { floats: floats.sort(sort), others: others.sort(sort) };
}

/** The team that day with whoever she picked to cover standing in. */
export function teamWithCover(master: MasterSchedule, dateIso: string, rotationNames: string[], covers: Covers): TeamOnDate | null {
  const t = teamOn(master, dateIso, rotationNames);
  if (!t) return null;
  const team = [...t.team];
  for (const away of t.onVacation) {
    const who = coverFor(master, away, dateIso, covers);
    const p = who && who !== TEAM ? bestMatch(master.people, who, (x) => x.name) : undefined;
    // The one covering can be away that day too.
    if (p && !team.some((x) => x.name === p.name) && !awayOn(master, dateIso).some((v) => sameName(v, p.name))) {
      team.push({ name: p.name, pgy: p.pgy, rotation: `covering ${away}` });
    }
  }
  return { ...t, team };
}

/** Who she picked to cover this person on this day. */
export function coverFor(master: MasterSchedule | null, name: string, dateIso: string, covers: Covers): string | undefined {
  const span = awaySpans(master, name, dateIso, dateIso)[0];
  return span && covers[coverKey(name, span.start)];
}

/** Everything the lists need that is saved in this browser. */
export const loadTeamData = (): TeamData => ({ roster: loadResidents(), rotationTeams: loadRotationTeams(), covers: loadCovers(), phones: loadPhones() });

// ── The list ──────────────────────────────────────────────────────────────────

export interface TeamRow {
  name: string;
  /** "R3", "MS", "PA" */
  tag: string;
  phone?: string;
  away: (AwaySpan & { cover?: string; coverPhone?: string })[];
  /** Here for only part of the dates asked about. */
  dates?: AwaySpan[];
  /** Their roster entry, when they have one. */
  person?: ScheduleResident;
}

/** What the list is built from besides the master schedule. */
export interface TeamData { roster: ScheduleResident[]; rotationTeams: RotationTeam[]; covers: Covers; phones: Phones }
export const NO_TEAM_DATA: TeamData = { roster: [], rotationTeams: [], covers: {}, phones: {} };

const RANK: Record<string, number> = { R4: 0, R3: 1, R2: 2, R1: 3, MS: 4, PA: 5 };

/** Everyone on the service between two dates, away or not: R4 to R1, students, PAs. */
export function teamRows(service: ChiefService, from: string, to: string, master: MasterSchedule | null, data: TeamData): TeamRow[] {
  const { roster, rotationTeams, covers, phones } = data;
  const residents = roster.filter((r) => !r.role || r.role === 'resident');
  const entry = (name: string) => bestMatch(residents, name, (r) => r.name);
  const changes = teamFor(rotationTeams, service.name, from) ?? teamFor(rotationTeams, service.name, to);
  const takenOff = (id?: string) => !!id && !!changes?.removedIds?.includes(id);
  const rows: TeamRow[] = [];

  const addResidentRow = (name: string, tag: string, person?: ScheduleResident) => {
    if (takenOff(person?.id) || rows.some((x) => sameName(x.name, name) && x.tag === tag)) return;
    const phone = phoneOf(name, phones);
    rows.push({
      name, tag, person, ...(phone ? { phone } : {}),
      away: awaySpans(master, name, from, to).map((s) => {
        const cover = covers[coverKey(name, s.start)];
        const coverPhone = cover && cover !== TEAM ? phoneOf(cover, phones) : undefined;
        return { ...s, ...(cover ? { cover } : {}), ...(coverPhone ? { coverPhone } : {}) };
      }),
    });
  };

  if (master) {
    for (let d = mondayOf(from); d <= to; d = addDays(d, 7)) {
      const w = weekIndexOf(master, d < from ? from : d);
      if (w < 0) continue;
      for (const p of master.people) if (rotationMatches(p.rotations[w] ?? '', service.masterRotations)) addResidentRow(p.name, `R${p.pgy}`, entry(p.name));
    }
  }
  for (const r of roster) {
    if (takenOff(r.id)) continue;
    const stays = (r.stints ?? []).filter((s) => s.service === service.name && s.start <= to && s.end >= from);
    if (!stays.length && !changes?.memberIds.includes(r.id)) continue;
    if (!r.role || r.role === 'resident') { addResidentRow(r.name, personTag(r), r); continue; }
    // A stay that ends on the last Friday covers the block.
    const whole = !stays.length || stays.some((s) => s.start <= weekdayFrom(from) && s.end >= weekdayBack(to));
    const phone = phoneOf(r.name, phones);
    rows.push({
      name: r.name, tag: personTag(r), person: r, away: [], ...(phone ? { phone } : {}),
      ...(whole ? {} : { dates: stays.map((s) => ({ start: weekdayFrom(s.start), end: weekdayBack(s.end) })).sort((a, b) => a.start.localeCompare(b.start)) }),
    });
  }
  return rows.sort((a, b) => RANK[a.tag] - RANK[b.tag] || (a.dates?.[0].start ?? '').localeCompare(b.dates?.[0].start ?? '') || a.name.localeCompare(b.name));
}

export const weekdayFrom = (d: string) => { let x = d; while (isWeekend(x)) x = addDays(x, 1); return x; };
export const weekdayBack = (d: string) => { let x = d; while (isWeekend(x)) x = addDays(x, -1); return x; };

const coverText = (a: TeamRow['away'][number], phones: boolean) =>
  (!a.cover ? 'coverage TBD' : a.cover === TEAM ? 'the team is covering' : `${a.cover} covering${phones && a.coverPhone ? ` ${a.coverPhone}` : ''}`);

/** What stands after the name: cell number, time away and who covers, dates. */
export function rowNotes(row: TeamRow, phones = true): string[] {
  return [
    ...(phones && row.phone ? [row.phone] : []),
    ...(row.dates ? [`here ${row.dates.map((d) => dayRange(d.start, d.end)).join(' and ')}`] : []),
    ...row.away.map((a) => `on vacation ${dayRange(a.start, a.end)}, ${coverText(a, phones)}`),
  ];
}

/** "Birch (555-123-4567; on vacation 1/11–1/15, Fir covering)" */
export function rowText(row: TeamRow, phones = true): string {
  const notes = rowNotes(row, phones);
  return notes.length ? `${row.name} (${notes.join('; ')})` : row.name;
}

/** Who the email goes to: the team and whoever covers. */
export function mailNames(rows: TeamRow[]): string[] {
  return [...new Set(rows.flatMap((r) => [r.name, ...r.away.flatMap((a) => (a.cover && a.cover !== TEAM ? [a.cover] : []))]))];
}

/** "Alder on vacation (Fir covering); Birch on vacation": the coverage line of the nightly email. */
export function vacationLine(names: string[], cover: Record<string, string>): string {
  if (!names.some((n) => cover[n])) return `${names.join(', ')} on vacation`;
  return names.map((n) => `${n} on vacation${cover[n] ? ` (${cover[n]} covering)` : ''}`).join('; ');
}

/** Did the app write this line, for these people? Then a new pick may replace it. */
export function isAutoVacationLine(text: string, names: string[]): boolean {
  const bare = text.replace(/ \([^()]* covering\)/g, '');
  return bare === `${names.join(', ')} on vacation` || bare === names.map((n) => `${n} on vacation`).join('; ');
}
