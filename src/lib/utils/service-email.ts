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
import { bestMatch } from './master-schedule';
import { emptyDayPlan, type AssignmentBlock, type DayPlan, type ScheduleResident, type WeekHeader } from './schedule-builder';
import { addressesIn, type AddressBook } from './outlook';

export interface ServiceEmailWeek {
  monday: string;
  header: WeekHeader;
  /** date → plan */
  days: Record<string, DayPlan>;
  addresses: AddressBook;
  /** The email gave no dates, so next week was assumed: say so. */
  weekAssumed?: true;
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

const lastNameOf = (r: ScheduleResident) => r.name.split(/\s+/).pop() ?? r.name;

function findPerson(name: string, roster: ScheduleResident[]): ScheduleResident | undefined {
  const last = name.trim().split(/\s+/).pop() ?? '';
  if (!last || /^(none|uncovered|coverage|tbd|home)$/i.test(last)) return undefined;
  return bestMatch(roster, last, lastNameOf);
}

/** "Orantes AM > Sato PM", "Stukenberg/Hague", "Hague (with Stukenberg back up)" → roster ids (first named first), plus names not found. */
function peopleIn(text: string, roster: ScheduleResident[], unmatched: Set<string>): string[] {
  const ids: string[] = [];
  const words = text.replace(/[()]/g, ' ').split(/[\s\/>,&|–]+/).filter((w) => /^[A-Z][A-Za-z'’-]+$/.test(w) && !/^(AM|PM|IMED|IMC|LDS|OR|MFM)$/.test(w));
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
  if (/^\W*our team this week\s*:?\s*$/im.test(text) || /^\W*consult pager\s*:/im.test(text)) {
    const beeper = parseBeeperWeekEmail(text, roster, services, today);
    if (beeper) return beeper;
  }
  return parseShortDayEmail(text, roster, services, today) ?? parseDayListEmail(text, roster, services, today);
}

/* ── Beeper week layout (2027-01-01, her sample and the app's own week email) ──────
 * "Our team this week:" and the med students are skipped: the app builds the team
 * from the schedule and her cover picks. Read: "Our attending this week is Dr. X",
 * "Gyn Nights: X" (no number kept), then each "Monday 1/4" with, as bullets or
 * plain lines: clinics ("Clinic: Fir AM", "Fir AM Clinic", "AM Clinic: Fir"),
 * conferences ("Pre-Op: …", "M&M …", "Robot Sim …"), other notes, OR rooms
 * ("E OR 05 (Moss/Gale)") with their cases under them ("0730 TLH, BS – Moss
 * (Ash/Lark)"), and "Consult Pager: Elm AM > Fir PM". After the days, the weekend
 * call (as lines or grouped by date) and the sign-off after "Please let me know".
 */
const BEEPER_DAY = /^(monday|tuesday|wednesday|thursday|friday),? (\d{1,2})\/(\d{1,2})$/i;
const CALL_DAY = /^(friday|saturday|sunday|monday|thursday),? \d{1,2}\/\d{1,2}$/i;
const CONFERENCE = /\b(pre-?op|m&m|conference|sim\b|didactics|grand rounds|journal club|tumor board|lecture|teaching|case conference)/i;
const ROOM = /^(.*?\bOR\b\s*\d*[a-z]?)(?:\s*\(([^()]*)\))?(?:\s*\(([^()]*)\))?\s*(?::\s*(.*))?$/i;
const CASE_START = /^(?:\d{1,2}:\d{2}|\d{4}\b|[A-Z]?\d{1,2}\.\d{1,2}\b)/;

/** A weekend grouped by date back into one line per shift: "R4 Fri/Sun: Ash". */
function ungroupWeekend(lines: string[]): string[] {
  if (!lines.some((l) => CALL_DAY.test(l))) return lines;
  const order: string[] = [];
  const daysOf = new Map<string, Set<string>>();
  const rest: string[] = [];
  let day = '';
  for (const l of lines) {
    const d = l.match(CALL_DAY);
    if (d) { day = d[1].toLowerCase(); continue; }
    if (!day) { rest.push(l); continue; }
    if (!daysOf.has(l)) { daysOf.set(l, new Set()); order.push(l); }
    daysOf.get(l)!.add(day);
  }
  const out = order.map((item) => {
    const set = daysOf.get(item)!;
    const has = (d: string) => set.has(d);
    const days = set.size === 3 && has('friday') && has('saturday') && has('sunday') ? ''
      : set.size === 2 && has('friday') && has('sunday') ? 'Fri/Sun'
        : set.size === 1 && has('saturday') ? 'Sat'
          : ['thursday', 'friday', 'saturday', 'sunday', 'monday'].filter(has).map((d) => d[0].toUpperCase() + d.slice(1)).join('/');
    const i = item.indexOf(': ');
    const label = i < 0 ? '' : item.slice(0, i);
    const names = i < 0 ? item : item.slice(i + 2);
    const shift = [label, days].filter(Boolean).join(' ');
    return shift ? `${shift}: ${names}` : names;
  });
  return [...out, ...rest];
}

export function parseBeeperWeekEmail(text: string, roster: ScheduleResident[], services: string[], today: string): ServiceEmailWeek | null {
  const unmatched = new Set<string>();
  const addresses = addressesIn(text);
  const rows = text.split(/\r?\n/).map((l) => ({ raw: l.trim(), line: clean(l) })).filter((r) => r.line && !/^_{5,}$/.test(r.line));
  if (!rows.some((r) => BEEPER_DAY.test(r.line))) return null;
  const svc = services[0];
  const header: WeekHeader = {};
  const days: Record<string, DayPlan> = {};
  const weekend: string[] = [];
  const signOff: string[] = [];
  let section: 'team' | 'weekend' | 'end' | null = null;
  let day: string | null = null;
  let room: AssignmentBlock | null = null;
  let monday = '';

  const lastOf = (names: string) => names.replace(/\([^)]*\)/g, ' ');
  for (const { raw, line: cleaned } of rows) {
    if (/^(from|sent|to|cc|subject):/i.test(cleaned)) continue;
    // Cell numbers are never kept: "Elm (555-123-4567)" → "Elm".
    const line = cleaned.replace(/\s*\(\s*\(?\d{3}\)?[-.\s]?\d{3}[-.\s]\d{4}\s*\)|\s*\(?\d{3}\)?[-.\s]?\d{3}[-.\s]\d{4}/g, '').trim();
    if (section === 'end') { signOff.push(raw); continue; }
    if (/^please let me know\b.*above/i.test(line)) { section = 'end'; day = null; continue; }
    if (/^weekend\b.*(team|call)/i.test(line)) { section = 'weekend'; day = null; continue; }
    if (section === 'weekend') { weekend.push(line); continue; }

    const dh = line.match(BEEPER_DAY);
    if (dh) {
      day = nearestDate(Number(dh[2]), Number(dh[3]), today);
      if (!monday) monday = mondayOf(day);
      days[day] = days[day] ?? emptyDayPlan();
      section = null; room = null;
      continue;
    }

    if (!day) {
      if (/^our team this week\s*:?$/i.test(line)) { section = 'team'; continue; }
      const att = line.match(/\b[Oo]ur attending this week (?:is|will be)\s+(?:Dr\.?\s*)?([A-Z][\w'’-]+(?:[- ][A-Z][\w'’-]+)?)/);
      if (att) header.roundingByWeekday = { 1: att[1], 2: att[1], 3: att[1], 4: att[1], 5: att[1] };
      const nights = line.match(/^gyn nights\s*:\s*(.+)$/i);
      if (nights) header.nights = nights[1].trim();
      continue; // the team list, the students and the hello
    }

    const plan = days[day];
    const pager = line.match(/^([A-Za-z ]{0,20}?)\s*pager\s*:\s*(.+)$/i);
    if (pager) {
      const who = services.length > 1 ? serviceIn(pager[1].trim(), services) ?? svc : svc;
      let value = pager[2].trim();
      const sd = { ...(plan.services?.[who] ?? {}) } as NonNullable<DayPlan['services']>[string];
      const assist = value.match(/;\s*(.+?)\s+assist$/i);
      if (assist) { sd.pagerBackupId = namesIn(assist[1], roster, unmatched)[0] ?? null; value = value.slice(0, assist.index).trim(); }
      const split = value.match(/^(.+?)\s+AM\s*>\s*(.+?)\s+PM$/i);
      const am = split ? namesIn(split[1], roster, unmatched) : [];
      const pm = split ? namesIn(split[2], roster, new Set()) : [];
      if (split && am.length === 1 && pm.length === 1) {
        sd.pagerId = am[0]; sd.pagerPmId = pm[0];
      } else {
        const first = value.match(/^[A-Z][\w'’-]+(?:\s+(?!AM\b|PM\b)[A-Z][\w'’-]+)?/)?.[0] ?? '';
        const ids = first ? namesIn(first, roster, unmatched) : [];
        sd.pagerId = ids[0] ?? null;
        const rest = ids.length ? value.slice(first.length).trim() : value;
        if (rest) sd.pagerNote = rest;
      }
      plan.services = { ...(plan.services ?? {}), [who]: sd };
      room = null;
      continue;
    }

    const clinic = line.match(/^clinic\s*:\s*(.+)$/i) ?? line.match(/^(?:AM|PM)\s+clinic\s*:\s*(.+)$/i) ?? line.match(/^(.+?)\s+(?:(?:AM|PM)\s+)?clinic$/i);
    if (clinic && !/^none$/i.test(clinic[1].trim())) {
      const half = (line.match(/\b(AM|PM)\b/)?.[1]?.toUpperCase()) as 'AM' | 'PM' | undefined;
      const site = clinic[1].match(/\(([^)]*)\)/)?.[1];
      plan.clinic.push({ id: `${day}-c${plan.clinic.length}`, label: site ? `${site} clinic` : 'Clinic', residentIds: namesIn(lastOf(clinic[1]), roster, unmatched), ...(half ? { half } : {}) });
      room = null;
      continue;
    }

