/**
 * Read an Epic OR schedule from a screenshot (2026-12-26, her ask). This file is
 * the layout half: it turns the words found on the picture, with their places,
 * into cases for her to check. or-image-reader.ts finds the words, in the
 * browser. The picture holds patient names and MRNs, so neither half sends or
 * saves anything, and a patient's name never leaves this file (only initials).
 *
 * The picture is read twice at different sizes. Where the two readings disagree,
 * or the reader was unsure, the field is marked `check`, and a time or MRN is
 * left blank (`unread`): a wrong digit there is worse than a missing one. A word
 * that can't be made out in a procedure becomes "[?]". Nothing is guessed.
 *
 * Columns come from the heading row when there is one. Hers (2026-12-26) is
 * "C… | Time | Status | C… | Patient | MRN | Notes | Procedure | Provider/Dep… | C…":
 * the room is inside Status, times are right-aligned (they begin left of their
 * heading), the age is under the patient and the department under the attending.
 * With no heading row in the picture, columns are the empty lanes down the page,
 * named by what is in them (`inferColumns`); else the pasted-text reader
 * (or-paste.ts) tells the parts apart.
 */
import { editDistance } from './master-schedule';
import { initialsOf, patientIn, parseOrPaste, PROCEDURE_HINT, ROOM, scrubKnown, scrubProcedure, TIME, type PastedCase } from './or-paste';

/** One word on the picture, in the picture's own pixels. */
export interface ImageWord { text: string; confidence: number; x0: number; y0: number; x1: number; y1: number }

export type FieldState = 'ok' | 'check' | 'unread';
export const CASE_FIELDS = ['room', 'time', 'surgeon', 'procedure', 'initials', 'mrn'] as const;
export type CaseField = (typeof CASE_FIELDS)[number];

/** A case as read, for her to correct. */
export interface CaseDraft extends Record<CaseField, string> {
  state: Record<CaseField, FieldState>;
  /** Epic cut the procedure off with "…". */
  cut?: boolean;
  /** Where the procedure starts and ends on the picture, and whether it runs over more lines than one. */
  procedureStart?: number;
  procedureEnd?: number;
  procedureWraps?: boolean;
  /** Takes this row's own patient out of what she types. A function, so the name itself is never in the row's data. */
  withoutPatient?: (text: string) => string;
  /** The status says the case is canceled. */
  canceled?: boolean;
  /** Where it is on the picture: top and bottom, in pixels. Null for one she adds. */
  band: { y0: number; y1: number } | null;
}

export const UNREADABLE = '[?]';
/** Below this the reader is guessing; below SURE it is worth a look. */
const GUESS = 45;
const SURE = 75;
/** A time and an OR have so few ways to be right that two readings that agree need less. */
const SURE_SHORT = 60;

interface Line { words: ImageWord[]; y0: number; y1: number }
type Column = CaseField | 'patient' | 'status' | 'notes' | 'other';
interface Heading { x0: number; column: Column; /** Worked out from what is in it, with nothing to prove it. */ unsure?: boolean }

const textOf = (words: ImageWord[]) => words.map((w) => w.text).join(' ');
const letters = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)] ?? 0;

/** Grid lines come out as bars and dashes. */
/** "1&D" and "l&D" are always "I&D": both readers take that I for a 1. */
const fixLetters = (s: string) => s.replace(/^[1l|](?=&[DE]\b)/, 'I');

function tidy(words: ImageWord[]): ImageWord[] {
  // A "…" that stands apart still says the word before it is cut off.
  const dots = words.filter((w) => /^(\.{2,}|…)$/.test(w.text.trim()));
  const cut = new Set(dots.map((d) => words.filter((w) => w !== d && w.x1 <= d.x0 + 2 && w.y0 < d.y1 && w.y1 + (w.y1 - w.y0) * 0.3 > d.y0 && d.x0 - w.x1 < (w.y1 - w.y0) * 2).sort((a, b) => b.x1 - a.x1)[0]));
  return words
    .map((w) => (cut.has(w) && !/(\.{2,}|…)$/.test(w.text) ? { ...w, text: `${w.text}…` } : w))
    .map((w) => ({ ...w, text: fixLetters(w.text).replace(/^[|¦\[\]{}_~—]+|[|¦\[\]{}_~—]+$/g, '') }))
    .filter((w) => /[A-Za-z0-9&]/.test(w.text));
}

function toLines(words: ImageWord[], height: number): Line[] {
  const lines: (Line & { mid: number })[] = [];
  for (const w of [...words].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const mid = (w.y0 + w.y1) / 2;
    const line = lines.find((l) => Math.abs(l.mid - mid) < height * 0.45);
    if (!line) { lines.push({ words: [w], y0: w.y0, y1: w.y1, mid }); continue; }
    line.words.push(w);
    line.mid = line.words.reduce((n, x) => n + (x.y0 + x.y1) / 2, 0) / line.words.length;
    line.y0 = Math.min(line.y0, w.y0);
    line.y1 = Math.max(line.y1, w.y1);
  }
  for (const l of lines) l.words.sort((a, b) => a.x0 - b.x0);
  return lines.sort((a, b) => a.mid - b.mid);
}

