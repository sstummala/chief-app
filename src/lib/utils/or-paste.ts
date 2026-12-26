/**
 * Paste the OR schedule copied from Epic (2026-12-07, her ask). Read here, in the
 * browser, with no AI and no server call: the text may hold patient names and MRNs.
 *
 * What is kept where:
 *   • In the plan (saved, in backups, can reach other pages): room, surgeon, time
 *     and procedure only. Names, MRNs, dates of birth and ages are taken out of
 *     the procedure text.
 *   • Patient initials + MRN (her program allows them in its encrypted team
 *     emails): only if she turns it on, in `local-or-phi-v1` in this browser,
 *     never in a backup (backup.ts skips any key with "phi"), never sent
 *     anywhere, and deleted once the week is over (`purgeOldPhi`). They are added
 *     to the email text only at the moment it is shown or copied (`withPhi`).
 *
 * Epic's layout varies by view, so the reader is forgiving: a line (or a row of
 * tab-separated cells) holding a time and a procedure is a case; the room comes
 * from that line or the last room heading above it ("KFK OR 02", "Area E OR 5");
 * the surgeon from "Dr. X", a cell ending in MD/DO, or a "Surgeon: X" cell.
 */
import { sameName } from './master-schedule';
import type { AssignmentBlock } from './schedule-builder';
import { STORAGE_KEYS } from './storage-keys';

export interface PastedCase {
  room: string;
  surgeon?: string;
  time?: string;
  procedure: string;
  initials?: string;
  mrn?: string;
}

