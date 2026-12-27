/**
 * Full names to pick from when a case name on an Epic screenshot is cut off or
 * misread (2026-12-26, her ask: "completion of the case names … can be
 * suggested"). Only ever a suggestion: nothing here changes a case by itself.
 *
 * Where a suggestion comes from, best first, and always said beside it:
 *   1. names in her own saved plans, that attending's first
 *   2. names she has already completed in the screenshots being checked
 *   3. ordinary OB/GYN procedure names (COMMON). Written from general use, not
 *      copied from Epic's list, so they are labeled "common name".
 *      With them: the names and labels of the case conference app (case-labels.ts).
 *      One in the field this attending mostly works in comes first, and says so.
 *   4. the text itself with a cut or misread word completed
 * All in the browser: no AI, no server call.
 */
import { editDistance } from './master-schedule';
import { inPrintedOrder, readableCase, sameWording } from './case-wording';
import { APP_NAMES, LIST_NAMES, fieldOf, labelFor, usualField } from './case-labels';
import { COMMON, VOCABULARY } from './gyn-words';
import { scrubProcedure } from './or-paste';
import { attendingsOf, loadAllWeeks, type WeekSchedule } from './schedule-builder';

/** A name she has used, whose it was and how often. */
export interface UsedName { name: string; by: Record<string, number>; count: number; /** Completed in these screenshots, not saved yet. */ now?: boolean }
/** `label` is how her conference lists write it ("TLH, BS"), when that is shorter. */
export interface NameSuggestion { name: string; why: string; label?: string }

const plain = (s: string) => s.toLowerCase().replace(/(\.{2,}|…)/g, ' ').replace(/[^a-z0-9&?]+/g, ' ').trim();
const wordsIn = (s: string) => plain(s).split(' ').filter(Boolean);

const LEAD = /^\s*(?:[A-Z]?\d{1,2}[.:]\d{1,2}(?:\s*[AP]M\b)?|\d{4}\b|TF\b)[\s:–-]*/i;
export const CUT = /(\.{2,}|…)\W*$/;

/** Case names in saved plans, with whose they were. A line with a name or number in it, or still cut off, is not one. */
export function usedNames(weeks: Pick<WeekSchedule, 'dayPlans'>[]): UsedName[] {
  const found = new Map<string, UsedName>();
  for (const block of weeks.flatMap((w) => Object.values(w.dayPlans ?? {})).flatMap((p) => p.or)) {
    const surgeons = attendingsOf(block);
    for (const line of block.cases ?? []) {
      const whose = surgeons.find((s) => line.trim().endsWith(`(${s})`)) ?? (surgeons.length === 1 ? surgeons[0] : undefined);
      const name = readableCase(line.replace(LEAD, '').replace(/\s*>.*$/, '').replace(whose ? ` (${whose})` : /$^/, '').trim());
      if (name.length < 3 || CUT.test(name) || name.includes('[?]') || scrubProcedure(name) !== name) continue;
      note(found, name, whose);
    }
  }
  return [...found.values()];
}

function note(found: Map<string, UsedName>, name: string, whose: string | undefined, now?: boolean) {
  const key = plain(name);
  const had = found.get(key) ?? { name, by: {}, count: 0, ...(now ? { now } : {}) };
  had.count++;
  if (whose) had.by[whose.toLowerCase()] = (had.by[whose.toLowerCase()] ?? 0) + 1;
  found.set(key, had);
}

export const loadUsedNames = (): UsedName[] => usedNames(Object.values(loadAllWeeks()));

/** Her names plus the ones already right in the screenshots she is checking. */
export function withThisWeek(used: UsedName[], cases: { procedure: string; surgeon: string }[]): UsedName[] {
  const found = new Map(used.map((u) => [plain(u.name), { ...u, by: { ...u.by } }]));
  for (const c of cases) if (c.procedure.trim().length > 2) note(found, readableCase(c.procedure), c.surgeon || undefined, true);
  return [...found.values()];
}