    const r = !CASE_START.test(line) && line.match(ROOM);
    if (r && (/\bOR\s*\d/i.test(r[1]) || /add[- ]?ons?/i.test(line))) {
      const atts = (r[2] ?? '').split('/').map((a) => a.trim()).filter(Boolean);
      const looksLikeAtts = atts.length && atts.every((a) => /^[A-Z][\w'’-]+$/.test(a)) && !namesIn(r[2] ?? '', roster, new Set()).length;
      room = {
        id: `${day}-${plan.or.length}`,
        label: looksLikeAtts ? `${atts.join(' / ')} OR` : 'OR',
        room: r[1].replace(/\s*:\s*$/, '').trim(),
        residentIds: r[4] ? namesIn(r[4], roster, unmatched) : [],
        cases: [],
        ...(svc ? { service: svc } : {}),
        ...(!looksLikeAtts && r[2] ? { note: r[2] } : r[3] ? { note: r[3] } : {}),
      };
      plan.or.push(room);
      continue;
    }
    if (room) {
      room.cases!.push(line);
      // The people on a case, "(Ash/Lark)" at its end, are on the room's team.
      const people = line.match(/\(([^()]*)\)\s*$/)?.[1] ?? '';
      for (const id of namesIn(people.replace(/\s[-–].*$/, ''), roster, new Set())) if (!room.residentIds.includes(id)) room.residentIds.push(id);
      continue;
    }
    if (CONFERENCE.test(line)) { plan.conference = [plan.conference, line].filter(Boolean).join(' | '); continue; }
    // One note per line; a semicolon inside it would split it into two bullets.
    plan.extraNote = [plan.extraNote, line.replace(/;\s*/g, ', ')].filter(Boolean).join('; ');
  }

  if (!monday) return null;
  const call = ungroupWeekend(weekend).filter((l) => l && !/^(hi|thanks|thank you)\b/i.test(l));
  if (call.length) header.weekendCall = call.join('\n');
  const sign = signOff.filter((l) => l.trim());
  if (sign.length) header.signOff = sign.join('\n');
  return { monday, header, days, addresses, unmatched: [...unmatched] };
}

/* ── UU / HCI Gyn Onc layout (2026-12-07, her examples) ─────────────────────────
 * Day headings are full weekday names: "Monday, 8/3" (UU) or "MONDAY: Dood rounding"
 * (HCI, dates only in the subject "8/24-8/30"). Inside a day:
 *   "Round w/ Dood"                                  → rounding attending
 *   "Conference: TPC at 0800 - Kieffer" / "AM Conference (…) - TUMMALA" → conference
 *   "Pager: Stukenberg > Heath" / "Floor/consults: Tummala"          → pager (first service)
 *   "Maurer Clinic (KFK): Tummala, MS2" or "Clinic:" then "Maurer KFK: Kieffer" → clinic
 *   "OR Coverage" / "OR:" then "KFK OR 2 (Dood): A, B" or "Dood OR: A, B",
 *     followed by case lines "2.1: Lsc USO", "0730: TLH, BS", "HCH OR 02 0930: Dx lsc" → OR rooms
 *   anything else ("Kundrat off", "Halvorson-Phelan PM Clinic")        → note for the day
 * Before the days (HCI): "Rounding:" + "Monday: Dood" lines, "Gyn Onc on-call: Dood",
 * "Gyn Nights: X". After them: "Weekend team" / "Weekend resident call schedule:" lines.
 * MS2/MS3/Sub-I placeholders are not names and are left out.
 */
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const FULL_DAY = /^(monday|tuesday|wednesday|thursday|friday)\b\s*[,:]?\s*(?:(\d{1,2})\/(\d{1,2})\b)?\s*:?\s*(.*)$/i;
const NOT_NAMES = /^(AM|PM|MS\d?|No|None|In|Sub|TBD|Uncovered|Coverage|Home|Continuity|Clinic|Resident|Student|Students)$/i;

/** "Stukenberg, Halvorson-Phelan, MS2" / "Ross in AM > continuity clinic in PM" → roster ids. */
function namesIn(text: string, roster: ScheduleResident[], unmatched: Set<string>): string[] {
  const ids: string[] = [];
  for (const chunk of text.replace(/\([^)]*\)/g, ' ').split(/,|\/|>|&|\band\b/)) {
    const tokens = chunk.trim().split(/\s+/).filter((w) => /^[A-Z][A-Za-z'’-]+$/.test(w) && !NOT_NAMES.test(w));
    const w = tokens[0];
    if (!w) continue;
    const r = bestMatch(roster, tokens.join(' '), (x) => x.name) ?? bestMatch(roster, w, lastNameOf);
    if (r) { if (!ids.includes(r.id)) ids.push(r.id); } else unmatched.add(w);
  }
  return ids;
}

export function parseDayListEmail(text: string, roster: ScheduleResident[], services: string[], today: string): ServiceEmailWeek | null {
  const unmatched = new Set<string>();
  const addresses = addressesIn(text);
  const lines = text.split(/\r?\n/).map(clean).filter((l) => l && !/^_{5,}$/.test(l));
  if (!lines.some((l) => /^(monday|tuesday|wednesday|thursday|friday)\b\s*(,\s*\d|:|$)/i.test(l))) return null;

  // Week: a dated heading wins; else the subject's "8/24-8/30"; else next Monday.
  let monday = '';
  let weekAssumed = false;
  const dated = lines.map((l) => l.match(FULL_DAY)).find((m) => m && m[2]);
  if (dated) monday = mondayOf(nearestDate(Number(dated[2]), Number(dated[3]), today));
  else {
    const range = text.match(/(\d{1,2})\/(\d{1,2})\s*[-–]\s*(?:\d{1,2}\/)?\d{1,2}\b/);
    weekAssumed = !range;
    monday = range ? mondayOf(nearestDate(Number(range[1]), Number(range[2]), today)) : mondayOf(addDays(today, 7));
  }

  const svc = services[0];
  const header: WeekHeader = {};
  const days: Record<string, DayPlan> = {};
  const weekend: string[] = [];
  let section: 'rounding' | 'team' | 'weekend' | null = null;
  let day: string | null = null;
  let mode: 'or' | 'clinic' | null = null;
  let lastOr: AssignmentBlock | null = null;
  let pendingRoom: string | null = null;

  const setPager = (plan: DayPlan, value: string) => {
    const ids = namesIn(value, roster, unmatched);
    const sd = { ...(plan.services?.[svc] ?? {}) };
    sd.pagerId = ids[0] ?? null;
    const handoff = value.match(/>\s*(.+)$/);
    if (handoff) sd.pagerNote = `> ${handoff[1].trim()}`;
    else if (/\b(AM|PM)\b/.test(value)) sd.pagerNote = value.replace(/^\s*[A-Z][A-Za-z'’-]+\s*/, '').trim(); // "Passareli AM/Parra PM" → "AM/Parra PM"
    plan.services = { ...(plan.services ?? {}), [svc]: sd };
  };

  for (const line of lines) {
    if (/^(from|sent|to|cc|subject):/i.test(line)) continue;
    if (PHONE.test(line)) continue;
    if (/,\s*(MD|DO)\b|^obstetrics (and|&) gynecology$/i.test(line)) continue; // signature

    if (/^weekend\b.*(team|call)/i.test(line)) { section = 'weekend'; day = null; continue; }
    if (section === 'weekend') {
      if (line.includes(':')) { weekend.push(line); continue; }
      section = null; continue;
    }

    const dh = line.match(FULL_DAY);
    if (dh && section === 'rounding' && !day && !dh[2] && /^[a-z]+\s*:\s*\S/i.test(line) && !/rounding/i.test(line)) {
      // HCI "Rounding:" list before the days.
      header.roundingByWeekday = { ...(header.roundingByWeekday ?? {}), [WEEKDAYS.indexOf(dh[1].toLowerCase())]: dh[4].trim() };
      continue;
    }
    if (dh && (dh[2] || /:/.test(line) || /^[A-Z]+$/.test(dh[1]) || line.toLowerCase() === dh[1].toLowerCase())) {
      day = addDays(monday, WEEKDAYS.indexOf(dh[1].toLowerCase()) - 1);
      days[day] = days[day] ?? emptyDayPlan();
      const att = dh[4].replace(/\brounding\b/i, '').trim();
      if (att) days[day].roundingAttending = att;
      section = null; mode = null; lastOr = null; pendingRoom = null;
      continue;
    }

    if (!day) {
      if (/^rounding:?$/i.test(line)) { section = 'rounding'; continue; }
      if (/^team:?$/i.test(line)) { section = 'team'; continue; }
      const call = line.match(/^(.+?)\s+on[- ]call\s*:\s*(.+)$/i);
      if (call) {
        const row = { label: call[1].trim(), byDay: {} as Record<number, string> };
        for (const n of [0, 1, 2, 3, 4, 5, 6]) row.byDay[n] = call[2].trim();
        header.onCall = [...(header.onCall ?? []), row];
        section = null;
        continue;
      }
      // Beeper: "Attending: Dr. Hill (Mon), Dr. Hendrickson (Tues), Dr. Turok (Wed-Fri)"
      const atts = line.match(/^attendings?\s*:\s*(.+)$/i);
      if (atts) {
        for (const m of atts[1].matchAll(/(?:Dr\.?\s*)?([A-Z][\w'-]+)\s*\(([^)]+)\)/g)) {
          const [a, b] = m[2].split(/\s*[-–]\s*/);
          const [from, to] = weekdayTokens([a, b ?? a]);
          if (from > 0 && to >= from) for (let n = from; n <= to; n++) header.roundingByWeekday = { ...(header.roundingByWeekday ?? {}), [n]: m[1] };
        }
        continue;
      }
      const nights = line.match(/^gyn nights\s*:\s*(.+)$/i);
      if (nights) header.nights = nights[1].trim();
      continue;
    }

    const plan = days[day];
    const round = line.match(/^round(?:ing)?\s+w(?:ith|\/)?\s*(.+)$/i);
    if (round) { plan.roundingAttending = round[1].trim(); continue; }
    const conf = line.match(/^(?:am\s+|pm\s+)?(?:pre-?\s*op\s+)?conf(?:erence)?\b\s*:?\s*(.*)$/i);
    if (conf) {
      const value = /^(pre-?\s*op\s+)?conf(erence)?\s*:/i.test(line) ? conf[1].trim() : line;
      if (value && !/^none$/i.test(value)) plan.conference = value;
      mode = null; continue;
    }
    const pager = line.match(/^(?:pager|floor\s*\/\s*consults?)\s*:\s*(.+)$/i);
    if (pager) { setPager(plan, pager[1]); mode = null; continue; }
    if (/^or(\s+coverage)?\s*:?\s*(none)?$/i.test(line)) { mode = /none/i.test(line) ? null : 'or'; lastOr = null; continue; }
    if (/^clinic\s*:?\s*(none)?$/i.test(line)) { mode = /none/i.test(line) ? null : 'clinic'; continue; }
    const clinicPlain = line.match(/^clinic\s*:\s*(.+)$/i);
    if (clinicPlain && !/^none$/i.test(clinicPlain[1].trim())) {
      const ids = namesIn(clinicPlain[1], roster, unmatched);
      const when = clinicPlain[1].match(/\b(AM|PM)\b/)?.[1];
      plan.clinic.push({ id: `${day}-c${plan.clinic.length}`, label: 'Clinic', residentIds: ids, ...(when ? { note: when } : {}) });
      mode = null; continue;
    }
    const clinicInline = line.match(/^(.+?)\s+clinic\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/i);
    if (clinicInline) {
      plan.clinic.push({ id: `${day}-c${plan.clinic.length}`, label: [clinicInline[1], clinicInline[2]].filter(Boolean).join(' ').trim(), residentIds: namesIn(clinicInline[3], roster, unmatched) });
      mode = null; continue;
    }

    // Beeper: "Area E OR 4" alone or "Area E OR 5 - Tummala/Shayman", then pairs "Parra/Wagers",
    // then cases "4.1 TVT - Swenson" (attending after the dash).
    const bareRoom = !line.includes(':') && line.match(/^((?:[A-Za-z]+\s+){0,3}OR\s*\d+)\s*(?:[-–]\s*(.+))?$/i);
    if (bareRoom) {
      if (lastOr && !lastOr.room && !bareRoom[2]) { lastOr.room = bareRoom[1].trim(); mode = 'or'; continue; } // HCI "KFK OR 02" under "KTS OR"
      mode = 'or';
      pendingRoom = bareRoom[1].trim();
      lastOr = null;
      if (bareRoom[2]) {
        lastOr = { id: `${day}-${plan.or.length}`, label: '', room: pendingRoom, residentIds: namesIn(bareRoom[2], roster, unmatched), cases: [], ...(svc ? { service: svc } : {}) };
        plan.or.push(lastOr);
      }
      continue;
    }
    const caseLine = line.match(/^[A-Z]?\d+\.\d+\s+(.+)$/);
    if (mode === 'or' && caseLine && lastOr) {
      lastOr.cases!.push(line);
      if (!lastOr.label) {
        const att = caseLine[1].match(/\s[-–]\s*([A-Z][\w'-]+)(?:,.*)?$/);
        lastOr.label = att ? `${att[1]} OR` : 'OR';
      }
      continue;
    }
    const bare = line.replace(/\([^)]*\)/g, '').trim();
    if (mode === 'or' && pendingRoom && /^[A-Z][A-Za-z'’-]+(\s*\/\s*[A-Z][A-Za-z'’-]+)*(\s+and\s+.*)?$/.test(bare)) {
      lastOr = { id: `${day}-${plan.or.length}`, label: '', room: pendingRoom, residentIds: namesIn(bare, roster, unmatched), cases: [], ...(svc ? { service: svc } : {}), ...(bare !== line || /\sand\s/.test(bare) ? { note: line } : {}) };
      plan.or.push(lastOr);
      continue;
    }

    // "KFK OR 2 (Dood): A, B" says it is an OR line even with no "OR Coverage" above it.
    if (/\bOR\s*\d+\s*\([^)]+\)\s*:/.test(line)) mode = 'or';
    if (mode === 'or') {
      const roomAtt = line.match(/^(.*?\bOR\s*\d+)\s*\(([^)]+)\)\s*:\s*(.*)$/i);
      const attOr = line.match(/^([A-Z][\w'-]*)\s+OR\s*:\s*(.*)$/);
      if (roomAtt || attOr) {
        lastOr = {
          id: `${day}-${plan.or.length}`,
          label: `${roomAtt ? roomAtt[2].trim() : attOr![1]} OR`,
          room: roomAtt ? roomAtt[1].trim() : undefined,
          residentIds: namesIn(roomAtt ? roomAtt[3] : attOr![2], roster, unmatched),
          cases: [],
          ...(svc ? { service: svc } : {}),
        };
        plan.or.push(lastOr);
        continue;
      }
      if (lastOr) {
        const roomCase = line.match(/^((?:[A-Z]{2,4}\s+)?OR\s*\d+)\s*(?:(\d{3,4})\s*)?:?\s*(.*)$/i);
        if (roomCase && /OR\s*\d/i.test(line)) {
          lastOr.room = lastOr.room ?? roomCase[1].trim();
          if (roomCase[3]) lastOr.cases!.push([roomCase[2], roomCase[3]].filter(Boolean).join(': '));
          continue;
        }
        if (/^\d{1,4}(\.\d+)?\s*:/.test(line)) { lastOr.cases!.push(line); continue; }
      }
    }
    if (mode === 'clinic') {
      const c = line.match(/^(.+?)\s*:\s*(.+)$/);
      if (c) {
        const ids = namesIn(c[2], roster, unmatched);
        plan.clinic.push({ id: `${day}-c${plan.clinic.length}`, label: c[1].trim(), residentIds: ids, ...(/>/.test(c[2]) ? { note: c[2].trim() } : {}) });
        continue;
      }
    }
    if (/^(hi|hello|thanks|thank you)\b/i.test(line) || /^none$/i.test(line)) continue;
    plan.extraNote = [plan.extraNote, line].filter(Boolean).join('; ');
  }

  if (!Object.keys(days).length) return null;
  if (weekend.length) header.weekendCall = weekend.join('\n');
  return { monday, header, days, addresses, ...(weekAssumed ? { weekAssumed: true as const } : {}), unmatched: [...unmatched] };
}

function parseShortDayEmail(text: string, roster: ScheduleResident[], services: string[], today: string): ServiceEmailWeek | null {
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
