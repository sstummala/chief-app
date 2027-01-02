/**
 * The program's master schedule export (Excel): who is on which rotation each
 * week, who is on vacation, and the weekend call sheets.
 *
 * The nightly plan uses it so the chief no longer types the team by hand: for
 * a service (UUMC GynOnc, Beeper, IHC) and a date it lists the residents on
 * that rotation, and who is on vacation that week.
 *
 * Shape of the export this was built from (Jan–Jun 2027, sheet
 * "Rotations, Vacations"):
 *   • A row of week-start dates (Mondays), repeated above each class's block.
 *   • One row per resident: name in column B, the rotation written once at the
 *     start of each block (merged cells), the name again at the end.
 *   • A "Vacations" row: each week column lists names, one per line.
 *   • Call sheets ("R4 Call", "R2-R3 Call"): "Friday Date" then one column per
 *     shift, sometimes with a group row above (IMC / Home / UUMC).
 * The export's date row said 2026 for Jan–Jun 2027; dates are made to run
 * forward, so a date earlier than the one before it is moved up a year.
 *
 * Parsing works on plain cell grids (arrays of rows) so it can be tested
 * without a spreadsheet library; `parseWorkbook` adapts SheetJS.
 */

import { applyCalendar, loadCalendar } from './call-calendar';
import { STORAGE_KEYS } from './storage-keys';

export type Cell = string | number | boolean | Date | null | undefined;
export type Grid = Cell[][];

export interface MasterPerson {
  name: string;
  /** Inferred from where the row sits; editable in the roster. */
  pgy: 1 | 2 | 3 | 4;
  /** Rotation for each week, same index as `weeks`. Empty string = nothing listed. */
  rotations: string[];
}

export interface WeekendCall {
  /** The Friday, YYYY-MM-DD. */
  friday: string;
  /** e.g. "R4 Fri/Sun: Parameshwar", "R2-R3 IMC Sat/Mon: Mozafari" */
  lines: string[];
  /** Classes ("R4") whose lines come from the call calendar: their days are exactly the ones written. */
  fromCalendar?: string[];
}

export interface MasterSchedule {
  fileName: string;
  importedAt: string;
  /** Which reader made this copy; an older copy is re-read from the file kept on the Mac. */
  parserVersion?: number;
  /** Week start dates (Mondays), YYYY-MM-DD, ascending. */
  weeks: string[];
  /** Last day of the schedule when the sheet says so ("June 21-23"); otherwise the last week's Sunday. */
  lastDay?: string;
  people: MasterPerson[];
  /** Week start → names on vacation that week (as written in the sheet). */
  vacations: Record<string, string[]>;
  call: WeekendCall[];
  /** Time away from the Coverage calendar, by day (`end` = the day after). Inside from–to it replaces the vacation weeks. */
  away?: { from: string; to: string; list: { name: string; start: string; end: string }[] };
}

// ── Dates ─────────────────────────────────────────────────────────────────────

function iso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** A cell as a UTC date, or null. Accepts Date, "2027-01-08" text and Excel serial numbers. */
export function cellDate(c: Cell): Date | null {
  if (c instanceof Date && !isNaN(c.getTime())) {
    // SheetJS gives local-midnight dates; keep the calendar day.
    return new Date(Date.UTC(c.getFullYear(), c.getMonth(), c.getDate()));
  }
  if (typeof c === 'string') {
    const m = c.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  }
  return null;
}

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A week heading written as text, "June 21-23": month and first day, and the
 * last day when a range is given. No year (runForward supplies it).
 */