/** Runs of words with no wide gap between them. */
function cellsOf(words: ImageWord[], gap: number): ImageWord[][] {
  const out: ImageWord[][] = [];
  for (const w of words) {
    const last = out.at(-1);
    if (last && w.x0 - last.at(-1)!.x1 < gap) last.push(w); else out.push([w]);
  }
  return out;
}

function columnFor(label: string): Column {
  const l = label.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (/\bmrn\b|medical record/.test(l)) return 'mrn';
  if (/\b(age|sex|dob|birth|class|type|id|number|comment|comments|anes\w*|length|duration|end|stop|arriv\w*|date)\b/.test(l)) return 'other';
  if (/\bstatus\b/.test(l)) return 'status';
  if (/\bnotes?\b/.test(l)) return 'notes';
  if (/\bproc(edures?)?\b|^(case|surgery|operation)$/.test(l)) return 'procedure';
  if (/\bsurg(eon)?s?\b|physician|provider|attending/.test(l)) return 'surgeon';
  if (/\b(patient|pt)\b|^name$/.test(l)) return 'patient';
  if (/\b(room|rm)\b|^(or|location)$/.test(l)) return 'room';
  if (/\btime\b|\bstart\b/.test(l)) return 'time';
  return 'other';
}

const HEADING_WORD = /^(surg|proc|rm|pt|surgeons?|primary|name|time|start|sched\w*|provider|procedures?|room|patient|or|date|status|age|sex|mrn|physician|attending|location)$/i;

/** The heading row, with a second line of it ("Primary / Surgeon") folded in. */
function findHeading(lines: Line[], height: number): { headings: Heading[]; last: number } | null {
  // "Time Status" and "C… Patient" can sit as close as two words of one heading.
  const known = (w: ImageWord) => (/^case$/i.test(w.text) ? 'other' : columnFor(w.text));
  const apart = (cell: ImageWord[]) => cell.reduce<ImageWord[][]>((out, w) => {
    const before = out.at(-1)?.at(-1);
    const split = before && (/(\.{2,}|…)$/.test(before.text) || (known(before) !== 'other' && known(w) !== 'other' && known(before) !== known(w)));
    if (before && !split) out.at(-1)!.push(w); else out.push([w]);
    return out;
  }, []);
  const read = (l: Line) => cellsOf(l.words, height * 1.1).flatMap(apart).map((c) => ({ x0: c[0].x0, text: textOf(c) }));
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    if (lines[i].words.some((w) => /\d{3}/.test(w.text))) continue;
    const cells = read(lines[i]);
    const kinds = new Set(cells.map((c) => columnFor(c.text)));
    kinds.delete('other');
    if (!kinds.has('procedure') || kinds.size < 3) continue;
    let last = i;
    for (const j of [i - 1, i + 1]) {
      const next = lines[j];
      if (!next || !next.words.every((w) => HEADING_WORD.test(w.text.replace(/\W/g, '')))) continue;
      for (const c of read(next)) {
        const over = cells.find((x) => Math.abs(x.x0 - c.x0) < height);
        if (over) over.text = j < i ? `${c.text} ${over.text}` : `${over.text} ${c.text}`; else cells.push(c);
      }
      last = Math.max(last, j);
    }
    // The first column of each kind counts: "Procedure" before "Procedure notes".
    const seen = new Set<Column>();
    const headings = cells.sort((a, b) => a.x0 - b.x0).map((c) => {
      const column = columnFor(c.text);
      if (column === 'other' || seen.has(column)) return { x0: c.x0, column: 'other' as const };
      seen.add(column);
      return { x0: c.x0, column };
    });
    return { headings, last };
  }
  return null;
}

/**
 * How many cells this reading left out, and where the rows start. In a list with
 * each cell centered in its row, a reader that goes line by line loses cells
 * with two lines ("Scheduled" over the OR). Null when there is no heading row to go by.
 */
export function cellsMissing(words: ImageWord[]): { blanks: number; top: number } | null {
  const tidied = tidy(words);
  if (!tidied.length) return null;
  const height = median(tidied.map((w) => w.y1 - w.y0));
  const lines = toLines(tidied, height);
  const head = findHeading(lines, height);
  if (!head) return null;
  const has = (...cs: Column[]) => head.headings.some((h) => cs.includes(h.column));
  const looked = ([['room', has('room', 'status')], ['surgeon', has('surgeon')], ['initials', has('patient')], ['time', has('time')], ['mrn', has('mrn')]] as const).filter(([, there]) => there).map(([k]) => k);
  return { blanks: readCases(words, words).reduce((n, c) => n + looked.filter((k) => !c[k]).length, 0), top: lines[head.last].y1 };
}

