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
 *   4. the text itself with a cut or misread word completed
 * All in the browser: no AI, no server call.
 */
import { editDistance } from './master-schedule';
import { scrubProcedure } from './or-paste';
import { attendingsOf, loadAllWeeks, type WeekSchedule } from './schedule-builder';

/** A name she has used, whose it was and how often. */
export interface UsedName { name: string; by: Record<string, number>; count: number; /** Completed in these screenshots, not saved yet. */ now?: boolean }
export interface NameSuggestion { name: string; why: string }

const COMMON = `
HYSTERECTOMY, TOTAL, LAPAROSCOPIC
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGECTOMY
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGO-OOPHORECTOMY
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, ROBOT-ASSISTED, WITH BILATERAL SALPINGECTOMY
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, ROBOT-ASSISTED, WITH BILATERAL SALPINGO-OOPHORECTOMY
HYSTERECTOMY, TOTAL, ABDOMINAL
HYSTERECTOMY, TOTAL, ABDOMINAL, WITH BILATERAL SALPINGO-OOPHORECTOMY
HYSTERECTOMY, VAGINAL
HYSTERECTOMY, VAGINAL, WITH BILATERAL SALPINGECTOMY
HYSTERECTOMY, VAGINAL, LAPAROSCOPIC-ASSISTED
HYSTERECTOMY, SUPRACERVICAL, LAPAROSCOPIC
HYSTERECTOMY, RADICAL
HYSTERECTOMY, RADICAL, WITH PELVIC LYMPHADENECTOMY
ROBOTIC TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY
ROBOTIC TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
ROBOTIC TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY, SENTINEL LYMPH NODE BIOPSY
TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY
TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
TOTAL ABDOMINAL HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
TOTAL VAGINAL HYSTERECTOMY
TOTAL VAGINAL HYSTERECTOMY, UTEROSACRAL LIGAMENT SUSPENSION
HYSTEROSCOPY, DIAGNOSTIC
HYSTEROSCOPY, OPERATIVE
HYSTEROSCOPY, WITH DILATION AND CURETTAGE
HYSTEROSCOPY, WITH POLYPECTOMY
HYSTEROSCOPY, WITH MYOMECTOMY
HYSTEROSCOPY, WITH ENDOMETRIAL ABLATION
HYSTEROSCOPY, WITH IUD REMOVAL
DILATION AND CURETTAGE OF UTERUS
DILATION AND CURETTAGE, SUCTION
DILATION AND EVACUATION OF UTERUS
LAPAROSCOPY, DIAGNOSTIC
LAPAROSCOPY, OPERATIVE
LAPAROSCOPY, WITH EXCISION OF ENDOMETRIOSIS
LAPAROSCOPY, WITH OVARIAN CYSTECTOMY
LAPAROSCOPY, WITH LYSIS OF ADHESIONS
LAPAROSCOPY, WITH TREATMENT OF ECTOPIC PREGNANCY
LAPAROTOMY, EXPLORATORY
LAPAROTOMY, EXPLORATORY, WITH TUMOR DEBULKING
LAPAROTOMY, STAGING
EXPLORATORY LAPAROTOMY, INTERVAL DEBULKING
EXPLORATORY LAPAROTOMY, TUMOR DEBULKING
SALPINGECTOMY, LAPAROSCOPIC, BILATERAL
SALPINGO-OOPHORECTOMY, LAPAROSCOPIC, BILATERAL
SALPINGO-OOPHORECTOMY, LAPAROSCOPIC, UNILATERAL
OOPHORECTOMY, LAPAROSCOPIC
CYSTECTOMY, OVARIAN, LAPAROSCOPIC
MYOMECTOMY, ABDOMINAL
MYOMECTOMY, LAPAROSCOPIC
MYOMECTOMY, HYSTEROSCOPIC
MYOMECTOMY, LAPAROSCOPIC, ROBOT-ASSISTED
TUBAL LIGATION, LAPAROSCOPIC
STERILIZATION, TUBAL, LAPAROSCOPIC
COLPORRHAPHY, ANTERIOR
COLPORRHAPHY, POSTERIOR
COLPORRHAPHY, ANTERIOR AND POSTERIOR
COLPOCLEISIS
COLPOPEXY, SACROSPINOUS LIGAMENT
SACROCOLPOPEXY, LAPAROSCOPIC
SACROCOLPOPEXY, LAPAROSCOPIC, ROBOT-ASSISTED
SLING, MIDURETHRAL
CYSTOSCOPY
CYSTOSCOPY, WITH URETERAL STENT PLACEMENT
VULVECTOMY, SIMPLE, PARTIAL
VULVECTOMY, RADICAL
VULVECTOMY, RADICAL, WITH INGUINOFEMORAL LYMPH NODE DISSECTION
EXCISION, LESION, VULVA
BIOPSY, VULVA
BIOPSY, CERVIX
BIOPSY, ENDOMETRIUM
CONIZATION, CERVIX, COLD KNIFE
LEEP
LEEP, CERVIX
D&C
D&C, SUCTION
D&C, HYSTEROSCOPY
D&E
ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY
ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY
ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
LOOP ELECTROSURGICAL EXCISION PROCEDURE OF CERVIX
TRACHELECTOMY
LYMPHADENECTOMY, PELVIC
LYMPH NODE BIOPSY, SENTINEL
OMENTECTOMY
PELVIC EXENTERATION
EXAM UNDER ANESTHESIA
EXAM UNDER ANESTHESIA, VAGINA
BRACHYTHERAPY, TANDEM AND OVOID PLACEMENT
INSERTION, INTRAUTERINE DEVICE
REMOVAL, INTRAUTERINE DEVICE
INCISION AND DRAINAGE, BARTHOLIN GLAND ABSCESS
MARSUPIALIZATION, BARTHOLIN GLAND CYST
CERCLAGE, CERVIX
CESAREAN SECTION
CESAREAN HYSTERECTOMY
REPAIR, FISTULA, VESICOVAGINAL
VAGINECTOMY
HYMENECTOMY
LABIAPLASTY
`.trim().split('\n');