export const ROOM = /\b((?:[A-Z][A-Za-z]{0,5}\s+){0,2}OR\s*0?\d{1,2})\b/;
export const TIME = /\b((?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[AP]M)?|(?:[01]\d|2[0-3])[0-5]\d)\b/i;
const MRN = /\b(?:MRN[:#\s]*)?(\d{7,10})\b/i;
// "Doe, Jane" / "Doe, Jane A": both parts in mixed case (procedure shorthand like "TLH, BS" is capitals).
const PATIENT = /\b([A-Z][a-z'’-]+(?:[A-Z][a-z'’-]+)?),\s*([A-Z][a-z'’-]+)(?:\s+[A-Z]\.?(?![A-Za-z]))?/;
const SURGEON = /(?:\bDr\.?\s+([A-Z][A-Za-z'’-]+))|(?:\b([A-Z][A-Za-z'’-]+),\s*[A-Z][A-Za-z'’-]+(?:\s+[A-Z]\.?(?![A-Za-z]))?,?\s+(?:MD|DO)\b)|(?:surgeon:?\s*([A-Z][A-Za-z'’-]+))/;
export const PROCEDURE_HINT = /\b(?:lsc|laparoscop|hyst|tlh|tah|tvh|bso|uso|bs\b|d&c|d&e|ablation|biopsy|debulk|staging|repair|tvt|sling|iud|leep|cone|excision|resection|cyst|myom|exam under|eua|robotic|ra-|xl\b|ex lap|cerclage|cesarean|c-section|removal|placement|insertion|coniz)|\b[a-z-]*(?:ectomy|otomy|ostomy|plasty|scopy|rrhaphy|pexy|cleisis|centesis|suspension)\b/i;

// Epic often prints names in capitals: "DOE,JANE A".
const PATIENT_CAPS = /\b([A-Z][A-Z'’-]+),\s*([A-Z][A-Z'’-]+)(?:\s+[A-Z]\.?(?![A-Za-z]))?(?![A-Za-z])/;
const NOT_A_NAME = /^(OR|AM|PM|MD|DO|LOA|HIPEC|PALND|PPALND|USLS|EUA|ERAS)$/;
/** Ordinary words of a procedure line that a name must not be mistaken for. */
const PLAIN_WORD = /^(total|bilateral|unilateral|left|right|with|without|and|or|the|of|for|to|via|possible|poss|planned|diagnostic|operative|exploratory|vaginal|abdominal|pelvic|radical|simple|modified|open|partial|complete|anterior|posterior|endometrial|endometriosis|cervical|uterine|ovarian|fallopian|tubal|vulvar|vulva|lymph|node|nodes|sentinel|mapping|washings|frozen|lysis|adhesions|assisted|supracervical|minimally|invasive|general|mac|spinal|room|surgeon|attending|patient|procedure|stage|level|sterilization|omentum|interval|primary|secondary|revision|bilat|robotic|peritoneal|bowel|bladder|ureteral|ureter|stent|stents|suction|sharp|dilation|curettage|dilatation|evacuation|mesh|colpopexy|prolapse|incision|drainage|abscess|bartholin|mirena|nexplanon|foley)$/i;
const PARTICLE = /^(de|del|la|las|los|van|von|der|den|di|da|dos|du|el|al|st\.?|san|santa|le|mac|bin|ibn|abu)$/i;
/** A word that could be a name in mixed case: not a procedure word or a plain one. */
const mixedName = (w: string) => !PROCEDURE_HINT.test(w) && !PLAIN_WORD.test(w);
/** Capitals that could be a name: not a procedure word, and it has a vowel (SLND and PLND do not). */
const capsName = (w: string) => mixedName(w) && !NOT_A_NAME.test(w) && /[AEIOUY]/.test(w);

/** "Doe, Jane" matches that are really procedure words ("Cystoscopy, Hysteroscopy") are not patients. */
function patientMatches(text: string): RegExpMatchArray[] {
  return [
    ...[...text.matchAll(new RegExp(PATIENT, 'g'))].filter((m) => mixedName(m[1]) && mixedName(m[2])),
    ...[...text.matchAll(new RegExp(PATIENT_CAPS, 'g'))].filter((m) => capsName(m[1]) && capsName(m[2])),
  ].sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
}

/**
 * The whole of a "Last, First" match: also the words before it in a surname of
 * several ("De La Cruz, Maria", "Garcia Lopez, Maria") and a second first name
 * ("Doe, Mary Ann"). Removing a word too many is safer than leaving a name.
 */
function wholeName(text: string, m: RegExpMatchArray): string {
  const caps = m[1] === m[1].toUpperCase();
  const isName = (w: string) => PARTICLE.test(w) || (caps ? /^[A-Z][A-Z'’-]+$/.test(w) && capsName(w) : /^[A-Z][a-z'’-]+$/.test(w) && mixedName(w));
  let start = m.index ?? 0;
  let end = start + m[0].length;
  for (let before; (before = text.slice(0, start).match(/([A-Za-z.'’-]+)[ ]+$/)) && isName(before[1]);) start -= before[0].length;
  const after = text.slice(end).match(/^[ ]+([A-Za-z'’-]+)(?![A-Za-z])/);
  if (after && !PARTICLE.test(after[1]) && isName(after[1])) end += after[0].length;
  return text.slice(start, end);
}

/** "45 yo", "45 y.o. F", "45-year-old", "45 yrs". */
const AGE = /\b\d{1,3}[\s-]*(?:y\.?\s?\/?\s?o\b\.?|yrs?\b\.?(?:[\s-]*old\b)?|years?[\s-]*old\b)/i;

/** Does any case line name a patient: a record number, an age, or a "Last, First" who is not one of `staff`? */
export function mentionsPatient(text: string, staff: string[]): boolean {
  const isStaff = (w: string) => staff.some((n) => n.toLowerCase() === w.toLowerCase() || sameName(n.split(/\s+/).pop() ?? n, w));
  return text.split(/\r?\n/).some((line) =>
    AGE.test(line)
    || /\bMRN\b/i.test(line)
    || (PROCEDURE_HINT.test(line) && !/@/.test(line)
      && (/(?<![\d-])\d{7,9}(?![\d-])/.test(line) || patientMatches(line).some((m) => !(isStaff(m[1]) && isStaff(m[2]))))));
}

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/^[\s,;:|-]+|[\s,;:|-]+$/g, '').trim();
}

/** Strip anything that could identify a patient from a procedure line. */
export function scrubProcedure(text: string): string {
  for (const name of patientMatches(text).map((m) => wholeName(text, m))) text = text.replace(name, '');
  return clean(text
    // Record, visit and case numbers. A procedure code has five digits.
    .replace(/\b[A-Z]{0,2}\d{6,}\b/g, '')
    .replace(/\b(?:MRN|CSN|DOB)\b[:#\s]*/gi, '')
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, '')
    .replace(new RegExp(`${AGE.source}\\s*(?:(?:[MF]|male|female)\\b)?`, 'gi'), '')
    .replace(/\b\d{1,3}\s*y\b\s*(?:[MF]\b)?/gi, '')
    .replace(/\(\s*\)/g, ''));
}

export function parseOrPaste(text: string): PastedCase[] {
  const out: PastedCase[] = [];
  let room = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const roomHere = line.match(ROOM)?.[1]?.replace(/\s+/g, ' ');
    const cells = line.includes('\t') ? line.split('\t').map((c) => c.trim()).filter(Boolean) : [line];
    const procCell = cells.filter((c) => PROCEDURE_HINT.test(c)).sort((a, b) => b.length - a.length)[0];
    if (!procCell) { if (roomHere) room = roomHere; continue; }
    if (roomHere) room = roomHere;

    const surgeonMatch = line.match(SURGEON);
    const surgeon = surgeonMatch ? (surgeonMatch[1] ?? surgeonMatch[2] ?? surgeonMatch[3]) : undefined;
    const time = line.match(TIME)?.[1];
    const mrn = line.match(MRN)?.[1];
    // The patient: a "Last, First" that is not the surgeon.
    let initials: string | undefined;
    for (const m of patientMatches(line)) {
      if (surgeon && m[1] === surgeon) continue;
      if (/\b(MD|DO)\b/.test(line.slice(m.index ?? 0, (m.index ?? 0) + m[0].length + 6))) continue;
      initials = `${m[2][0]}${m[1][0]}`.toUpperCase();
      break;
    }
    let procedure = procCell;
    if (cells.length === 1) {
      procedure = procedure.replace(ROOM, '').replace(TIME, '').replace(SURGEON, '');
    } else {
      // A cell can hold more than the procedure: "KFK OR 02 0730 Doe, Jane TLH".
      procedure = procedure.replace(ROOM, '').replace(new RegExp(`^\\W*${TIME.source}`, 'i'), '');
    }
    procedure = scrubProcedure(procedure.replace(SURGEON, ''));
    if (!procedure) continue;
    out.push({ room: room || 'OR', surgeon, time, procedure, ...(initials ? { initials } : {}), ...(mrn ? { mrn } : {}) });
  }
  return out;
}

/** The case line as it is saved and printed: time and procedure, nothing else. */
export function caseLine(c: PastedCase): string {
  return [c.time, c.procedure].filter(Boolean).join(' ');
}

/** The day's rooms with these cases added: to the same room, else to the surgeon's room-less one, else a new one. A case already there is not repeated; one already in that room at that time ("0730: TLH" from a weekly email) becomes Epic's line. */
export function addCases(or: AssignmentBlock[], cases: PastedCase[]): AssignmentBlock[] {
  // "KFK OR 2" and "KFK OR 02" are one room.
  const key = (room: string | undefined) => (room ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/\b0+(?=\d)/g, '');
  const timeOf = (line: string) => line.match(/^\s*(\d{1,2}):?(\d{2})\b/)?.slice(1).join('').padStart(4, '0');
  const earlier = new Set(or.flatMap((b) => b.cases ?? []));
  const out = or.map((b) => ({ ...b, cases: [...(b.cases ?? [])] }));
  for (const c of cases) {
    let b: (typeof out)[number] | undefined = out.find((x) => key(x.room) === key(c.room))
      ?? (c.surgeon ? out.find((x) => !x.room && x.label.toLowerCase().includes(c.surgeon!.toLowerCase())) : undefined);
    if (!b) {
      b = { id: crypto.randomUUID(), label: c.surgeon ? `${c.surgeon} OR` : 'OR', room: c.room, residentIds: [], cases: [] };
      out.push(b);
    }
    b.room = b.room ?? c.room;
    const line = caseLine(c);
    if (b.cases.includes(line)) continue;
    const same = /\d/.test(c.room) && timeOf(line) ? b.cases.findIndex((x) => earlier.has(x) && timeOf(x) === timeOf(line)) : -1;
    if (same >= 0) b.cases[same] = line;
    else b.cases.push(line);
  }
  return out;
}

// ── Initials + MRN, this browser only ───────────────────────────────────────

export interface OrPhiStore {
  /** dateIso → case line → "JD 1234567" */
  tags: Record<string, Record<string, string>>;
  /** dateIso → put them in that day's email */
  include: Record<string, boolean>;
}

function mondayOf(dateIso: string): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Drop every day before this week's Monday. */
export function purgeOldPhi(store: OrPhiStore, todayIso: string): OrPhiStore {
  const monday = mondayOf(todayIso);
  const keep = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([d]) => d >= monday));
  return { tags: keep(store.tags), include: keep(store.include) };
}

export function loadOrPhi(todayIso: string): OrPhiStore {
  if (typeof window === 'undefined') return { tags: {}, include: {} };
  let store: OrPhiStore = { tags: {}, include: {} };
  try { store = { tags: {}, include: {}, ...JSON.parse(localStorage.getItem(STORAGE_KEYS.OR_PHI) ?? '{}') }; } catch { /* empty */ }
  const purged = purgeOldPhi(store, todayIso);
  saveOrPhi(purged);
  return purged;
}

export function saveOrPhi(store: OrPhiStore): void {
  if (!Object.keys(store.tags).length && !Object.keys(store.include).length) localStorage.removeItem(STORAGE_KEYS.OR_PHI);
  else localStorage.setItem(STORAGE_KEYS.OR_PHI, JSON.stringify(store));
}

/** Remember these cases' initials and MRNs for the day and switch them on in its email. */
export function tagCases(store: OrPhiStore, dateIso: string, cases: PastedCase[]): OrPhiStore {
  const tags = { ...(store.tags[dateIso] ?? {}) };
  const seen = new Map<string, Set<string>>();
  for (const c of cases) if (c.initials || c.mrn) seen.set(caseLine(c), (seen.get(caseLine(c)) ?? new Set()).add([c.initials, c.mrn].filter(Boolean).join(' ')));
  // Two rooms can run the same procedure at the same time: say both rather than put one patient on both lines.
  for (const [line, who] of seen) tags[line] = who.size > 1 ? `${[...who].join(' or ')}, check the room` : [...who][0];
  return { tags: { ...store.tags, [dateIso]: tags }, include: { ...store.include, [dateIso]: true } };
}

/** Add "— JD 1234567" after each tagged case line, when that day is set to include them. */
export function withPhi(email: string, dateIso: string, store: OrPhiStore): string {
  if (!store.include[dateIso]) return email;
  const tags = store.tags[dateIso] ?? {};
  return email.split('\n').map((l) => {
    const t = l.trim().replace(/^[-*•]\s*/, '');
    return tags[t] ? `${l} — ${tags[t]}` : l;
  }).join('\n');
}

/**
 * The same for the whole-week email: each day's initials and MRNs go only under
 * that day's heading ("Tuesday, 1/5"). Two days often have the same case line.
 */
export function withPhiWeek(email: string, dates: string[], store: OrPhiStore): string {
  const headings = new Map(dates.map((d) => [
    `${new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}, ${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`, d,
  ]));
  let day: string | null = null;
  return email.split('\n').map((l) => {
    day = headings.get(l) ?? day;
    return day ? withPhi(l, day, store) : l;
  }).join('\n');
}
