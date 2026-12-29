/**
 * The coordinator's monthly student schedule (Excel, 2026-12-28). Read in this
 * browser only: the file is never uploaded or stored, and ID numbers in it are
 * never kept.
 *
 * Shape of the file this was built from:
 *   • Sheet 1: a title with the dates ("Jan 4 - Jan 29"), then a row "LIC
 *     Students" + one date per week, then one row per student ("First Last -
 *     TRACK") with where they are each week ("UU GYN", "UU GYN ONC", "IMC OBD").
 *     Below it, tables of the residents on each service, which are not read:
 *     the master schedule has that.
 *   • Sheet 2: "Students" with last name, first name, ID and email; "Residents"
 *     with name, email and phone. Students have no phone column there; one is
 *     read if it ever appears.
 * The week dates carry the wrong year (2026 for January 2027), like the master
 * schedule's, so the year is worked out from the day of the week.
 */
import { cellDate, hasInitial, sameName, type Grid, type MasterSchedule } from './master-schedule';
import { addressKey, loadAddressBook, saveAddressBook } from './outlook';
import { addResident, loadResidents, presetForRotation, updateResident, type ScheduleResident } from './schedule-builder';
import { loadPhones, savePhones, tidyPhone } from './team-list';
import type { ChiefService } from './team-sync';

export interface StudentStay { name: string; place: string; start: string; end: string }
export interface Contact { name: string; email?: string; phone?: string }
export interface StudentList {
  /** First and last day the file covers. */
  start: string;
  end: string;
  stays: StudentStay[];
  students: Contact[];
  residents: Contact[];
  /** Loose remarks in the schedule, e.g. "Shelf exam 1.26". */
  remarks: string[];
}

const text = (c: unknown) => (c === null || c === undefined ? '' : String(c).trim());
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (dateIso: string, n: number) => iso(new Date(Date.parse(dateIso + 'T12:00:00Z') + n * 86_400_000));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const lastWord = (s: string) => s.trim().split(/\s+/).pop() ?? s;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The year near today that makes this month and day a Monday; without one, the year closest to today. */
function yearFor(month: number, day: number, today: string): number {
  const y = Number(today.slice(0, 4));
  const options = [y - 1, y, y + 1]
    .map((year) => ({ year, d: new Date(Date.UTC(year, month, day)) }))
    .sort((a, b) => Math.abs(a.d.getTime() - Date.parse(today)) - Math.abs(b.d.getTime() - Date.parse(today)));
  return (options.find((o) => o.d.getUTCDay() === 1 && Math.abs(o.d.getTime() - Date.parse(today)) < 300 * 86_400_000) ?? options[0]).year;
}

/** "Jan 4 - Jan 29" → its last day, on or after the first week. */
function titleEnd(grid: Grid, first: string): string | null {
  for (const row of grid.slice(0, 5)) for (const c of row ?? []) {
    const m = text(c).match(/^[A-Za-z]{3,}\.?\s+\d{1,2}\s*[-–]\s*(?:([A-Za-z]{3,})\.?\s+)?(\d{1,2})$/);
    if (!m) continue;
    const month = m[1] ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) : Number(first.slice(5, 7)) - 1;
    if (month < 0) continue;
    const year = Number(first.slice(0, 4)) + (month < Number(first.slice(5, 7)) - 1 ? 1 : 0);
    const end = iso(new Date(Date.UTC(year, month, Number(m[2]))));
    if (end >= first) return end;
  }
  return null;
}

