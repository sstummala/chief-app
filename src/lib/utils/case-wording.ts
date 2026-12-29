/**
 * Operations in normal capitals and word order (2026-12-27, her ask: "can we
 * format the surgeries with normal capitalization and grammar?").
 *
 *   "HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGECTOMY"
 *   → "Total laparoscopic hysterectomy with bilateral salpingectomy"
 *
 * Rules, no AI. No word is added but "of" and "and", and none is left out; a
 * site can become its own adjective ("LESION, VULVA" → "vulvar lesion").
 * Describing words move in front of the operation only when they can belong to
 * no other one on the line. Where that is a guess, the order stays as Epic has
 * it and only the capitals change. A name that is cut off or has an unread word
 * keeps its order too.
 *
 * The same in, the same out, and wording a worded name changes nothing: names
 * are compared after wording both, so a plan saved in Epic's capitals and the
 * same case added again are one case.
 */
import { editDistance } from './master-schedule';
import { VOCABULARY } from './gyn-words';

/** Always in capitals. The second list only when it was typed that way: in small letters these are words or part of one. */
const CAPITALS = new Set(`D&C D&E I&D A&P IUD IUDS IUI EUA LEEP TLH RATLH RTLH TVH TAH LAVH LASH LSH BSO RSO LSO USO BTL TVT TVT-O USLS SSLF SLN SLNB SLND PLND PALND HIPEC LTCS CKC HTA POC TOA EMB ECC POP-Q RA-TLH KTP YAG CO2 ICG MRI VIN CIN PTNS SNM TOLAC HSG D&CS LNG-IUD C/S`.split(' ').map((w) => w.toLowerCase()));
const CAPITALS_TYPED = new Set('BS BT TOT SIS RA LOA VH AH RH IP IV PP OB GYN CT US POP PID VAIN AIN II III VI APR EBRT ERAS MIS'.split(' ').map((w) => w.toLowerCase()));
/** Names keep their own capitals. */
const NAMES = new Map(`Mirena Kyleena Skyla Liletta ParaGard Nexplanon NovaSure MyoSure TruClear Minerva Bartholin Bartholin's McDonald Shirodkar Botox LeFort Filshie Essure Hulka Pfannenstiel Burch Foley Bakri Halban McCall
  Moschcowitz Strassman InterStim Axonics Bulkamid Macroplastique Coaptite Doppler Tenckhoff Veress Gartner Skene Skene's Sonata Acessa Interceed Seprafilm Kelly Davydov McIndoe Vecchietti Manchester Fothergill Wertheim Pap Lynch Hegar Jackson-Pratt Mitomycin`
  .split(/\s+/).map((w) => [w.toLowerCase(), w]));
NAMES.set('mitomycin', 'mitomycin');
/** Everyday words of up to four letters. One that is not here, and no word of the field, is likelier an abbreviation. */
const SHORT_WORDS = new Set(`a an and or of the to for with in on at by from as if no not via per left both side site skin deep wide cold knife hot cone free flap cyst mass tube ring node loop scar cuff mesh port coil clip band pack drain
  lap ex cysto prep flex full half part low high mid mini more less than one two three four five six new old open redo end area body wall neck arm leg hip back abd labia anus anal ano gram grams week weeks day days size term twin
  tape line duct head foot hand limb lobe lump nail oral pain pump seed test tied tier tip toe wire wrap lip lung gut eye ear rib bag dye gas gel pin rod set sac tag tie top void into onto over upon then than that this case date last late long next note time type unit view well done each both need have has is are be may use using axis core edge flat hole main
  room same add only also non pre post sub re co de da vinci bone vein`.split(/\s+/));

const upperFirst = (s: string) => s.replace(/^(\W*)([a-z])/, (_, before: string, c: string) => before + c.toUpperCase());