export function textWeek(c: Cell): { month: number; day: number; endDay?: number } | null {
  if (typeof c !== 'string') return null;
  const m = c.trim().match(/^([A-Za-z]{3,})\.?\s+(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?$/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  if (month < 0) return null;
  return { month, day: +m[2], endDay: m[3] ? +m[3] : undefined };
}

/** Moves each date forward by whole years until it is after the one before it. */
export function runForward(dates: Date[]): Date[] {
  const out: Date[] = [];
  for (const d of dates) {
    const fixed = new Date(d.getTime());
    const prev = out[out.length - 1];
    while (prev && fixed <= prev) fixed.setUTCFullYear(fixed.getUTCFullYear() + 1);
    out.push(fixed);
  }
  return out;
}

// ── Names ─────────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** "T. Alder" */
export const hasInitial = (s: string) => /^[A-Za-z]\.?\s+\S/.test(s.trim());

export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/**
 * Same person despite a typo? The export spells some names two ways
 * ("Passarellii", "Jaqilluard"). Exact after dropping punctuation, or within
 * two letters for names of seven letters or more. "T. Alder" is not "Alder":
 * the program writes an initial when two people share a last name.
 */
export function sameName(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (hasInitial(a) !== hasInitial(b)) return false;
  if (Math.min(x.length, y.length) < 7) return false;
  return editDistance(x, y) <= 2;
}

/**
 * The one person a name means: the exact spelling first, so "Hawthorne" is
 * never read as a colleague called "Hawthorn"; a typo only when it fits one
 * person. Undefined when it could be either.
 */
export function bestMatch<T>(people: T[], name: string, nameOf: (p: T) => string): T | undefined {
  const exact = people.filter((p) => norm(nameOf(p)) === norm(name) && sameName(nameOf(p), name));
  if (exact.length) return exact[0];
  const close = people.filter((p) => sameName(nameOf(p), name));
  return close.length === 1 ? close[0] : undefined;
}

/** The spelling used in the rotation grid for a name written elsewhere. */
export function canonicalName(name: string, people: { name: string }[]): string {
  const clean = name.trim();
  return bestMatch(people, clean, (p) => p.name)?.name ?? clean;
}

// ── Rotations sheet ───────────────────────────────────────────────────────────

const text = (c: Cell) => (c === null || c === undefined ? '' : String(c).trim());

/**
 * Columns holding a date in this row, when there are at least three. A text
 * heading such as "June 21-23" counts too (year from the date before it), and
 * gives the schedule's last day.
 */
function dateColumns(row: Cell[]): { col: number; date: Date; endDay?: number }[] {
  const found: { col: number; date: Date; endDay?: number }[] = [];
  row.forEach((c, col) => {
    const d = cellDate(c);
    if (d) { found.push({ col, date: d }); return; }
    const t = textWeek(c);
    const prev = found[found.length - 1];
    if (t && prev) found.push({ col, date: new Date(Date.UTC(prev.date.getUTCFullYear(), t.month, t.day)), endDay: t.endDay });
  });
  return found.length >= 3 ? found : [];
}

/** A row of block numbers 1, 2, 3 … — each class's block starts with one. */
function isBlockNumberRow(row: Cell[]): boolean {
  const nums = row.filter((c) => typeof c === 'number' || /^\d+$/.test(text(c))).map((c) => Number(c));
  return nums.length >= 3 && nums.every((n, i) => n === i + 1);
}

/** R2 rotations in this program; used to tell R1 from R2 rows that share one block. */
const R2_ROTATION = /\b(pag|rei|ante|antepartum|r2 float|imc ob days)\b/i;

export function parseRotationsGrid(grid: Grid): Pick<MasterSchedule, 'weeks' | 'people' | 'vacations' | 'lastDay'> {
  // Week columns come from the date row with the most weeks: the date rows
  // repeat above each class, and one may stop a week short or end on text.
  let best: ReturnType<typeof dateColumns> = [];
  for (const row of grid) {
    const d = dateColumns(row ?? []);
    if (d.length > best.length) best = d;
  }
  const fixed = runForward(best.map((d) => d.date));
  const weekCols = best.map((d, i) => ({ col: d.col, date: iso(fixed[i]) }));
  const tail = best[best.length - 1];
  let lastDay: string | undefined;
  if (tail?.endDay && tail.endDay >= fixed[fixed.length - 1].getUTCDate()) {
    const f = fixed[fixed.length - 1];
    lastDay = iso(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), tail.endDay)));
  }
  const sections: { name: string; cells: string[] }[][] = [];
  const vacations: Record<string, string[]> = {};

  for (const row of grid) {
    if (dateColumns(row ?? []).length) {
      sections.push([]);
      continue;
    }
    if (!row || !weekCols.length) continue;
    if (isBlockNumberRow(row)) {
      // Classes sharing one date row each start with their own block numbers.
      if (sections[sections.length - 1]?.length) sections.push([]);
      continue;
    }

    if (row.some((c) => /^vacations?$/i.test(text(c)))) {
      for (const { col, date } of weekCols) {
        const names = text(row[col]).split(/\n|,/).map((s) => s.trim()).filter((s) => s && !/^vacations?$/i.test(s));
        if (names.length) vacations[date] = names;
      }
      continue;
    }

    const name = text(row[1]);
    if (!name || !/^[A-Za-z][A-Za-z' .-]+$/.test(name) || !sections.length) continue;
    // A resident row names the person again after the last block.
    const repeated = row.slice(2).some((c) => text(c) === name);
    if (!repeated) continue;

    const cells: string[] = [];
    let current = '';
    for (const { col } of weekCols) {
      const v = text(row[col]);
      if (v && v !== name) current = v;
      cells.push(current);
    }
    sections[sections.length - 1].push({ name, cells });
  }

  const filled = sections.filter((s) => s.length);
  const people: MasterPerson[] = [];
  filled.forEach((section, i) => {
    const fromEnd = filled.length - 1 - i; // 0 = last section = R4
    for (const p of section) {
      let pgy: MasterPerson['pgy'];
      if (fromEnd === 0) pgy = 4;
      else if (fromEnd === 1) pgy = 3;
      else pgy = p.cells.some((c) => R2_ROTATION.test(c)) ? 2 : 1;
      people.push({ name: p.name, pgy, rotations: p.cells });
    }
  });

  return { weeks: weekCols.map((w) => w.date), people, vacations, ...(lastDay ? { lastDay } : {}) };
}

// ── Call sheets ───────────────────────────────────────────────────────────────

export function parseCallGrid(grid: Grid, sheetLabel: string, people: { name: string }[] = []): WeekendCall[] {
  const headerIdx = grid.findIndex((r) => (r ?? []).some((c) => /friday date/i.test(text(c))));
  if (headerIdx < 0) return [];
  const header = grid[headerIdx];
  const group = headerIdx > 0 ? grid[headerIdx - 1] ?? [] : [];
  const dateCol = header.findIndex((c) => /friday date/i.test(text(c)));
  const width = Math.max(header.length, group.length);

  // Column label = group (carried right across a merged heading) + shift.
  const labels: (string | null)[] = [];
  let lastGroup = '';
  for (let col = 0; col < width; col++) {
    if (col <= dateCol) { labels.push(null); continue; }
    const g = text(group[col]);
    if (g) lastGroup = g;
    const sub = text(header[col]);
    // A column with neither a shift nor its own group heading is a note column.
    if (!sub && !g) { labels.push(null); continue; }
    labels.push([lastGroup, sub].filter(Boolean).join(' ') || null);
  }

  const out: WeekendCall[] = [];
  for (const row of grid.slice(headerIdx + 1)) {
    const d = cellDate(row?.[dateCol]);
    // A row with no date sits under a merged date cell: it adds to the weekend above.
    const prev = out[out.length - 1];
    if (!d && !prev) continue;
    const lines: string[] = [];
    const notes: string[] = [];
    (row ?? []).forEach((c, col) => {
      if (col <= dateCol) return;
      const v = text(c);
      if (!v) return;
      if (!labels[col]) { notes.push(v.replace(/^\*/, '')); return; }
      // "Chief: Sato" under a shift: the chief for that shift.
      const role = v.match(/^([A-Za-z][A-Za-z ]{1,20}):\s*(.+)$/);
      if (role) lines.push(`${sheetLabel} ${labels[col]} ${role[1].trim().toLowerCase()}: ${canonicalName(role[2], people)}`);
      else lines.push(`${sheetLabel} ${labels[col]}: ${canonicalName(v, people)}`);
    });
    if (notes.length) lines.push(`${sheetLabel} note: ${notes.join(' ')}`);
    if (!lines.length) continue;
    if (d) out.push({ friday: iso(d), lines });
    else prev.lines.push(...lines);
  }
  return out;
}

/** "R4 Call" → "R4"; "R2-R3 Call" → "R2-R3". */
export function callSheetLabel(sheetName: string): string {
  return sheetName.replace(/\s*call\s*$/i, '').trim() || sheetName;
}

/** Combines the sheets of one workbook. Sheets whose name ends in "Call" are call sheets. */
export function parseMasterGrids(sheets: { name: string; grid: Grid }[], fileName: string): MasterSchedule {
  const rotSheet = sheets.find((s) => /rotation/i.test(s.name)) ?? sheets.find((s) => !/call/i.test(s.name));
  const base = rotSheet ? parseRotationsGrid(rotSheet.grid) : { weeks: [], people: [], vacations: {} };
  const byFriday = new Map<string, string[]>();
  for (const s of sheets.filter((x) => /call/i.test(x.name))) {
    // Names as written; tidySpelling settles each person's spelling across sheets.
    for (const c of parseCallGrid(s.grid, callSheetLabel(s.name))) {
      byFriday.set(c.friday, [...(byFriday.get(c.friday) ?? []), ...c.lines]);
    }
  }
  const call = [...byFriday.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([friday, lines]) => ({ friday, lines }));
  return tidySpelling({ fileName, importedAt: new Date().toISOString(), parserVersion: PARSER_VERSION, ...base, call });
}

/** Bump when the reader changes, so a copy saved by an older reader is read again. */
export const PARSER_VERSION = 3;

/**
 * The export spells some names and rotations two ways ("Passarellii" in the
 * grid, "Passarelli" everywhere else; "Gyn NIghts"). Use the spelling written
 * most often, so emails show it.
 */
export function tidySpelling(m: MasterSchedule): MasterSchedule {
  const isNote = (l: string) => / note: /.test(l);
  const splitNames = (l: string) => l.slice(l.indexOf(': ') + 2).split(/\s*\/\s*|\s*,\s*/);
  const bare = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').trim();

  const counts = new Map<string, number>();
  const bump = (s: string) => { if (s) counts.set(s, (counts.get(s) ?? 0) + 1); };
  for (const p of m.people) bump(p.name);
  for (const names of Object.values(m.vacations)) names.forEach(bump);
  for (const c of m.call) for (const l of c.lines) if (!isNote(l)) splitNames(l).map(bare).forEach(bump);

  // Two people in the grid can have names two letters apart: never rename one to the other.
  const inGrid = new Set(m.people.map((p) => p.name));
  const finalName = new Map<string, string>();
  for (const p of m.people) {
    let pick = p.name;
    for (const [s, n] of counts) if (sameName(s, p.name) && !(s !== p.name && inGrid.has(s)) && n > (counts.get(pick) ?? 0)) pick = s;
    finalName.set(p.name, pick);
  }
  const people = m.people.map((p) => ({ ...p, name: finalName.get(p.name)! }));
  /** A name as written anywhere → the person's chosen spelling (unchanged if nobody matches). */
  const fix = (n: string) => bestMatch(people, n, (p) => p.name)?.name ?? n;

  // A rotation with a stray capital inside a word ("Gyn NIghts") takes the
  // usual spelling written elsewhere ("Gyn Nights"). "ONC" and "Onc" are left as written.
  const oddCaps = (r: string) => r.split(/\s+/).some((w) => /^[A-Z]{2,}[a-z]/.test(w) || /[a-z][A-Z]/.test(w));
  const rotCounts = new Map<string, number>();
  for (const p of people) for (const r of p.rotations) if (r) rotCounts.set(r, (rotCounts.get(r) ?? 0) + 1);
  const rotBest = (r: string) => {
    if (!oddCaps(r)) return r;
    let pick = r;
    for (const [s, n] of rotCounts) if (s.toLowerCase() === r.toLowerCase() && !oddCaps(s) && (pick === r || n > (rotCounts.get(pick) ?? 0))) pick = s;
    return pick;
  };

  return {
    ...m,
    people: people.map((p) => ({ ...p, rotations: p.rotations.map((r) => (r ? rotBest(r) : r)) })),
    vacations: Object.fromEntries(Object.entries(m.vacations).map(([w, ns]) => [w, ns.map(fix)])),
    call: m.call.map((c) => ({
      ...c,
      lines: c.lines.map((l) => {
        if (isNote(l)) return l;
        const i = l.indexOf(': ') + 2;
        return l.slice(0, i) + l.slice(i).split(/(\s*\/\s*|\s*,\s*)/).map((part) => {
          const b = bare(part);
          return b && !/^\s*[/,]\s*$/.test(part) ? part.replace(b, fix(b)) : part;
        }).join('');
      }),
    })),
  };
}

// ── Questions the nightly plan asks ───────────────────────────────────────────

/** Index of the week holding this date, or -1 outside the schedule. */
export function weekIndexOf(master: Pick<MasterSchedule, 'weeks' | 'lastDay'>, dateIso: string): number {
  const { weeks } = master;
  const end = master.lastDay ?? (weeks.length ? addDays(weeks[weeks.length - 1], 6) : '');
  if (!weeks.length || dateIso < weeks[0] || dateIso > end) return -1;
  let idx = 0;
  for (let i = 0; i < weeks.length; i++) if (weeks[i] <= dateIso) idx = i;
  return idx;
}

/** Does a rotation name ("IHC Gyn A") match one of the service's rotation names ("IHC Gyn")? */
export function rotationMatches(rotation: string, names: string[]): boolean {
  const r = rotation.toLowerCase().replace(/\s+/g, ' ').trim();
  return names.some((n) => {
    const x = n.toLowerCase().replace(/\s+/g, ' ').trim();
    return !!x && (r === x || r.startsWith(x + ' '));
  });
}

export interface TeamOnDate {
  rotation: string;
  team: { name: string; pgy: MasterPerson['pgy']; rotation: string }[];
  /** On the team's rotation but listed on vacation that week. */
  onVacation: string[];
}

/** Who is away on this day: by day from the Coverage calendar where it applies, else that week's vacation row. */
export function awayOn(master: MasterSchedule, dateIso: string): string[] {
  const a = master.away;
  if (a && a.from <= dateIso && dateIso <= a.to) return a.list.filter((x) => x.start <= dateIso && dateIso < x.end).map((x) => x.name);
  const w = weekIndexOf(master, dateIso);
  return w < 0 ? [] : master.vacations[master.weeks[w]] ?? [];
}

export function teamOn(master: MasterSchedule, dateIso: string, rotationNames: string[]): TeamOnDate | null {
  const w = weekIndexOf(master, dateIso);
  if (w < 0) return null;
  const vac = awayOn(master, dateIso);
  const team: TeamOnDate['team'] = [];
  const onVacation: string[] = [];
  for (const p of master.people) {
    const rotation = p.rotations[w] ?? '';
    if (!rotation || !rotationMatches(rotation, rotationNames)) continue;
    if (vac.some((v) => sameName(v, p.name))) onVacation.push(p.name);
    else team.push({ name: p.name, pgy: p.pgy, rotation });
  }
  team.sort((a, b) => b.pgy - a.pgy || a.name.localeCompare(b.name));
  return { rotation: rotationNames.join(' / '), team, onVacation };
}

/** The weekend call lines for the weekend starting on or after this date's week Friday. */
export function weekendCallFor(master: MasterSchedule, dateIso: string): WeekendCall | null {
  const d = new Date(dateIso + 'T00:00:00Z');
  const toFriday = (5 - d.getUTCDay() + 7) % 7;
  const friday = addDays(dateIso, d.getUTCDay() === 6 ? -1 : d.getUTCDay() === 0 ? -2 : toFriday);
  return master.call.find((c) => c.friday === friday) ?? null;
}

// ── Where everyone is on a given day ──────────────────────────────────────────

/**
 * Days a call shift covers, as offsets from its Friday. Her rule (2026-12-08):
 * calls are Friday/Sunday or a Saturday 24 unless the sheet says otherwise,
 * and home call is Friday through Sunday. So "Fri/Sun" / "Friday/Sunday" →
 * Fri and Sun; "Sat/Mon" / "Saturday/Monday" (the sheet's heading) → Saturday
 * only; a shift that names no days (R2–R3 "Home") → Fri to Sun. A holiday
 * weekend's changed shifts are in the sheet's note, which is passed along.
 * Lines from the call calendar (`exact`) name their real days, so
 * "Saturday/Monday" there is a holiday weekend's Saturday and Monday.
 */
export function callDayOffsets(shift: string, exact = false): number[] {
  const s = shift.toLowerCase();
  if (exact) {
    const days = ['wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'monday', 'tuesday'];
    const found = days.flatMap((d, i) => (s.includes(d) ? [i - 2] : []));
    if (/day to /.test(s)) return Array.from({ length: found[found.length - 1] - found[0] + 1 }, (_, i) => found[0] + i);
    return found.length ? found : [0, 1, 2];
  }
  if (/fri(day)?\s*\/\s*sun(day)?/.test(s)) return [0, 2];
  if (/\bsat(urday)?\b/.test(s)) return [1];
  return [0, 1, 2];
}

const CALL_DAY_NAMES: Record<number, string> = { [-2]: 'Wednesday', [-1]: 'Thursday', 0: 'Friday', 1: 'Saturday', 2: 'Sunday', 3: 'Monday', 4: 'Tuesday' };

/** "R2-R3 IMC Sat/Mon" → "R2-R3 IMC"; "R4 Friday to Sunday" → "R4": the shift without its days. */
const shiftWithoutDays = (shift: string) => shift
  .replace(/\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b/gi, ' ')
  .replace(/(?:^|\s)(?:\/|to)(?=\s|$)/gi, ' ')
  .replace(/\s*\/\s*/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * A weekend's call lines grouped by date (2027-01-01, her ask): each day from
 * Friday on, with the shifts on that day under it, "Friday 1/8" then "- R4: Elm"
 * and "- R2-R3 Home: Birch". A shift's days come from callDayOffsets (her rule on
 * Fri/Sun, Sat 24 and home call). Notes and lines in no "shift: names" form stay,
 * as written, after the days.
 */
export function weekendCallByDate(friday: string, lines: string[], fromCalendar: string[] = []): string[] {
  const byDay = new Map<number, string[]>();
  const rest: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf(': ');
    const shift = i < 0 ? '' : line.slice(0, i);
    if (i < 0 || / note$/i.test(shift)) { rest.push(line); continue; }
    const exact = !/ chief$/.test(shift) && (fromCalendar.some((c) => shift.startsWith(`${c} `)) || /\bto\b/i.test(shift));
    const label = shiftWithoutDays(shift);
    const item = label ? `${label}: ${line.slice(i + 2).trim()}` : line.slice(i + 2).trim();
    for (const o of callDayOffsets(shift, exact)) byDay.set(o, [...(byDay.get(o) ?? []), item]);
  }
  const out: string[] = [];
  for (const o of [...byDay.keys()].sort((a, b) => a - b)) {
    const date = addDays(friday, o);
    out.push(`${CALL_DAY_NAMES[o]} ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`, ...byDay.get(o)!.map((x) => `- ${x}`));
  }
  return [...out, ...rest];
}

/** The Friday of a week, from any date in it (Monday to Sunday). */
export function fridayOfWeek(dateIso: string): string {
  const day = new Date(dateIso + 'T00:00:00Z').getUTCDay();
  return addDays(dateIso, 5 - (day === 0 ? 7 : day));
}

/** Does this shift's line come from the call calendar? */
export const isExact = (c: WeekendCall, shift: string) => !/ chief$/.test(shift) && !!c.fromCalendar?.some((s) => shift.startsWith(`${s} `));

export interface DayEntry {
  name: string;
  pgy: MasterPerson['pgy'];
  /** Rotation that week ('' if none listed). */
  rotation: string;
  onVacation: boolean;
  /** Call shifts touching this day, e.g. "R4 Saturday/Monday". */
  call: string[];
}

export interface DayRoster {
  date: string;
  /** Outside the schedule's weeks (call can still be listed). */
  outside: boolean;
  people: DayEntry[];
  /** The call sheet's notes for this weekend (holiday shift changes). */
  callNotes: string[];
}

/** Where every resident on the master schedule is on one date: rotation, vacation, call. */
export function dayRoster(master: MasterSchedule, dateIso: string): DayRoster {
  const w = weekIndexOf(master, dateIso);
  const vac = awayOn(master, dateIso);
  const callFor = new Map<string, string[]>();
  const callNotes: string[] = [];
  for (const c of master.call) {
    const offset = Math.round((Date.parse(dateIso + 'T00:00:00Z') - Date.parse(c.friday + 'T00:00:00Z')) / 86_400_000);
    // Thursday too, for notes: a Friday holiday starts the shifts on Thursday evening.
    // The calendar's holiday shifts can run from Wednesday to Tuesday.
    if (offset < (c.fromCalendar ? -2 : -1) || offset > (c.fromCalendar ? 4 : 3)) continue;
    for (const line of c.lines) {
      const i = line.indexOf(': ');
      if (i < 0) continue;
      const shift = line.slice(0, i);
      if (/ note$/.test(shift)) { callNotes.push(line.slice(i + 2)); continue; }
      const exact = isExact(c, shift);
      if (offset < 0 && !exact) continue;
      if (!callDayOffsets(shift, exact).includes(offset)) continue;
      for (const raw of line.slice(i + 2).split(/\s*\/\s*|\s*,\s*/)) {
        const n = raw.replace(/\s*\(.*\)\s*$/, '').trim();
        const who = bestMatch(master.people, n, (p) => p.name)?.name ?? n;
        if (who) callFor.set(who, [...(callFor.get(who) ?? []), shift]);
      }
    }
  }
  const people: DayEntry[] = master.people.map((p) => ({
    name: p.name,
    pgy: p.pgy,
    rotation: w >= 0 ? p.rotations[w] ?? '' : '',
    onVacation: vac.some((v) => sameName(v, p.name)),
    call: callFor.get(p.name) ?? [],
  }));
  return { date: dateIso, outside: w < 0, people, callNotes: [...new Set(callNotes)] };
}

/**
 * Who covers a weekday holiday, e.g. ["R4: Tummala", "R2-R3 UUMC: Hinsen"].
 * Only the call calendar lists holiday shifts, and a holiday has an R4 on call
 * on a Monday to Thursday. Empty on any other day.
 */
export function holidayCall(master: MasterSchedule | null, dateIso: string): string[] {
  const weekday = new Date(dateIso + 'T00:00:00Z').getUTCDay();
  if (!master || weekday < 1 || weekday > 4) return [];
  const out: string[] = [];
  for (const c of master.call) {
    const offset = Math.round((Date.parse(dateIso + 'T00:00:00Z') - Date.parse(c.friday + 'T00:00:00Z')) / 86_400_000);
    if (offset < -2 || offset > 4) continue;
    for (const line of c.lines) {
      const i = line.indexOf(': ');
      const shift = line.slice(0, i);
      if (i < 0 || !isExact(c, shift) || !callDayOffsets(shift, true).includes(offset)) continue;
      const series = shift.replace(/\s+(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b.*$/, '');
      out.push(`${series}: ${line.slice(i + 2)}`);
    }
  }
  return out.some((l) => l.startsWith('R4: ')) ? out : [];
}

/** Rotation names in the master schedule a service maps to, by nightly preset. */
export const DEFAULT_MASTER_ROTATIONS: Record<string, string[]> = {
  'uu-onc': ['Onc'],
  'uu-beeper': ['UU Gyn'],
  ihc: ['IHC Gyn'],
};

// ── Storage ───────────────────────────────────────────────────────────────────

/**
 * A call swap she accepted in the app: `to` takes `from`'s shift that weekend.
 * Kept apart from the imported file, applied on load, so re-importing keeps
 * them (a swap whose line no longer names `from` simply stops applying).
 */
export interface CallSwap { friday: string; shift: string; from: string; to: string }

export function applyCallSwaps(m: MasterSchedule, swaps: CallSwap[]): MasterSchedule {
  if (!swaps.length) return m;
  return {
    ...m,
    call: m.call.map((c) => {
      const mine = swaps.filter((s) => s.friday === c.friday);
      if (!mine.length) return c;
      return {
        ...c,
        lines: c.lines.map((line) => {
          for (const s of mine) {
            const prefix = `${s.shift}: `;
            if (!line.startsWith(prefix)) continue;
            const names = line.slice(prefix.length).split(/\s*\/\s*|\s*,\s*/);
            // "Alder (day)" keeps its "(day)".
            const bare = (n: string) => n.replace(/\s*\(.*\)\s*$/, '');
            if (names.some((n) => sameName(bare(n), s.from))) {
              return prefix + names.map((n) => (sameName(bare(n), s.from) ? n.replace(bare(n), s.to) : n)).join(' / ');
            }
          }
          return line;
        }),
      };
    }),
  };
}

export function loadCallSwaps(): CallSwap[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.CALL_SWAPS) ?? '[]');
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}

