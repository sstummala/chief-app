/**
 * Reads a service's weekly email (the one the R4 sends each weekend, e.g.
 * "IHC Gyn 11/4-12/30", 2026-12-06) into the nightly plan, so the week starts
 * filled in. What it reads:
 *   • "On Call Schedule:"  "Onc - Straubhar" / "Benign - M: Brown| T: …"  → attending call rows
 *   • "ON Onc PRN call:"   "M: Passarelli" …                              → overnight PRN per day
 *   • "… Attending Rounding"  "Mon – Straubhar; Tues – Janke; …"          → rounding attending per weekday
 *   • "Mon 11/30" … day blocks: first lines are notes (clinic, didactics);
 *     "Onc Floor/Pager: X" / "Benign Floor/Pager: Orantes AM > Hague PM"  → pager holder + handoff
 *     "Onc OR:" / "Benign OR:" / "MFM OR:" then "IMC OR9 with Norton (TLH, USO | ROE)"
 *     and the resident line under it ("Sato", "Stukenberg/Hague")         → OR rooms with case lines
 *   • "Weekend call schedule:" lines                                       → weekend call (Friday's email)
 *   • "Name <email>" in From/To/Cc lines                                   → address book for Open in Outlook
 * The team list with phone numbers is skipped: phone numbers are never kept.
 * Case lines are procedures only, as the team writes them.
 */
import { sameName } from './master-schedule';
import { emptyDayPlan, type AssignmentBlock, type DayPlan, type ScheduleResident, type WeekHeader } from './schedule-builder';
import { addressesIn, type AddressBook } from './outlook';

export interface ServiceEmailWeek {
  monday: string;
  header: WeekHeader;
  /** date → plan */
  days: Record<string, DayPlan>;
  addresses: AddressBook;
  /** Names in the email not found in the roster. */
  unmatched: string[];
}

const DAY_HEAD = /^(mon|tue|tues|wed|thu|thur|thurs|fri)[a-z]*\.?\s+(\d{1,2})\/(\d{1,2})\b/i;
const PHONE = /\(?\d{3}\)?[-.\s]?\d{3}[-.\s]\d{4}/;

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** m/d with no year: the year that puts it closest to today. */
function nearestDate(m: number, d: number, today: string): string {
  const y = Number(today.slice(0, 4));
  const options = [y - 1, y, y + 1].map((yy) => iso(yy, m, d));
  return options.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0];
}

function mondayOf(dateIso: string): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "M", "T", "W", "Th", "F", "Sat", "Sun", "Mon", "Tues"… in order; a bare "T" is Tuesday, then Thursday. */
function weekdayTokens(tokens: string[]): number[] {
  const out: number[] = [];
  let last = 0;
  for (const raw of tokens) {
    const t = raw.toLowerCase().replace(/\.$/, '');
    let n: number;
    if (/^m(on)?$/.test(t)) n = 1;
    else if (/^(tu|tue|tues)$/.test(t)) n = 2;
    else if (/^w(ed)?$/.test(t)) n = 3;
    else if (/^(th|thu|thur|thurs)$/.test(t)) n = 4;
    else if (t === 't') n = last < 2 ? 2 : 4;
    else if (/^f(ri)?$/.test(t)) n = 5;
    else if (/^sat?$/.test(t) || t === 'sa') n = 6;
    else if (/^su(n)?$/.test(t)) n = 0;
    else n = -1;
    out.push(n);
    if (n > 0) last = n;
  }
  return out;
}

/** "M: Brown| T: Cottonwood| …" or one "M: Passarelli" per line → weekday → name. */
function byDay(parts: string[]): Record<number, string> {
  const pairs = parts.map((p) => p.match(/^\s*([A-Za-z]{1,5})\.?\s*[:–-]\s*(.+?)\s*$/)).filter((m): m is RegExpMatchArray => !!m);
  const days = weekdayTokens(pairs.map((m) => m[1]));
  const out: Record<number, string> = {};
  pairs.forEach((m, i) => { if (days[i] >= 0) out[days[i]] = m[2]; });
  return out;
}