/** More words of the field, to recognise a misread or cut one. */
const WORDS = `
ablation abdominal abscess adhesions adnexal anesthesia anterior aortic appendectomy approach aspiration assisted bilateral biopsies bladder bowel brachytherapy
capsule catheter cavity cervical chemotherapy chromotubation chromopertubation closure colectomy colpectomy colposcopy complete conversion culdoplasty curettage cystectomy
cystotomy debridement debulking diagnostic diaphragm dilation dissection drainage electrosurgical endocervical endometrial endometrioma endometriosis enterocele evacuation evaluation examination
excision excisional exploration exploratory extensive fallopian femoral fibroid fistula fixation frozen fulguration gland groin guidance guided hematoma hernia hyperthermic hysteroscopic incision infracolic
inguinal inguinofemoral insertion interval intraperitoneal intrauterine laparoscopic laparoscopically laparotomy laser lesion ligament ligation lymphadenectomy lymphatic mapping mass mesh midurethral minilaparotomy
morcellation myomectomy node nodes occlusion omental omentectomy oophoropexy open operative ovarian paraaortic partial pelvic perineal perineoplasty perineorrhaphy peritoneal peritoneum placement polypectomy port possible
posterior pregnancy primary procedure prolapse radical removal repair resection retained retropubic revision robotic sacrohysteropexy sacrospinous salpingectomy salpingostomy salpingotomy section sentinel septum simple
skinning sling specimen staging sterilization supracervical surgical suspension synechiae total transection trachelectomy transobturator transvaginal treatment tubal tumor ultrasound unilateral ureteral ureterolysis urethral
urethropexy reduction injection colpotomy bulking botox botulinum augmentation myolysis ectopic tubo clitoral clitoris hood inner minora majora hysterotomy urethrolysis colostomy ileostomy colotomy enterotomy neurectomy dilatation cystostomy nephrostomy gastrostomy vaginotomy trachelorrhaphy vulvoscopy vaginoscopy proctoscopy sigmoidoscopy metroplasty salpingoplasty fimbrioplasty tuboplasty neovagina uterine uterosacral uterus vagina vaginal vesicovaginal vulvar washings wound
`.trim().split(/\s+/);

const plain = (s: string) => s.toLowerCase().replace(/(\.{2,}|…)/g, ' ').replace(/[^a-z0-9&?]+/g, ' ').trim();
const wordsIn = (s: string) => plain(s).split(' ').filter(Boolean);

const VOCABULARY = new Set([...WORDS, ...COMMON.flatMap(wordsIn)]);

const LEAD = /^\s*(?:[A-Z]?\d{1,2}[.:]\d{1,2}(?:\s*[AP]M\b)?|\d{4}\b|TF\b)[\s:–-]*/i;
export const CUT = /(\.{2,}|…)\W*$/;