function readSchedule(grid: Grid, today: string): Pick<StudentList, 'start' | 'end' | 'stays' | 'remarks'> | null {
  const head = grid.findIndex((r) => (r ?? []).some((c) => /\bstudents?\b/i.test(text(c))) && (r ?? []).filter((c) => cellDate(c)).length >= 1);
  if (head < 0) return null;
  const row = grid[head];
  const nameCol = row.findIndex((c) => /\bstudents?\b/i.test(text(c)));
  const cols = row.flatMap((c, col) => { const d = cellDate(c); return d ? [{ col, d }] : []; });
  // The first week settles the year; later weeks run on from it (a December list can reach January).
  let year = yearFor(cols[0].d.getUTCMonth(), cols[0].d.getUTCDate(), today);
  const weeks = cols.map(({ col, d }, i) => {
    if (i && d.getUTCMonth() < cols[i - 1].d.getUTCMonth()) year += 1;
    return { col, start: iso(new Date(Date.UTC(year, d.getUTCMonth(), d.getUTCDate()))) };
  });
  const lastWeek = weeks[weeks.length - 1].start;
  const title = titleEnd(grid, weeks[0].start);
  const end = title && title >= lastWeek && title <= addDays(lastWeek, 6) ? title : addDays(lastWeek, 6);

  const remarks = row.filter((c, i) => i !== nameCol && text(c) && !cellDate(c)).map((c) => text(c).replace(/^\*\s*/, ''));
  const stays: StudentStay[] = [];
  for (const r of grid.slice(head + 1)) {
    // The next table (a new row of dates) is the residents'.
    if ((r ?? []).some((c) => cellDate(c))) break;
    const name = text(r?.[nameCol]).split(/\s+[-–]\s+/)[0].replace(/\s+/g, ' ').trim();
    if (!/^[^\d]+ [^\d]+$/.test(name)) continue;
    let open: StudentStay | null = null;
    weeks.forEach(({ col, start }, i) => {
      const place = text(r[col]).replace(/\s*\(.*\)\s*$/, '');
      const weekEnd = i + 1 < weeks.length ? addDays(weeks[i + 1].start, -1) : end;
      if (open && place && open.place === place) { open.end = weekEnd; return; }
      open = place ? { name, place, start, end: weekEnd } : null;
      if (open) stays.push(open);
    });
  }
  return stays.length ? { start: weeks[0].start, end, stays, remarks } : null;
}

function readContacts(grid: Grid): { students: Contact[]; residents: Contact[] } {
  const out = { students: [] as Contact[], residents: [] as Contact[] };
  let section: 'students' | 'residents' | null = null;
  let cols: Record<'first' | 'last' | 'name' | 'email' | 'phone', number> | null = null;
  for (const r of grid) {
    const cells = (r ?? []).map(text);
    const filled = cells.filter(Boolean);
    if (filled.length === 1 && /^(students?|residents?)$/i.test(filled[0])) {
      section = /^s/i.test(filled[0]) ? 'students' : 'residents';
      cols = null;
      continue;
    }
    if (cells.some((c) => /^(last |first |full )?name$/i.test(c)) && cells.some((c) => /e-?mail|phone|cell|mobile/i.test(c))) {
      const at = (re: RegExp) => cells.findIndex((c) => re.test(c));
      cols = { first: at(/^first name$/i), last: at(/^last name$/i), name: at(/^(full )?name$/i), email: at(/e-?mail/i), phone: at(/phone|cell|mobile/i) };
      continue;
    }
    if (!section || !cols) continue;
    const at = (i: number) => (i >= 0 ? cells[i] ?? '' : '');
    // A name in capitals ("ROWAN") in the contact sheet is written Rowan.
    const calm = (s: string) => (s.length > 2 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s);
    const name = (at(cols.name) || [calm(at(cols.first)), calm(at(cols.last))].filter(Boolean).join(' ')).replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const email = at(cols.email), phone = at(cols.phone);
    out[section].push({
      name,
      ...(/^[^@\s]+@[^@\s]+\.\w+$/.test(email) ? { email } : {}),
      ...(phone.replace(/\D/g, '').length >= 10 ? { phone: tidyPhone(phone) } : {}),
    });
  }
  return out;
}

/** The whole file, or what is wrong with it in words for her. */
export function readStudentGrids(sheets: { name: string; grid: Grid }[], today: string): StudentList | { problem: string } {
  if (sheets.some((s) => s.grid.some((r) => (r ?? []).some((c) => /^(mrn|patient( name)?|dob)$/i.test(text(c)))))) {
    return { problem: 'This file has patient columns, so it was not read.' };
  }
  const schedule = sheets.map((s) => readSchedule(s.grid, today)).find((x) => x);
  const contacts = sheets.map((s) => readContacts(s.grid));
  const students = contacts.flatMap((c) => c.students), residents = contacts.flatMap((c) => c.residents);
  if (!schedule && !students.length && !residents.length) {
    return { problem: 'No students found. The app looks for a row with "Students" and a date for each week, or a contact list with names, emails and phones.' };
  }
  return { start: schedule?.start ?? '', end: schedule?.end ?? '', stays: schedule?.stays ?? [], remarks: schedule?.remarks ?? [], students, residents };
}

export async function readStudentFile(file: File, today: string): Promise<StudentList | { problem: string }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  return readStudentGrids(wb.SheetNames.map((name) => ({
    name, grid: XLSX.utils.sheet_to_json<Grid[number]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }),
  })), today);
}

/**
 * The service a place in the schedule means: "UU GYN" is the Beeper service,
 * "UU GYN ONC" GynOnc, a gyn place at IHC, IMC or LDS the IHC service. Null for
 * obstetrics and anything else.
 */