function clean(line: string): string {
  return line.replace(/^[\s*•·-]+/, '').replace(/\s+/g, ' ').trim();
}

function findPerson(name: string, roster: ScheduleResident[]): ScheduleResident | undefined {
  const last = name.trim().split(/\s+/).pop() ?? '';
  if (!last || /^(none|uncovered|coverage|tbd|home)$/i.test(last)) return undefined;
  return roster.find((r) => sameName(r.name.split(/\s+/).pop() ?? r.name, last));
}

/** "Orantes AM > Sato PM", "Stukenberg/Hague", "Hague (with Stukenberg back up)" → roster ids (first named first), plus names not found. */
function peopleIn(text: string, roster: ScheduleResident[], unmatched: Set<string>): string[] {
  const ids: string[] = [];
  const words = text.replace(/[()]/g, ' ').split(/[\s\/>,&|-]+/).filter((w) => /^[A-Z][A-Za-z'’]+$/.test(w) && !/^(AM|PM|IMED|IMC|LDS|OR|MFM)$/.test(w));
  for (const w of words) {
    const r = findPerson(w, roster);
    if (r) { if (!ids.includes(r.id)) ids.push(r.id); }
    else if (!/^(None|Uncovered|Coverage|TBD|Home|No)$/i.test(w)) unmatched.add(w);
  }
  return ids;
}

/** Which service a heading names, among this rotation's services ("Onc OR:", "Benign Floor/Pager:"). */
function serviceIn(label: string, services: string[]): string | undefined {
  const l = label.toLowerCase();
  return services.find((s) => l.startsWith(s.toLowerCase()));
}

export function parseServiceEmail(text: string, roster: ScheduleResident[], services: string[], today: string): ServiceEmailWeek | null {
  const unmatched = new Set<string>();
  const addresses = addressesIn(text);
  const lines = text.split(/\r?\n/).map(clean).filter((l) => l && !/^_{5,}$/.test(l));

  // Only the most recent full email: start at the last "Team:"/"On Call" block before the first day heading.
  const firstDay = lines.findIndex((l) => DAY_HEAD.test(l));
  if (firstDay < 0) return null;

  const header: WeekHeader = {};
  const days: Record<string, DayPlan> = {};
  const overnightByDay: Record<number, string> = {};
  let section: 'call' | 'prn' | 'rounding' | 'weekend' | 'team' | null = null;
  let day: string | null = null;
  let orService: string | undefined;
  let orKind: string | null = null;
  let lastBlock: AssignmentBlock | null = null;
  let monday = '';
  const weekend: string[] = [];
  const prnLines: string[] = [];

  for (const line of lines) {
    if (PHONE.test(line) && !DAY_HEAD.test(line)) continue; // team list with phone numbers: skipped
    if (/^(from|sent|to|cc|subject):/i.test(line)) continue;

    const dh = line.match(DAY_HEAD);
    if (dh) {
      day = nearestDate(Number(dh[2]), Number(dh[3]), today);
      if (!monday) monday = mondayOf(day);
      days[day] = days[day] ?? emptyDayPlan();
      section = null; orService = undefined; orKind = null; lastBlock = null;
      continue;
    }
    if (/^team:?$/i.test(line)) { section = 'team'; day = null; continue; }
    if (/^on call schedule:?$/i.test(line)) { section = 'call'; day = null; continue; }
    if (/^on .*prn call:?$/i.test(line) || /^overnight.*:$/i.test(line)) { section = 'prn'; day = null; continue; }
    if (/attending rounding/i.test(line)) { section = 'rounding'; day = null; continue; }
    if (/^weekend call/i.test(line)) { section = 'weekend'; day = null; continue; }

    if (!day) {
      if (section === 'call') {
        const m = line.match(/^([A-Za-z][\w /&]*?)\s+[-–]\s+(.+)$/);
        if (!m) continue;
        const parts = m[2].split('|');
        const row = { label: m[1].trim(), byDay: {} as Record<number, string> };
        if (parts.length > 1 || /^[A-Za-z]{1,5}\s*:/.test(m[2])) row.byDay = byDay(parts);
        else for (const n of [0, 1, 2, 3, 4, 5, 6]) row.byDay[n] = m[2].trim();
        header.onCall = [...(header.onCall ?? []), row];
      } else if (section === 'prn') {
        prnLines.push(line);
      } else if (section === 'rounding') {
        const map = byDay(line.split(/;/));
        header.roundingByWeekday = { ...(header.roundingByWeekday ?? {}), ...map };
      } else if (section === 'weekend') {
        // Every line until the sign-off (a lone name).
        if (/:/.test(line) || /\b(fri|sat|sun|mon)\b/i.test(line)) weekend.push(line);
        else if (!/\s/.test(line)) section = null;
      }
      continue;
    }

    // Inside a day.
    const plan = days[day];
    const pager = line.match(/^(.+?)\s+floor\s*\/?\s*pager\s*:\s*(.+)$/i);
    if (pager) {
      const svc = serviceIn(pager[1], services);
      if (svc) {
        const value = pager[2].trim();
        const ids = peopleIn(value, roster, unmatched);
        const s = { ...(plan.services?.[svc] ?? {}) };
        s.pagerId = ids[0] ?? null;
        const first = value.split(/[\s>/]/)[0];
        const rest = value.slice(first.length).trim();
        if (rest) s.pagerNote = rest;
        plan.services = { ...(plan.services ?? {}), [svc]: s };
      }
      continue;
    }
    const orHead = line.match(/^([A-Za-z]+)\s+OR:\s*(.*)$/i);
    if (orHead) {
      orKind = orHead[1];
      orService = serviceIn(orHead[1], services);
      lastBlock = null;
      continue;
    }
    if (orKind) {
      const room = line.match(/^(.*?)\s+with\s+([A-Z][\w'-]+)\s*(?:\((.*)\))?/) ?? line.match(/^((?:IMC|LDS|UU|HCH|Riverton|Alta View)\b[^()]*?)\s*\((.*)\)\s*$/);
      if (room && room[0].includes('(') || (room && / with /.test(line))) {
        const withForm = / with /.test(line);
        const where = (withForm ? room![1] : room![1]).trim();
        const attending = withForm ? room![2] : '';
        const cases = ((withForm ? room![3] : room![2]) ?? '').split('|').map((c) => c.trim()).filter(Boolean);
        const site = where.match(/^(IMC|LDS|UU|HCH)\b/i)?.[1]?.toUpperCase();
        lastBlock = {
          id: `${day}-${plan.or.length}`,
          label: `${orService ? '' : `${orKind}: `}${attending ? `${attending} OR` : where}`,
          room: attending ? where : undefined,
          residentIds: [],
          cases,
          ...(orService ? { service: orService } : {}),
          ...(site ? { site } : {}),
        };
        plan.or.push(lastBlock);
        continue;
      }
      if (lastBlock && lastBlock.residentIds.length === 0) {
        lastBlock.residentIds = peopleIn(line, roster, unmatched);
        if (/>|AM|PM|uncovered/i.test(line)) lastBlock.note = line;
        continue;
      }
    }
    // Any other line before the pagers: a note for the day ("Passarelli PM clinic", "Resident PM didactics").
    if (!/^no clinic$/i.test(line)) plan.extraNote = [plan.extraNote, line].filter(Boolean).join('; ');
  }

  if (!monday) return null;
  Object.assign(overnightByDay, byDay(prnLines));
  for (const [n, name] of Object.entries(overnightByDay)) {
    const date = addDays(monday, Number(n) - 1);
    const r = findPerson(name, roster);
    if (r && days[date]) days[date].overnightId = r.id;
    else if (!r && !/home/i.test(name)) unmatched.add(name);
  }
  if (weekend.length) header.weekendCall = weekend.join('\n');
  return { monday, header, days, addresses, unmatched: [...unmatched] };
}