/** The vocabulary word this one was meant to be, when it is not a word itself. */
const OPERATION = /(ostomy|ectomy|otomy|oscopy|olysis|plasty|rrhaphy|pexy|centesis|desis|cleisis)$/;

function meant(word: string, vocabulary: Set<string>, slip = 2): string[] {
  if (word.length < 5 || /\d/.test(word) || vocabulary.has(word) || vocabulary.has(word.replace(/s$/, ''))) return [];
  // "HYSTEROTOMY" is not a misread "HYSTERECTOMY": with its ending whole, a word is only a slip within the same kind of operation.
  const kind = word.match(OPERATION)?.[1];
  const near = [...vocabulary].filter((v) => (!kind || (v.endsWith(kind) && editDistance(v, word) === 1)) && v.length >= 5
    && (Math.abs(v.length - word.length) <= 2 || (word.length >= 7 && v.startsWith(word)))
    && (editDistance(v, word) === 1 || (word.length >= 7 && v.startsWith(word)) || (slip > 1 && word.length >= 9 && editDistance(v, word) === 2)));
  const closest = Math.min(...near.map((v) => editDistance(v, word)));
  return near.filter((v) => editDistance(v, word) === closest);
}

/** Has she used exactly this name before? */
export const usedBefore = (text: string, used: UsedName[]): boolean => used.some((u) => !u.now && sameWording(u.name, text));

const vocabularyOf = (used: UsedName[]) => new Set([...VOCABULARY, ...used.flatMap((u) => wordsIn(u.name))]);

/** "VULVAWITH": the space between two words was not read. */
const JOINED = /^([a-z]{4,})(?:with|and)$|^(?:with|and)([a-z]{4,})$/;
const joined = (text: string) => wordsIn(text).some((w) => {
  if (VOCABULARY.has(w)) return false;
  const half = w.match(JOINED);
  // Also two words of the field in one: "VAGINALAPPROACH".
  return (!!half && VOCABULARY.has(half[1] ?? half[2])) || [...w].some((_, i) => i >= 5 && w.length - i >= 5 && VOCABULARY.has(w.slice(0, i)) && VOCABULARY.has(w.slice(i)));
});