/** One word in its normal capitals. `shouted`: the whole line is in capitals, so capitals say nothing. */
function word(w: string, shouted: boolean, first: boolean): string {
  const low = w.toLowerCase();
  if (CAPITALS.has(low)) return low === 'iuds' ? 'IUDs' : low === 'd&cs' ? 'D&Cs' : w.toUpperCase();
  const name = NAMES.get(low);
  if (name) return name;
  if (w !== w.toUpperCase()) return !first && /^[A-Z][a-z]+$/.test(w) && VOCABULARY.has(low) ? low : w;
  if (!shouted || CAPITALS_TYPED.has(low)) return w;
  if (/\d/.test(w)) return w.replace(/(\d)(CM|MM|MG|ML|ST|ND|RD|TH|G|X)\b/, (_, n: string, u: string) => n + (u === 'ML' ? 'mL' : u.toLowerCase()));
  if (VOCABULARY.has(low) || SHORT_WORDS.has(low)) return low;
  // No vowel ("RPLND", "HSC") or short and unknown ("ESS"): an abbreviation, left as Epic has it.
  return !/[AEIOUY]/.test(w) || (w.length <= 4 && w.length > 1) ? w : low;
}

function capitals(text: string, shouted: boolean): string {
  let first = true;
  return text
    .replace(/\bPORT-?A-?CATH\b/gi, 'Port\u0001a\u0001Cath').replace(/\bLE\s+FORT\b/g, 'LEFORT').replace(/\bDA VINCI\b/gi, 'da\u0001Vinci').replace(/\bWORD CATHETER\b/g, 'Word\u0001catheter')
    // Whole tokens first: "RA-TLH", "C/S", "TVT-O", "D&C".
    .replace(/[A-Za-z0-9\u0001][A-Za-z0-9&/'’\u0001-]*/g, (token) => {
      const was = first;
      first = false;
      if (token.includes('\u0001')) return token;
      if (CAPITALS.has(token.toLowerCase())) return word(token, shouted, was);
      let start = was;
      return token.replace(/[A-Za-z0-9&'’]+/g, (w) => { const out = word(w, shouted, start); start = false; return out; });
    })
    .replace(/Port\u0001a\u0001Cath/g, 'Port-a-Cath').replace(/\u0001/g, ' ');
}

// ── Word order ──────────────────────────────────────────────────────────────

/** Where a describing word goes in front of the operation: "robotic total laparoscopic …", "laparoscopic bilateral …". */
type Kind = 'robot' | 'why' | 'extent' | 'by' | 'side' | 'where';
const robot = 'robot(?:ic(?:ally)?)?(?:[ -]assist(?:ed|ance))?';
const KINDS: [Kind, number, RegExp][] = [
  ['robot', 0, new RegExp(`^${robot}$`)],
  ['why', 1, /^(?:diagnostic|operative|surgical|exploratory)$/],
  ['extent', 2, /^modified$/],
  ['extent', 2.1, /^(?:modified radical|radical|total|subtotal|simple|complete|skinning)$/],
  ['by', 3, /^(?:laparoscopic(?:ally)?|lap)[ -]assisted$/],
  ['by', 4, /^(?:laparoscopic|abdominal|vaginal|hysteroscopic|transvaginal|transabdominal|open)$/],
  ['extent', 5, /^supracervical$/],
  ['side', 6, /^(?:bilateral|unilateral|left|right)(?: (?:or|and) (?:bilateral|unilateral|left|right))?$/],
  ['extent', 7, /^partial$/],
  ['where', 7.5, /^hyperthermic$/],
  ['where', 8, /^(?:anterior and posterior|anterior|posterior|pelvic and para-?aortic|pelvic|para-?aortic|inguinal|inguinofemoral|sentinel|ovarian|tubal|midurethral|mid-urethral|retropubic|transobturator|sacrospinous ligament|uterosacral ligament|cold knife|cold-knife|suction|(?:co2 )?laser|intraperitoneal|postpartum|lefort)$/],
];
const kindOf = (s: string) => KINDS.find(([, , is]) => is.test(s.toLowerCase()));
const LONGEST = 4;
/** "laparoscopic, bilateral" or "total laparoscopic": the describing words of a piece, or null when it says anything else. */
function describing(piece: string): string[] | null {
  const words = piece.split(' ');
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    const n = [...Array(LONGEST)].map((_, k) => LONGEST - k).find((k) => i + k <= words.length && kindOf(words.slice(i, i + k).join(' ')));
    if (!n) return null;
    out.push(words.slice(i, i + n).join(' '));
    i += n;
  }
  return out;
}

const SCOPE = /^(?:hysteroscopy|laparoscopy|cystoscopy|cystourethroscopy|colposcopy|laparotomy)$/;
const SIDED = /salping|ooph|adnex|ovar|cystectomy|lymph|node|ureter|tubal|\btubes?\b|vulvectomy|labi|stent|groin|detorsion|sterili|ligation/;
/** An operation that says what was operated on after a comma: "EXCISION, LESION, VULVA". */
const ACTION = /^(?:(?:excision|incision|biopsy|biopsies|repair|insertion|removal|replacement|exchange|placement|marsupialization|conization|cone biopsy|closure|destruction|debridement|exploration|ablation|fulguration|vaporization|resection|drainage|incision and drainage|i&d|cerclage|aspiration|ligation|revision|injection|leep|loop electrosurgical excision procedure(?: \(leep\))?|wide local excision|local excision|dilation and curettage|d&c|dilation and evacuation|d&e|curettage|evacuation|transection)(?: (?:or|and) )?)+$/;
/** Other operations whose describing words can come first. */
const OPERATION = /^[a-z-]+(?:ectomy|otomy|oscopy|plasty|rrhaphy|pexy|cleisis|desis)$|^(?:sling|sterilization|lysis of adhesions|lymph node (?:biopsy|dissection|mapping)|lymph node mapping and biopsy|chemotherapy|debulking|detorsion|reanastomosis|suspension|fixation|staging)$/;

const SITES: [string, string][] = [['vulva', 'vulvar'], ['vagina', 'vaginal'], ['cervix', 'cervical'], ['uterus', 'uterine'], ['endometrium', 'endometrial'], ['perineum', 'perineal'], ['abdomen', 'abdominal'], ['ovary', 'ovarian'], ['urethra', 'urethral'], ['labia', 'labial'], ['pelvis', 'pelvic'], ['peritoneum', 'peritoneal'], ['groin', 'groin'], ['bladder', 'bladder'], ['omentum', 'omental']];
const ADJECTIVE = new Map(SITES);
const NOUN = new Map(SITES.map(([noun, adjective]) => [adjective, noun]));
const PLACES = [...ADJECTIVE.values(), 'labia majora', 'labia minora', 'bartholin', 'bartholin gland', "bartholin's gland", 'skene gland', 'vaginal cuff', 'wound', 'perianal'];
const THING = new RegExp(`^(?:(?:${PLACES.join('|')}) )*(?:lesions?|mass|masses|cysts?|abscess|abscesses|condylomas?|condylomata|polyps?|fistula|wound|wound dehiscence|dehiscence|lacerations?|septum|hematoma|endometriosis|adhesions|mesh|bulking agent|tubes?|scar|foreign body|ectopic pregnancy)$`);
/** Things put in or taken out: never "uterine IUD". */
const DEVICE = /^(?:(?:mirena|kyleena|liletta|paragard|skyla|contraceptive|intraperitoneal|essure) )*(?:intrauterine device|iuds?|implant|nexplanon|coils?|port-a-cath|port|pessary|catheter|stents?|tandem and (?:ovoids?|ring)|cerclage|sutures?|packing|drain)$/;
const OF_THING = /^(?:vesicovaginal|rectovaginal|ureterovaginal|enterovaginal|colovaginal|intraperitoneal|abdominal|vaginal|perineal|vulvar)$/;

/** Can this describing word belong to that operation? */
function fits(phrase: string, base: string): boolean {
  const [kind] = kindOf(phrase)!;
  const p = phrase.toLowerCase();
  if (kind === 'why') return SCOPE.test(base);
  if (kind === 'robot') return base === 'laparoscopy' || !SCOPE.test(base);
  if (kind === 'by') return !SCOPE.test(base) && !/^(?:d&|dilation|leep|loop)/.test(base);
  if (kind === 'extent') return /ectomy$|cleisis$|excision$/.test(base) && (p !== 'supracervical' || base === 'hysterectomy');
  if (kind === 'side') return SIDED.test(base) || ACTION.test(base);
  if (/^(?:anterior|posterior)/.test(p)) return /^(?:colporrhaphy|repair|exenteration)$/.test(base);
  if (/ligament$/.test(p)) return /^(?:colpopexy|suspension|fixation)$/.test(base);
  if (/pelvic|aortic|inguin|sentinel/.test(p)) return /^lymph/.test(base);
  return ({
    ovarian: /^cystectomy$/, tubal: /^(?:sterilization|ligation)$/, midurethral: /^sling$/, 'mid-urethral': /^sling$/, retropubic: /^sling$/, transobturator: /^sling$/, 'cold knife': /^(?:conization|cone biopsy)$/, 'cold-knife': /^(?:conization|cone biopsy)$/,
    'co2 laser': /^(?:ablation|vaporization|conization|excision|destruction)$/, suction: /curettage$|^d&[ce]$|^aspiration$/, laser: /^(?:ablation|vaporization|conization|excision|destruction)$/, hyperthermic: /^chemotherapy$/, intraperitoneal: /^chemotherapy$/, postpartum: /^(?:ligation|sterilization|salpingectomy)$/, lefort: /^colpocleisis$/,
  } as Record<string, RegExp>)[p]?.test(base) ?? false;
}

/** The describing words at the start of a piece, and the operation after them. */
function split(piece: string): { lead: string[]; base: string } {
  const words = piece.split(' ');
  for (let i = words.length - 1; i > 0; i--) {
    const lead = describing(words.slice(0, i).join(' '));
    const base = words.slice(i).join(' ');
    if (lead && (ACTION.test(base.toLowerCase()) || OPERATION.test(base.toLowerCase()))) return { lead, base };
  }
  return { lead: [], base: piece };
}
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

const OPENING = /^(?:with or without|with|and|for|possible|poss|plus)\s+/i;

const NOUN_ENDS = '(?:ectomy|otomy|oscopy|plasty|rrhaphy|pexy|cleisis)';
/** Between two operations there is always a comma, also when the screenshot's was too small to read. */
const BETWEEN = new RegExp(`\\b([a-z-]+${NOUN_ENDS}) (?=((?:bilateral|unilateral|left|right) )?(?:[a-z-]+${NOUN_ENDS}|BSO|BS|D&C|TAH|USLS|LEEP)\\b)`, 'gi');
const withCommas = (text: string) => text
  // "SALPINGECTOMY BILATERAL OOPHORECTOMY": whose side that is can't be told.
  .replace(BETWEEN, (all, before: string, side?: string) => (side && SIDED.test(before.toLowerCase()) ? all : `${before}, `))
  .replace(/vaginal vaginal approach\b/gi, 'vaginal, vaginal approach');

/** The pieces of a run of describing words, things and sites: "lesion vulva", "total laparoscopic"; null when it says more. */
function run(words: string[]): string[] | null {
  if (!words.length) return [];
  for (let n = words.length; n > 0; n--) {
    const p = words.slice(0, n).join(' ');
    const low = p.toLowerCase();
    if (!kindOf(p) && !ADJECTIVE.has(low) && !THING.test(low) && !DEVICE.test(low) && !OF_THING.test(low)) continue;
    const rest = run(words.slice(n));
    if (rest) return [p, ...rest];
  }
  return null;
}
/** "hysterectomy total" → "hysterectomy" and "total": a comma that was not read. */
function parted(piece: string): string[] {
  const opening = piece.match(OPENING)?.[0] ?? '';
  const words = piece.slice(opening.length).split(' ');
  for (let n = words.length - 1; n > 0; n--) {
    const { base } = split(words.slice(0, n).join(' '));
    const low = base.toLowerCase();
    if (!ACTION.test(low) && !OPERATION.test(low)) continue;
    const rest = run(words.slice(n));
    if (rest) return [opening + words.slice(0, n).join(' '), ...rest];
  }
  return [piece];
}

/** "Hysterectomy, total, laparoscopic, with …": each operation with its own describing words in front. */
function reordered(line: string): string {
  const text = withCommas(line);
  const pieces: { said: string; /** No comma in front of its "with". */ inline?: boolean }[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')') depth = Math.max(0, depth - 1);
    if (i === text.length || (text[i] === ',' && depth === 0)) {
      text.slice(from, i).trim().split(/ (?=with\b(?! or\b))/i).forEach((said, n) => parted(said).forEach((p, m) => pieces.push({ said: p, inline: n > 0 && m === 0 })));
      from = i + 1;
    }
  }
  const out: string[] = [];
  /** The piece before is an operation, so "with …" follows it without a comma. */
  let afterOperation = false;
  /** The operation before this one could take a side said after both: "OOPHORECTOMY, SALPINGECTOMY, BILATERAL". */
  let openSide = false;
  for (let i = 0; i < pieces.length;) {
    const said = pieces[i].said;
    const opening = said.match(OPENING)?.[0] ?? '';
    const head = said.slice(opening.length);
    const { lead, base } = split(head);
    const low = base.toLowerCase();
    const action = ACTION.test(low);
    const mine: string[] = [];
    let thing = '';
    const ofThing: string[] = [];
    const sites: string[] = [];
    let j = i + 1;
    if (action || OPERATION.test(low)) {
      for (; j < pieces.length; j++) {
        const p = pieces[j].said;
        const lower = p.toLowerCase();
        if (action && !sites.length && !thing && (THING.test(lower) || DEVICE.test(lower))) { thing = p; continue; }
        if (thing && !sites.length && OF_THING.test(lower)) { ofThing.push(p); continue; }
        if (action && ADJECTIVE.has(lower) && !DEVICE.test(thing.toLowerCase())) { sites.push(p); continue; }
        const words = describing(p);
        // How it is done, after the second operation, can be said of both: it stays where it is.
        if (!words || !words.every((w) => fits(w, low) && (i === 0 || !['by', 'robot'].includes(kindOf(w)![0])))) break;
        mine.push(...words);
      }
    }
    const isSide = (w: string) => kindOf(w)![0] === 'side';
    const nextUp = pieces[j]?.said.toLowerCase() ?? '';
    const sideIsGuess = mine.some(isSide) && (openSide || lead.some(isSide) || (SIDED.test(nextUp) && !/bilateral|unilateral|left|right/.test(nextUp) && !OPENING.test(nextUp))
      || ((thing || sites.length) && mine.some((w) => /lateral/i.test(w))));
    const moved = mine.length || thing || sites.length;
    let said2 = said;
    // Whose side it is can't be told: the whole line keeps Epic's order.
    if (sideIsGuess) return text;
    if (!moved) j = i + 1;
    else {
      const target = !!(thing || sites.length);
      const sides = target ? mine.filter(isSide) : [];
      const front = mine.length ? [...lead, ...mine.filter((w) => !sides.includes(w))].map((w, n) => ({ w, n, at: kindOf(w)![1] })).sort((a, b) => a.at - b.at || a.n - b.n).map((x) => x.w) : lead;
      const of = !target ? ''
        : thing ? ` of ${[...sides, ...(sites.length === 1 ? [ADJECTIVE.get(sites[0].toLowerCase())!] : []), ...ofThing, thing].join(' ')}${sites.length > 1 ? ` of ${list(sites)}` : ''}`
          : ` of ${[...sides, list(sites)].join(' ')}`;
      said2 = `${opening}${[...front, base].join(' ')}${of}`;
    }
    out.push((i === 0 ? '' : pieces[i].inline || (afterOperation && /^(?:with|for|and)\b/i.test(said)) ? ' ' : ', ') + said2);
    afterOperation = action || OPERATION.test(low) || describing(head) === null && i === 0;
    openSide = SIDED.test(low) && ![...lead, ...mine].some(isSide);
    i = j;
  }
  return out.join('');
}