/** Case names in saved plans, with whose they were. A line with a name or number in it, or still cut off, is not one. */
export function usedNames(weeks: Pick<WeekSchedule, 'dayPlans'>[]): UsedName[] {
  const found = new Map<string, UsedName>();
  for (const block of weeks.flatMap((w) => Object.values(w.dayPlans ?? {})).flatMap((p) => p.or)) {
    const surgeons = attendingsOf(block);
    for (const line of block.cases ?? []) {
      const whose = surgeons.find((s) => line.trim().endsWith(`(${s})`)) ?? (surgeons.length === 1 ? surgeons[0] : undefined);
      const name = line.replace(LEAD, '').replace(/\s*>.*$/, '').replace(whose ? ` (${whose})` : /$^/, '').trim();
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
  for (const c of cases) if (c.procedure.trim().length > 2) note(found, c.procedure.trim(), c.surgeon || undefined, true);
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

const vocabularyOf = (used: UsedName[]) => new Set([...VOCABULARY, ...used.flatMap((u) => wordsIn(u.name))]);

/** Read alike by both readers, a word on the line still looks misread: one letter off a word of the field, or its end is missing. */
export function looksMisread(text: string, used: UsedName[]): boolean {
  if (/[A-Za-z]{3}[\\)}\]|](?=\s|$)/.test(text) && !/[({[]/.test(text)) return true;
  // Words that only she has used can be misreads she once let through, so they don't count as known here.
  const vocabulary = vocabularyOf(used.filter((u) => !u.now && u.count > 1));
  // Two letters off ("TRACHELECTON") counts too, unless the word ends the way an operation does: then it can be one no list has.
  return wordsIn(text.replace(CUT, '')).some((w) => meant(w, vocabulary, OPERATION.test(w) ? 1 : 2).length > 0);
}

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
    if (cut && i === parts.length - 1 && word.length >= 4 && !word.includes(' ') && !vocabulary.has(word)) ways = [...vocabulary].filter((v) => v.startsWith(word));
    const upper = part === part.toUpperCase();
    const end = part.match(/[,;]$/)?.[0] ?? '';
    const next = ways.length && ways.length <= 3 ? ways.map((w) => (before ?? '') + (upper ? w.toUpperCase() : w) + end) : [part];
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
  const full = plain(name).replace(/ /g, '');
  if (text.includes('[?]')) {
    // Each unread word can be anything; the rest must be there in order.
    const parts = text.replace(CUT, '').split('[?]').map((p) => plain(p).replace(/ /g, ''));
    let at = 0;
    for (const [i, p] of parts.entries()) {
      const found = full.indexOf(p, at);
      if (found < 0 || (i === 0 && found !== 0)) return byWord(name, text, cut);
      at = found + p.length;
    }
    return parts.join('').length >= least && (cut || !parts.at(-1) || full.endsWith(parts.at(-1)!)) ? 0 : byWord(name, text, cut);
  }
  const seen = plain(text).replace(/ /g, '');
  const loose = byWord(name, text, cut);
  if (seen.length < 3 || full === seen) return null;
  if (cut) {
    if (full.startsWith(seen)) return 0;
    return seen.length >= 7 && editDistance(full.slice(0, seen.length), seen) === 1 ? 1 : null;
  }
  const apart = editDistance(full, seen);
  return apart <= Math.max(1, Math.floor(seen.length / 12)) ? apart : loose;
}

/**
 * Up to five full names for a case name that is cut off (`cut`), has an unread
 * word, or looks misread. The name as it stands is never offered back.
 */
export function suggestNames(text: string, surgeon: string, used: UsedName[], cut: boolean): NameSuggestion[] {
  const whose = surgeon.trim().toLowerCase();
  const out = new Map<string, NameSuggestion & { apart: number; rank: number; count: number }>();
  const offer = (name: string, why: string, rank: number, count: number, apart: number) => {
    const key = plain(name);
    if (key && key !== plain(text) && !out.has(key)) out.set(key, { name, why, rank, count, apart });
  };
  for (const u of used) {
    const his = u.by[whose] ?? 0;
    // Hardly anything readable: only what this attending usually does is worth offering.
    const apart = fits(u.name, text, cut, his ? 1 : 4);
    if (apart === null) continue;
    if (his) offer(u.name, `${surgeon.trim()}, ${his === 1 ? 'once' : `${his} times`}${u.now ? ' here' : ''}`, 0, his, apart);
    else offer(u.name, u.now ? 'in these screenshots' : 'in your plans', 1, u.count, apart);
  }
  for (const name of COMMON) { const apart = fits(name, text, cut); if (apart !== null) offer(name, 'common name', 2, 0, apart); }
  if (!text.includes('[?]')) for (const name of repaired(text, cut, used)) offer(name, cut ? 'word completed, the rest is not shown' : 'close match, check the picture', cut ? 3 : 1.5, 0, 0);
  const sorted = [...out.values()].sort((a, b) => a.apart - b.apart || a.rank - b.rank || b.count - a.count || a.name.length - b.name.length);
  // "LAPAROSCOP…" can be LAPAROSCOPY or LAPAROSCOPIC: one kind of common name doesn't take every place.
  const kinds = new Map<string, number>();
  const later = new Set(sorted.filter((s) => {
    const first = wordsIn(s.name)[0];
    kinds.set(first, (kinds.get(first) ?? 0) + (s.rank >= 2 ? 1 : 0));
    return s.rank >= 2 && kinds.get(first)! > 3;
  }));
  return [...sorted.filter((s) => !later.has(s)), ...later]
    .slice(0, 5).map(({ name, why }) => ({ name, why }));
}
