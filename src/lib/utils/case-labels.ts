/**
 * How the case conference app labels an operation, used here to say what a case
 * is and to work out what a cut-off one could be (2026-12-26, her ask: "see how
 * we label different cases and think about what it could be based on what you
 * see").
 *
 * The labels are that app's own rules, copied by hand from its code
 * (obgyn-case-conference: PREOP_PROC_CONDENSE in normalize-preop.ts, PROC_ABBREVS
 * in normalize-fields.ts, CATEGORIES and DIAGNOSIS_BY_CATEGORY in categories.ts).
 * When a rule changes there, change it here. Only the wording was copied: no
 * case, and nothing about a patient, is read from that app.
 */

/** Words that only describe the operation named before or after them: "HYSTERECTOMY, TOTAL, LAPAROSCOPIC". */
const DESCRIBES = new Set('total laparoscopic abdominal vaginal supracervical robotic assisted bilateral left right cervix cold knife exploratory pelvic sentinel uterus electrosurgical'.split(' '));

/** Operation, in any word order → the label her pre-op list prints. */
const LABELS: [string, string][] = [
  ['robotic assisted total laparoscopic hysterectomy', 'RA-TLH'],
  ['robotic total laparoscopic hysterectomy', 'RA-TLH'],
  // "Total" not stated: that app does not add it, because total or supracervical is part of the plan.
  ['robotic assisted laparoscopic hysterectomy', 'RA hysterectomy'],
  ['robotic assisted hysterectomy', 'RA hysterectomy'],
  ['total laparoscopic hysterectomy', 'TLH'],
  ['laparoscopic assisted vaginal hysterectomy', 'LAVH'],
  ['total abdominal hysterectomy', 'TAH'],
  ['laparoscopic supracervical hysterectomy', 'LSH'],
  ['total vaginal hysterectomy', 'TVH'],
  ['vaginal hysterectomy', 'VH'],
  ['bilateral salpingo-oophorectomy', 'BSO'],
  ['right salpingo-oophorectomy', 'RSO'],
  ['left salpingo-oophorectomy', 'LSO'],
  ['bilateral salpingectomy', 'BS'],
  ['pelvic and paraaortic lymph node dissection', 'PLND/PALND'],
  ['pelvic lymph node dissection', 'PLND'],
  ['paraaortic lymph node dissection', 'PALND'],
  ['sentinel lymph node biopsy', 'SLN mapping/biopsy'],
  ['sentinel lymph node mapping', 'SLN mapping/biopsy'],
  ['d&c', 'D&C'],
  ['suction d&c', 'suction D&C'],
  ['d&e', 'D&E'],
  ['loop electrosurgical excision procedure', 'LEEP'],
  ['cold knife conization', 'CKC'],
  ['lysis of adhesions', 'LOA'],
  ['exploratory laparotomy', 'ex-lap'],
  ['cesarean section', 'C/S'],
  ['cesarean delivery', 'C/S'],
];
const key = (words: string[]) => [...words].sort().join(' ');
const BY_WORDS = new Map(LABELS.map(([name, label]) => [key(name.split(' ')), label]));

const tidy = (name: string) => name.toLowerCase()
  .replace(/\brobot(ic)?(ally)?([\s-]+assisted)?\b/g, (all) => (/assisted/.test(all) ? 'robotic assisted' : 'robotic'))
  .replace(/laparoscopic[\s-]+assisted/g, 'laparoscopic assisted')
  .replace(/salpingo[\s-]+oophorectomy/g, 'salpingo-oophorectomy')
  .replace(/para[\s-]?aortic/g, 'paraaortic')
  .replace(/cold[\s-]+knife/g, 'cold knife')
  .replace(/\bdilat(at)?ion\s+(?:and|&)\s+curettage(\s+of\s+(the\s+)?uterus)?/g, 'd&c')
  .replace(/\bdilat(at)?ion\s+(?:and|&)\s+evacuation(\s+of\s+(the\s+)?uterus)?/g, 'd&e');

/**
 * The label for a whole case name ("TLH, BS"), or null when no part of it has
 * one. A part without a label stays in full, so nothing on the line is dropped;
 * a name that is cut off or has an unread word gets none.
 */
export function labelFor(name: string): string | null {
  if (/\.{2,}|…|\[\?\]/.test(name)) return null;
  const parts: string[] = [];
  for (const raw of tidy(name).split(/[,;+]|\bwith\b/)) {
    const part = raw.trim().replace(/\s+/g, ' ');
    if (!part) continue;
    const last = parts.at(-1);
    // Only describing words: they belong to the operation before them, unless that one is complete as it is.
    if (last !== undefined && part.split(' ').every((w) => DESCRIBES.has(w))) parts[parts.length - 1] = `${last} ${part}`;
    else parts.push(part);
  }
  // Describing words first ("ROBOTIC, TOTAL HYSTERECTOMY") are left as they are: which operation they belong to is a guess.
  const labels = parts.map((p) => BY_WORDS.get(key(p.split(' '))));
  if (!labels.some(Boolean)) return null;
  const said = parts.map((p, i) => labels[i] ?? p).join(', ');
  return said.toLowerCase().replace(/[^a-z0-9]/g, '') === name.toLowerCase().replace(/[^a-z0-9]/g, '') ? null : said;
}