const known = new Map<string, string>();
/** The operation in normal capitals and word order. A name that already reads that way is returned as it is. */
export function readableCase(name: string): string {
  const had = known.get(name);
  if (had !== undefined) return had;
  const shouted = !/[a-z]/.test(name.replace(/\([^()]*\)/g, ''));
  let text = name.trim().replace(/\s+/g, ' ');
  if (shouted) text = text.replace(/([A-Z)]) & (?=[A-Z]{3})/g, '$1 AND ');
  text = text.replace(/\s*,\s*/g, ', ').replace(/(?:, )+/g, ', ').replace(/^, /, '').replace(/,\s*$/, '');
  text = capitals(text, shouted).replace(/\b(robotic|robot|robotically|laparoscopic|laparoscopically)[ -]+assisted\b/gi, '$1-assisted');
  const whole = !/\.{2,}|…|\[\?\]/.test(text);
  if (whole) text = capitals(text.split(/;\s*/).map(reordered).join('; '), false);
  const out = shouted || text !== name ? upperFirst(text) : text;
  if (known.size > 5000) known.clear();
  known.set(name, out);
  return out;
}

/** What comes before the operation on a line: "7:30 AM ", "0730: ", "2.1 ", "TF ". */
const LEAD = /^\s*(?:\d{1,2}:\d{2}(?:\s*[AP]M\b)?|\d{4}\b(?:\s*[AP]M\b)?|[A-Z]?\d{1,2}\.\d{1,2}|TF\b)[\s:–-]*/i;
/**
 * A start time in military time (2026-12-28, her ask): "1:15 PM" → "1315",
 * "7:30" → "0730". A time from 1:00 to 5:59 with no AM or PM stays as written:
 * it can be either, and the app doesn't guess. Anything else comes back unchanged.
 */