const DATE = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g;
const isMrn = (w: ImageWord) => /^\W*\d{6,10}\W*$/.test(w.text);
const hasTime = (words: ImageWord[]) => TIME.test(fixDigits(textOf(words)).replace(DATE, ''));

/**
 * Each heading's own words. A word belongs to the last heading that begins at or
 * before it, except a right-aligned time: "10:15" begins left of "Time" and ends
 * under it (or beside the "AM" that does).
 */
function intoColumns(words: ImageWord[], columns: Heading[], height: number): ImageWord[][] {
  const cells = columns.map(() => [] as ImageWord[]);
  const time = columns.findIndex((h) => h.column === 'time');
  // "1:15 PM" is so short that all of it can end left of the heading: the time goes where its AM or PM goes.
  const half = (w: ImageWord) => /^[AP]\.?M\.?$/i.test(words[words.indexOf(w) + 1]?.text ?? '') && words[words.indexOf(w) + 1].x0 - w.x1 < height;
  for (const w of words) {
    let at = Math.max(0, columns.findLastIndex((h) => h.x0 <= w.x0 + height * 0.7));
    // Its "AM" can end left of the heading too.
    if (at === time - 1 && (TIME.test(fixDigits(w.text)) || /^[AP]\.?M\.?$/i.test(w.text)) && columns[time].x0 - w.x1 < height * (half(w) ? 4.5 : 1.5)) at = time;
    cells[at].push(w);
  }
  return cells;
}

/** Does a line begin a case? It holds a record number or a start time ("To follow" counts in a time column). */
function startsWith(headings: Heading[] | undefined, height: number): (l: Line) => boolean {
  if (!headings) return (l) => l.words.some(isMrn) || hasTime(l.words);
  const at = headings.findIndex((h) => h.column === 'time');
  return (l) => {
    if (l.words.some(isMrn)) return true;
    const time = at < 0 ? l.words : intoColumns(l.words, headings, height)[at];
    return hasTime(time) || (at >= 0 && /\b(tf|tbd|to|follow\w*)\b/i.test(textOf(time)));
  };
}

/** "O730", "l015": letters the reader mistakes for digits, inside something that is otherwise a number. */
function fixDigits(s: string): string {
  return s.replace(/(?<![A-Za-z0-9])(?=[OolI:\d]*\d)[OolI:\d]{3,5}(?![A-Za-z0-9])/g, (t) => t.replace(/[Oo]/g, '0').replace(/[lI]/g, '1'));
}

/**
 * Lines that belong to one case. Between two starting lines the break is at the
 * widest gap, which fits rows whose text sits at the top or in the middle.
 */
function groupLines(lines: Line[], height: number, starts: (l: Line) => boolean, underHeading: boolean): Line[][] {
  const at = lines.flatMap((l, i) => (starts(l) ? [i] : []));
  const gap = (i: number) => lines[i + 1].y0 - lines[i].y1;
  const out: Line[][] = [];
  // Under a heading row, everything above the first starting line is that case's too.
  let from = underHeading ? 0 : at[0] ?? 0;
  while (from > 0 && gap(from - 1) < height * 0.2) from--;
  for (let k = 0; k < at.length; k++) {
    let to = at[k];
    if (k + 1 < at.length) {
      for (let i = at[k], widest = -Infinity; i < at[k + 1]; i++) if (gap(i) >= widest) { widest = gap(i); to = i; }
    } else {
      while (to + 1 < lines.length && gap(to) < height * 1.1) to++;
    }
    out.push(lines.slice(from, to + 1));
    from = to + 1;
  }
  return out;
}

/** What the second reading saw where these words are. */
function secondReading(words: ImageWord[], second: ImageWord[]): string {
  return letters(second.filter((b) => words.some((a) => {
    const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return x > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && y > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
  })).map((w) => w.text).join(''));
}

/** The start time. "7:30 AN" is a clipped "AM", and "100 PM" lost its colon. */
function timeOf(text: string): string | undefined {
  const t = fixDigits(text).replace(/(\d:\d\d)\s*([AP])[A-Z]?(?![A-Za-z])/i, '$1 $2M')
    .replace(/(?<![\d:.])(1[0-2]|[1-9])[.;,\s]?([0-5]\d)\s*([AP])M\b/i, '$1:$2 $3M');
  return t.match(TIME)?.[1];
}

function surgeonName(text: string): string {
  // Anything after the title is the department ("Quill, Anna M, MD KFK MAIN OR").
  const t = text.replace(/((?:^|[\s,])(?:MD|DO))\b.*$/, '$1').split(/[;/]/)[0].replace(/\b(MD|DO|PhD|MPH|MBBS|FACOG|FACS|Dr)\b\.?/gi, ' ').replace(/\s+/g, ' ').replace(/(\s*,\s*)+/g, ', ').replace(/^[\s,.]+|[\s,.]+$/g, '');
  if (!t) return '';
  return t.includes(',') ? t.split(',')[0].trim() : t.split(' ').pop()!;
}

