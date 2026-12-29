/** Operations in normal capitals and word order, with every word and side kept. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { militaryTime, inPrintedOrder, readableCase, readableLine, sameWording, startsWithPrint } from '../case-wording';
import { suggestNames, usedNames } from '../case-names';
import { APP_NAMES, LIST_NAMES } from '../case-labels';
import { COMMON } from '../gyn-words';
import { changedLines, checkDay, formatNightEmail, formatWeekEmail } from '../nightly-plan';
import { addCases, caseLine, casesNotIn, keepTagsFor, savedName, scrubProcedure, tagCases, untagCases, withPhi } from '../or-paste';
import { emptyDayPlan, type AssignmentBlock } from '../schedule-builder';

const POOL: string[] = JSON.parse(readFileSync('scripts/week-check/procedures.json', 'utf8')).map((p: { name: string }) => p.name);

for (const [epic, normal] of [
  ['HYSTERECTOMY, TOTAL, LAPAROSCOPIC', 'Total laparoscopic hysterectomy'],
  ['HYSTERECTOMY, TOTAL, LAPAROSCOPIC, ROBOT-ASSISTED, WITH BILATERAL SALPINGO-OOPHORECTOMY', 'Robot-assisted total laparoscopic hysterectomy with bilateral salpingo-oophorectomy'],
  ['ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY, CYSTOSCOPY', 'Robotic-assisted total laparoscopic hysterectomy, bilateral salpingectomy, cystoscopy'],
  ['HYSTERECTOMY, VAGINAL, LAPAROSCOPIC-ASSISTED', 'Laparoscopic-assisted vaginal hysterectomy'],
  ['LAPAROSCOPY, SURGICAL, WITH EXCISION OF ENDOMETRIOSIS', 'Surgical laparoscopy with excision of endometriosis'],
  ['EXCISION, LESION, VULVA, LEFT', 'Excision of left vulvar lesion'],
  ['LASER ABLATION, VULVA, VAGINA', 'Laser ablation of vulva and vagina'],
  ['CO2 LASER ABLATION, VULVA', 'CO2 laser ablation of vulva'],
  ['CONIZATION, CERVIX, COLD KNIFE, WITH ENDOCERVICAL CURETTAGE', 'Cold knife conization of cervix with endocervical curettage'],
  ['CYSTOSCOPY, WITH INJECTION, BULKING AGENT, URETHRA', 'Cystoscopy with injection of urethral bulking agent'],
  ['REPAIR, FISTULA, VESICOVAGINAL, VAGINAL APPROACH', 'Repair of vesicovaginal fistula, vaginal approach'],
  ['DILATION & CURETTAGE, SUCTION', 'Suction dilation and curettage'],
  ['HYSTERECTOMY,TOTAL ,ABDOMINAL', 'Total abdominal hysterectomy'],
  // Abbreviations and names keep their capitals.
  ['HYSTEROSCOPY, D&C, MIRENA IUD INSERTION', 'Hysteroscopy, D&C, Mirena IUD insertion'],
  ['EX LAP, TAH, BSO, OMENTECTOMY, HIPEC', 'Ex lap, TAH, BSO, omentectomy, HIPEC'],
  ['TLH/BSO/CYSTO', 'TLH/BSO/cysto'], ['RA-TLH, BS', 'RA-TLH, BS'], ['LEEP, CERVIX', 'LEEP of cervix'],
  ['LOOP ELECTROSURGICAL EXCISION PROCEDURE (LEEP), CERVIX', 'Loop electrosurgical excision procedure (LEEP) of cervix'],
  ['D&C, HYSTEROSCOPY, NOVASURE ABLATION', 'D&C, hysteroscopy, NovaSure ablation'], ['COLPOCLEISIS, LE FORT', 'LeFort colpocleisis'], ['WORD CATHETER', 'Word catheter'],
  ['INSERTION, PORT-A-CATH, INTRAPERITONEAL', 'Insertion of intraperitoneal Port-a-Cath'], ['TRANSOBTURATOR TAPE', 'Transobturator tape'],
  ['Hysterectomy, Total, Laparoscopic', 'Total laparoscopic hysterectomy'], ['Eua, iud insertion', 'EUA, IUD insertion'],
]) assert.equal(readableCase(epic), normal);

// A comma too small to read in the screenshot.
for (const [read, normal] of [
  ['HYSTERECTOMY LAPAROSCOPIC WITH STAGING', 'Laparoscopic hysterectomy with staging'],
  ['LAPAROSCOPIC TOTAL HYSTERECTOMY BILATERAL SALPINGO-OOPHORECTOMY CYSTOSCOPY', 'Laparoscopic total hysterectomy, bilateral salpingo-oophorectomy, cystoscopy'],
  ['REPAIR FISTULA, VESICOVAGINAL VAGINAL APPROACH', 'Repair of vesicovaginal fistula, vaginal approach'],
  ['SALPINGECTOMY BILATERAL OOPHORECTOMY', 'Salpingectomy bilateral oophorectomy'],
  ['HYSTERECTOMY LAPAROSCOPIC SALPINGECTOMY', 'Hysterectomy laparoscopic salpingectomy'],
]) assert.equal(readableCase(read), normal);

// Whose word it is would be a guess: the order stays, only the capitals change.
for (const [epic, normal] of [
  ['SALPINGECTOMY, BILATERAL, OOPHORECTOMY', 'Salpingectomy, bilateral, oophorectomy'],
  ['OOPHORECTOMY, SALPINGECTOMY, BILATERAL', 'Oophorectomy, salpingectomy, bilateral'],
  ['SALPINGECTOMY, LEFT, OOPHORECTOMY, RIGHT', 'Salpingectomy, left, oophorectomy, right'],
  ['HYSTERECTOMY, BILATERAL, SALPINGECTOMY', 'Hysterectomy, bilateral, salpingectomy'],
  ['HYSTERECTOMY WITH SALPINGECTOMY, LAPAROSCOPIC', 'Hysterectomy with salpingectomy, laparoscopic'],
  ['HYSTERECTOMY, VAGINAL, WITH SALPINGECTOMY, LAPAROSCOPIC', 'Vaginal hysterectomy with salpingectomy, laparoscopic'],
  // Cut off or with an unread word.
  ['HYSTERECTOMY, TOTAL, LAPAROS…', 'Hysterectomy, total, laparos…'], ['HYSTERECTOMY, TOTAL, [?]', 'Hysterectomy, total, [?]'],
]) assert.equal(readableCase(epic), normal);

// What she typed stays hers.
for (const typed of ['TLH, BS, cysto', 'EUA, vulvar biopsies', 'ex-lap, TAH, BSO', 'Robotic TLH, BSO', ...LIST_NAMES]) assert.equal(readableCase(typed), typed);
assert.equal(readableLine('2.2 TLH, BS > Elm'), '2.2 TLH, BS > Elm');
assert.equal(readableLine('0730: HYSTERECTOMY, VAGINAL (Quill)'), '0730: Vaginal hysterectomy (Quill)');
assert.equal(readableLine('7:30 AM HYSTERECTOMY, VAGINAL (QUILL)', ['QUILL']), '0730 Vaginal hysterectomy (QUILL)');
assert.equal(readableLine('7:30 AM LEEP (de la Cruz)'), '0730 LEEP (de la Cruz)');

// Every name: no word lost or added but "of"/"and", steady when worded twice, and still found from any cut of Epic's print.
const SITE: Record<string, string> = { vulvar: 'vulva', vaginal: 'vagina', cervical: 'cervix', uterine: 'uterus', abdominal: 'abdomen', urethral: 'urethra', perineal: 'perineum', ovarian: 'ovary' };
const bag = (s: string) => s.toLowerCase().split(/[^a-z0-9&]+/).filter((w) => w && !['of', 'and', '&'].includes(w)).map((w) => SITE[w] ?? w).sort().join(' ');
for (const name of [...POOL, ...COMMON, ...APP_NAMES]) {
  const out = readableCase(name);
  assert.equal(bag(out), bag(name), name);
  assert.equal(readableCase(out), out, name);
  assert.ok(sameWording(name, out), name);
  assert.doesNotMatch(out, /\b[A-Z]{6,}\b/, name);
  assert.equal(scrubProcedure(out), out, 'not taken for a person');
  for (let k = 10; k < name.length; k += 3) assert.ok(startsWithPrint(out, `${name.slice(0, k)}…`), `${name.slice(0, k)}… is ${out}`);
}
// Each side stays beside its own operation.
for (const side of ['LEFT', 'RIGHT', 'BILATERAL']) for (const other of ['LEFT', 'RIGHT']) {
  assert.equal(readableCase(`SALPINGECTOMY, LAPAROSCOPIC, ${side}, WITH OVARIAN CYSTECTOMY, ${other}`), `Laparoscopic ${side.toLowerCase()} salpingectomy with ${other.toLowerCase()} ovarian cystectomy`);
}
assert.equal(inPrintedOrder('Total laparoscopic hysterectomy', 'VULVECTOMY, TOT…'), null);

// ── A plan saved in Epic's capitals, and the same list again ──
const epic = 'HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGECTOMY';
const normal = '0730 Total laparoscopic hysterectomy with bilateral salpingectomy';
const saved: AssignmentBlock = { id: 'q', label: 'Quill OR', room: 'KFK OR 04', residentIds: ['r4'], cases: [`7:30 AM ${epic}`] };
const c = { room: 'KFK OR 04', time: '7:30 AM', procedure: epic, surgeon: 'Quill', initials: 'JD', mrn: '1234567' };
assert.equal(caseLine(c), normal);
const again = addCases([saved], [c]);
assert.deepEqual(again.map((b) => [b.cases, b.residentIds]), [[[normal], ['r4']]]);
assert.deepEqual(addCases(again, [c]), again);
assert.deepEqual([casesNotIn([saved], [c]), casesNotIn(again, [c])], [[], []]);
assert.equal(savedName(again, { ...c, procedure: 'HYSTERECTOMY, TOTAL, LAPAROSCO…' }), normal.slice(5));

// The email reads the same from either, so nothing is "changed", and the patient is still found.
const config = { services: ['Benign Gyn'], pagers: [] } as never;
const mail = (or: AssignmentBlock[]) => formatNightEmail({ ...emptyDayPlan(), or }, config, '2027-01-11', []);
assert.ok(mail([saved]).includes(normal) && !mail([saved]).includes('HYSTERECTOMY'));
assert.deepEqual(changedLines(mail([saved]), mail(again)), []);
assert.ok(formatWeekEmail({ '2027-01-11': { ...emptyDayPlan(), or: [saved] } }, config, ['2027-01-11'], []).includes(normal));
const old = { tags: { '2027-01-11': { [`kfk or 4|7:30 AM ${epic}`]: 'JD 1234567' } }, include: { '2027-01-11': true } };
for (const store of [old, tagCases({ tags: {}, include: {} }, '2027-01-11', [c]), keepTagsFor(old, '2027-01-11', again)]) assert.ok(withPhi(mail(again), '2027-01-11', store).includes(`${normal} — JD 1234567`));
assert.deepEqual(untagCases(old, '2027-01-11', [c]).tags['2027-01-11'], {}, 'an old tag goes too');
assert.ok(!checkDay({ ...emptyDayPlan(), or: [saved] }, config, '2027-01-11', [], {}).some((x) => /HYSTERECTOMY/.test(x.text)));

// Her earlier names are offered in normal wording for Epic's print, cut anywhere.
const used = usedNames([{ dayPlans: { '2027-01-11': { ...emptyDayPlan(), or: [saved] } } }]);
assert.deepEqual(suggestNames('HYSTERECTOMY, TOTAL, LAPAROSCO…', 'Quill', used, true)[0], { name: normal.slice(5), why: 'Quill, once', label: 'TLH, BS' });

// ── Military time (2026-12-28, her ask) ──
for (const [from, to] of [['7:30 AM', '0730'], ['1:15 PM', '1315'], ['12:05 PM', '1205'], ['12:40 AM', '0040'], ['07:30', '0730'], ['7:30', '0730'], ['13:00', '1300'], ['0730', '0730'], ['130 PM', '1330'], ['TBD', 'TBD'], ['', '']]) assert.equal(militaryTime(from), to, from);
assert.equal(militaryTime('1:45'), '1:45', 'morning or afternoon is not guessed');
for (const line of ['1:15 PM LEEP', '1315 LEEP', '1:45 LEEP', '7:30 AM > Elm', '2.1 TLH', 'TF LEEP']) assert.equal(readableLine(readableLine(line)), readableLine(line), line);
assert.equal(readableLine('7:30 AM'), '0730');
// Tags saved with AM and PM still find their case, and only theirs: 1:00 PM is not 1:00 AM.
const pm = { tags: { '2027-01-11': { 'kfk or 4|1:00 PM LEEP': 'JD 1234567' } }, include: { '2027-01-11': true } };
const at = (time: string) => mail([{ ...saved, cases: [`${time} LEEP`] }]);
assert.ok(withPhi(at('1:00 PM'), '2027-01-11', pm).includes('1300 LEEP — JD 1234567'));
assert.ok(!withPhi(at('0100'), '2027-01-11', pm).includes('JD 1234567'));
// In the order they run, afternoon last.
assert.deepEqual(addCases([], [{ ...c, time: '1:00 PM', procedure: 'LEEP' }, { ...c, time: '9:00 AM', procedure: 'D&C' }])[0].cases, ['0900 D&C', '1300 LEEP']);
console.log('case-wording ok');