export function militaryTime(time: string): string {
  const m = time.trim().match(/^(\d{1,2}):?([0-5]\d)\s*(?:([AP])\.?M\.?)?$/i);
  if (!m) return time;
  const hour = Number(m[1]);
  if (hour > 23 || (!m[3] && m[1].length === 1 && hour < 6)) return time;
  const h = m[3] && hour <= 12 ? (hour % 12) + (/p/i.test(m[3]) ? 12 : 0) : hour;
  return `${String(h).padStart(2, '0')}${m[2]}`;
}

/** A line with the time it starts with in military time, the rest as it is. */
export const militaryLine = (line: string): string => line.replace(/^(\s*)(\d{1,2}:?\d{2}\b(?:\s*[AP]M\b)?)/i, (_, space: string, time: string) => space + militaryTime(time));

/** A saved line: its time in military time, whose it is as written, the operation worded. `attendings` are the ones of its room. */
export function readableLine(line: string, attendings: string[] = []): string {
  const start = line.match(LEAD)?.[0] ?? '';
  const rest = line.slice(start.length);
  const lead = militaryLine(start);
  // " (Quill)" at the end, and "> Elm": people, as she wrote them.
  const whose = attendings.find((a) => rest.trimEnd().endsWith(` (${a})`));
  const people = whose ? rest.slice(rest.lastIndexOf(` (${whose})`)) : rest.match(/\s*(?:>.*|\((?=[^()]*[a-z])[A-Za-z][^()]*\)\s*)$/)?.[0] ?? '';
  const name = people ? rest.slice(0, -people.length) : rest;
  return name.trim() ? lead + readableCase(name) + people : lead + rest;
}