function roomName(text: string): { value: string; sure: boolean } {
  const t = text.replace(/\s+/g, ' ').replace(/\bOR\s*[-#]\s*(?=\d)/, 'OR ').trim();
  // Spaces drop out ("Area EOR 5", "HCHOR 11"), and "OR O2" is "OR 02".
  const fixed = t
    .replace(/(?<![A-Za-z])(Area)(?=[A-Z])/, '$1 ')
    .replace(/^(?:Sch|Sched|Scheduled)(?=[A-Z])/, '')
    .replace(/(?<=[A-Z])(?<!\b(?:FLO|DO))OR(?=\s*\d)/, ' OR')
    .replace(/(?<=\b[A-Z]{2,5})ORS(?=\d)/, ' OR ')
    .replace(/\bOR\s*([O0-9lI]{1,2})\b/, (_, n: string) => `OR ${n.replace(/O/g, '0').replace(/[lI]/g, '1')}`);
  return { value: fixed.match(ROOM)?.[1] ?? fixed, sure: ROOM.test(fixed) && letters(fixed) === letters(t) };
}

const blank = (): CaseDraft => ({
  room: '', time: '', surgeon: '', procedure: '', initials: '', mrn: '', band: null,
  state: { room: 'unread', time: 'unread', surgeon: 'unread', procedure: 'unread', initials: 'unread', mrn: 'unread' },
});

/** An empty row for a case the reader missed. */
export const emptyCase = (room = ''): CaseDraft => ({ ...blank(), room, state: { ...blank().state, room: room ? 'check' : 'unread' } });

const STATUS_WORD = /^(sch|sched|scheduled|unscheduled|confirmed|unconfirmed|arrived|completed?|posted|pending|active|signed|in|out|pre-?op|post-?op|ready|new|not|yet|of|the|case|surgery|surgical|inpatient|outpatient|cancell?ed|add-?on|progress|started|no|show|checked)$/i;

/** The room inside a status cell ("Scheduled KFK OR 02"): the place without the status words. */
function roomInStatus(words: ImageWord[]): ImageWord[] {
  const left = words.filter((w) => !STATUS_WORD.test(w.text.replace(/^\W+|\W+$/g, '')) && !TIME.test(w.text) && !/^[AP]M$/i.test(w.text));
  return ROOM.test(roomName(textOf(left)).value) || left.some((w) => /\d/.test(w.text)) ? left : [];
}

/**
 * The surgeon as she already writes them, from her saved plans. One letter off
 * or cut short is put right when only one person fits, and marked to check.
 */
function knownSurgeon(name: string, known: string[]): { value: string; exact: boolean } | null {
  const low = name.toLowerCase();
  const exact = known.find((k) => k.toLowerCase() === low);
  if (exact) return { value: exact, exact: true };
  const stem = low.replace(/(\.{2,}|…)$/, '');
  const near = known.filter((k) => (stem !== low && stem.length >= 3 && k.toLowerCase().startsWith(stem)) || (low.length >= 4 && k.length >= 5 && editDistance(low, k.toLowerCase()) === 1));
  return near.length === 1 ? { value: near[0], exact: false } : null;
}

/** The words of a procedure, with the ones that can't be made out as "[?]". */
function procedureText(words: ImageWord[], second: ImageWord[], patient = ''): { value: string; state: FieldState; } {
  let state: FieldState = 'ok';
  const scrubbed = scrubKnown(words.map((w) => {
    const agrees = !letters(w.text) || secondReading([w], second) === letters(w.text);
    if (w.confidence < GUESS && !agrees) { state = 'check'; return UNREADABLE; }
    if (w.confidence < GUESS || !agrees) state = 'check';
    return w.text;
  }).join(' ').replace(/([A-Za-z]-) (?=[A-Za-z])/g, '$1'), patient);
  if (scrubbed.odd) state = 'check';
  return { value: scrubbed.value, state: scrubbed.value ? state : 'unread' };
}

/**
 * Columns of a list whose heading row is not on the picture: the lanes no word
 * crosses, each named by what most of its rows hold. Two lanes of names are the
 * patient and the surgeon; MD or DO, a surgeon she already has, or a name that
 * repeats says which.
 */
function inferColumns(lines: Line[], height: number, known: string[]): Heading[] | null {
  const at = lines.flatMap((l, i) => (l.words.some(isMrn) || hasTime(l.words) ? [i] : []));
  if (at.length < 2) return null;
  const body = lines.slice(at[0], at.at(-1)! + 1).filter((l) => l.words.length > 1);
  const lanes: { x0: number; x1: number }[] = [];
  for (const w of body.flatMap((l) => l.words).sort((a, b) => a.x0 - b.x0)) {
    const last = lanes.at(-1);
    if (last && w.x0 - last.x1 < height * 0.55) last.x1 = Math.max(last.x1, w.x1); else lanes.push({ x0: w.x0, x1: w.x1 });
  }
  const NAME = /^\W*[A-Z][A-Za-z'’ -]+,\s*[A-Z]/;
  const read = lanes.map((lane) => {
    const texts = at.map((i) => textOf(lines[i].words.filter((w) => w.x0 >= lane.x0 && w.x1 <= lane.x1))).filter(Boolean);
    const all = body.map((l) => textOf(l.words.filter((w) => w.x0 >= lane.x0 && w.x1 <= lane.x1)));
    const share = (re: RegExp) => texts.filter((t) => re.test(t)).length / Math.max(1, texts.length);
    const surnames = texts.map(surgeonName);
    return {
      lane, share, used: texts.length / at.length,
      hints: all.filter((t) => PROCEDURE_HINT.test(t)).length,
      room: all.filter((t) => /\bOR\b/.test(t)).length,
      titled: texts.some((t) => /\b(MD|DO)\b/.test(t)) || surnames.some((n) => knownSurgeon(n, known)?.exact),
      repeats: new Set(surnames).size < surnames.length,
    };
  }).filter((l) => l.used > 0);
  const kind = new Map<(typeof read)[number], Column>();
  const pick = (c: Column, l?: (typeof read)[number]) => { if (l && !kind.has(l)) kind.set(l, c); };
  pick('procedure', [...read].filter((l) => l.hints).sort((a, b) => b.hints - a.hints)[0]);
  const free = () => read.filter((l) => !kind.has(l));
  const names = free().filter((l) => l.share(NAME) > 0.5);
  const surgeon = names.find((l) => l.titled) ?? (names.length > 1 ? names.find((l) => l.repeats) ?? names.at(-1) : undefined);
  pick('surgeon', surgeon);
  pick('patient', names.find((l) => l !== surgeon));
  pick('mrn', free().find((l) => l.share(/^\W*\d{6,10}\W*$/) > 0.5));
  pick('status', free().filter((l) => l.room).sort((a, b) => b.room - a.room)[0]);
  pick('time', free().find((l) => l.share(TIME) > 0.5));
  if (!kind.size || ![...kind.values()].includes('procedure') || kind.size < 3) return null;
  return read.map((l) => ({ x0: l.lane.x0, column: kind.get(l) ?? 'other', unsure: l === surgeon && !l.titled }));
}

/**
 * The cases on the picture, top to bottom. `first` is the better reading,
 * `second` the one it is checked against. `known` is the surgeons' last names
 * she already has in her plans.
 */
export function readCases(first: ImageWord[], second: ImageWord[], known: string[] = []): CaseDraft[] {
  const words = tidy(first);
  const other = tidy(second);
  if (!words.length) return [];
  const height = median(words.map((w) => w.y1 - w.y0));
  const all = toLines(words, height);
  const inferred = () => { const headings = inferColumns(all, height, known); return headings && { headings, last: -1 }; };
  const head = findHeading(all, height) ?? inferred();
  const has = (c: Column) => !!head?.headings.some((h) => h.column === c);
  const hasRoomColumn = has('room') || has('status');
  const starts = startsWith(head?.headings, height);
  const body = head ? all.slice(head.last + 1) : all;

  // A room on a line of its own ("KFK OR 02") is for the cases under it.
  const isRoomLine = (l: Line) => {
    const t = roomName(textOf(l.words)).value;
    return !hasRoomColumn && ROOM.test(t) && !starts(l) && !PROCEDURE_HINT.test(t);
  };
  const roomLines = body.filter(isRoomLine);
  const groups = groupLines(body.filter((l) => !isRoomLine(l)), height, starts, !!head && head.last >= 0);

  const out: CaseDraft[] = [];
  let lastRoom = '';
  for (const lines of groups) {
    const y0 = Math.min(...lines.map((l) => l.y0));
    const y1 = Math.max(...lines.map((l) => l.y1));
    const c = blank();
    c.band = { y0, y1 };

    // Which words are in which column. Without a heading row, the columns are the line's own cells.
    const main = lines.find(starts) ?? lines[0];
    const columns: Heading[] = head?.headings ?? cellsOf(main.words, height * 1.6).map((cell) => ({ x0: cell[0].x0, column: 'other' }));
    const cells = intoColumns(lines.flatMap((l) => l.words), columns, height);
    const cell = (k: Column) => cells[columns.findIndex((h) => h.column === k)] ?? [];

    const from: Partial<Record<CaseField, ImageWord[]>> = {};
    let read: Partial<PastedCase> = {};
    if (head) {
      // "lvy" is "Ivy": a name doesn't start with a small L.
      const patient = textOf(cell('patient').filter((w) => /[A-Za-z]/.test(w.text))).replace(/(^|[\s,])[l1|](?=[a-z])(?!(?:a|as|os|e)\b)/g, '$1I').replace(/\s*\d.*$/, '');
      const guessedI = patient !== textOf(cell('patient').filter((w) => /[A-Za-z]/.test(w.text))).replace(/\s*\d.*$/, '');
      const proc = procedureText(cell('procedure'), other, patient);
      c.procedure = proc.value;
      c.state.procedure = proc.state;
      if (/,/.test(patient)) c.withoutPatient = (text) => scrubKnown(text, patient).value;
      // The notes sometimes say what the procedure column cuts off or leaves out.
      const CUT = /\s*(?:\.{2,}|…)\W*$/;
      const words = cell('procedure');
      if (words.length) c.procedureStart = Math.min(...words.map((w) => w.x0));
      c.procedureEnd = Math.max(0, ...words.map((w) => w.x1));
      c.procedureWraps = words.some((w) => w.y0 > words[0].y1);
      // "CONIZATION," or "… WITH": more was meant to follow.
      c.cut = CUT.test(c.procedure) || /(,|\b(?:WITH|AND|OF))$/i.test(textOf(words).trim());
      if (c.cut || !PROCEDURE_HINT.test(c.procedure)) {
        const notes = procedureText(cell('notes'), other, patient).value;
        const same = letters(c.procedure.replace(CUT, ''));
        if (PROCEDURE_HINT.test(notes) && !CUT.test(notes) && (!c.procedure || (c.cut && same.length >= 4 && letters(notes).startsWith(same)))) {
          c.procedure = notes; c.cut = false; c.state.procedure = 'check';
        } else if (c.cut) c.state.procedure = 'check';
      }
      c.canceled = /\bcancell?ed\b/i.test(textOf(cell('status')));
      const room = cell('room').length ? cell('room') : roomInStatus(cell('status'));
      const mrn = cell('mrn').length ? cell('mrn') : cell('patient').filter(isMrn);
      read = {
        room: roomName(textOf(room)).value,
        time: timeOf(textOf(cell('time'))),
        surgeon: surgeonName(textOf(cell('surgeon'))),
        initials: initialsOf(patient).value,
        mrn: textOf(mrn).match(/\d{6,10}/)?.[0],
      };
      if (guessedI) c.state.initials = 'check';
      // Two patients in one row: two cases ran together.
      if ((textOf(cell('patient')).match(/,/g) ?? []).length > 1 && c.procedure) c.state.procedure = 'check';
      // Only the name counts for how well it was read, not the age under it.
      const named = cell('patient').filter((w) => /[A-Za-z]/.test(w.text));
      const real = named.findIndex((w) => /,$/.test(w.text));
      const comma = real >= 0 ? real : named.findIndex((w) => /[.;]$/.test(w.text));
      from.initials = comma < 0 ? named : named.slice(0, comma + 2);
      from.surgeon = cell('surgeon').filter((w) => letters(w.text) && letters(read.surgeon ?? '').includes(letters(w.text)));
      from.mrn = mrn;
      from.time = cell('time');
      from.room = room;
    } else {
      // What is before the time is the room, when there is anything.
      const start = cells[0].slice(0, Math.max(0, cells[0].findIndex((w) => hasTime([w]))));
      const roomWords = start.length ? start : cells.length > 2 && !hasTime(cells[0]) && !cells[0].some(isMrn) && !PROCEDURE_HINT.test(textOf(cells[0])) && !/,/.test(textOf(cells[0])) ? cells[0] : [];
      const text = cells.map((ws) => fixDigits(textOf(ws === cells[0] ? ws.filter((w) => !roomWords.includes(w)) : ws))).filter(Boolean).join('\t');
      const found = parseOrPaste(text)[0];
      if (!found) {
        // A patient is there but the procedure isn't one the app knows: an empty row for her to fill, never a silent miss.
        if (lines.some((l) => l.words.some(isMrn))) out.push(c);
        continue;
      }
      read = { ...found, room: roomWords.length ? roomName(textOf(roomWords)).value : found.room === 'OR' ? '' : found.room, mrn: found.mrn ?? text.match(/(?<!\d)\d{6,10}(?!\d)/)?.[0] };
      // The unsure words, looked up in the cleaned procedure, so nothing taken out comes back.
      const inProcedure = lines.flatMap((l) => l.words).filter((w) => found.procedure.includes(w.text));
      c.procedure = found.procedure;
      for (const w of inProcedure) if (procedureText([w], other).value === UNREADABLE) c.procedure = c.procedure.replace(w.text, UNREADABLE);
      c.state.procedure = procedureText(inProcedure, other).state;
      const wordsWith = (v?: string) => (v ? lines.flatMap((l) => l.words).filter((w) => letters(w.text) && (letters(v).includes(letters(w.text)) || letters(fixDigits(w.text)).includes(letters(v)))) : []);
      from.surgeon = wordsWith(found.surgeon);
      from.time = wordsWith(found.time);
      from.mrn = wordsWith(read.mrn);
      from.room = roomWords.length ? roomWords : wordsWith(read.room);
    }

    for (const k of ['room', 'time', 'surgeon', 'initials', 'mrn'] as const) {
      const value = read[k];
      if (!value) continue;
      const ws = from[k] ?? [];
      // "l:00 PM" and "1:00 PM" are one reading of a time.
      const alike = (s: string) => (k === 'time' ? letters(s).replace(/[IL]/g, '1').replace(/O/g, '0') : letters(s));
      const agrees = ws.length > 0 && alike(secondReading(ws, other)) === alike(textOf(ws));
      // "AM" beside the time is short and often read with little confidence.
      const confidence = ws.length ? Math.min(...ws.filter((w) => letters(w.text) && !(k === 'time' && ws.length > 1 && /^[AP]M$/i.test(w.text))).map((w) => w.confidence)) : k === 'initials' ? 0 : SURE;
      if ((k === 'mrn' || k === 'time') && !agrees) { c.state[k] = 'unread'; continue; }
      if (ws.length && confidence < GUESS && !agrees) continue;
      c[k] = value;
      c.state[k] = agrees && confidence >= (k === 'time' || (k === 'room' && ROOM.test(value)) ? SURE_SHORT : SURE) && !(k === 'initials' && c.state.initials === 'check') ? 'ok' : 'check';
    }
    // No comma was read, so where the surname ends is a guess.
    if (c.initials && head && !textOf(from.initials ?? []).includes(',')) c.state.initials = 'check';
    const surgeon = c.surgeon ? knownSurgeon(c.surgeon, known) : null;
    if (surgeon) { c.surgeon = surgeon.value; c.state.surgeon = surgeon.exact ? 'ok' : 'check'; }
    else if (c.surgeon && (/(\.{2,}|…)$/.test(c.surgeon) || head?.headings.some((h) => h.unsure))) c.state.surgeon = 'check';
    if (c.time && letters(c.time) !== letters(textOf(from.time ?? []).match(TIME)?.[1] ?? '')) c.state.time = 'check';
    if (c.room && from.room?.length && !roomName(textOf(from.room)).sure) c.state.room = 'check';

    // No room on its own row: the heading above it, else the row above (to check).
    if (!textOf(from.room ?? [])) {
      const above = roomLines.filter((l) => l.y0 < y0).at(-1);
      if (above) {
        c.room = roomName(textOf(above.words)).value.match(ROOM)?.[1] ?? '';
        c.state.room = secondReading(above.words, other) === letters(textOf(above.words)) ? 'ok' : 'check';
      } else if (lastRoom) { c.room = lastRoom; c.state.room = 'check'; }
    }
    if (c.room) lastRoom = c.room;

    // A footer or a totals line has neither a procedure nor a patient.
    if (!c.procedure && !c.mrn && !c.initials) continue;
    out.push(c);
  }
  // "1:45" among "9:40 AM" and "12:30 PM" lost its half of the day, and so did "1:45" anywhere: nobody starts a case then.
  const halves = out.some((c) => /[AP]M$/i.test(c.time));
  for (const c of out) if (/^\d+:\d+$/.test(c.time) && (halves || parseInt(c.time) < 6)) c.state.time = 'check';
  // "1:45 AM" is "11:45 AM" with a digit lost, and so is an MRN shorter or longer than the others.
  for (const c of out) if (/^\d+:\d+\s*AM$/i.test(c.time) && parseInt(c.time) % 12 < 6) c.state.time = 'check';
  const usualLength = median(out.filter((c) => c.mrn).map((c) => c.mrn.length));
  if (out.filter((c) => c.mrn.length === usualLength).length > 1) for (const c of out) if (c.mrn && c.mrn.length !== usualLength) c.state.mrn = 'check';
  return withGaps(oddSurgeons(oddRooms(atTheEdge(out, height))), roomLines, height);
}

/**
 * Where Epic cut some names, one that also runs to the edge of the column may
 * have been cut without the reader seeing the "…".
 */
function atTheEdge(cases: CaseDraft[], height: number): CaseDraft[] {
  const edge = Math.max(0, ...cases.filter((c) => c.cut).map((c) => c.procedureEnd ?? 0));
  return cases.map((c) => (edge && !c.cut && !c.procedureWraps && (c.procedureEnd ?? 0) > edge - height * 2.2
    ? { ...c, cut: true, state: { ...c.state, procedure: 'check' as const } } : c));
}

/** "KEK OR 05" among several "KFK" rooms is more likely misread than a real room. */
function oddRooms(cases: CaseDraft[]): CaseDraft[] {
  const place = (c: CaseDraft) => c.room.replace(/\s*OR\s*\d+[A-Z]?$/, '');
  const count = (p: string) => cases.filter((c) => place(c) === p).length;
  return cases.map((c) => {
    const p = place(c);
    const near = cases.some((x) => {
      const q = place(x);
      return q !== p && q.length === p.length && [...q].filter((ch, i) => ch !== p[i]).length === 1 && count(q) >= count(p);
    });
    return near ? { ...c, state: { ...c.state, room: 'check' } } : c;
  });
}

/** "Quil" once beside "Quill" twice is more likely misread than another surgeon. */
function oddSurgeons(cases: CaseDraft[]): CaseDraft[] {
  const count = (n: string) => cases.filter((c) => c.surgeon === n).length;
  return cases.map((c) => (c.surgeon && cases.some((x) => x.surgeon && x.surgeon !== c.surgeon && editDistance(x.surgeon.toLowerCase(), c.surgeon.toLowerCase()) === 1 && count(x.surgeon) >= count(c.surgeon))
    ? { ...c, state: { ...c.state, surgeon: 'check' as const } } : c));
}

/** A hole between two cases big enough for another one: show it as a row that could not be read. */
function withGaps(cases: CaseDraft[], roomLines: Line[], height: number): CaseDraft[] {
  return cases.flatMap((c, i) => {
    const next = cases[i + 1];
    if (!c.band || !next?.band) return [c];
    const y0 = c.band.y1 + height * 0.4;
    const y1 = next.band.y0 - height * 0.4;
    const heading = roomLines.some((l) => l.y1 > y0 && l.y0 < y1);
    const usual = median(cases.slice(1).map((x, k) => (x.band?.y0 ?? 0) - (cases[k].band?.y1 ?? 0)));
    return heading || y1 - y0 < height * 1.6 || y1 - y0 < usual * 2 ? [c] : [c, { ...blank(), band: { y0, y1 } }];
  });
}

/** How tall the letters are on the picture, in its pixels. */
export const letterHeight = (words: ImageWord[]): number => median(tidy(words).map((w) => w.y1 - w.y0));

/** All the text, line by line, to look for the schedule's date. Never shown or kept. */
export function imageText(words: ImageWord[]): string {
  const w = tidy(words);
  return toLines(w, median(w.map((x) => x.y1 - x.y0))).map((l) => textOf(l.words)).join('\n');
}

/** With the row's patient known, only that name can be in there; without one, anything that looks like a name goes. */
const cleaned = (c: CaseDraft) => (c.withoutPatient ?? scrubProcedure)(c.procedure);

/** What still stops a row from being added, in her words. */
export function caseProblem(c: CaseDraft): string | null {
  if (!c.procedure.trim()) return 'Type the procedure, or remove this case.';
  if (c.procedure.includes(UNREADABLE)) return `Replace ${UNREADABLE} with the word in the picture.`;
  if (!c.room.trim()) return 'Type the room.';
  if (c.time.trim() && !new RegExp(`^${TIME.source}$`, 'i').test(c.time.trim())) return 'The time should look like 0730 or 7:30.';
  if (c.mrn.trim() && !/^\d{6,10}$/.test(c.mrn.trim())) return 'The MRN should be 6 to 10 digits.';
  if (!c.withoutPatient && patientIn(c.procedure)) return `"${patientIn(c.procedure)}" looks like a person's name. Take it out, or drop the comma.`;
  if (!cleaned(c)) return 'That procedure looks like a name or number.';
  return null;
}

/** The checked rows as cases. The procedure is cleaned again, in case she typed a name into it. */
export function toCases(drafts: CaseDraft[], withPatients: boolean): PastedCase[] {
  return drafts.map((c) => ({
    room: c.room.trim(),
    surgeon: c.surgeon.trim() || undefined,
    time: c.time.trim() || undefined,
    procedure: cleaned(c),
    ...(withPatients && c.initials.trim() ? { initials: c.initials.trim().toUpperCase() } : {}),
    ...(withPatients && c.mrn.trim() ? { mrn: c.mrn.trim() } : {}),
  }));
}

export interface Stretch { x0: number; x1: number }

/**
 * The parts of a picture worth showing, left to right: everything except wide
 * stretches where nothing changes from one column of pixels to the next.
 * Judged on the pixels, not on what was read, so words the readers missed are
 * never hidden. `keep` pixels stay on each side of a fold.
 */
export function inkedStretches(data: Uint8ClampedArray, width: number, height: number, keep: number): Stretch[] {
  const changes = (x: number) => {
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      if (Math.abs(data[i] - data[i - 4]) + Math.abs(data[i + 1] - data[i - 3]) + Math.abs(data[i + 2] - data[i - 2]) > 24) return true;
    }
    return false;
  };
  const out: Stretch[] = [];
  let from = 0;
  let last = 0; // the last column that changed
  const fold = (x: number) => {
    if (x - last <= keep * 3) return;
    if (last > 0) out.push({ x0: from, x1: last + keep });
    from = x - keep;
  };
  for (let x = 1; x < width; x++) if (changes(x)) { fold(x); last = x; }
  if (!last) return [{ x0: 0, x1: width }];
  out.push({ x0: from, x1: width - last > keep * 3 ? last + keep : width });
  return out;
}
