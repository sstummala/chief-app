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
}

export interface MasterSchedule {
  fileName: string;
  importedAt: string;
  /** Week start dates (Mondays), YYYY-MM-DD, ascending. */
  weeks: string[];
  people: MasterPerson[];
  /** Week start → names on vacation that week (as written in the sheet). */
  vacations: Record<string, string[]>;
  call: WeekendCall[];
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

function editDistance(a: string, b: string): number {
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
 * two letters for names of seven letters or more.
 */
export function sameName(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 7) return false;
  return editDistance(x, y) <= 2;
}

/** The spelling used in the rotation grid for a name written elsewhere. */
export function canonicalName(name: string, people: { name: string }[]): string {
  const clean = name.trim();
  return people.find((p) => sameName(p.name, clean))?.name ?? clean;
}

// ── Rotations sheet ───────────────────────────────────────────────────────────

const text = (c: Cell) => (c === null || c === undefined ? '' : String(c).trim());

/** Columns holding a date in this row, when there are at least three. */
function dateColumns(row: Cell[]): { col: number; date: Date }[] {
  const found = row.map((c, col) => ({ col, date: cellDate(c) })).filter((x): x is { col: number; date: Date } => !!x.date);
  return found.length >= 3 ? found : [];
}

/** A row of block numbers 1, 2, 3 … — each class's block starts with one. */
function isBlockNumberRow(row: Cell[]): boolean {
  const nums = row.filter((c) => typeof c === 'number' || /^\d+$/.test(text(c))).map((c) => Number(c));
  return nums.length >= 3 && nums.every((n, i) => n === i + 1);
}

/** R2 rotations in this program; used to tell R1 from R2 rows that share one block. */
const R2_ROTATION = /\b(pag|rei|ante|antepartum|r2 float|imc ob days)\b/i;

export function parseRotationsGrid(grid: Grid): Pick<MasterSchedule, 'weeks' | 'people' | 'vacations'> {
  // Week columns come from the first date row; later date rows repeat them.
  let weekCols: { col: number; date: string }[] = [];
  const sections: { name: string; cells: string[] }[][] = [];
  const vacations: Record<string, string[]> = {};

  for (const row of grid) {
    const dates = dateColumns(row ?? []);
    if (dates.length) {
      if (!weekCols.length) {
        const fixed = runForward(dates.map((d) => d.date));
        weekCols = dates.map((d, i) => ({ col: d.col, date: iso(fixed[i]) }));
      }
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

  return { weeks: weekCols.map((w) => w.date), people, vacations };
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
    if (!d) continue;
    const lines: string[] = [];
    const notes: string[] = [];
    row.forEach((c, col) => {
      if (col <= dateCol) return;
      const v = text(c);
      if (!v) return;
      if (labels[col]) lines.push(`${sheetLabel} ${labels[col]}: ${canonicalName(v, people)}`);
      else notes.push(v.replace(/^\*/, ''));
    });
    if (notes.length) lines.push(`${sheetLabel} note: ${notes.join(' ')}`);
    if (lines.length) out.push({ friday: iso(d), lines });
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
    for (const c of parseCallGrid(s.grid, callSheetLabel(s.name), base.people)) {
      byFriday.set(c.friday, [...(byFriday.get(c.friday) ?? []), ...c.lines]);
    }
  }
  const call = [...byFriday.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([friday, lines]) => ({ friday, lines }));
  return { fileName, importedAt: new Date().toISOString(), ...base, call };
}

// ── Questions the nightly plan asks ───────────────────────────────────────────

/** Index of the week holding this date, or -1 outside the schedule. */
export function weekIndexOf(master: Pick<MasterSchedule, 'weeks'>, dateIso: string): number {
  const { weeks } = master;
  if (!weeks.length || dateIso < weeks[0] || dateIso > addDays(weeks[weeks.length - 1], 6)) return -1;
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

export function teamOn(master: MasterSchedule, dateIso: string, rotationNames: string[]): TeamOnDate | null {
  const w = weekIndexOf(master, dateIso);
  if (w < 0) return null;
  const vac = master.vacations[master.weeks[w]] ?? [];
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
            if (names.some((n) => sameName(n, s.from))) {
              return prefix + names.map((n) => (sameName(n, s.from) ? s.to : n)).join(' / ');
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

/** The master schedule with her accepted call swaps applied. */
export function loadMasterSchedule(): MasterSchedule | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.MASTER_SCHEDULE);
    return raw ? applyCallSwaps(JSON.parse(raw) as MasterSchedule, loadCallSwaps()) : null;
  } catch {
    return null;
  }
}

export function saveMasterSchedule(m: MasterSchedule | null): void {
  if (m) localStorage.setItem(STORAGE_KEYS.MASTER_SCHEDULE, JSON.stringify(m));
  else localStorage.removeItem(STORAGE_KEYS.MASTER_SCHEDULE);
}

/** Reads an .xlsx File in the browser. */
export async function readMasterScheduleFile(file: File): Promise<MasterSchedule> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  const sheets = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    // Start at A1 so column B is always index 1, whatever the sheet's used range.
    const end = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).e : { r: 0, c: 0 };
    const range = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: end });
    return { name, grid: XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, raw: true, defval: null, blankrows: true, range }) };
  });
  const parsed = parseMasterGrids(sheets, file.name);
  if (!parsed.people.length) throw new Error('No rotation rows found. Is this the master schedule export?');
  return parsed;
}
