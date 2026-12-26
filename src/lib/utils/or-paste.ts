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
import { attendingsOf, type AssignmentBlock } from './schedule-builder';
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

/** "KFK OR 2" and "KFK OR 02" are one room, and so are "OR 3" and "03". */
const roomKey = (room: string | undefined) => (room ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/\b0+(?=\d)/g, '').replace(/^or (?=\d)/, '').trim();

/** The case line as it is saved and printed: time and procedure, nothing else. */
export function caseLine(c: PastedCase): string {
  return [c.time, c.procedure].filter(Boolean).join(' ');
}

/** "1300 LEEP (Marsh)" → "1300 LEEP", for the attendings of that room. */
function withoutAttending(line: string, attendings: string[]): string {
  const who = attendings.find((a) => line.endsWith(` (${a})`));
  return who ? line.slice(0, -who.length - 3) : line;
}

const minutesOf = (line: string): number | null => {
  const m = line.match(/^\s*(\d{1,2}):?(\d{2})\b\s*([AP])?/i);
  if (!m) return null;
  const hour = Number(m[1]);
  return (m[3] ? (hour % 12) + (/p/i.test(m[3]) ? 12 : 0) : hour) * 60 + Number(m[2]);
};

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
  const key = roomKey;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const gone = new Set(replace ? casesNotIn(or, cases).map((g) => g.id) : []);
  const out = or.map((b) => ({ ...b, cases: (b.cases ?? []).filter((_, i) => !gone.has(`${b.id}|${i}`)) }));
  /** Had cases, and Epic now has none there. */
  const emptied = new Set(out.filter((b, i) => !b.cases.length && (or[i].cases ?? []).some((l) => l.trim())));
  const before = new Map(out.map((b) => [b, new Set(b.cases.map((l) => withoutAttending(l, attendingsOf(b))))]));
  const changed = new Set<(typeof out)[number]>();
  for (const c of cases) {
    const theirs = (x: (typeof out)[number]) => !!c.surgeon && attendingsOf(x).some((a) => same(a, c.surgeon!));
    const empty = (x: (typeof out)[number]) => !x.cases.some((l) => l.trim());
    const here = out.filter((x) => key(x.room) === key(c.room));
    // This room as it is, else the attending's own block without cases (they moved room, and their team goes along),
    // else this room when whoever had it isn't operating somewhere else today.
    let b: (typeof out)[number] | undefined = here.find((x) => theirs(x) || !empty(x) || !c.surgeon)
      ?? out.find((x) => theirs(x) && empty(x))
      ?? here.find((x) => !attendingsOf(x).some((a) => cases.some((o) => o.surgeon && same(o.surgeon, a))))
      ?? (c.surgeon ? out.find((x) => !x.room && x.label.toLowerCase().includes(c.surgeon!.toLowerCase())) : undefined);
    if (b && b.room && key(b.room) !== key(c.room)) { b.room = c.room; delete b.site; }
    if (!b) {
      b = { id: crypto.randomUUID(), label: c.surgeon ? `${c.surgeon} OR` : 'OR', room: c.room, residentIds: [], cases: [] };
      out.push(b);
    }
    b.room = b.room ?? c.room;
    const had = attendingsOf(b);
    if (c.surgeon && !had.some((a) => same(a, c.surgeon!))) {
      const shared = !empty(b);
      // A second attending: the lines so far were the first one's.
      if (shared && had.length === 1) b.cases = b.cases.map((l) => (l.trim() ? `${l} (${had[0]})` : l));
      b.label = `${(shared ? [...had, c.surgeon] : [c.surgeon]).join(' / ')} OR`;
    }
    const whose = attendingsOf(b);
    const plainLine = caseLine(c);
    const line = whose.length > 1 && c.surgeon ? `${plainLine} (${whose.find((a) => same(a, c.surgeon!)) ?? c.surgeon})` : plainLine;
    const lines = b.cases.map((l) => withoutAttending(l, whose));
    changed.add(b);
    if (lines.includes(plainLine)) continue;
    const at = minutesOf(plainLine);
    const earlier = /\d/.test(c.room) && at !== null ? lines.findIndex((l) => before.get(b!)?.has(l) && minutesOf(l) === at) : -1;
    if (earlier >= 0) b.cases[earlier] = line;
    else b.cases.push(line);
  }
  // In the order they run, when every line has its time.
  for (const b of changed) {
    b.cases = b.cases.filter((l) => l.trim());
    if (b.cases.every((l) => minutesOf(l) !== null)) b.cases.sort((x, y) => minutesOf(x)! - minutesOf(y)!);
  }
  return out.filter((b) => b.cases.length || !emptied.has(b)).sort((a, b) => Number(!a.room) - Number(!b.room) || (a.room ?? '').localeCompare(b.room ?? '', undefined, { numeric: true }));
}