const wordsOf = (s: string) => s.toLowerCase().replace(/(\.{2,}|…)/g, ' ').replace(/[^a-z0-9&?]+/g, ' ').trim().split(' ').filter(Boolean);
/** The same operation, whichever way it is written. */
export const sameWording = (a: string, b: string): boolean => wordsOf(readableCase(a)).join(' ') === wordsOf(readableCase(b)).join(' ');

/**
 * The words of a worded name in the order Epic's print has them, to compare
 * the two letter by letter: "Total laparoscopic hysterectomy" beside
 * "HYSTERECTOMY, TOTAL, LAPARO…" is "hysterectomy total laparoscopic". Words
 * only change places within one operation. Null when a printed word is not there.
 */
export function inPrintedOrder(name: string, printed: string): string | null {
  const seen = wordsOf(printed);
  const out: string[] = [];
  let at = 0;
  for (const clause of name.split(/,|;|\bwith\b/i)) {
    const left = wordsOf(clause);
    while (left.length && at < seen.length) {
      if (seen[at] === 'with') { out.push('with'); at++; continue; }
      const s = seen[at];
      const like = (w: string) => w === s || (w.startsWith(s) && (s.length >= 4 || at === seen.length - 1)) || (s.length >= 6 && editDistance(w, s) <= 1);
      const noun = (w: string) => NOUN.get(w) ?? w;
      let k = left.findIndex(like);
      if (k < 0) k = left.findIndex((w) => like(noun(w)));
      if (k < 0) {
        if (at === seen.length - 1 && 'with'.startsWith(s)) { out.push('with'); at++; continue; }
        // "of" and "and" that Epic writes as a comma.
        if (left.every((w) => /^(?:of|and)$/.test(w))) { left.length = 0; break; }
        return null;
      }
      const [w] = left.splice(k, 1);
      out.push(!w.startsWith(s) && like(noun(w)) ? noun(w) : w);
      at++;
    }
    out.push(...left.filter((w) => at >= seen.length || !/^(?:of|and)$/.test(w)));
  }
  return at >= seen.length ? out.join(' ') : null;
}

/** Does this whole name start with what Epic cut off? In the order of either. */
export function startsWithPrint(name: string, cut: string): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/(\.{2,}|…)/g, '').replace(/[^a-z0-9&]/g, '');
  const start = flat(cut);
  return start.length > 0 && [name, inPrintedOrder(name, cut) ?? ''].some((n) => flat(n).startsWith(start));
}