export function serviceFor(place: string, services: ChiefService[]): ChiefService | null {
  if (!/\bgyn\b|\bonc\b|gynonc|beeper/i.test(place)) return null;
  const id = /\b(ihc|imc|imed|lds|intermountain)\b/i.test(place) ? 'ihc' : /onc\b/i.test(place) ? 'uu-onc' : 'uu-beeper';
  // The built-in services come first; one she named herself can share a preset.
  return services.find((s) => presetForRotation(s.name).id === id) ?? null;
}

export interface StudentPlan {
  /** Students on one of her services, with their dates. */
  on: { service: string; stay: StudentStay }[];
  /** Places that are none of her services ("UU OBD"). */
  elsewhere: string[];
  /** Residents' numbers, under the name the schedule uses. */
  phones: Record<string, string>;
  /** Residents in the file the schedule does not list, or two people could be. */
  unmatched: string[];
  /** Residents on the schedule the file has nobody for: one of them may be the unmatched one, under another last name. */
  missing: string[];
  /** Who she said an unmatched resident is. */
  same: Record<string, string>;
}

/** The schedule's name for "Rowan Alder": "Alder", or "R. Alder" when two share it. */
function residentName(full: string, people: { name: string }[]): string | null {
  const last = lastWord(full);
  const same = people.filter((p) => norm(lastWord(p.name)) === norm(last));
  const pool = same.length ? same : people.filter((p) => !hasInitial(p.name) && sameName(p.name, last));
  if (pool.length === 1 && !hasInitial(pool[0].name)) return pool[0].name;
  const byInitial = pool.filter((p) => hasInitial(p.name) && norm(p.name)[0] === norm(full)[0]);
  return byInitial.length === 1 ? byInitial[0].name : null;
}

/** What saving would do. `same` is her answer for an unmatched resident: name in the file → name on the schedule. */
export function planStudentList(list: StudentList, services: ChiefService[], master: MasterSchedule | null, roster: ScheduleResident[], same: Record<string, string> = {}): StudentPlan {
  const people = master?.people ?? roster.filter((r) => !r.role || r.role === 'resident');
  const on: StudentPlan['on'] = [], elsewhere = new Set<string>();
  for (const stay of list.stays) {
    const s = serviceFor(stay.place, services);
    if (s) on.push({ service: s.name, stay }); else elsewhere.add(stay.place);
  }
  const phones: Record<string, string> = {}, unmatched: string[] = [], found = new Set<string>();
  for (const r of list.residents) {
    const name = residentName(r.name, people);
    if (name) found.add(name); else unmatched.push(r.name);
    const who = name ?? same[r.name];
    if (who && r.phone) phones[who] = r.phone;
  }
  for (const s of list.students) if (s.phone) phones[list.stays.find((x) => norm(x.name) === norm(s.name))?.name ?? s.name] = s.phone;
  return { on, elsewhere: [...elsewhere].sort(), phones, unmatched, missing: people.map((p) => p.name).filter((n) => !found.has(n)).sort(), same };
}

/**
 * Save it. A later version of the same month replaces the dates an earlier file
 * gave; dates she typed stay. Email addresses only fill gaps in her address book.
 */
export function saveStudentList(list: StudentList, plan: StudentPlan): void {
  if (list.start) {
    for (const r of loadResidents()) {
      const kept = r.stints?.filter((s) => !s.fromList || s.end < list.start || s.start > list.end);
      if (kept && kept.length !== r.stints!.length) updateResident(r.id, { stints: kept });
    }
  }
  for (const { service, stay } of plan.on) {
    const stint = { service, start: stay.start, end: stay.end, fromList: true as const };
    const known = loadResidents().find((r) => r.role === 'student' && norm(r.name) === norm(stay.name));
    if (known) updateResident(known.id, { stints: [...(known.stints ?? []).filter((s) => s.service !== service || s.end < stint.start || s.start > stint.end), stint] });
    else addResident(stay.name, 1, { role: 'student', stints: [stint] });
  }
  savePhones({ ...loadPhones(), ...plan.phones });
  const book = loadAddressBook();
  const add = (key: string, email?: string) => { if (email && !book[key]) book[key] = email; };
  // Two residents with one last name: neither is kept under it.
  const lasts = list.residents.map((r) => norm(lastWord(r.name)));
  for (const r of list.residents) if (lasts.filter((l) => l === norm(lastWord(r.name))).length === 1) add(lastWord(r.name), r.email);
  for (const r of list.residents) if (plan.same[r.name]) add(lastWord(plan.same[r.name]), r.email);
  for (const s of list.students) add(addressKey(list.stays.find((x) => norm(x.name) === norm(s.name))?.name ?? s.name), s.email);
  saveAddressBook(book);
}
