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
import { VOCABULARY } from './gyn-words';
import { initialsOf, longerPlace, patientIn, parseOrPaste, placeOf, PROCEDURE_HINT, ROOM, scrubKnown, scrubProcedure, TIME, type PastedCase } from './or-paste';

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
  /** Where each short field is on the picture, left to right, to show it when it needs a check. */
  at?: Partial<Record<CaseField, { x0: number; x1: number }>>;
  /** Where the procedure starts and ends on the picture, and whether it runs over more lines than one. */
  procedureStart?: number;
  procedureEnd?: number;
  procedureWraps?: boolean;
  /** Ends at the edge where Epic cut other names, with no "…" seen: whole or cut, hers to say. */
  maybeCut?: boolean;
  /** The space after the name before its cell ends, in letters, when the print told. */
  spaceLeft?: number;
  /** The picture ends in this row: more of the name can be on the next line. */
  endsPicture?: boolean;
  /** Scrolled half under the heading: the name can begin on a line that is hidden. */
  startsHidden?: boolean;
  /** Top of the last line of the name, and how far apart its lines are. */
  lastLine?: number;
  linePitch?: number;
  /** Middle of the name, and of the first line of the status: in a list with centered cells they say where the row begins and ends. */
  nameMiddle?: number;
  statusTop?: number;
  /** Top and bottom of what these fields were read from. */
  lines?: Partial<Record<CaseField, { y0: number; y1: number }>>;
  /** The edge is the only reason to check it. */
  edgeOnly?: boolean;
  /** Takes this row's own patient out of what she types. A function, so the name itself is never in the row's data. */
  withoutPatient?: (text: string) => string;
  /** The status says the case is canceled. */
  canceled?: boolean;
  /** Two patients were read in this row: two cases may have run together. */
  twoCases?: boolean;
  /** Where it is on the picture: top and bottom, in pixels. Null for one she adds. */
  band: { y0: number; y1: number } | null;
  /** The whole of its row, blank edges and lines the reader missed included: what the strip shows. */
  row?: { y0: number; y1: number };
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
/** "Dé&C" is "D&C". */
const fixLetters = (s: string) => s.replace(/^[1l|](?=&[DE]\b)/i, 'I').replace(/^(d)[^\sA-Z0-9&,;]{1,2}(?=&[ce]\b)/i, '$1');
/** Both readers can agree on letters no case name has: an accent, or an "&" between anything but D&C and the like. */
const oddLetters = (s: string) => /[^\x00-\x7f…–—‘’“”]/.test(s) || (/[A-Za-z0-9]&[A-Za-z0-9]/.test(s) && !/^\W*(D&C|D&E|I&D|A&P|E&C|L&D|H&P|C&S|S&C|T&A)\W*$/i.test(s));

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
  if (/\bsurg(eon)?s?\b|physician|\bprovi|attend/.test(l)) return 'surgeon';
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

export interface CellBox { x0: number; x1: number; y0: number; y1: number }
/** Is the middle of this word in the box? */
export const within = (w: CellBox, b: CellBox): boolean => { const [x, y] = [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2]; return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1; };

/**
 * How many cells this reading left out, and where the rows start. In a list with
 * each cell centered in its row, a reader that goes line by line loses cells
 * with two lines ("Scheduled" over the OR). `cells` is where they are, and
 * where the ones with a barely legible word are, in the row's own
 * stretch of the picture. Null when there is no heading row to go by.
 */
export function cellsMissing(words: ImageWord[], breaks: number[] = [], missed: CellBox[] = []): { blanks: number; top: number; cells: CellBox[] } | null {
  const tidied = tidy(words);
  if (!tidied.length) return null;
  const height = median(tidied.map((w) => w.y1 - w.y0));
  const lines = toLines(tidied, height);
  const head = findHeading(lines, height);
  if (!head) return null;
  const has = (...cs: Column[]) => head.headings.some((h) => cs.includes(h.column));
  const looked = ([['room', has('room', 'status')], ['surgeon', has('surgeon')], ['initials', has('patient')], ['time', has('time')], ['mrn', has('mrn')]] as const).filter(([, there]) => there).map(([k]) => k);
  const top = lines[head.last].y1;
  const from: Record<CaseField, Column[]> = { room: ['room', 'status'], surgeon: ['surgeon'], initials: ['patient'], time: ['time'], mrn: ['mrn'], procedure: ['procedure'] };
  const right = Math.max(...tidied.map((w) => w.x1));
  let blanks = 0;
  const cells: CellBox[] = [];
  const cases = readCases(words, words, [], [], breaks);
  for (const [i, c] of cases.entries()) {
    const mid = c.band ? (c.band.y0 + c.band.y1) / 2 : 0;
    // Without a line between the rows, halfway to the next one.
    const [above, below] = [cases[i - 1]?.band, cases[i + 1]?.band];
    const y0 = breaks.filter((b) => b < mid && b >= top - height).at(-1) ?? (c.band && above ? (above.y1 + c.band.y0) / 2 : Math.max(top, (c.band?.y0 ?? 0) - height * 0.8));
    const y1 = breaks.find((b) => b > mid) ?? (c.band && below ? (c.band.y1 + below.y0) / 2 : (c.band?.y1 ?? 0) + height * 0.8);
    for (const k of [...looked, 'procedure'] as const) {
      const at = head.headings.findIndex((h) => from[k].includes(h.column));
      if (k !== 'procedure' && !c[k]) blanks++;
      if (at < 0 || !c.band) continue;
      // A time ends under its heading and begins well left of it.
      const box = { x0: Math.max(0, head.headings[at].x0 - height * (k === 'time' ? 4 : 0.7)), x1: (head.headings[at + 1]?.x0 ?? right + height * 2) - height * 0.6, y0: y0 + 1, y1: y1 - 1 };
      if (!c[k] || tidied.some((w) => w.confidence < SURE && within(w, box)) || missed.some((m) => within(m, box))) cells.push(box);
    }
  }
  return { blanks, top, cells };
}

const DATE = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g;
const isMrn = (w: ImageWord) => /^\W*\d{6,10}\W*$/.test(w.text);
/** Where the picture ends (its height) and the print that its top or bottom edge slices. */
export interface PictureEnd { bottom: number; sliced: CellBox[]; /** Print that runs right up to the next column. */ atEdge?: CellBox[]; nameEnds?: NameEnd[] }
/** A Procedure cell, and the space `left` between its last print and the end of the cell, in letters. */
export interface NameEnd extends CellBox { left: number }
export interface Grid { /** Bottom of the heading row. */ top: number; /** Height of the letters. */ height: number; columns: { x0: number; column: string }[]; rows: { y0: number; y1: number }[] }

/**
 * The rows and columns of a list that has its heading row and a line (or a
 * change of background) between the rows, so that each cell can be read on its
 * own. Null when the picture has no such lines. `bottom` is its height.
 */