/** The day's cases that are not in this list: canceled, moved to another time or room, or never on it. */
export function casesNotIn(or: AssignmentBlock[], cases: PastedCase[]): { id: string; room: string; line: string }[] {
  return or.flatMap((b) => (b.cases ?? []).map((line, i) => ({ id: `${b.id}|${i}`, room: b.room ?? b.label, line: line.trim(), plain: withoutAttending(line.trim(), attendingsOf(b)), b })))
    .filter(({ line, plain, b }) => line && !cases.some((c) => (!b.room || roomKey(c.room) === roomKey(b.room))
      && (caseLine(c) === plain || (minutesOf(caseLine(c)) !== null && minutesOf(caseLine(c)) === minutesOf(plain)))))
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

export function saveOrPhi(store: OrPhiStore): void {
  if (!Object.keys(store.tags).length && !Object.keys(store.include).length) localStorage.removeItem(STORAGE_KEYS.OR_PHI);
  else localStorage.setItem(STORAGE_KEYS.OR_PHI, JSON.stringify(store));
}

/** Remember these cases' initials and MRNs for the day and switch them on in its email. */
export function tagCases(store: OrPhiStore, dateIso: string, cases: PastedCase[]): OrPhiStore {
  const tags = { ...(store.tags[dateIso] ?? {}) };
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
  const tags = { ...store.tags[dateIso] };
  for (const c of cases) delete tags[`${roomKey(c.room)}|${caseLine(c)}`];
  return { ...store, tags: { ...store.tags, [dateIso]: tags } };
}

/** Only the tags whose case is still in the day's plan: a canceled case's initials and MRN are not kept. */
export function keepTagsFor(store: OrPhiStore, dateIso: string, or: AssignmentBlock[]): OrPhiStore {
  if (!store.tags[dateIso]) return store;
  const there = new Set(or.flatMap((b) => (b.cases ?? []).map((l) => `${roomKey(b.room)}|${withoutAttending(l.trim(), attendingsOf(b))}`)));
  return { ...store, tags: { ...store.tags, [dateIso]: Object.fromEntries(Object.entries(store.tags[dateIso]).filter(([k]) => there.has(k))) } };
}

/** Add "— JD 1234567" after each tagged case line, when that day is set to include them. */
export function withPhi(email: string, dateIso: string, store: OrPhiStore): string {
  if (!store.include[dateIso]) return email;
  const tags = store.tags[dateIso] ?? {};
  let room: string | null = null;
  return email.split('\n').map((l) => {
    const t = l.trim().replace(/^[-*•]\s*/, '');
    // In a room two attendings share, the line ends in "(Quill)"; the tag was saved without it.
    const tag = room === null ? undefined : tags[`${room}|${t}`] ?? tags[`${room}|${t.replace(/ \([^()]+\)$/, '')}`];
    if (tag) return `${l} — ${tag}`;
    // "HCH OR 07 (Quill): Elm, Birch". Any other heading ends the room, so a patient never lands on another room's case.
    const heading = minutesOf(t) === null ? t.match(/^([^:]+?)(?: \([^()]*\))?:(?:\s|$)/) : null;
    if (heading) room = roomKey(heading[1]);
    return l;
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
  const parts: { day: string | null; lines: string[] }[] = [{ day: null, lines: [] }];
  for (const l of email.split('\n')) {
    const day = headings.get(l);
    if (day) parts.push({ day, lines: [] });
    parts.at(-1)!.lines.push(l);
  }
  return parts.filter((p) => p.lines.length).map((p) => (p.day ? withPhi(p.lines.join('\n'), p.day, store) : p.lines.join('\n'))).join('\n');
}