export function saveCallSwaps(s: CallSwap[]): void {
  localStorage.setItem(STORAGE_KEYS.CALL_SWAPS, JSON.stringify(s));
}

/** The master schedule with the call and coverage calendars over it, then her accepted call swaps. */
export function loadMasterSchedule(): MasterSchedule | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.MASTER_SCHEDULE);
    return raw ? applyCallSwaps(applyCalendar(JSON.parse(raw) as MasterSchedule, loadCalendar()), loadCallSwaps()) : null;
  } catch {
    return null;
  }
}

/** The export as read from the file, without the calendars or swaps. */
export function loadExportedSchedule(): MasterSchedule | null {
  if (typeof window === 'undefined') return null;
  try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.MASTER_SCHEDULE) ?? 'null') as MasterSchedule | null; } catch { return null; }
}

export function saveMasterSchedule(m: MasterSchedule | null): void {
  if (m) localStorage.setItem(STORAGE_KEYS.MASTER_SCHEDULE, JSON.stringify(m));
  else localStorage.removeItem(STORAGE_KEYS.MASTER_SCHEDULE);
}

/** Reads an .xlsx File in the browser. */
export async function readMasterScheduleFile(file: File): Promise<MasterSchedule> {
  return readMasterScheduleBytes(await file.arrayBuffer(), file.name);
}