export function gridOf(words: ImageWord[], breaks: number[], bottom: number, least = 2): Grid | null {
  const tidied = tidy(words);
  if (!tidied.length) return null;
  const height = median(tidied.map((w) => w.y1 - w.y0));
  const lines = toLines(tidied, height);
  const head = findHeading(lines, height);
  if (!head) return null;
  const top = lines[head.last].y1;
  const edges = [top, ...breaks.filter((b) => b > top), bottom];
  const rows = edges.slice(1).map((y1, i) => ({ y0: edges[i], y1 })).filter((r) => r.y1 - r.y0 > height * (r.y1 === bottom ? 0.7 : 1.3)); // the picture can end in the middle of the last one
  const filled = rows.filter((r) => isRow(tidied.filter((w) => { const y = (w.y0 + w.y1) / 2; return y > r.y0 && y < r.y1; }), head.headings, height));
  return filled.length >= least ? { top, height, columns: head.headings, rows } : null;
}

/** Print in three or more columns is a case, also when neither its time nor its record number could be read. */
function isRow(words: ImageWord[], headings: Heading[], height: number): boolean {
  return intoColumns(words, headings, height).filter((ws, i) => headings[i].column !== 'other' && ws.some((w) => letters(w.text).length > 1)).length >= 3;
}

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

/**
 * A name sliced off right where the next column begins runs into it:
 * "LAPARCMbeki," is "LAPARC" and "Mbeki,". Split where the capitals of the
 * operation end, only in a word that crosses into the surgeon's column.
 */