/** Read alike by both readers, a word on the line still looks misread: one letter off a word of the field, or its end is missing. */
export function looksMisread(text: string, used: UsedName[]): boolean {
  if (/[A-Za-z]{3}[\\)}\]|](?=\s|$)/.test(text) && !/[({[]/.test(text)) return true;
  if (joined(text)) return true;
  // Words that only she has used can be misreads she once let through, so they don't count as known here.
  const vocabulary = vocabularyOf(used.filter((u) => !u.now && u.count > 1));
  // Two letters off ("TRACHELECTON") counts too, unless the word ends the way an operation does: then it can be one no list has.
  return wordsIn(text.replace(CUT, '')).some((w) => meant(w, vocabulary, OPERATION.test(w) ? 1 : 2).length > 0);
}

/** "IUD REMC", "PERINEORRHAPHY, C": a name on its way into an email that stops in the middle of a word, with no "…" to say so. */
export function endsMidWord(text: string): boolean {
  const t = text.trim();
  if (/,\s*[A-Z]$/.test(t)) return true;
  const word = t.match(/(?:^|[\s,-])([A-Za-z]{4,})$/)?.[1].toLowerCase();
  if (!word || VOCABULARY.has(word) || VOCABULARY.has(word.replace(/s$/, '')) || /^(with|right|left|both|side|deep|cysto|cath|tube|tubes|laparoscopy)$/.test(word)) return false;
  // Sliced through a letter, the last one can be read as another.
  return [...VOCABULARY].some((v) => v.length > word.length && (v.startsWith(word) || v.startsWith(word.slice(0, -1))));
}

/** The likeliest ends of a cut word, likeliest first. More than the word list can say: "SALP…" is rarely a salpingotomy. */
const LIKELY = ['salpingectomy', 'salpingo-oophorectomy', 'hysterectomy', 'hysteroscopy', 'cystoscopy', 'cystectomy', 'myomectomy', 'oophorectomy', 'laparoscopic', 'laparoscopy', 'laparotomy', 'lymphadenectomy', 'sacrocolpopexy', 'colporrhaphy', 'endometrial', 'endometriosis', 'excision', 'dilation', 'curettage', 'ablation', 'biopsy', 'trachelectomy', 'vulvectomy', 'conization', 'exploratory', 'debulking', 'bilateral', 'unilateral', 'uterosacral', 'suspension', 'polypectomy', 'removal', 'insertion', 'sentinel', 'adhesions', 'radical', 'robotic', 'surgical', 'septum', 'abdominal', 'mirena', 'vagina', 'vulva', 'cervix', 'perineum'];
/** A capital I, a small l and a 1 are one stroke in Epic's font. */
const fold = (s: string) => s.replace(/[l1]/g, 'i');
/** What usually comes next in the same case, for a name cut off after its first operation. General use, like COMMON. */
const NEXT: [RegExp, string[]][] = [
  [/\bhysteroscopy( (diagnostic|operative))?$/, ['DILATION AND CURETTAGE', 'POLYPECTOMY', 'MYOMECTOMY', 'ENDOMETRIAL ABLATION', 'IUD REMOVAL', 'IUD INSERTION']],
  [/\bdiagnostic laparoscopy$/, ['EXCISION OF ENDOMETRIOSIS', 'OVARIAN CYSTECTOMY', 'LYSIS OF ADHESIONS', 'CHROMOPERTUBATION', 'BILATERAL SALPINGECTOMY', 'HYSTEROSCOPY', 'CYSTOSCOPY', 'POSSIBLE LAPAROTOMY', 'POSSIBLE EXCISION OF ENDOMETRIOSIS']],
  [/\blaparoscopy( (diagnostic|operative|surgical))?$/, ['EXCISION OF ENDOMETRIOSIS', 'OVARIAN CYSTECTOMY', 'BILATERAL SALPINGECTOMY', 'LYSIS OF ADHESIONS', 'CHROMOPERTUBATION', 'SALPINGO-OOPHORECTOMY', 'CYSTOSCOPY']],
  [/\b(hysterectomy( (total|vaginal|abdominal|laparoscopic|robot assisted))*|tlh|tvh|tah)$/, ['BILATERAL SALPINGECTOMY', 'BILATERAL SALPINGO-OOPHORECTOMY', 'CYSTOSCOPY', 'LYSIS OF ADHESIONS', 'UTEROSACRAL LIGAMENT SUSPENSION', 'STAGING', 'SENTINEL LYMPH NODE BIOPSY']],
  [/\blaparotomy( exploratory)?$/, ['TUMOR DEBULKING', 'BILATERAL SALPINGO-OOPHORECTOMY', 'STAGING', 'MYOMECTOMY', 'LYSIS OF ADHESIONS', 'OMENTECTOMY']],
  [/\bexam under anesthesia$/, ['IUD REMOVAL', 'IUD INSERTION', 'DILATION AND CURETTAGE', 'BIOPSY', 'CYSTOSCOPY', 'VAGINA']],
  [/\b(d&c|curettage)$/, ['HYSTEROSCOPY', 'POLYPECTOMY', 'IUD INSERTION', 'IUD REMOVAL', 'SUCTION']],
  [/(colpopexy|\bcolporrhaphy|\bcolpocleisis|ligament suspension|ligament fixation)$/, ['CYSTOSCOPY', 'MIDURETHRAL SLING', 'PERINEORRHAPHY', 'SUPRACERVICAL HYSTERECTOMY']],
  [/\bsling$/, ['CYSTOSCOPY', 'ANTERIOR AND POSTERIOR COLPORRHAPHY', 'PERINEORRHAPHY']],
  [/\bendometriosis$/, ['LYSIS OF ADHESIONS', 'OVARIAN CYSTECTOMY', 'CYSTOSCOPY', 'HYSTEROSCOPY']],
  [/(salpingectomy|oophorectomy|\bbso?)$/, ['CYSTOSCOPY', 'LYSIS OF ADHESIONS', 'STAGING', 'OMENTECTOMY']],
  [/\b(lymphadenectomy|lymph node (biopsy|dissection)|debulking|staging)$/, ['OMENTECTOMY', 'CYSTOSCOPY', 'LYSIS OF ADHESIONS']],
  [/\b(myomectomy|ovarian cystectomy|adhesions)$/, ['CHROMOPERTUBATION', 'CYSTOSCOPY', 'HYSTEROSCOPY']],
  [/\bpolypectomy$/, ['DILATION AND CURETTAGE', 'IUD INSERTION', 'ENDOMETRIAL ABLATION']],
  [/\bendometrial ablation$/, ['BILATERAL SALPINGECTOMY', 'DILATION AND CURETTAGE', 'IUD INSERTION']],
];
/** "HYSTEROSCOPY, DIL…" → "HYSTEROSCOPY, DILATION AND CURETTAGE": the next operation, as far as it shows. */
function nextOperations(text: string): string[] {
  const seen = text.replace(CUT, '').replace(/[\s,;]+$/, '');
  const small = !/[A-Z]{4}/.test(seen);
  const dressed = (s: string) => (small ? s.toLowerCase().replace(/\biud\b/, 'IUD') : s);
  // Longest first part first: "D&C, HYSTEROSCOPY, IUD" goes on from the hysteroscopy.
  for (const at of [...seen.matchAll(/,\s*|\s+(?:with|and)\s+|$/gi)].map((m) => ({ head: seen.slice(0, m.index), join: m[0] || ', ', rest: seen.slice(m.index + m[0].length) })).reverse()) {
    const ways = NEXT.find(([after]) => after.test(plain(at.head)))?.[1];
    if (!ways) continue;
    const rest = fold(plain(at.rest));
    const left = ways.filter((w) => fold(plain(w)).startsWith(rest) && !plain(at.head).includes(plain(w)));
    if (left.length) return left.slice(0, 4).map((w) => at.head + at.join + dressed(w));
  }
  return [];
}
/** What a site or an operation can be after "OF": enough to finish a word of two letters. */
const SITES = ['cervix', 'vulva', 'vagina', 'uterus', 'ovary', 'perineum', 'polyp', 'adhesions', 'endometriosis'];
function endings(seen: string, before: string, vocabulary: Set<string>): string[] {
  const word = seen;
  if (word.length === 2) {
    if (/\bof( the)?\W*$/i.test(before)) { const at = SITES.filter((s) => s.startsWith(word)); return at.length === 1 ? at : []; }
    if (word === 'hy' && /\b(total|supracervical|subtotal|vaginal|abdominal|radical|simple|laparoscopic)\W*$/i.test(before)) return ['hysterectomy'];
    return word === 'po' && /,\s*$/.test(before) ? ['possible'] : [];
  }
  // After a drainage, a biopsy or a lesion comes where it is, not another operation: "I&D, VULV…" is no vulvectomy.
  if (/(\bi&d|\bdrainage|\bbiops(y|ies)|\blesions?|\bmass)\b(\s+of)?[,\s]*$/i.test(before) && word.length >= 3) {
    const at = [...(/i&d|drainage/i.test(before) ? ['vulvar abscess', 'bartholin abscess', 'labial abscess'] : []), ...SITES].filter((s) => s.startsWith(word) && s !== word);
    if (at.length) return at.slice(0, 2);
  }
  // Both tubes or both adnexa is what usually follows, unless the line has said so already.
  if (word.length >= 3 && 'bilateral'.startsWith(word) && !/salping|ooph|\bbso?\b/i.test(before)) return ['bilateral salpingectomy', 'bilateral salpingo-oophorectomy', 'bilateral'];
  const only = /\bovar(y|ian)\W*$/i.test(before) ? 'cystectomy' : /\b(total|supracervical|subtotal|vaginal|abdominal|radical|simple|modified)\W*$/i.test(before) ? 'hysterectomy' : '';
  if (word.length >= 3 && only.startsWith(word)) return [only];
  const likely = LIKELY.filter((w) => fold(w).startsWith(fold(word)) && w !== word && !(/\b(total|assisted|robotic)\W*$/i.test(before) && /^lapar(oscopy|otomy)$/.test(w)));
  // "DIAGNOSTIC LAPAR…" ends in the noun.
  if (/\b(diagnostic|operative)\W*$/i.test(before)) likely.sort((a, b) => Number(/scopy$/.test(b)) - Number(/scopy$/.test(a)));
  if (/\b(port|catheter|chemo\w*)\b/i.test(before) && 'intraperitoneal'.startsWith(word)) return ['intraperitoneal'];
  if (/\b(removal|insertion)( of)?\W*$/i.test(before) && 'intrauterine'.startsWith(word)) return ['intrauterine device'];
  if (word.length < 4) return likely.slice(0, 3);
  return [...new Set([...likely, ...[...vocabulary].filter((v) => v.startsWith(word) && !v.endsWith('ally') && !/ional$/.test(v) && !(likely.length && (/^lapar(oscopy|otomy)$/.test(v) || likely.some((l) => l.startsWith(v)))) && !(v === 'abdomen' && !/\bof( the)?\W*$/i.test(before)))])].slice(0, 3);
}

const FOLLOWS: Record<string, string> = { supracervical: 'hysterectomy', midurethral: 'sling', lysis: 'of adhesions', sentinel: 'lymph node biopsy', uterosacral: 'ligament suspension', sacrospinous: 'ligament fixation', intrauterine: 'device', tubal: 'ligation' };

/** The line with each misread word put right, and a cut last word completed. */
function repaired(text: string, cut: boolean, used: UsedName[]): string[] {
  const vocabulary = vocabularyOf(used);
  const parts = text.replace(CUT, '').trim().split(/\s+/);
  let options: string[][] = [[]];
  parts.forEach((part, i) => {
    // "SALPINGO-OOPHORECTOM": only the part after the hyphen.
    const [, before, tail] = part.match(/^(.*[A-Za-z]-)?(.*)$/)!;
    const word = plain(tail);
    let ways = word.includes(' ') ? [] : meant(word, vocabulary);
    if (cut && i === parts.length - 1 && word.length >= 2 && !word.includes(' ') && (!vocabulary.has(word) || LIKELY.some((w) => w !== word && w.startsWith(word)))) {
      const said = parts.slice(0, i).join(' ') + (before ?? '');
      ways = endings(word, said, vocabulary);
      // Sliced through a letter, the last one can be read as another: "LAPAROSCOF".
      if (!ways.length && !CUT.test(text) && word.length >= 5) ways = endings(word.slice(0, -1), said, vocabulary);
    }
    const upper = part === part.toUpperCase();
    const end = part.match(/[,;]$/)?.[0] ?? '';
    const next = ways.length && ways.length <= 3 ? ways.map((w) => (before ?? '') + (upper ? w.toUpperCase() : w) + end) : [part];
    // What nearly always comes after a whole last word: "MIDURETHRAL…" is a sling.
    if (cut && i === parts.length - 1) { const after = FOLLOWS[plain(ways.length === 1 ? ways[0] : word)]; if (after && next.length === 1) next[0] = `${next[0]} ${upper ? after.toUpperCase() : after}`; }
    options = options.flatMap((o) => next.map((n) => [...o, n])).slice(0, 4);
  });
  return options.map((o) => o.join(' ')).filter((o) => o !== parts.join(' '));
}

/**
 * Word by word: each word on the picture is the next word of the name, whole,
 * a letter off, or with its end missing; an unread one stands for one to three words.
 */
function byWord(name: string, text: string, cut: boolean): number | null {
  const full = wordsIn(name);
  const seen = text.replace(CUT, '').replace(/\[\?\]/g, ' ? ').split(/\s+/).flatMap((w) => (w === '?' ? ['?'] : wordsIn(w)));
  if (seen.filter((w) => w.length >= 5).length < 2) return null;
  const like = (a: string, b: string, last: boolean) => (a === b ? 0
    : (a.length >= 5 && b.startsWith(a)) || (last && cut && b.startsWith(a)) ? 1
      : a.length >= 5 && editDistance(a, b) <= (a.length >= 9 ? 2 : 1) ? 1 : null);
  const from = (i: number, j: number): number | null => {
    if (i === seen.length) return cut || j === full.length ? 0 : null;
    if (seen[i] === '?') {
      const ways = [1, 2, 3].filter((n) => j + n <= full.length).map((n) => from(i + 1, j + n)).filter((n): n is number => n !== null);
      return ways.length ? 1 + Math.min(...ways) : null;
    }
    if (j >= full.length) return null;
    const here = like(seen[i], full[j], i === seen.length - 1);
    const rest = here === null ? null : from(i + 1, j + 1);
    return rest === null ? null : here! + rest;
  };
  const apart = from(0, 0);
  return apart !== null && apart <= Math.ceil(seen.length / 2) ? apart : null;
}

/** Does this full name fit what is on the picture? 0 = exactly, 1+ = letters apart, null = no. */
function fits(name: string, text: string, cut: boolean, least = 4): number | null {
  const full = fold(plain(name).replace(/ /g, ''));
  if (text.includes('[?]')) {
    // Each unread word can be anything; the rest must be there in order.
    const parts = text.replace(CUT, '').split('[?]').map((p) => fold(plain(p).replace(/ /g, '')));
    let at = 0;
    for (const [i, p] of parts.entries()) {
      const found = full.indexOf(p, at);
      if (found < 0 || (i === 0 && found !== 0)) return byWord(name, text, cut);
      at = found + p.length;
    }
    return parts.join('').length >= least && (cut || !parts.at(-1) || full.endsWith(parts.at(-1)!)) ? 0 : byWord(name, text, cut);
  }
  const seen = fold(plain(text).replace(/ /g, ''));
  const loose = byWord(name, text, cut);
  if (seen.length < 3 || plain(name) === plain(text)) return null;
  if (cut) {
    if (full.startsWith(seen)) return 0;
    // No "…": the name was sliced, maybe through its last letter ("PC" is the start of "POSSIBLE").
    if (!CUT.test(text) && seen.length >= 8 && (full.startsWith(seen.slice(0, -1)) || (seen.length >= 14 && fold(wordsIn(text).at(-1)!).length >= 6 && full.startsWith(seen.slice(0, -2))))) return 1;
    // "LAPAROSCORP…": the letter that the "…" follows is often read with one too many before it.
    if (seen.length >= 9 && full.startsWith(seen.slice(0, -2) + seen.slice(-1))) return 1;
    // A letter off, but not in what is left of the cut word: "WITH D…" is no myomectomy.
    const last = fold(wordsIn(text.replace(CUT, '')).at(-1) ?? '');
    const end = last.length <= 3 ? last : last.slice(-2);
    return seen.length >= 7 && [-1, 0, 1].some((n) => { const part = full.slice(0, seen.length + n); return part.endsWith(end) && editDistance(part, seen) === 1; }) ? 1 : null;
  }
  const apart = editDistance(full, seen);
  return apart <= Math.max(1, Math.floor(seen.length / 12)) ? apart : loose;
}

/**
 * Up to five full names for a case name that is cut off (`cut`), has an unread
 * word, or looks misread. The name as it stands is never offered back.
 */
export function suggestNames(text: string, surgeon: string, used: UsedName[], cut: boolean): NameSuggestion[] {
  // Half a letter at the edge, read as a sign: "BILATERAL &".
  if (cut && !text.includes('[?]')) text = text.replace(/\s+[^A-Za-z0-9\s.…]$/, '');
  const whose = surgeon.trim().toLowerCase();
  const out = new Map<string, NameSuggestion & { apart: number; rank: number; count: number }>();
  const offer = (name: string, why: string, rank: number, count: number, apart: number) => {
    if (joined(name)) return;
    name = readableCase(name);
    const key = plain(name);
    if (key && !sameWording(name, text) && !out.has(key)) out.set(key, { name, why, rank, count, apart });
  };
  for (const u of used) {
    const his = u.by[whose] ?? 0;
    // Hardly anything readable: only what this attending usually does is worth offering.
    const inOrder = inPrintedOrder(u.name, text);
    const ways = [u.name, inOrder].flatMap((n) => (n ? fits(n, text, cut, his ? 1 : 4) ?? [] : []));
    const apart = ways.length ? Math.min(...ways) : null;
    if (apart === null) continue;
    if (his) offer(u.name, `${surgeon.trim()}, ${his === 1 ? 'once' : `${his} times`}${u.now ? ' here' : ''}`, 0, his, apart);
    else offer(u.name, u.now ? 'in these screenshots' : 'in your plans', 1, u.count, apart);
  }
  const field = whose ? usualField(used.filter((u) => u.by[whose]).map((u) => ({ name: u.name, count: u.by[whose] }))) : null;
  const general = (name: string, why: string) => {
    const apart = fits(name, text, cut);
    if (apart === null) return;
    // What the rest of their list says about them: a hint for the order, never a reason to leave a name out.
    if (field && fieldOf(name) === field) offer(name, `${why}, ${surgeon.trim()} mostly does ${field}`, 1.9, 0, apart);
    else offer(name, why, 2, 0, apart);
  };
  for (const name of COMMON) general(name, 'common name');
  for (const name of [...APP_NAMES, ...LIST_NAMES]) general(name, 'in your case conference app');
  if (cut && !text.includes('[?]')) nextOperations(text).forEach((name, i) => offer(name, 'often done together, check in Epic', 2.5, -i, 0));
  if (!text.includes('[?]')) repaired(text, cut, used).forEach((name, i) => offer(name, cut ? 'word completed, the rest is not shown' : 'close match, check the picture', cut ? 3 : 1.5, -i, cut && !CUT.test(text) ? 1 : 0));
  // Half a name ("…, UTEROSACRAL") beside the whole one, or a site that is no operation ("HYSTERECTOMY, UTERUS"), helps nobody.
  const names = [...out.keys()];
  for (const [key, o] of out) if (o.rank === 3 && (names.some((n) => n.startsWith(`${key} `)) || /hysterectomy,\s*uter(us|ine)$/i.test(o.name) || (out.size > 1 && /\b(exploratory|lymphatic)$/i.test(o.name) && !/laparo\w+,\s*exploratory$/i.test(o.name)))) out.delete(key);
  const sorted = [...out.values()].sort((a, b) => a.apart - b.apart || a.rank - b.rank || b.count - a.count || a.name.length - b.name.length);
  // "LAPAROSCOP…" can be LAPAROSCOPY or LAPAROSCOPIC: one kind of common name doesn't take every place.
  const kinds = new Map<string, number>();
  const later = new Set(sorted.filter((s) => {
    const first = wordsIn(s.name)[0];
    kinds.set(first, (kinds.get(first) ?? 0) + (s.rank >= 1.9 ? 1 : 0));
    return s.rank >= 1.9 && kinds.get(first)! > 3;
  }));
  return [...sorted.filter((s) => !later.has(s)), ...later]
    .slice(0, 5).map(({ name, why }) => { const label = why.startsWith('word completed') ? null : labelFor(name); return { name, why, ...(label ? { label } : {}) }; });
}