/** Reads the export's bytes (a picked file, or the copy kept on her Mac). */
export async function readMasterScheduleBytes(bytes: ArrayBuffer, fileName: string): Promise<MasterSchedule> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(bytes, { cellDates: true });
  const sheets = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    // Start at A1 so column B is always index 1, whatever the sheet's used range.
    const end = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).e : { r: 0, c: 0 };
    const range = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: end });
    return { name, grid: XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, raw: true, defval: null, blankrows: true, range }) };
  });
  const parsed = parseMasterGrids(sheets, fileName);
  if (!parsed.people.length) throw new Error('No rotation rows found. Is this the master schedule export?');
  return parsed;
}

/**
 * Should the copy kept on the Mac be read into this browser? Yes when there is
 * no master schedule yet, or when the saved one is that same file read by an
 * older version of the reader. A different file she loaded herself is kept.
 */
export function shouldLoadSeed(saved: Pick<MasterSchedule, 'fileName' | 'parserVersion'> | null, seedFileName: string): boolean {
  if (!saved) return true;
  return saved.fileName === seedFileName && (saved.parserVersion ?? 1) < PARSER_VERSION;
}

/**
 * The master schedule export kept on her Mac in data/ (see
 * /api/seed/master-schedule) is read in when this browser has none, or has an
 * older reading of it. Returns the schedule when it loaded one, else null.
 */
export async function loadSeedMasterIfNeeded(): Promise<MasterSchedule | null> {
  try {
    const head = await fetch('/api/seed/master-schedule', { method: 'HEAD', cache: 'no-store' });
    const name = head.ok ? head.headers.get('x-file-name') : null;
    if (!name) return null;
    const saved = typeof window === 'undefined' ? null : (() => {
      try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.MASTER_SCHEDULE) ?? 'null') as MasterSchedule | null; } catch { return null; }
    })();
    if (!shouldLoadSeed(saved, decodeURIComponent(name))) return null;
    const res = await fetch('/api/seed/master-schedule', { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = await readMasterScheduleBytes(await res.arrayBuffer(), decodeURIComponent(name));
    saveMasterSchedule(parsed);
    return loadMasterSchedule();
  } catch {
    return null;
  }
}
