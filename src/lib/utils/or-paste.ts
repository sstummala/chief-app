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
import { militaryLine, militaryTime, readableCase, readableLine, startsWithPrint } from './case-wording';
import { VOCABULARY } from './gyn-words';
import { sameName } from './master-schedule';
import { attendingsOf, type AssignmentBlock } from './schedule-builder';
import { STORAGE_KEYS } from './storage-keys';

/** What `unsure` says when the row names no room. */
export const NO_ROOM = 'no OR listed';

export interface PastedCase {
  room: string;
  surgeon?: string;
  time?: string;
  procedure: string;
  initials?: string;
  mrn?: string;
  /** Copied text only: what could not be told for sure. Never saved. */
  unsure?: string[];
}

/** Words of a status or a time that can stand right in front of an OR: never a part of its name. */
const NOT_A_PLACE = `AM PM OR Sch Sched Scheduled Unscheduled Confirmed Unconfirmed Posted Canceled Cancelled Arrived Not Yet Completed Complete In Out Room Recovery Progress Holding Hold Pre-Op PreOp Pre Op Post Post-Op PostOp PACU Phase Ready
  Started Start Setup Set Up Case Cases Finish Finished Closing Closed Procedure Incision Anesthesia Waiting Transport Called Sent Checked Wheels Patient Delayed Follow To Done Prep Discharged Elective Urgent Emergent Inpatient Outpatient Surgery`
  .split(/\s+/).flatMap((w) => [w, w.toUpperCase()]).join('|');
/** "KFK OR 02", "Area E OR 5", "L&D OR 1", "OR 12B". A status or half of a time in front is not part of the place. */
export const ROOM = new RegExp(String.raw`(?<!-)\b((?:(?!(?:${NOT_A_PLACE})\b)[A-Z][A-Za-z]{0,5}\s+)?(?:(?!(?:${NOT_A_PLACE})\b)(?:L&D|[A-Z][A-Za-z]{0,11})\s+)?OR\s*0?\d{1,2}[A-Z]?)\b`);
const DATES = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b/gi;
export const TIME = /\b((?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[AP]M)?|(?:[01]\d|2[0-3])[0-5]\d)\b/i;
const MRN = /\b(?:MRN[:#\s]*)?(\d{7,10})\b/i;
// "Doe, Jane" / "Doe, Jane A": both parts in mixed case (procedure shorthand like "TLH, BS" is capitals).
const PATIENT = /\b([A-Z][a-z'’-]+(?:[A-Z][a-z'’-]+)*),\s*([A-Z][a-z'’-]+(?:[A-Z][a-z'’-]+)*)(?:\s+[A-Z]\.?(?![A-Za-z]))?/;
const SURNAME = String.raw`((?:(?:Van|Von|De|Del|La|Le|Da|Di|Dos|Du|El|Al|St\.?|Mac|San|Santa|Der|Den)\s+)*[A-Z][A-Za-z'’-]+)`;
const SURGEON = new RegExp(String.raw`(?:\bDr\.?\s+${SURNAME})|(?:\b${SURNAME},\s*[A-Z][A-Za-z'’-]+(?:\s+[A-Z]\.?(?![A-Za-z]))?,?\s+(?:MD|DO)\b)|(?:surgeon:?\s*${SURNAME})`);
export const PROCEDURE_HINT = /\b(?:lsc|laparoscop|hyst|tlh|tah|tvh|bso|uso|bs\b|d&c|d&e|ablation|biopsy|debulk|staging|repair|tvt|sling|iud|leep|cone|excision|resection|cyst|myom|exam under|eua|robotic|ra-|xl\b|ex lap|cerclage|cesarean|c-section|removal|placement|insertion|coniz|dilat|curettage|evacuation|marsupial|exenterat|reduction|injection|mesh|fistula|septum|lymph node|transection|trachel|brachy|tandem|stimulator|washout|debridement|drainage|incision|laceration)|\b[a-z-]*(?:ectomy|otomy|ostomy|plasty|scopy|rrhaphy|pexy|cleisis|centesis|suspension)\b/i;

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

/** A word of the field. Nobody's first name is one ("DEHISCENCE, ABDOMEN"), but a surname can be ("Hood, Jane"). */
const known = (w: string) => w.toLowerCase().split(/[^a-z]+/).every((p) => VOCABULARY.has(p) || VOCABULARY.has(p.replace(/s$/, '')));

/** "ANESTHESIA, PEDIATRIC": a long word of the field is nobody's surname, whatever comes after the comma. */
const fieldWord = (w: string) => w.length >= 6 && known(w);

/**
 * "Doe, Jane" matches that are really procedure words ("Cystoscopy, Hysteroscopy")
 * are not patients. `loose` also has "LIGATION, HULKA": never taken out, only worth a look.
 */
function patientMatches(text: string, loose = false): RegExpMatchArray[] {
  return [
    ...[...text.matchAll(new RegExp(PATIENT, 'g'))].filter((m) => mixedName(m[1]) && mixedName(m[2])),
    ...[...text.matchAll(new RegExp(PATIENT_CAPS, 'g'))].filter((m) => capsName(m[1]) && capsName(m[2])),
  ].filter((m) => !known(m[2]) && (loose || !fieldWord(m[1]))).sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
}

/**
 * The whole of a "Last, First" match: also the words before it in a surname of
 * several ("De La Cruz, Maria", "Garcia Lopez, Maria") and a second first name
 * ("Doe, Mary Ann"). Removing a word too many is safer than leaving a name.
 */