function apartAt(words: ImageWord[], columns: Heading[], height: number): ImageWord[] {
  const at = columns.findIndex((h) => h.column === 'procedure');
  const edge = columns[at + 1]?.column === 'surgeon' ? columns[at + 1].x0 : undefined;
  if (at < 0 || edge === undefined) return words;
  return words.flatMap((w) => {
    if (w.x0 > edge - height * 0.2 || w.x1 < edge + height) return [w];
    const m = w.text.match(/^([^a-z]+?)((?:Mc|Mac|O['’]|D['’])?[A-Z][a-z][A-Za-z'’-]*[,.]?)$/);
    return m ? [{ ...w, text: m[1], x1: edge - 1 }, { ...w, text: m[2], x0: edge }] : [w];
  });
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

/**
 * Where one row of the list ends and the next begins: the thin line between
 * them, or the change of background in a striped list. Heights in the picture's
 * own pixels, from its RGBA values.
 */
export function rowBreaks(data: ArrayLike<number>, width: number, height: number): number[] {
  /** The background of each line of pixels: what more than half of it is. */
  const ground: number[] = [];
  const counts = new Uint32Array(256);
  for (let y = 0; y < height; y++) {
    counts.fill(0);
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) counts[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8]++;
    let mid = 0;
    for (let n = 0; (n += counts[mid]) < width / 2;) mid++;
    // Too mixed to be a background (a picture, a line full of text): as the line above.
    const same = counts[mid] + (counts[mid - 1] ?? 0) + (counts[mid + 1] ?? 0);
    ground.push(same > width * 0.5 || !y ? mid : ground[y - 1]);
  }
  const out: number[] = [];
  for (let y = 1; y < height; y++) if (Math.abs(ground[y] - ground[y - 1]) >= 2) { if (out.length && y - out.at(-1)! <= 4) out[out.length - 1] = y; else out.push(y); }
  return out;
}

/**
 * The cases by the lines drawn between them, which is surer than the gaps in
 * the text when cells are centered in their row. Null when the picture has no
 * such lines, or they don't fit what was read.
 */
function groupByBreaks(lines: Line[], breaks: number[], height: number, starts: (l: Line) => boolean, underHeading: boolean, headings?: Heading[]): Line[][] | null {
  const bands = new Map<number, ImageWord[]>();
  for (const w of lines.flatMap((l) => l.words)) {
    const at = breaks.filter((b) => b < (w.y0 + w.y1) / 2).length;
    bands.set(at, [...(bands.get(at) ?? []), w]);
  }
  const rows = [...bands].sort(([a], [b]) => a - b).map(([at, words]) => ({ closed: at < breaks.length, lines: toLines(words, height) }));
  const begins = rows.map((r) => r.lines.filter(starts).length);
  const started = rows.filter((r, i) => begins[i] || (headings && isRow(r.lines.flatMap((l) => l.words), headings, height))).length;
  if (started < 2 || rows.length - started >= started / 2) return null;
  return rows.flatMap((r, i) => {
    // A record number half a line below its time is still one case; two times are two.
    const times = r.lines.filter((l) => starts(l) && hasTime(l.words)).length;
    const mrns = r.lines.filter((l) => l.words.some(isMrn)).length;
    if (times > 1 || mrns > 1) return groupLines(r.lines, height, starts, underHeading || i > 0); // under a break, the top lines are the first case's too
    if (r.closed || !begins[i]) return [r.lines];
    // Nothing closes the last row: it is one case, down to the first wide gap (a footer).
    let to = r.lines.findLastIndex(starts);
    while (to + 1 < r.lines.length && r.lines[to + 1].y0 - r.lines[to].y1 < height * 1.1) to++;
    return [r.lines.slice(0, to + 1)];
  });
}

/** What the second reading saw where these words are. */
function secondReading(words: ImageWord[], second: ImageWord[]): string {
  // In the order of these words: the second reading may have gone down the columns instead of along the lines.
  const there = new Set(words.flatMap((a) => second.filter((b) => {
    const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return x > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && y > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
  })));
  return letters([...there].map((w) => w.text).join(''));
}

/** The start time. "7:30 AN" is a clipped "AM", "100 PM" lost its colon, and in "7115 AM" the colon was read as a 1. */
function timeOf(text: string): string | undefined {
  const t = fixDigits(text).replace(/(\d:\d\d)\s*([AP])[A-Z]{0,2}(?![A-Za-z])/i, '$1 $2M')
    .replace(/(?<![\d:.])([3-9])1([0-5]\d)\s*([AP])[A-Z]{0,2}(?![A-Za-z])/i, '$1:$2 $3M')
    .replace(/(?<![\d:.])(1[0-2]|[1-9])[.;,\s]?([0-5]\d)\s*([AP])[A-Z]{0,2}(?![A-Za-z])/i, '$1:$2 $3M');
  return t.match(TIME)?.[1];
}

/** "Fairban…" over "IMC OP…": a name cut short on its line ends there, and the next line is the department. */
function attending(words: ImageWord[], height: number): string {
  const lines = toLines(words, height).map((l) => textOf(l.words));
  const first = lines[0] ?? '';
  // "Strombe" over "HCH OP": the name is sliced off before its comma, and the department under it is nobody.
  const department = lines.length > 1 && !lines.join(' ').includes(',') && /[a-z]{2}/.test(first) && /^\W*(?!(?:MD|DO)\b)[A-Z&]{2,}\s+\S/.test(lines[1]);
  const short = (/(\.{2,}|…)$/.test(first) || department) && !first.includes(',');
  // A surname doesn't begin with a small L: "lqbal" is Iqbal.
  // A sliver of a name sliced off in the column before it: "( Whitaker".
  return `${surgeonName(short ? first : textOf(words)).replace(/[.…]+$/, '').replace(/^[^A-Za-zÀ-ÿ]+/, '').replace(/^[l1|](?=[a-z])(?!(?:a|as|os|e)\b)/, 'I')}${short ? '…' : ''}`;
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
    // "OR 11" in a tight font: the two ones run together into an M. A guess, so always hers to check.
    .replace(/\bORM\b/, 'OR 11')
    .replace(/\bOR\s*([O0-9lI]{1,2})\b/, (_, n: string) => `OR ${n.replace(/O/g, '0').replace(/[lI]/g, '1')}`);
  return { value: fixed.match(ROOM)?.[1] ?? fixed, sure: ROOM.test(fixed) && letters(fixed) === letters(t) };
}

const blank = (): CaseDraft => ({
  room: '', time: '', surgeon: '', procedure: '', initials: '', mrn: '', band: null,
  state: { room: 'unread', time: 'unread', surgeon: 'unread', procedure: 'unread', initials: 'unread', mrn: 'unread' },
});

/** An empty row for a case the reader missed. */
export const emptyCase = (room = ''): CaseDraft => ({ ...blank(), room, state: { ...blank().state, room: room ? 'check' : 'unread' } });

const STATUS_WORD = /^(set-?up|case|start(ed)?|finish(ed)?|wheels|delayed|hold|transport|sch|sched|scheduled|unscheduled|confirmed|unconfirmed|arrived|completed?|posted|pending|active|signed|in|out|pre-?op|post-?op|ready|new|not|yet|of|the|case|surgery|surgical|inpatient|outpatient|cancell?ed|add-?on|progress|started|no|show|checked|recovery|pacu|phase|prep|holding|closing|room|i{1,3})$/i;

/** The room inside a status cell ("Scheduled KFK OR 02"): the place without the status words. */
function roomInStatus(words: ImageWord[], height: number): ImageWord[] {
  // The OR is usually on a line of its own under the status: then nothing of the status can get into it.
  const alone = toLines(words, height).filter((l) => new RegExp(`^${ROOM.source}$`).test(roomName(textOf(l.words)).value) && l.words.every((w) => !STATUS_WORD.test(w.text)));
  if (alone.length === 1) {
    // A narrow column breaks "HCH OR 03" after the hospital: it is at the end of the line above.
    const above = placeOf(roomName(textOf(alone[0].words)).value) ? undefined : toLines(words, height).filter((l) => l.y1 <= alone[0].y0 + height * 0.5).at(-1);
    const place = above?.words.slice(above.words.findLastIndex((w) => STATUS_WORD.test(w.text.replace(/^\W+|\W+$/g, ''))) + 1) ?? [];
    return place.length && place.length <= 2 && /^(?:[A-Z]{2,5}|L&D|Area [A-Z])$/.test(textOf(place)) ? [...place, ...alone[0].words] : alone[0].words;
  }
  const bare = words.map((w) => w.text.replace(/^\W+|\W+$/g, ''));
  // "In Room KFK OR 1", "In OR KFK OR 1": a ROOM or OR without its number is the status, not the place.
  const left = words.filter((w, i) => !STATUS_WORD.test(bare[i]) && !(/^phase$/i.test(bare[i - 1] ?? '') && /^[Il1|]{1,3}$|^[23]$/.test(bare[i])) && !TIME.test(w.text) && !/^[AP]M$/i.test(w.text)
    && !(/^(room|or)$/i.test(bare[i]) && !/^#?(?=.*\d|[OlI]{1,2}$)[\dOlI]{1,3}[A-Z]?$/.test(bare[i + 1] ?? '') && bare.slice(i + 1).some((b) => /OR/.test(b))));
  return ROOM.test(roomName(textOf(left)).value) || left.some((w) => /\d/.test(w.text)) ? left : [];
}

/**
 * The surgeon as she already writes them, from her saved plans. One letter off
 * or cut short is put right when only one person fits, and marked to check.
 */
function knownSurgeon(name: string, known: string[]): { value: string; exact: boolean } | null {
  const low = name.toLowerCase();
  // A capital I, a small l and a 1 are one stroke, and a g and a q nearly so: "lgbal" is Iqbal.
  const stroke = (s: string) => s.toLowerCase().replace(/[l1|]/g, 'i').replace(/g/g, 'q');
  const alike = known.filter((k) => stroke(k) === stroke(name));
  const exact = known.find((k) => k.toLowerCase() === low) ?? (alike.length === 1 ? alike[0] : undefined);
  if (exact) return { value: exact, exact: true };
  const stem = low.replace(/(\.{2,}|…)$/, '');
  const near = known.filter((k) => (stem !== low && stem.length >= 3 && k.toLowerCase().startsWith(stem)) || (low.length >= 4 && k.length >= 5 && editDistance(low, k.toLowerCase()) === 1));
  // "Wau" is most likely Wu, when nobody else in her plans has so short a name; hers to say.
  if (!near.length && low.length <= 3) near.push(...known.filter((k) => k.length <= 3 && editDistance(low, k.toLowerCase()) === 1));
  return near.length === 1 ? { value: near[0], exact: false } : null;
}

const inField = (w: string) => VOCABULARY.has(w.toLowerCase());
/** "lud removal" is "Iud": the two letters look the same in Epic's font. "HY STEROSCOPIC" is one word with a gap read into it. */
function mended(out: string[], word: string): string[] {
  const capital = word.replace(/^l(?=[a-z]{2})/, 'I');
  if (capital !== word && !inField(word.replace(/[^A-Za-z]/g, '')) && inField(capital.replace(/[^A-Za-z]/g, ''))) word = capital;
  const last = out.at(-1);
  const [, whole, end] = word.match(/^([A-Za-z]{2,})([,;.…)]*)$/) ?? [];
  if (last && whole && /^[A-Za-z]{1,8}$/.test(last) && !inField(last) && !inField(whole) && inField(last + whole)) return [...out.slice(0, -1), last + whole + end];
  return [...out, word];
}

/** The words of a procedure, with the ones that can't be made out as "[?]". */
function procedureText(words: ImageWord[], second: ImageWord[], patient = ''): { value: string; state: FieldState; } {
  let state: FieldState = 'ok';
  const scrubbed = scrubKnown(words.map((w) => {
    const agrees = !letters(w.text) || secondReading([w], second) === letters(w.text);
    if (w.confidence < GUESS && !agrees) { state = 'check'; return UNREADABLE; }
    if (w.confidence < GUESS || !agrees || oddLetters(w.text)) state = 'check';
    return w.text;
  }).join(' ').replace(/([A-Za-z]-) (?=[A-Za-z])/g, '$1').split(' ').reduce<string[]>(mended, []).join(' '), patient);
  if (scrubbed.odd) state = 'check';
  // A speck before the first letter is read as a quote or a dash.
  scrubbed.value = scrubbed.value.replace(/^['’‘`"“”.,;:|~_*-]+\s*(?=[A-Za-z])/, '');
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
 * she already has in her plans, `places` the hospitals of her rooms there.
 * `breaks` is where the picture has a line between two rows (`rowBreaks`),
 * `missed` is print on it that `first` has no word for, `end` where it stops.
 */
export function readCases(first: ImageWord[], second: ImageWord[], known: string[] = [], places: string[] = [], breaks: number[] = [], missed: CellBox[] = [], end?: PictureEnd): CaseDraft[] {
  const atEdge = end?.atEdge;
  let words = tidy(first);
  let other = tidy(second);
  if (!words.length) return [];
  const height = median(words.map((w) => w.y1 - w.y0));
  let all = toLines(words, height);
  const inferred = () => { const headings = inferColumns(all, height, known); return headings && { headings, last: -1 }; };
  const head = findHeading(all, height) ?? inferred();
  if (head) {
    [words, other] = [apartAt(words, head.headings, height), apartAt(other, head.headings, height)];
    all = toLines(words, height);
  }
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
  const listed = body.filter((l) => !isRoomLine(l));
  const underHeading = !!head && head.last >= 0;
  const groups = groupByBreaks(listed, breaks, height, starts, underHeading, head?.headings) ?? groupLines(listed, height, starts, underHeading);

  const out: CaseDraft[] = [];
  /** What each surgeon was read from, to tell a surname from a first name whose surname was missed. */
  const written = new Map<CaseDraft, string>();
  const faint = new Set<CaseDraft>();
  let lastRoom = '';
  const bands = new Map<CaseDraft, Line[]>();
  /** Rows that took the room of the row above. */
  const copied = new Set<CaseDraft>();
  for (const lines of groups) {
    const y0 = Math.min(...lines.map((l) => l.y0));
    const y1 = Math.max(...lines.map((l) => l.y1));
    const c = blank();
    c.band = { y0, y1 };
    bands.set(c, lines);

    // Which words are in which column. Without a heading row, the columns are the line's own cells.
    const main = lines.find(starts) ?? lines[0];
    const columns: Heading[] = head?.headings ?? cellsOf(main.words, height * 1.6).map((cell) => ({ x0: cell[0].x0, column: 'other' }));
    // Line by line within each column: the lines of two columns need not be level.
    const cells = intoColumns(lines.flatMap((l) => l.words), columns, height).map((ws) => toLines(ws, height).flatMap((l) => l.words));
    const cell = (k: Column) => cells[columns.findIndex((h) => h.column === k)] ?? [];
    // Print in this row that no word was read from: a word of the name is missing there.
    const bandTop = breaks.filter((b) => b < (y0 + y1) / 2).at(-1) ?? y0 - height * 0.8;
    const bandEnd = breaks.find((b) => b > (y0 + y1) / 2) ?? y1 + height * 0.8;
    const here = missed.filter((m) => m.y0 >= bandTop - height * 0.3 && m.y1 <= bandEnd + height * 0.3).map((m) => ({ ...m, text: UNREADABLE, confidence: 100 }));
    const lost = head ? intoColumns(here, columns, height) : columns.map(() => []);
    const lostIn = (k: Column) => lost[columns.findIndex((h) => h.column === k)] ?? [];
    const withLost = toLines([...cell('procedure'), ...lostIn('procedure')], height).flatMap((l) => l.words);

    const from: Partial<Record<CaseField, ImageWord[]>> = {};
    let read: Partial<PastedCase> = {};
    let mrnAtEdge = false;
    /** Both sizes have this OR and one read it well. / Only one size has it, the other with a letter too many. */
    let roomSure = false, roomOnce = false;
    if (head) {
      // "lvy" is "Ivy": a name doesn't start with a small L.
      const patient = textOf(cell('patient').filter((w) => /[A-Za-z]/.test(w.text))).replace(/(^|[\s,])[l1|](?=[a-z])(?!(?:a|as|os|e)\b)/g, '$1I').replace(/\s*\d.*$/, '');
      const guessedI = patient !== textOf(cell('patient').filter((w) => /[A-Za-z]/.test(w.text))).replace(/\s*\d.*$/, '');
      const proc = procedureText(withLost, other, patient);
      c.procedure = proc.value;
      c.state.procedure = lostIn('procedure').length && proc.value ? 'check' : proc.state;
      if (/,/.test(patient)) c.withoutPatient = (text) => scrubKnown(text, patient).value;
      // The notes sometimes say what the procedure column cuts off or leaves out.
      const CUT = /\s*(?:\.{2,}|…)\W*$/;
      const words = cell('procedure');
      if (words.length) c.procedureStart = Math.min(...words.map((w) => w.x0));
      c.procedureEnd = Math.max(0, ...words.map((w) => w.x1));
      c.procedureWraps = words.some((w) => w.y0 > words[0].y1);
      const tops = toLines(words, height).map((l) => l.y0);
      if (tops.length) c.lastLine = tops.at(-1);
      const middle = (l: Line) => (l.y0 + l.y1) / 2;
      const nameLines = toLines(words, height).filter((l) => letters(textOf(l.words)));
      if (nameLines.length) c.nameMiddle = (middle(nameLines[0]) + middle(nameLines.at(-1)!)) / 2;
      const statusLines = toLines(cell('status'), height);
      if (statusLines.length > 1) c.statusTop = middle(statusLines[0]);
      if (tops.length > 1) c.linePitch = Math.min(...tops.slice(1).map((y, i) => y - tops[i]));
      // A word alone on its line that runs up to the next column was too long for this one: its end can be cut off without a "…".
      const next = columns[columns.findIndex((h) => h.column === 'procedure') + 1]?.x0;
      if (next && c.procedureWraps && toLines(words, height).some((l) => l.words.length === 1 && l.words[0].x1 > next - height * 1.2 && !VOCABULARY.has(l.words[0].text.toLowerCase().replace(/[^a-z]/g, '')))) c.state.procedure = 'check';
      // One line that runs right up to the next column: sliced off there when Epic shows no "…". Whole or not, hers to say.
      const ends = Math.max(0, ...toLines(words, height).slice(-1).flatMap((l) => l.words.map((w) => w.x1)));
      c.spaceLeft = words.length ? (end?.nameEnds ?? []).find((b) => (b.y0 + b.y1) / 2 > bandTop && (b.y0 + b.y1) / 2 < bandEnd)?.left : undefined;
      // Told from the print where it could be: half a letter there is often not read at all. More space than between two words, and nothing was sliced off.
      if (next && !c.procedureWraps && (c.spaceLeft !== undefined ? c.spaceLeft <= 0.9 : ends > next - height * 2)) c.maybeCut = true;
      // "WITH POLYPECTOMY" is the rest of a name whose first line doesn't show.
      if (c.procedure && /^(?:WITH|AND|OF)\b/i.test(c.procedure)) c.state.procedure = 'check';
      // "CONIZATION," or "… WITH": more was meant to follow.
      c.cut = CUT.test(c.procedure) || /(,|\b(?:WITH|AND|OF))$/i.test(textOf(words).trim());
      if (c.cut || !PROCEDURE_HINT.test(c.procedure)) {
        const notes = procedureText(cell('notes'), other, patient).value;
        const same = letters(c.procedure.replace(CUT, ''));
        if (PROCEDURE_HINT.test(notes) && !CUT.test(notes) && (!c.procedure || (c.cut && same.length >= 4 && letters(notes).startsWith(same)))) {
          c.procedure = notes; c.cut = false; c.state.procedure = 'check';
        } else if (c.cut) c.state.procedure = 'check';
      }
      if (c.cut || !c.procedure) c.maybeCut = false; else if (c.maybeCut) { c.edgeOnly = c.state.procedure === 'ok'; c.state.procedure = 'check'; }
      c.canceled = /\bcancell?ed\b/i.test(textOf(cell('status')));
      let room = cell('room').length ? cell('room') : roomInStatus(cell('status'), height);
      const where = cell('room').length ? 'room' : 'status';
      const [placeAt, placeEnd] = [columns.findIndex((h) => h.column === where), columns[columns.findIndex((h) => h.column === where) + 1]?.x0 ?? Infinity];
      const again = other.filter((w) => (w.y0 + w.y1) / 2 > bandTop && (w.y0 + w.y1) / 2 < bandEnd && w.x0 >= (columns[placeAt]?.x0 ?? 0) - height && w.x1 < placeEnd + height * 0.5);
      const second = where === 'room' ? again : roomInStatus(again, height);
      // One size read "LDSORG6", the other "LDS OR 6" and well: the same number, one letter too many.
      if (second.length && ROOM.test(roomName(textOf(second)).value) && second.every((w) => w.confidence >= SURE) && (cell('status').length || cell('room').length)) {
        const [seen, clear] = [secondReading(second, cell(where)), letters(textOf(second))];
        if (seen && seen !== clear && seen.replace(/\D/g, '') === clear.replace(/\D/g, '') && editDistance(seen, clear) === 1) { room = second; roomOnce = true; }
        else if (seen === clear) roomSure = true;
      }
      const mrn = cell('mrn').length ? cell('mrn') : cell('patient').filter(isMrn);
      read = {
        room: roomName(textOf(room)).value,
        time: timeOf(textOf(cell('time'))),
        surgeon: attending(cell('surgeon'), height),
        initials: initialsOf(patient).value,
        mrn: textOf(mrn).match(/\d{6,10}/)?.[0],
      };
      if (guessedI) c.state.initials = 'check';
      // A number that runs right into the next column can have lost its last digits there.
      const afterMrn = columns[columns.findIndex((h) => h.column === 'mrn') + 1]?.x0;
      mrnAtEdge = cell('mrn').length > 0 && afterMrn !== undefined && Math.max(...cell('mrn').map((w) => w.x1)) > afterMrn - height * 0.6;
      // Two patients in one row: two cases ran together.
      const people = textOf(cell('patient'));
      if ((people.match(/[A-Za-z],/g) ?? []).length > 1 || (people.match(/\by\.?\s?o\b/gi) ?? []).length > 1 || mrn.filter(isMrn).length > 1 || (fixDigits(textOf(cell('time'))).match(new RegExp(TIME.source, 'gi')) ?? []).length > 1) {
        c.twoCases = true;
        if (c.procedure) c.state.procedure = 'check';
      }
      written.set(c, textOf(cell('surgeon')));
      // Only the name counts for how well it was read, not the age under it.
      const named = cell('patient').filter((w) => /[A-Za-z]/.test(w.text));
      const real = named.findIndex((w) => /,$/.test(w.text));
      const comma = real >= 0 ? real : named.findIndex((w) => /[.;]$/.test(w.text));
      from.initials = comma < 0 ? named : named.slice(0, comma + 2);
      from.surgeon = cell('surgeon').filter((w) => letters(w.text) && letters(read.surgeon ?? '').includes(letters(w.text)));
      from.mrn = mrn;
      from.time = cell('time');
      from.room = room;
      const spot = (ws: ImageWord[]) => (ws.length ? { x0: Math.min(...ws.map((w) => w.x0)), x1: Math.max(...ws.map((w) => w.x1)) } : undefined);
      const level = (ws: ImageWord[]) => (ws.length ? { y0: Math.min(...ws.map((w) => w.y0)), y1: Math.max(...ws.map((w) => w.y1)) } : undefined);
      c.lines = { time: level(cell('time')), surgeon: level(from.surgeon), initials: level(from.initials), mrn: level(mrn) };
      const place = cell('room').length ? cell('room') : cell('status');
      c.at = { room: spot(place), time: spot(cell('time')), surgeon: spot(cell('surgeon')), initials: spot(cell('patient')), mrn: spot(mrn) };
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

    let clipped = false;
    for (const k of ['room', 'time', 'surgeon', 'initials', 'mrn'] as const) {
      const value = read[k];
      if (!value) continue;
      const ws = from[k] ?? [];
      // "l:00 PM" and "1:00 PM" are one reading of a time, "OR O8" and "OR 08" of a room.
      const alike = (s: string) => (k === 'time' || k === 'room' ? letters(s).replace(/[IL]/g, '1').replace(/O/g, '0') : k === 'surgeon' ? letters(s).replace(/^[L1](?=[BCDFGKMNPQRSTVWXZ])/, 'I') : letters(s));
      const agrees = ws.length > 0 && alike(secondReading(ws, other)) === alike(textOf(ws));
      // "AM" beside the time is short and often read with little confidence.
      const confidence = ws.length ? Math.min(...ws.filter((w) => letters(w.text) && !(k === 'time' && ws.length > 1 && /^[AP][A-Z]{0,2}$/i.test(w.text))).map((w) => w.confidence)) : k === 'initials' ? 0 : SURE;
      // "7:15 AM" and "7115 AM" are the same time, one with its colon misread: kept, to check.
      const sameTime = k === 'time' && !agrees && ws.length > 0 && timeOf(secondReading(ws, other)) !== undefined && letters(timeOf(secondReading(ws, other))!) === letters(value);
      // Only the M of "AM" is under the next column: every digit and the A were read twice.
      const upToM = (v: string) => letters(v).match(/^\d{3,4}[AP]/)?.[0];
      const clippedM = k === 'time' && confidence >= SURE_SHORT && upToM(textOf(ws)) !== undefined && upToM(textOf(ws)) === upToM(secondReading(ws, other)) && upToM(value) === upToM(textOf(ws));
      if (sameTime || clippedM) { c.time = value; clipped = clippedM; c.state.time = clipped ? 'ok' : 'check'; continue; }
      if ((k === 'mrn' || k === 'time') && !agrees) { c.state[k] = 'unread'; continue; }
      if (ws.length && confidence < GUESS && !agrees) continue;
      c[k] = value;
      c.state[k] = agrees && confidence >= (k === 'time' || (k === 'room' && ROOM.test(value)) ? SURE_SHORT : SURE) && !(k === 'initials' && c.state.initials === 'check') ? 'ok' : 'check';
      // "LDS" can come back with no confidence at all and still be read alike twice: right when that OR is on the list elsewhere, read well.
      if (k === 'room' && c.state.room === 'check' && agrees && ROOM.test(value) && (ws.at(-1)!.confidence >= 50 || roomSure)) { if (!roomSure) faint.add(c); c.state.room = 'ok'; }
      if (k === 'room' && roomOnce) { faint.add(c); c.state.room = 'ok'; }
    }
    // No comma was read, so where the surname ends is a guess.
    if (c.initials && head && !textOf(from.initials ?? []).includes(',')) c.state.initials = 'check';
    const surgeon = c.surgeon ? knownSurgeon(c.surgeon, known) : null;
    if (surgeon) { c.surgeon = surgeon.value; c.state.surgeon = surgeon.exact ? 'ok' : 'check'; }
    else if (c.surgeon && (/(\.{2,}|…)$/.test(c.surgeon) || head?.headings.some((h) => h.unsure))) c.state.surgeon = 'check';
    // "Igbal", who is not in her plans: a g there is most likely a q.
    if (c.surgeon && !surgeon && /q(?!u)|g(?=[bdjkpqtvz])/i.test(c.surgeon)) c.state.surgeon = 'check';
    if (c.time && letters(c.time) !== letters(textOf(from.time ?? []).match(TIME)?.[1] ?? '') && !clipped) c.state.time = 'check';
    if (c.room && from.room?.length && !roomName(textOf(from.room)).sure) c.state.room = 'check';
    if (c.mrn && mrnAtEdge) c.state.mrn = 'check';
    // A number, an OR or an attending sliced off by a narrow column: what is left can look whole.
    if (head) {
      const edge = (k: Column, ws?: ImageWord[]) => {
        const i = columns.findIndex((h) => h.column === k);
        const next = columns[i + 1]?.x0;
        const [top, end] = ws?.length ? [Math.min(...ws.map((w) => w.y0)), Math.max(...ws.map((w) => w.y1))] : [bandTop, bandEnd];
        return i >= 0 && next !== undefined && (atEdge ?? []).some((b) => b.x0 >= columns[i].x0 && b.x0 < next && Math.min(b.y1, end) - Math.max(b.y0, top) > 0);
      };
      if (c.mrn && edge('mrn', from.mrn)) c.state.mrn = 'check';
      if (c.room && (edge('room', from.room) || edge('status', from.room))) c.state.room = 'check';
      // With its comma there the surname is whole, whatever is cut off after it.
      if (c.surgeon && !(written.get(c) ?? '').includes(',') && edge('surgeon')) c.state.surgeon = 'check';
    }
    // Something in that cell wasn't read: another digit of the OR, "Canceled", a second surname.
    if (c.room && (lostIn('room').length || lostIn('status').length)) c.state.room = 'check';
    for (const k of ['time', 'mrn', 'surgeon'] as const) if (c[k] && lostIn(k).some((m) => (from[k] ?? []).some((w) => Math.min(w.y1, m.y1) - Math.max(w.y0, m.y0) > 0))) c.state[k] = 'check';

    // No room on its own row: the heading above it, else the row above (to check).
    if (!textOf(from.room ?? [])) {
      const above = roomLines.filter((l) => l.y0 < y0).at(-1);
      if (above) {
        c.room = roomName(textOf(above.words)).value.match(ROOM)?.[1] ?? '';
        c.state.room = secondReading(above.words, other) === letters(textOf(above.words)) ? 'ok' : 'check';
      } else if (lastRoom) { c.room = lastRoom; c.state.room = 'check'; copied.add(c); }
    }
    if (c.room) lastRoom = c.room;

    // A footer or a totals line has neither a procedure nor a patient.
    if (!c.procedure && !c.mrn && !c.initials && !(head && isRow(lines.flatMap((l) => l.words), head.headings, height))) continue;
    out.push(c);
  }
  // Where most rows print their own OR, one without it was not read: "Which OR?", never the OR of the case above.
  if (hasRoomColumn && copied.size * 2 <= out.length) for (const c of out) if (copied.has(c)) { c.room = ''; c.state.room = 'unread'; }
  // A line near a case that went to no case: part of its name or its OR may be on it.
  const taken = new Set(groups.flat().flatMap((l) => l.words));
  const spare = listed.map((l) => ({ ...l, words: l.words.filter((w) => !taken.has(w)) })).filter((l) => l.words.length);
  for (const c of out) {
    if (!c.band || !bands.has(c)) continue;
    const near = spare.filter((l) => l.y1 > c.band!.y0 - height * 1.8 && l.y0 < c.band!.y1 + height * 1.8).flatMap((l) => l.words);
    if (!near.length || !head) continue;
    const cells = intoColumns(near, head.headings, height);
    head.headings.forEach((h, i) => {
      if (!cells[i].length) return;
      if (h.column === 'procedure' && c.procedure) c.state.procedure = 'check';
      if ((h.column === 'status' || h.column === 'room') && c.room) c.state.room = 'check';
      if (h.column === 'surgeon' && c.surgeon) c.state.surgeon = 'check';
    });
  }
  // What the strip shows: the row from line to line, never into the case above or below.
  out.forEach((c, i) => {
    if (!c.band) return;
    const { y0, y1 } = c.band;
    const [above, below] = [out[i - 1]?.band?.y1 ?? -Infinity, out[i + 1]?.band?.y0 ?? Infinity];
    const top = breaks.filter((b) => b <= y0 + 1).at(-1);
    const end = breaks.find((b) => b >= y1 - 1);
    c.row = {
      y0: Math.max(above, top !== undefined && y0 - top < height * 8 ? top : y0 - height * 1.8),
      y1: Math.min(below, end !== undefined && end - y1 < height * 8 ? end : y1 + height * 1.8),
    };
  });
  if (end && head) {
    const more = rowAtTheEnd(out, end, head.headings, breaks, height);
    // The sliver is the next case's then, not the end of the last one's name.
    atPictureEnd(out, more ? { ...end, sliced: end.sliced.filter((b) => b.y1 < end.bottom - 1) } : end, head.headings, breaks, height, underHeading);
    if (more) out.push(more);
  }
  if (head) offCenter(out, height, underHeading);
  if (head && underHeading) underTheHeading(out, breaks, all[head.last].y1, height);
  checkSurgeons(out, written, known);
  // "1:45" among "9:40 AM" and "12:30 PM" lost its half of the day, and so did "1:45" anywhere: nobody starts a case then.
  const halves = out.some((c) => /[AP]M$/i.test(c.time));
  for (const c of out) if (/^\d+:\d+$/.test(c.time) && (halves || parseInt(c.time) < 6)) {
    c.state.time = 'check';
    // Cases start between 7 in the morning and 6 at night: filled in, still hers to check.
    if (halves && parseInt(c.time) <= 12) c.time += parseInt(c.time) >= 7 && parseInt(c.time) < 12 ? ' AM' : ' PM';
  }
  // "1:45 AM" is "11:45 AM" with a digit lost, and so is an MRN shorter or longer than the others.
  for (const c of out) if (/^\d+:\d+\s*AM$/i.test(c.time) && parseInt(c.time) % 12 < 6) c.state.time = 'check';
  const usualLength = median(out.filter((c) => c.mrn).map((c) => c.mrn.length));
  if (out.filter((c) => c.mrn.length === usualLength).length > 1) for (const c of out) if (c.mrn && c.mrn.length !== usualLength) c.state.mrn = 'check';
  const clear = new Set([...places.flatMap((p) => out.filter((c) => faint.has(c) && placeOf(c.room) === p).map((c) => c.room)), ...out.filter((c) => !faint.has(c) && c.state.room === 'ok').map((c) => c.room)]);
  for (const c of faint) if (c.state.room === 'ok' && !clear.has(c.room)) c.state.room = 'check';
  return withGaps(oddSurgeons(oddRooms(atTheEdge(out, height), places)), roomLines, height);
}

/**
 * The screenshot stops in the middle of its last row (or, without a heading
 * row, starts in the middle of its first): what is left of the name can look
 * whole. Also when the edge falls right between two lines of a wrapped name.
 */
function atPictureEnd(cases: CaseDraft[], { bottom, sliced }: PictureEnd, headings: Heading[], breaks: number[], height: number, underHeading: boolean) {
  const at = (c: CaseDraft | undefined, boxes: CellBox[]) => {
    if (!c?.band) return;
    const cells = intoColumns(boxes.map((b) => ({ ...b, x0: b.x0 + height, x1: b.x1 - height, text: UNREADABLE, confidence: 100 })), headings, height);
    headings.forEach(({ column }, i) => {
      if (!cells[i].length) return;
      if (column === 'procedure') { c.endsPicture = true; c.maybeCut = !c.cut; c.edgeOnly = false; c.state.procedure = c.procedure ? 'check' : 'unread'; }
      if ((column === 'status' || column === 'room') && c.room) c.state.room = 'check';
      for (const [k, name] of [['time', 'time'], ['surgeon', 'surgeon'], ['mrn', 'mrn'], ['initials', 'patient']] as const) {
        // Under the attending is the department, under the patient the age: only their own line counts.
        if (column === name && c[k] && cells[i].some((b) => Math.min(b.y1, c.lines?.[k]?.y1 ?? 0) > Math.max(b.y0, c.lines?.[k]?.y0 ?? 0))) c.state[k] = 'check';
      }
    });
  };
  const near = (c: CaseDraft | undefined, y0: number, y1: number) => c?.band && c.band.y0 - height * 2.5 < y1 && c.band.y1 + height * 2.5 > y0 && !breaks.some((b) => b > c.band!.y1 && b < y0) && !breaks.some((b) => b > y1 && b < c.band!.y0);
  const last = cases.at(-1);
  const under = sliced.filter((b) => b.y1 >= bottom - 1 && near(last, b.y0, b.y1));
  at(last, under);
  if (!underHeading) at(cases[0], sliced.filter((b) => b.y0 <= 1 && near(cases[0], b.y0, b.y1)));
  // No name on two lines to measure by: about twice the letters.
  const pitch = Math.min(height * 2.2, ...cases.map((c) => c.linePitch ?? Infinity));
  if (last?.band && last.procedure && !last.endsPicture && last.lastLine !== undefined && !breaks.some((b) => b > last.lastLine! + height && b <= bottom) && bottom <= last.lastLine + pitch + 1) {
    Object.assign(last, { endsPicture: true, maybeCut: !last.cut, edgeOnly: false });
    last.state.procedure = 'check';
  }
}

/**
 * Where Epic centers each cell in its row, the middle of the name is level with
 * the time. One that is higher or lower has a line that doesn't show: past the
 * end of the picture, under the heading, or not read.
 */
function offCenter(cases: CaseDraft[], height: number, underHeading: boolean) {
  const time = (c: CaseDraft) => (c.lines?.time ? (c.lines.time.y0 + c.lines.time.y1) / 2 : undefined);
  const lower = cases.map((c) => (time(c) !== undefined && c.nameMiddle !== undefined ? c.nameMiddle - time(c)! : undefined));
  // Centered: the time is level with the middle of the two lines of the status, or of the names on more than one line.
  const under = cases.flatMap((c) => (time(c) !== undefined && c.statusTop !== undefined ? [time(c)! - c.statusTop] : []));
  const wrapped = lower.filter((n, i): n is number => n !== undefined && !!cases[i].procedureWraps && i > 0 && i < cases.length - 1);
  if (under.length ? median(under) < height * 0.4 : wrapped.length < 2 || Math.abs(median(wrapped)) > height * 0.25) return;
  const level = lower.filter((n): n is number => n !== undefined && Math.abs(n) < height * 0.4).length;
  if (level < 2 || level * 2 < lower.length) return;
  cases.forEach((c, i) => {
    const n = lower[i];
    if (n === undefined || Math.abs(n) < height * 0.4 || !c.procedure) return;
    c.state.procedure = 'check';
    if (n < 0 && i === cases.length - 1 && !c.cut) Object.assign(c, { endsPicture: true, maybeCut: true, edgeOnly: false });
    if (n > 0 && i === 0 && underHeading) c.startsHidden = true;
  });
}

/**
 * A case of which the picture shows only a sliver: half a line of letters under
 * the last case. Nothing of it can be read, so it is an empty row for her to
 * fill in or take out, never left out without a word.
 */
function rowAtTheEnd(cases: CaseDraft[], { bottom, sliced }: PictureEnd, headings: Heading[], breaks: number[], height: number): CaseDraft | null {
  const last = cases.at(-1);
  const boxes = sliced.filter((b) => b.y1 >= bottom - 1);
  if (!last?.band || !boxes.length) return null;
  const y0 = Math.min(...boxes.map((b) => b.y0));
  const ends = last.band.y1;
  if (!breaks.some((b) => b >= ends - 1 && b <= y0 + 1)) {
    // No line between them: as far below as the cases are apart, and further than the lines of one cell.
    const usual = median(cases.slice(1).map((c, i) => (c.band?.y0 ?? 0) - (cases[i].band?.y1 ?? 0)));
    const lines = Math.min(...cases.map((c) => c.linePitch ?? Infinity), height * 1.8) - height;
    if (cases.length < 3 || y0 - ends < usual * 0.8 || y0 - ends < lines * 1.4) return null;
  }
  // Two cells or more, so a page number is no case.
  const cells = intoColumns(boxes.map((b) => ({ ...b, x0: b.x0 + height, x1: b.x1 - height, text: UNREADABLE, confidence: 100 })), headings, height);
  if (cells.filter((c) => c.length).length < 2) return null;
  const band = { y0, y1: bottom };
  return { ...blank(), band, row: { y0: Math.max(ends, y0 - height * 3), y1: bottom }, endsPicture: true };
}

/**
 * A list scrolled under Epic's heading row: the first case can begin above what
 * shows. Its print then stands closer to the heading than the others do to the
 * line above them.
 */
function underTheHeading(cases: CaseDraft[], breaks: number[], headingEnd: number, height: number) {
  const above = (c: CaseDraft) => { const b = breaks.filter((x) => c.band && x <= c.band.y0 + 2).at(-1); return b === undefined || !c.band ? null : c.band.y0 - b; };
  const [first, ...others] = cases;
  const line = breaks.find((b) => b >= headingEnd - 2);
  if (!first?.band || line === undefined) return;
  const next = breaks.find((b) => b > line + 1);
  // Not even a line of it could be read.
  if (next !== undefined && first.band.y0 > next - 2 && next - line >= height * 0.5) {
    cases.unshift({ ...blank(), band: { y0: line, y1: next }, row: { y0: line, y1: next }, startsHidden: true });
    return;
  }
  const space = others.map(above).filter((n): n is number => n !== null);
  // Half letters right under the heading can be read as standing on its line.
  const own = first.band.y0 - line;
  // Or what stands on the first line of a row is not there at all.
  const without = (!first.time || !first.initials) && others.every((c) => c.time && c.initials);
  // A line under the whole row is not the heading's: then its place says nothing.
  const tight = own < Math.min(...space) * 0.5 && line < first.band.y0 + height;
  if (space.length < 2 || (!tight && !without)) return;
  first.startsHidden = true;
  if (first.procedure && first.state.procedure === 'ok') first.state.procedure = 'check';
  if (first.initials) first.state.initials = 'check';
  // With its first line gone, what stands under the attending is the department.
  if (first.surgeon && !first.time) { first.surgeon = ''; first.state.surgeon = 'unread'; }
}

/**
 * Where Epic cut some names, one that also runs to the edge of the column may
 * have been cut without the reader seeing the "…".
 */
function atTheEdge(cases: CaseDraft[], height: number): CaseDraft[] {
  // Epic wraps the names in this list: one that ends near the next column was not sliced.
  if (!cases.some((c) => c.cut) && cases.some((c) => c.procedureWraps && c.state.procedure === 'ok')) return cases.map((c) => (c.maybeCut && !c.endsPicture ? { ...c, maybeCut: false, state: { ...c.state, procedure: c.edgeOnly ? 'ok' as const : 'check' as const } } : c));
  const edge = Math.max(0, ...cases.filter((c) => c.cut).map((c) => c.procedureEnd ?? 0));
  return cases.map((c) => (edge && !c.cut && !c.procedureWraps && (c.procedureEnd ?? 0) > edge - height * 2.2 && !(c.spaceLeft !== undefined && c.spaceLeft > 1.7)
    ? { ...c, maybeCut: true, state: { ...c.state, procedure: 'check' as const } } : c));
}

/**
 * "Nina" out of "Petrov, Nina, MD" with the surname missed is not the surgeon,
 * and nothing about how well it was read says so. Where the list writes
 * "Last, First", a name without its comma is only sure when it is a surname
 * from another row or from her plans. A surgeon's name in a case name is a word
 * from the next column.
 */
function checkSurgeons(cases: CaseDraft[], written: Map<CaseDraft, string>, known: string[]) {
  const TITLE = /^(MD|DO|PhD|MPH|MBBS|FACOG|FACS|PA|NP|CNM)\b/i;
  /** The comma between surname and first name, not the one before MD. */
  const inFull = (c: CaseDraft) => /^\W*[A-Za-z][^,]*[A-Za-z][^,]*,\s*[A-Za-z]/.test(written.get(c) ?? '') && !TITLE.test(written.get(c)!.split(',')[1].trim());
  const full = cases.filter((c) => c.surgeon && inFull(c));
  const sure = new Set([...full.map((c) => c.surgeon), ...known].map((n) => n.toLowerCase()));
  for (const c of cases) {
    if (!c.surgeon || !written.has(c) || known.some((k) => k.toLowerCase() === c.surgeon.toLowerCase())) continue;
    // "Lindgren, …": the list cut off the first name, the surname before the comma is whole.
    if (/^\W*[A-Za-z][^,]*[a-z],\s*(\.{2,}|…)/.test(written.get(c)!) && letters(c.surgeon).length > 1) continue;
    const alone = !/[A-Za-z]{2,}[\s.]+(?:[A-Z]\.?\s+)?[A-Za-z]{2,}/.test(written.get(c)!.split(',')[0]);
    if (letters(c.surgeon).length < 2 || (!inFull(c) && (full.length ? !sure.has(c.surgeon.toLowerCase()) : alone && /,/.test(written.get(c)!)))) {
      c.state.surgeon = 'check';
      // "Nina, MD" where another row says "Petrov, Nina, MD": most likely the same one, still hers to check.
      const first = c.surgeon.replace(/[^A-Za-z]/g, '').toLowerCase();
      const theirs = new Set(full.filter((f) => { const n = written.get(f)!.split(',')[1].trim().split(/[^A-Za-z'’-]/)[0].toLowerCase(); return n.length > 2 && first.startsWith(n); }).map((f) => f.surgeon));
      if (theirs.size === 1) c.surgeon = [...theirs][0];
    }
  }
  const names = [...new Set([...cases.filter((c) => c.surgeon.length > 2).map((c) => c.surgeon), ...known])].map((n) => n.toLowerCase());
  for (const c of cases) if (c.procedure.toLowerCase().split(/[^a-z'’-]+/).some((w) => w && names.includes(w))) c.state.procedure = 'check';
}

/** Letters that look so alike that neither of two places that differ only by one of them can be trusted ("KEK", "KFK"). */
const LOOKALIKE = ['EF', 'OQ', 'OD', 'CG', 'HN', 'MN', 'UV', 'IL', 'PR', 'KX', 'VY'];

/** "KEK OR 05" among several "KFK" rooms, or one letter off a hospital in her plans, is more likely misread than a real room. */
export function oddRooms(cases: CaseDraft[], places: string[] = []): CaseDraft[] {
  const place = (c: CaseDraft) => placeOf(c.room);
  // "OR 08" where the others say "HCH OR 08": the hospital was not read. Put back when only one room fits, to check either way.
  // The same when every OR lost it and her plans name hospitals.
  if (places.length || cases.filter((c) => place(c)).length * 2 > cases.length) {
    const number = (c: CaseDraft) => c.room.match(/OR\s*0*(\d+[A-Z]?)$/)?.[1];
    cases = cases.map((c) => {
      if (place(c) || !number(c)) return c;
      const same = [...new Set(cases.filter((x) => place(x) && number(x) === number(c)).map((x) => x.room))];
      return { ...c, room: same.length === 1 ? same[0] : c.room, state: { ...c.state, room: 'check' } };
    });
  }
  const differ = (p: string, q: string) => (p.length === q.length ? [...p].flatMap((ch, i) => (ch === q[i] ? [] : [[ch, q[i]].sort().join('')])) : []);
  const count = (p: string) => cases.filter((c) => place(c) === p).length;
  return cases.map((c) => {
    const p = place(c);
    if (!p || places.includes(p)) return c;
    const near = [...places, ...cases.map(place)].some((q) => longerPlace(p, q)) || places.some((q) => differ(p, q).length === 1)
      // "MC" where the others say "IMC": a thin first letter was lost.
      || [...places, ...cases.map(place)].some((q) => q.length === p.length + 1 && editDistance(p, q) === 1 && (places.includes(q) || count(q) >= count(p)))
      || cases.some((x) => { const off = differ(p, place(x)); return off.length === 1 && (count(place(x)) >= count(p) || LOOKALIKE.includes(off[0])); });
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
  if (c.time.trim() && !new RegExp(`^${TIME.source}$`, 'i').test(c.time.trim())) return 'The time should look like 0730 or 1315.';
  if (/^[1-5]:\d\d$/.test(c.time.trim())) return `Is ${c.time.trim()} morning or afternoon? Type it like 1345.`;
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