/** Names the way her conference lists write them, for a line that starts in shorthand. */
export const LIST_NAMES = `
TLH, BS
TLH, BSO
TLH, BS, cystoscopy
TLH, BSO, cystoscopy
TLH, BSO, SLN mapping/biopsy
RA-TLH, BS
RA-TLH, BSO
RA-TLH, BSO, SLN mapping/biopsy
RA hysterectomy, BS
LAVH, BS
LSH, BS
VH, BS
TAH, BS
TAH, BSO
TAH, BSO, omentectomy, PLND/PALND
ex-lap, TAH, BSO
ex-lap, TAH, BSO, omentectomy
`.trim().split('\n');

/** Operations that app has a category or a label for. In capitals, as Epic prints them. */
export const APP_NAMES = `
DIAGNOSTIC HYSTEROSCOPY
OPERATIVE HYSTEROSCOPY
HYSTEROSCOPIC MYOMECTOMY
HYSTEROSCOPIC POLYPECTOMY
HYSTEROSCOPIC SEPTUM RESECTION
ENDOMETRIAL ABLATION
LAPAROSCOPIC CYSTECTOMY
LAPAROSCOPIC SALPINGECTOMY
LAPAROSCOPIC SUPRACERVICAL HYSTERECTOMY
LAPAROSCOPIC MYOMECTOMY
ROBOTIC ASSISTED LAPAROSCOPIC MYOMECTOMY
ABDOMINAL MYOMECTOMY
TUBAL LIGATION
ANTERIOR REPAIR
POSTERIOR REPAIR
FISTULA REPAIR
SACROSPINOUS LIGAMENT FIXATION
UTEROSACRAL LIGAMENT SUSPENSION
UTEROSACRAL LIGAMENT FIXATION
LAPAROSCOPIC SACROCOLPOPEXY
ABDOMINAL SACROCOLPOPEXY
URETHRAL DIVERTICULUM
TENSION-FREE VAGINAL TAPE
TRANSOBTURATOR SLING
TRANSOBTURATOR TAPE
SACRAL NEUROMODULATION
POSTERIOR TIBIAL NERVE STIMULATION
PELVIC LYMPH NODE DISSECTION
PELVIC AND PARA-AORTIC LYMPH NODE DISSECTION
PARA-AORTIC LYMPH NODE DISSECTION
SENTINEL LYMPH NODE BIOPSY
COLD KNIFE CONIZATION
FIRST TRIMESTER ASPIRATION
IUD INSERTION
IUD REMOVAL
IMPLANT INSERTION
IMPLANT REMOVAL
CERCLAGE
CESAREAN DELIVERY, PRIMARY
CESAREAN DELIVERY, REPEAT
PERINEAL LACERATION REPAIR
`.trim().split('\n');

/** The two of that app's categories an operation's own words can tell apart from the rest. */
export type Field = 'gynecologic oncology' | 'urogynecology';
const ONC = /radical|staging|debulk|cytoreduc|sentinel|\bsln\b|\bpa?lnd\b|lymph|omentectomy|exenterat|\bhipec\b|hypertherm|vulvectomy|brachy|tandem|trachelectomy|vaginectomy/i;
const UROGYN = /sacrocolpopexy|colpopexy|colporrhaphy|colpocleisis|sling|sacrospinous|uterosacral|\b(anterior|posterior) repair\b|fistula|sacral neuro|tibial nerve|urethr(?!al stent)|transobturator|tension-free|\btvt\b|\btot\b|prolapse|hysteropexy|cystocele|rectocele|enterocele|perineorrhaphy/i;

/** Which of the two an operation belongs to; null when it could be either or neither. */
export function fieldOf(name: string): Field | null {
  const [onc, uro] = [ONC.test(name), UROGYN.test(name)];
  return onc === uro ? null : onc ? 'gynecologic oncology' : 'urogynecology';
}

/** What an attending mostly does, from the case names saved for them: three or more that say, and four in five the same. */
export function usualField(names: { name: string; count: number }[]): Field | null {
  const seen = { 'gynecologic oncology': 0, urogynecology: 0 };
  for (const n of names) { const f = fieldOf(n.name); if (f) seen[f] += n.count; }
  const all = seen.urogynecology + seen['gynecologic oncology'];
  const most: Field = seen.urogynecology > seen['gynecologic oncology'] ? 'urogynecology' : 'gynecologic oncology';
  return all >= 3 && seen[most] / all >= 0.8 ? most : null;
}