function wholeName(text: string, m: RegExpMatchArray): string {
  const caps = m[1] === m[1].toUpperCase();
  const isName = (w: string) => PARTICLE.test(w) || !known(w) && (caps ? /^[A-Z][A-Z'’-]+$/.test(w) && capsName(w) : /^(?:[A-Z][a-z'’-]+)+$/.test(w) && mixedName(w));
  let start = m.index ?? 0;
  let end = start + m[0].length;
  for (let before; (before = text.slice(0, start).match(/([A-Za-z.'’-]+)[ ]+$/)) && isName(before[1]);) start -= before[0].length;
  const after = text.slice(end).match(/^[ ]+([A-Za-z'’-]+)(?![A-Za-z])/);
  if (after && !PARTICLE.test(after[1]) && isName(after[1])) {
    end += after[0].length;
    end += text.slice(end).match(/^[ ]+[A-Z]\.?(?![A-Za-z])(?!&)/)?.[0].length ?? 0; // "Doe, Mary Kate L"
  }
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

/** The first thing in the text that reads like a person's name. */
export const patientIn = (text: string): string | undefined => patientMatches(text)[0]?.[0];

/**
 * A copied row without tabs: "Doe, Mary Kate L  40 y.o. F  1234567  LEEP". From
 * the name to the age and record number after it is all the patient's.
 */
function withoutPatientColumns(line: string): string {
  for (const m of patientMatches(line)) {
    const from = m.index ?? 0;
    const rest = line.slice(from + m[0].length);
    const until = [...rest.matchAll(new RegExp(`${AGE.source}(?:\\s*\\/?\\s*(?:male|female|[MF])\\b)?|${MRN.source}`, 'gi'))].filter((x) => x.index < 60 && !PROCEDURE_HINT.test(rest.slice(0, x.index))).at(-1);
    if (until && !/\b(MD|DO)\b/.test(rest.slice(0, until.index))) {
      const name = wholeName(line, m);
      return `${line.slice(0, Math.min(from, line.indexOf(name)))} ${rest.slice(until.index + until[0].length)}`;
    }
  }
  return line;
}

/** Is the first word of this name one of the field, or in the same capitals as the rest? */
function startsAsOperation(name: string): boolean {
  const first = name.match(/[A-Za-z][A-Za-z'’-]+/)?.[0] ?? '';
  return !first || known(first) || PROCEDURE_HINT.test(first) || PLAIN_WORD.test(first) || (first === first.toUpperCase() && !/[a-z]{3}/.test(name));
}

/** The attending ends a copied row without tabs: what follows is the department ("Quill, Anna, MD HCH MAIN OR"). */
function withoutDepartment(line: string): string {
  const m = line.match(SURGEON);
  if (!m) return line;
  const before = line.slice(0, m.index);
  return PROCEDURE_HINT.test(before) ? before : line.replace(SURGEON, '');
}

/** "Phase II" of recovery is a status: its number is no part of the OR after it. */
export const PHASE = /\bPhase\s*(?:[Il1|]{1,3}|[23])(?![A-Za-z0-9])/gi;

/** Strip anything that could identify a patient from a procedure line. */
export function scrubProcedure(text: string): string {
  for (const name of patientMatches(text).map((m) => wholeName(text, m))) text = text.replace(name, '');
  return withoutNumbers(text);
}

/**
 * The same for the Procedure cell of a row whose patient is known: only that
 * name goes. Another "WORD, WORD" the app doesn't know ("LIGATION, HULKA") is
 * far more likely an operation, so it stays and `odd` says to check it.
 */
export function scrubKnown(text: string, patient: string): { value: string; odd: boolean } {
  const [last, first] = patient.split(',').map((p) => p.replace(/[^A-Za-z'’. -]/g, ' ').trim());
  if (!last || !first) { const value = scrubProcedure(text); return { value, odd: value !== withoutNumbers(text) }; }
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const given = esc(first.split(/\s+/)[0]);
  const left = text
    .replace(new RegExp(`\\b${esc(last)}\\s*[,.;]?\\s*${esc(first)}(?![A-Za-z])|\\b${esc(last)}\\s*[,.;]?\\s*${given}(?![A-Za-z])|\\b${given}\\s+${esc(last)}(?![A-Za-z])`, 'gi'), '');
  return { value: withoutNumbers(left), odd: patientMatches(left, true).length > 0 };
}

function withoutNumbers(text: string): string {
  return clean(text
    // Record, visit and case numbers. A procedure code has five digits.
    .replace(/\b[A-Z]{0,2}\d{6,}\b/g, '')
    .replace(/\b(?:MRN|CSN|DOB)\b[:#\s]*/gi, '')
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, '')
    .replace(new RegExp(`${AGE.source}\\s*(?:(?:[MF]|male|female)\\b)?`, 'gi'), '')
    .replace(/\b\d{1,3}\s*y\b\s*(?:[MF]\b)?/gi, '')
    .replace(/\(\s*\)/g, ''));
}

/** "St. Claire, Mary" → "MS". Without a comma the reader may have taken it for a dot: `sure` is false. */
export function initialsOf(text: string): { value: string; sure: boolean } {
  const m = text.match(/^\W*([A-Za-z][A-Za-z'’ .-]*?)\s*,\s*([A-Za-z])/);
  const n = m ?? text.match(/^\W*([A-Za-z][A-Za-z'’ -]*?)\s*[.;]\s*([A-Za-z])/);
  return { value: n ? `${n[2]}${n[1][0]}`.toUpperCase() : '', sure: !!m };
}

const STATUS = /^(?:un)?(?:scheduled|confirmed|sched|cancell?ed|arrived|completed|in progress|pre-?op|posted|ready)\b/i;
/** Every status word in front of the operation in a copied row without tabs: "In Room", "Phase II", "Closing". */
const STATUSES = /^\W*(?:(?:(?:un)?(?:scheduled|confirmed)|sched|cancell?ed|not\s+(?:yet\s+)?arrived|arrived|completed?|posted|ready|checked in|pre-?op|post-?op|phase(?:\s*(?:i{1,3}|[1-3]))?|closing|pacu|holding|in\s+(?:room|or|recovery|progress|pre-?op|pacu|holding|phase)|recovery|started|delayed|on\s+hold|in\s+transport|transport|set-?up|case\s+(?:start(?:ed)?|finish(?:ed)?))(?![A-Za-z-])\W*)+/i;
const CANCELED = /\bcancell?ed\b/i;

export interface OrPaste {
  cases: PastedCase[];
  /** Cases Epic lists as canceled: left out. */
  canceled: PastedCase[];
  /** Lines that look like a case (a time or a record number) but have no procedure that could be made out. On screen only: they can name a patient. */
  unread: string[];
}

/** How much of a cell is words of the field, 0 to 1: tells the Procedure column from Notes. */
function fieldShare(cell: string): number {
  const words = cell.split(/[^A-Za-z&]+/).filter((w) => w.length > 1);
  return words.length ? words.filter((w) => VOCABULARY.has(w.toLowerCase()) || PROCEDURE_HINT.test(w) || PLAIN_WORD.test(w)).length / words.length : 0;
}

/** Another service's surgeon in the Notes ("+ Uro co-surgeon Dr. Wells") is neither the attending nor the operation. */
const CO_SURGEON = /\+?[ ]*(?:\b(?:uro(?:logy|gyn)?|gu|crs|colorectal|gyn[ ]?onc|onc|gen(?:eral)?(?:[ ]surgery)?|plastics?|vascular)[ ]+)?\bco-?[ ]?surgeon\b:?(?:[ ]+Dr\.?[ ]+[A-Z][A-Za-z'’-]+)?/gi;
/** What people write in Notes that sounds like a part of an operation. */
const NOTE = /^\W*(?:(?:da vinci |xi )?robot(?:[ #]*\d+)?|(?:possible |poss |needs? )?frozen(?: sections?)?|block time.*|.*\binterpreter\b.*|.*\ballerg(?:y|ies|ic)\b.*|needs?\b.*|.*\bobs\b.*|.*\bconsent\b.*)\W*$/i;

/** What is left of a copied row once the time, room, patient and people are taken out. */
function otherCell(cells: string[]): string | undefined {
  return cells.filter((c) => /[A-Za-z]{3}/.test(c) && !ROOM.test(c) && !STATUS.test(c) && !new RegExp(`^${TIME.source}$`, 'i').test(c) && !AGE.test(c)
    && !/\b(MD|DO)\b|^Dr\b/.test(c) && !/^[A-Za-z][A-Za-z'’. -]*,\s*[A-Z][a-z'’-]+( [A-Z]\.?)?$/.test(c) && scrubProcedure(c)).sort((a, b) => b.length - a.length)[0];
}

type CopiedColumn = 'procedure' | 'patient' | 'surgeon';
const COLUMN: Record<CopiedColumn, RegExp> = { procedure: /^proc(edures?)?\b.{0,12}$/i, patient: /^(patient|name)\b.{0,8}$/i, surgeon: /^(provider|surgeon|attending|primary surgeon)\b.{0,14}$/i };

const HEADING_CELL = /^(time|patient|mrn|room|status|surgeon|provider|attending)/i;
const isHeading = (cells: string[]) => cells.length > 2 && cells.some((c) => COLUMN.procedure.test(c.trim())) && cells.some((c) => HEADING_CELL.test(c.trim())) && !MRN.test(cells.join(' '));
const ONLY_TIME = new RegExp(`^(?:${TIME.source.replace(/\\b/g, '')}|TF|TBD|to follow)$`, 'i');

/**
 * One line per case. A cell on two lines in Epic ("Scheduled" over "KFK OR 04",
 * the department under the attending) can copy as a line break inside the row.
 */
function wholeRows(text: string): string[] {
  // Excel puts quotes around such a cell.
  const lines = text.replace(/\r\n?/g, '\n')
    .replace(/(^|\t)"((?:[^"]|"")*)"(?=\t|\n|$)/gm, (_, before: string, cell: string) => before + cell.replace(/""/g, '"').replace(/\s*\n\s*/g, ' '))
    .split('\n');
  const startsRow = (l: string) => l.split('\t').some((c) => ONLY_TIME.test(c.trim()));
  const heading = lines.find((l) => isHeading(l.split('\t')));
  const broken = lines.some((l) => MRN.test(l) && !TIME.test(l.replace(MRN, ' '))) && lines.some((l) => startsRow(l) && !MRN.test(l));
  if (!broken) return lines;
  const rows: string[] = [];
  let open = false;
  const anyTab = lines.some((l) => l.includes('\t'));
  for (const l of lines) {
    if (l === heading) { rows.push(l); open = false; continue; }
    // A second MRN is another case, whatever its row starts with.
    if (startsRow(l) || !open || (MRN.test(l) && MRN.test(rows.at(-1)!))) { rows.push(l); open = startsRow(l) || (!!heading && l.includes('\t')); continue; }
    if (!l.trim() && !l.includes('\t')) continue;
    // Without tabs, each line was a cell of its own.
    rows[rows.length - 1] += (anyTab ? ' ' : '\t') + l;
  }
  return rows;
}

export function readOrPaste(text: string): OrPaste {
  const out: OrPaste = { cases: [], canceled: [], unread: [] };
  let room = '';
  /** Which copied column is which, from the row of column names. */
  let columns: Partial<Record<CopiedColumn, number>> = {};
  const split = (raw: string) => raw.split('\t').map((c) => c.trim());
  const isCase = (line: string, cells: number) => MRN.test(line) || (TIME.test(line) && cells > 2);
  const lines = wholeRows(text).map((raw) => raw.replace(DATES, ' ').replace(PHASE, 'Phase'));
  const rows = lines.map((raw) => raw.replace(CO_SURGEON, ' '));
  // No column names: the procedure is the column with the most words of the field over all the rows, not a long note in one of them.
  const share = new Map<number, number>();
  for (const all of rows.map(split)) if (all.length > 2 && isCase(all.join(' '), all.filter(Boolean).length)) all.forEach((c, i) => share.set(i, (share.get(i) ?? 0) + (otherCell([c]) ? fieldShare(c) : 0)));
  const best = [...share].sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] > 0) columns = { procedure: best[0] };
  let hasNames = false;

  for (const [n, raw] of rows.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const all = split(raw);
    const cells = all.length > 1 ? all.filter(Boolean) : [line];
    const find = (re: RegExp) => all.findIndex((c) => re.test(c));
    if (isHeading(all)) {
      columns = Object.fromEntries((Object.keys(COLUMN) as CopiedColumn[]).map((k) => [k, find(COLUMN[k])]).filter(([, i]) => (i as number) >= 0));
      hasNames = true;
      continue;
    }
    // Cell by cell, so "7:30 AM" and "KFK OR 03" beside it don't run together.
    const roomHere = cells.map((c) => c.match(ROOM)?.[1]).find(Boolean)?.replace(/\s+/g, ' ');
    const time = cells.map((c) => c.replace(MRN, ' ').match(TIME)?.[1]).find(Boolean);
    const mrn = line.match(MRN)?.[1];
    const caseLike = isCase(line, cells.length);
    const inColumn = (k: CopiedColumn) => (all.length > 2 && columns[k] !== undefined ? all[columns[k]!] ?? '' : '');
    const unsure: string[] = [];
    // The columns can be off by one: a patient, an attending or a room is never the operation.
    let procCell = caseLike && /[A-Za-z]{2}|[A-Z]&[A-Z]/i.test(inColumn('procedure')) && (PROCEDURE_HINT.test(inColumn('procedure')) || otherCell([inColumn('procedure')])) ? inColumn('procedure') : undefined;
    // Without the empty cells the columns shift from row to row: a note is there ("Latex allergy") and the operation is beside it.
    const operation = procCell && caseLike && !PROCEDURE_HINT.test(procCell) && !fieldShare(procCell)
      ? cells.filter((c) => PROCEDURE_HINT.test(c) && !/\b(MD|DO)\b/.test(c)).sort((a, b) => fieldShare(b) - fieldShare(a))[0] : undefined;
    // No column names: Epic has the operation right before the attending, and a note before that.
    const by = hasNames || !caseLike || cells.length < 3 ? -1 : all.findIndex((c) => /^[^,\d]+,[^,\d]+,?\s+(MD|DO)\b/.test(c));
    const may = by < 0 ? [] : all.filter((c) => c && otherCell([c]));
    if (may.length) {
      const worth = (c: string) => (NOTE.test(c) ? -1 : Number(PROCEDURE_HINT.test(c)) + fieldShare(c));
      const beside = all[by - 1] ?? '';
      procCell = may.includes(beside) && worth(beside) > 0 ? beside : [...may].sort((a, b) => worth(b) - worth(a) || Number(b === beside) - Number(a === beside))[0];
      if (worth(procCell) <= 0) unsure.push('check the name, it may be a note');
      else if (procCell !== beside || may.some((c) => c !== procCell && !NOTE.test(c) && PROCEDURE_HINT.test(c))) unsure.push('check the name, another column could be the operation');
    } else if (operation) { procCell = operation; unsure.push('check the name, it is from another column'); }
    if (!procCell) {
      procCell = cells.filter((c) => PROCEDURE_HINT.test(c)).sort((a, b) => b.length - a.length)[0] ?? (caseLike && cells.length > 1 && !hasNames ? otherCell(cells) : undefined);
      if (procCell && caseLike && hasNames) unsure.push('the Procedure column is empty, this is from another one');
    }
    // A room on a line of its own is for the lines under it. One on a case is that case's only.
    if (!procCell) { if (caseLike || /^\d{1,2}:?\d{2}\b/.test(line)) out.unread.push(line); else if (roomHere) room = roomHere; continue; }

    const surgeonMatch = line.match(SURGEON);
    // In a cell of its own the surname is all of what comes before the comma: "Garcia Lopez, Ana, MD".
    const ownCell = cells.length > 1 ? cells.find((c) => /^[^,\d]+,[^,\d]+,?\s+(MD|DO)\b/.test(c)) : undefined;
    const provider = inColumn('surgeon').replace(/\b(MD|DO|Dr)\b\.?/g, ' ').trim();
    const surgeon = ownCell ? ownCell.split(',')[0].trim()
      : surgeonMatch ? (surgeonMatch[1] ?? surgeonMatch[2] ?? surgeonMatch[3])
        : provider ? (provider.includes(',') ? provider.split(',')[0].trim() : provider.split(/\s+/).pop()) : undefined;
    // The patient: a "Last, First" that is not the surgeon.
    let initials: string | undefined;
    let patient = '';
    for (const m of patientMatches(line)) {
      // With "MD" to go by, a patient who shares the attending's surname is still the patient.
      if (surgeon && !ownCell && !surgeonMatch && (m[1] === surgeon || surgeon.endsWith(` ${m[1]}`))) continue;
      if (/\b(MD|DO)\b/.test(line.slice(m.index ?? 0, (m.index ?? 0) + m[0].length + 6))) continue;
      const cell = cells.length > 1 ? cells.find((c) => c.includes(m[0])) : undefined;
      if (cell && cell === procCell && cells.length > 2) continue;
      let from = m.index ?? 0;
      for (let before; (before = line.slice(0, from).match(/([A-Za-z.]+)[ ]+$/)) && PARTICLE.test(before[1]);) from -= before[0].length;
      const own = cell && !/\d/.test(cell.slice(0, cell.indexOf(m[0]))) ? initialsOf(cell) : null;
      initials = own?.sure ? own.value : initialsOf(line.slice(from)).value;
      if (cell && cell !== procCell) patient = cell.replace(/\d.*$/, '');
      break;
    }
    if (!initials && inColumn('patient').includes(',')) { patient = inColumn('patient').replace(/\d.*$/, ''); initials = initialsOf(patient).value || undefined; }
    let procedure = (cells.length === 1 ? withoutPatientColumns(procCell) : procCell).replace(ROOM, '');
    procedure = cells.length === 1 ? withoutDepartment(procedure.replace(TIME, '')).replace(STATUSES, '')
      // A cell can hold more than the procedure: "KFK OR 02 0730 Doe, Jane TLH".
      : procedure.replace(new RegExp(`^\\W*${TIME.source}`, 'i'), '').replace(SURGEON, '');
    // Without tabs the patient's columns are out already, or their name is the one thing to take out here: anything more may be the operation.
    const names = patientMatches(procedure).length;
    const maybe = patientMatches(procedure, true).length > names;
    const taken = cells.length === 1 && procCell !== withoutPatientColumns(procCell);
    const scrubbed = cells.length > 1 && patient ? scrubKnown(procedure, patient) : { value: scrubProcedure(procedure), odd: names > (cells.length > 1 || taken ? 0 : 1) };
    procedure = cells.length === 1 ? scrubbed.value.replace(STATUSES, '').trim() : scrubbed.value;
    if (!procedure) { if (caseLike) out.unread.push(line); continue; }
    // "Anesthesia Start LEEP, CERVIX": a word of the row that isn't the operation's ("latex allergy COLPOCLEISIS").
    if (cells.length === 1 && (raw !== lines[n] || !startsAsOperation(procedure) || /^[A-Z][a-z]+\b.*\b[A-Z]{4,}/.test(procedure))) unsure.push('check the start of the name');
    if (scrubbed.odd) unsure.push(cells.length > 1 && patient ? 'check that no person is named in the procedure' : 'check the name, words that looked like a person were taken out');
    else if (maybe) unsure.push('check that no person is named in the procedure');
    if (/^\d{1,2}:\d\d\s*AM$/i.test(time ?? '') && parseInt(time!) % 12 < 6) unsure.push('check the time');
    if (/^[1-5]:\d\d$/.test(time ?? '')) unsure.push('check the time, morning or afternoon');
    if (caseLike && !time) unsure.push('no time');
    if (caseLike && !surgeon) unsure.push('no attending');
    const where = roomHere ?? room;
    if (!where) unsure.push(NO_ROOM);
    const found: PastedCase = { room: where || 'OR', surgeon, time, procedure, ...(initials ? { initials } : {}), ...(mrn ? { mrn } : {}), ...(unsure.length ? { unsure } : {}) };
    (CANCELED.test(line) ? out.canceled : out.cases).push(found);
  }
  // "Il UUH OR 07" beside "UUH OR 07": something in front was taken for a part of the place.
  const all = [...new Set(out.cases.map((c) => c.room))];
  // "Setup UUH OR 07": a status the app doesn't know, unless the place is an area ("Area E").
  for (const c of out.cases) if (all.some((r) => longerPlace(placeOf(c.room), placeOf(r))) || /^(?!Area\b)[A-Z][a-z]+\s+[A-Z]{2,}$/.test(placeOf(c.room))) c.unsure = [...(c.unsure ?? []), 'check the OR'];
  return out;
}

/** "KFK OR 02" → "KFK". */
export const placeOf = (room: string): string => room.replace(/\s*\bOR\s*\d+[A-Z]?$/, '').trim();
/** "Il UUH" is "UUH" with something in front. */
export const longerPlace = (p: string, q: string): boolean => !!q && p.endsWith(` ${q}`);

export const parseOrPaste = (text: string): PastedCase[] => readOrPaste(text).cases;

/** "KFK OR 2" and "KFK OR 02" are one room, and so are "OR 3" and "03". */
const roomKey = (room: string | undefined) => (room ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/\b0+(?=\d)/g, '').replace(/^or (?=\d)/, '').trim();

/** The case line as it is saved and printed: time and procedure in normal wording, nothing else. */
export function caseLine(c: PastedCase): string {
  return [c.time && militaryTime(c.time), readableCase(c.procedure)].filter(Boolean).join(' ');
}
/** A plan saved in Epic's capitals reads as one saved now, so the same case is found in it. */
const worded = (or: AssignmentBlock[]): AssignmentBlock[] => or.map((b) => (b.cases ? { ...b, cases: b.cases.map((l) => readableLine(l, attendingsOf(b))) } : b));

/** "1300 LEEP (Marsh)" → "1300 LEEP", for the attendings of that room. */
function withoutAttending(line: string, attendings: string[]): string {
  const who = attendings.find((a) => line.endsWith(` (${a})`));
  return who ? line.slice(0, -who.length - 3) : line;
}

const withoutTime = (line: string) => line.replace(/^\s*\d{1,2}:?\d{2}\s*([AP]M\b)?[\s:-]*/i, '');
/** Minutes after midnight, from "7:30 AM", "0730" or "07:30" at the start of a line. */
export const minutesOf = (line: string): number | null => {
  const m = line.match(/^\s*(\d{1,2}):?(\d{2})\b\s*(?:([AP])M\b)?/i);
  if (!m) return null;
  const hour = Number(m[1]);
  return (m[3] ? (hour % 12) + (/p/i.test(m[3]) ? 12 : 0) : hour) * 60 + Number(m[2]);
};

/** In the order they run, when every line has its time. */
function inOrder(lines: string[]): string[] {
  const kept = lines.filter((l) => l.trim());
  return kept.every((l) => minutesOf(l) !== null) ? kept.sort((x, y) => minutesOf(x)! - minutesOf(y)!) : kept;
}

/**
 * An OR is listed once a day. Two blocks with cases in one room become one
 * ("Ortega / Hsu OR", each line ending in whose it is); with `dropEmpty`, a
 * block without cases goes when another one has the room.
 */
function oneBlockPerRoom<T extends AssignmentBlock & { cases: string[] }>(blocks: T[], dropEmpty: boolean): T[] {
  const out: T[] = [];
  const hasCases = (b: T) => b.cases.some((l) => l.trim());
  const join = (...texts: (string | undefined)[]) => [...new Set(texts.map((t) => t?.trim()).filter(Boolean))].join('; ') || undefined;
  for (const b of blocks) {
    const at = /\d/.test(b.room ?? '') ? out.findIndex((x) => roomKey(x.room) === roomKey(b.room) && (hasCases(x) && hasCases(b) || (dropEmpty && hasCases(x) !== hasCases(b)))) : -1;
    if (at < 0) { out.push(b); continue; }
    const first = out[at];
    if (!hasCases(first) || !hasCases(b)) {
      const [stays, goes] = hasCases(first) ? [first, b] : [b, first];
      out[at] = { ...stays, note: join(stays.note, goes.note) };
      continue;
    }
    const names = [...attendingsOf(first), ...attendingsOf(b)].filter((n, i, all) => all.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
    const lines = [first, b].flatMap((x) => {
      const whose = attendingsOf(x);
      return x.cases.filter((l) => l.trim()).map((l) => (names.length > 1 && whose.length === 1 ? `${withoutAttending(l.trim(), whose)} (${whose[0]})` : l.trim()));
    });
    out[at] = {
      ...first, label: names.length ? `${names.join(' / ')} OR` : first.label, note: join(first.note, b.note),
      residentIds: [...new Set([...first.residentIds, ...b.residentIds])], cases: inOrder([...new Set(lines)]),
    };
  }
  return out;
}

/**
 * The day's rooms with these cases added: to the same room, else to the
 * surgeon's room-less one, else a new one. A case already there is not
 * repeated; one already in that room at that time ("0730: TLH" from a weekly
 * email) becomes Epic's line.
 *
 * Epic says whose room it is (2026-12-26): a room carried over from another day
 * with no cases of its own takes today's attending, and a room two attendings
 * share names both, with each case saying whose it is.
 */
export function addCases(or: AssignmentBlock[], cases: PastedCase[], replace = false): AssignmentBlock[] {
  or = worded(or);
  const key = roomKey;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const gone = new Set(replace ? casesNotIn(or, cases).map((g) => g.id) : []);
  const had = new Set(or.filter((b) => (b.cases ?? []).some((l) => l.trim())).map((b) => b.id));
  const out = oneBlockPerRoom(or.map((b) => ({ ...b, cases: (b.cases ?? []).filter((_, i) => !gone.has(`${b.id}|${i}`)) })), false);
  /** Had cases, and Epic now has none there. */
  const emptied = new Set(out.filter((b) => !b.cases.length && had.has(b.id)));
  const before = new Map(out.map((b) => [b, { lines: [...b.cases], attendings: attendingsOf(b) }]));
  const changed = new Set<(typeof out)[number]>();
  for (const c of cases) {
    const theirs = (x: (typeof out)[number]) => !!c.surgeon && attendingsOf(x).some((a) => same(a, c.surgeon!));
    const empty = (x: (typeof out)[number]) => !x.cases.some((l) => l.trim());
    // "OR" is a case without a room: it only goes with its own attending.
    const here = out.filter((x) => key(x.room) === key(c.room) && (/\d/.test(c.room) || theirs(x)));
    // This room as it is, else the attending's own block without cases (they moved room, and their team goes along),
    // else this room when whoever had it isn't operating somewhere else today.
    let b: (typeof out)[number] | undefined = here.find((x) => theirs(x) || !empty(x) || !c.surgeon)
      ?? out.find((x) => theirs(x) && empty(x))
      ?? here.find((x) => !attendingsOf(x).some((a) => {
        const theirCases = cases.filter((o) => o.surgeon && same(o.surgeon, a));
        return theirCases.length > 0 && !theirCases.some((o) => key(o.room) === key(c.room));
      }))
      ?? (c.surgeon ? out.find((x) => !x.room && x.label.toLowerCase().includes(c.surgeon!.toLowerCase())) : undefined);
    if (b && b.room && key(b.room) !== key(c.room)) { b.room = c.room; delete b.site; }
    if (!b) {
      b = { id: crypto.randomUUID(), label: c.surgeon ? `${c.surgeon} OR` : 'OR', room: c.room, residentIds: [], cases: [] };
      out.push(b);
    }
    b.room = b.room ?? c.room;
    const names = attendingsOf(b);
    if (c.surgeon && !names.some((a) => same(a, c.surgeon!))) {
      const shared = !empty(b);
      // A second attending: the lines so far were the first one's.
      if (shared && names.length === 1) b.cases = b.cases.map((l) => (l.trim() ? `${l} (${names[0]})` : l));
      b.label = `${(shared ? [...names, c.surgeon] : [c.surgeon]).join(' / ')} OR`;
    }
    const whose = attendingsOf(b);
    const plainLine = caseLine(c);
    const line = whose.length > 1 && c.surgeon ? `${plainLine} (${whose.find((a) => same(a, c.surgeon!)) ?? c.surgeon})` : plainLine;
    changed.add(b);
    if (b.cases.some((l) => withoutAttending(l, whose) === plainLine && (whose.length < 2 || l === line || l === plainLine))) continue;
    // The same case written another way before. Another operation at that time stays: she is asked about it (casesNotIn).
    const old = before.get(b);
    const was = /\d/.test(c.room) ? old?.lines.find((l) => sameCase(l, old.attendings, c, true)) : undefined;
    const earlier = was === undefined ? -1 : b.cases.findIndex((l) => withoutAttending(l, whose) === withoutAttending(was, whose));
    if (earlier >= 0) b.cases[earlier] = line;
    else b.cases.push(line);
  }
  for (const b of changed) {
    b.cases = inOrder(b.cases);
    // Whoever had this room on another day, or only a case that is gone, isn't in it now.
    const whose = attendingsOf(b);
    const by = b.cases.filter((l) => l.trim()).map((l) => whose.find((a) => l.trim().endsWith(` (${a})`)));
    const left = whose.filter((a) => by.includes(a));
    if (whose.length < 2 || !by.every(Boolean) || left.length === whose.length) continue;
    b.label = `${left.join(' / ')} OR`;
    if (left.length === 1) b.cases = b.cases.map((l) => withoutAttending(l, left));
  }
  return oneBlockPerRoom(out, true).filter((b) => b.cases.length || !emptied.has(b)).sort((a, b) => Number(!a.room) - Number(!b.room) || (a.room ?? '').localeCompare(b.room ?? '', undefined, { numeric: true }));
}

const SHORT: Record<string, RegExp> = {
  tlh: /hyst/, rtlh: /hyst/, tah: /hyst/, tvh: /hyst/, lavh: /hyst/, lsh: /hyst/, hyst: /hysterect/, bs: /salping/, bso: /oophor|salping/, uso: /oophor|salping/, lsc: /laparosc/, hsc: /hysterosc/,
  'd&c': /curettage/, 'd&e': /evacuation/, eua: /exam|eua/, xl: /laparotom/, exlap: /laparotom/, cysto: /cystosc/, ckc: /coniz|cone/, ra: /robot/,
};
/** One operation written two ways: the same, cut short, or shorthand from a team email ("TLH" for a laparoscopic hysterectomy). */
function alike(a: string, b: string): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/(\.{2,}|…)/g, '').replace(/[^a-z0-9&]/g, '');
  const [x, y] = [flat(a), flat(b)];
  if (!x || !y || x.startsWith(y) || y.startsWith(x) || startsWithPrint(a, b) || startsWithPrint(b, a)) return true;
  const fits = (short: string, long: string) => {
    const words = short.toLowerCase().replace(/ex lap/g, 'exlap').split(/[^a-z0-9&]+/).filter((w) => w.length > 1);
    const full = long.toLowerCase();
    return words.length > 0 && words.length <= 5 && words.some((w) => w in SHORT) && words.filter((w) => SHORT[w]?.test(full) || full.includes(w.slice(0, 6))).length >= Math.ceil(words.length / 2);
  };
  return fits(a, b) || fits(b, a);
}
/** Is this saved line that case? Same time, the operation can be the same one, and no other attending. */
function sameCase(line: string, attendings: string[], c: PastedCase, room: boolean): boolean {
  const plain = withoutAttending(line.trim(), attendings);
  const whose = attendings.find((a) => line.trim().endsWith(` (${a})`)) ?? (attendings.length === 1 ? attendings[0] : undefined);
  // Another attending, but the same time and the very same operation in this room: the case changed hands.
  if (whose && c.surgeon && whose.toLowerCase() !== c.surgeon.toLowerCase()) return room && plain === caseLine(c);
  if (plain === caseLine(c)) return true;
  const at = minutesOf(plain);
  return at !== null && at === minutesOf(caseLine(c)) && alike(withoutTime(plain), c.procedure);
}

/**
 * Epic cut a name off that this day already has in full: the same OR and time,
 * the same attending, and a name that starts the same way. The full one stays,
 * so an updated list doesn't undo what she completed.
 */
export function savedName(or: AssignmentBlock[], c: PastedCase): string | null {
  if (!/(\.{2,}|…)\W*$/.test(c.procedure) || !/\d/.test(c.room) || !c.time) return null;
  const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9&]/g, '');
  const start = flat(c.procedure);
  if (start.length < 4) return null;
  const names = new Set<string>();
  for (const b of worded(or)) {
    if (!b.room || roomKey(b.room) !== roomKey(c.room)) continue;
    const whose = attendingsOf(b);
    for (const l of b.cases ?? []) {
      const by = whose.find((a) => l.trim().endsWith(` (${a})`)) ?? (whose.length === 1 ? whose[0] : undefined);
      const line = withoutAttending(l.trim(), whose);
      if (minutesOf(line) !== minutesOf(caseLine(c)) || (by && c.surgeon && by.toLowerCase() !== c.surgeon.toLowerCase())) continue;
      const name = withoutTime(line);
      if (!/(\.{2,}|…)\W*$/.test(name) && startsWithPrint(name, c.procedure) && flat(name) !== start) names.add(name);
    }
  }
  return names.size === 1 ? [...names][0] : null;
}
/** The OR she already gave a case that Epic lists without one: same time, operation and attending, in one room only. */
export function savedRoom(or: AssignmentBlock[], c: PastedCase): string | null {
  if (/\d/.test(c.room) || !c.time) return null;
  const rooms = new Set(worded(or).filter((b) => /\d/.test(b.room ?? '') && (b.cases ?? []).some((l) => sameCase(l.trim(), attendingsOf(b), c, false))).map((b) => b.room!));
  return rooms.size === 1 ? [...rooms][0] : null;
}
/** Cases as the day already has them: the full name of one Epic cut off, the OR of one listed without. */
export const withSavedNames = (or: AssignmentBlock[], found: PastedCase[]): PastedCase[] => found.map((c) => { const room = savedRoom(or, c); return room ? { ...c, room } : c; }).map((c) => { const name = savedName(or, c); return name ? { ...c, procedure: name } : c; });

/** The day's cases that are not in this list: canceled, moved to another time or room, or never on it. */
export function casesNotIn(or: AssignmentBlock[], cases: PastedCase[]): { id: string; room: string; line: string }[] {
  return worded(or).flatMap((b) => (b.cases ?? []).map((line, i) => ({ id: `${b.id}|${i}`, room: b.room ?? b.label, line: line.trim(), b })))
    .filter(({ line, b }) => line && !cases.some((c) => (!b.room || roomKey(c.room) === roomKey(b.room)) && sameCase(line, attendingsOf(b), c, !!b.room && /\d/.test(c.room))))
    .map(({ id, room, line }) => ({ id, room, line }));
}

// ── Initials + MRN, this browser only ───────────────────────────────────────

export interface OrPhiStore {
  /** dateIso → "room|case line" → "JD 1234567". The room counts: two rooms can run the same case at the same time. */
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

/** Erase last week's now, and each time she comes back to a page left open. Every page runs this (ChiefNav). */
export function eraseOldPhiOnReturn(today: () => string): () => void {
  const erase = () => void loadOrPhi(today());
  erase();
  window.addEventListener('focus', erase);
  return () => window.removeEventListener('focus', erase);
}

export function saveOrPhi(store: OrPhiStore): void {
  if (!Object.keys(store.tags).length && !Object.keys(store.include).length) localStorage.removeItem(STORAGE_KEYS.OR_PHI);
  else localStorage.setItem(STORAGE_KEYS.OR_PHI, JSON.stringify(store));
}

/** A day's tags by room and line, also the ones kept while names were still saved in Epic's capitals. */
const wordedTags = (tags: Record<string, string> = {}): Record<string, string> => Object.fromEntries(Object.entries(tags).map(([k, v]) => {
  const at = k.indexOf('|');
  return [`${k.slice(0, at)}|${readableLine(k.slice(at + 1))}`, v];
}));

/** Remember these cases' initials and MRNs for the day and switch them on in its email. */
export function tagCases(store: OrPhiStore, dateIso: string, cases: PastedCase[]): OrPhiStore {
  const tags = wordedTags(store.tags[dateIso]);
  const seen = new Map<string, Set<string>>();
  const at = (c: PastedCase) => `${roomKey(c.room)}|${caseLine(c)}`;
  for (const c of cases) {
    // What was there may have been another patient's.
    delete tags[at(c)];
    if (c.initials || c.mrn) seen.set(at(c), (seen.get(at(c)) ?? new Set()).add([c.initials, c.mrn].filter(Boolean).join(' ')));
  }
  // The same case twice at one time in one room: say both rather than put one patient on both lines.
  for (const [line, who] of seen) tags[line] = who.size > 1 ? `${[...who].join(' or ')}, check which` : [...who][0];
  return { tags: { ...store.tags, [dateIso]: tags }, include: { ...store.include, [dateIso]: true } };
}

/** Cases added again without initials and MRN: the old ones may be another patient's, so they go. */
export function untagCases(store: OrPhiStore, dateIso: string, cases: PastedCase[]): OrPhiStore {
  if (!store.tags[dateIso]) return store;
  const tags = wordedTags(store.tags[dateIso]);
  for (const c of cases) delete tags[`${roomKey(c.room)}|${caseLine(c)}`];
  return { ...store, tags: { ...store.tags, [dateIso]: tags } };
}

/** Only the tags whose case is still in the day's plan: a canceled case's initials and MRN are not kept. */
export function keepTagsFor(store: OrPhiStore, dateIso: string, or: AssignmentBlock[]): OrPhiStore {
  if (!store.tags[dateIso]) return store;
  const there = new Set(worded(or).flatMap((b) => (b.cases ?? []).map((l) => `${roomKey(b.room)}|${withoutAttending(l.trim(), attendingsOf(b))}`)));
  return { ...store, tags: { ...store.tags, [dateIso]: Object.fromEntries(Object.entries(wordedTags(store.tags[dateIso])).filter(([k]) => there.has(k))) } };
}

/** Add "— JD 1234567" after each tagged case line, when that day is set to include them. */
export function withPhi(email: string, dateIso: string, store: OrPhiStore): string {
  if (!store.include[dateIso]) return email;
  const tags = wordedTags(store.tags[dateIso]);
  let room: string | null = null;
  return email.split('\n').map((l) => {
    const t = militaryLine(l.trim().replace(/^[-*•]\s*/, ''));
    // In a room two attendings share, the line ends in "(Quill)"; the tag was saved without it.
    const tag = room === null ? undefined : tags[`${room}|${t}`] ?? tags[`${room}|${t.replace(/ \([^()]+\)$/, '')}`];
    if (tag) return `${l} — ${tag}`;
    // "KFK OR 04: 0730 TLH", a line of the changes: it says its own room.
    const own = t.replace(/ \(was [^()]+\)$/, '').match(/^([^:]+): (.+)$/);
    const said = own ? militaryLine(own[2]) : '';
    const ownTag = own ? tags[`${roomKey(own[1])}|${said}`] ?? tags[`${roomKey(own[1])}|${said.replace(/ \([^()]+\)$/, '')}`] : undefined;
    if (ownTag) return `${l} — ${ownTag}`;
    // "HCH OR 07 (Quill): Elm, Birch". Any other heading ends the room, so a patient never lands on another room's case.
    const heading = minutesOf(t) === null ? t.match(/^([^:]+?)(?: \([^()]*\))?:(?:\s|$)/) : null;
    if (heading) room = roomKey(heading[1]);
    return l;
  }).join('\n');
}

/**
 * The tag for one case line of one room, when that day is set to include them:
 * the same lookup as withPhi, for an email that writes the room and case in its
 * own way (the week email, 2027-01-01).
 */
export function phiTagFor(store: OrPhiStore, dateIso: string, block: Pick<AssignmentBlock, 'room' | 'label'>, line: string): string | undefined {
  if (!store.include[dateIso] || !store.tags[dateIso]) return undefined;
  const tags = wordedTags(store.tags[dateIso]);
  const room = roomKey(block.room?.trim() || block.label);
  const t = militaryLine(readableLine(line.trim(), attendingsOf(block)));
  return tags[`${room}|${t}`] ?? tags[`${room}|${t.replace(/ \([^()]+\)$/, '')}`];
}

/**
 * The same for the whole-week email: each day's initials and MRNs go only under
 * that day's heading ("Tuesday, 1/5" or "Tuesday 1/5"). Two days often have the same case line.
 */
export function withPhiWeek(email: string, dates: string[], store: OrPhiStore): string {
  const headings = new Map(dates.flatMap((d) => {
    const day = new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const md = `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    return [[`${day}, ${md}`, d], [`${day} ${md}`, d]] as [string, string][];
  }));
  const parts: { day: string | null; lines: string[] }[] = [{ day: null, lines: [] }];
  for (const l of email.split('\n')) {
    const day = headings.get(l);
    if (day) parts.push({ day, lines: [] });
    parts.at(-1)!.lines.push(l);
  }
  return parts.filter((p) => p.lines.length).map((p) => (p.day ? withPhi(p.lines.join('\n'), p.day, store) : p.lines.join('\n'))).join('\n');
}
