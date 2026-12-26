import assert from 'node:assert/strict';
import { APP_NAMES, fieldOf, labelFor, usualField } from '../case-labels';
import { looksMisread, suggestNames, type UsedName } from '../case-names';

// The label her conference lists print, whichever way round Epic writes the name.
for (const [name, label] of [
  ['HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGECTOMY', 'TLH, BS'],
  ['TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY, CYSTOSCOPY', 'TLH, BSO, cystoscopy'],
  ['HYSTERECTOMY, TOTAL, LAPAROSCOPIC, ROBOT-ASSISTED, WITH BILATERAL SALPINGO-OOPHORECTOMY', 'RA-TLH, BSO'],
  ['ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY, SENTINEL LYMPH NODE BIOPSY', 'RA-TLH, SLN mapping/biopsy'],
  ['HYSTERECTOMY, VAGINAL, LAPAROSCOPIC-ASSISTED', 'LAVH'],
  ['LAPAROTOMY, EXPLORATORY, WITH TUMOR DEBULKING', 'ex-lap, tumor debulking'],
  ['CONIZATION, CERVIX, COLD KNIFE', null],
  ['CONIZATION, COLD KNIFE', 'CKC'],
  ['HYSTEROSCOPY, WITH DILATION AND CURETTAGE', 'hysteroscopy, D&C'],
  // Never more than the name says.
  ['ROBOT-ASSISTED LAPAROSCOPIC HYSTERECTOMY', 'RA hysterectomy'],
  ['HYSTERECTOMY, LAPAROSCOPIC', null],
  ['LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY', 'laparoscopic hysterectomy, BS'],
  ['HYSTERECTOMY, RADICAL, ABDOMINAL', null],
  ['SALPINGO-OOPHORECTOMY, LAPAROSCOPIC, UNILATERAL', null],
  ['BILATERAL SALPINGECTOMY, LAPAROSCOPIC', null],
  ['HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BIL…', null],
  ['TOTAL LAPAROSCOPIC HYSTERECTOMY [?]', null],
  ['D&C', null], ['TLH, BSO', null],
] as const) assert.equal(labelFor(name), label, name);

// The field, from the operation's own words only.
assert.equal(fieldOf('COLPORRHAPHY, ANTERIOR'), 'urogynecology');
assert.equal(fieldOf('HYSTERECTOMY, RADICAL'), 'gynecologic oncology');
assert.equal(fieldOf('TLH, BSO'), null, 'could be anyone');
assert.equal(usualField([{ name: 'SLING, MIDURETHRAL', count: 2 }]), null, 'two cases say too little');
assert.equal(usualField([{ name: 'SLING, MIDURETHRAL', count: 2 }, { name: 'VULVECTOMY, RADICAL', count: 2 }]), null, 'mixed says nothing');

// What a cut-off name could be, given what that attending does.
const used: UsedName[] = [
  { name: 'SLING, MIDURETHRAL', by: { quill: 2 }, count: 2 }, { name: 'COLPOCLEISIS', by: { quill: 2 }, count: 2 },
  { name: 'VULVECTOMY, SIMPLE', by: { marsh: 4 }, count: 4 },
];
const sac = suggestNames('SACR…', 'Quill', used, true)[0];
assert.match(sac.why, /, Quill mostly does urogynecology$/);
const uro = suggestNames('LAPAROSCOPIC S…', 'Quill', used, true);
assert.equal(uro[0].name, 'LAPAROSCOPIC SACROCOLPOPEXY');
assert.ok(uro.some((s) => s.name === 'LAPAROSCOPIC SALPINGECTOMY' && s.why === 'in your case conference app'), 'the others are still offered');
assert.notEqual(suggestNames('LAPAROSCOPIC S…', 'Marsh', used, true)[0].name, 'LAPAROSCOPIC SACROCOLPOPEXY');
// Shorthand, cut off.
assert.deepEqual(suggestNames('RA-TLH, B…', '', [], true).slice(0, 2).map((s) => s.name), ['RA-TLH, BS', 'RA-TLH, BSO']);
// The label goes with the suggestion.
assert.ok(suggestNames('HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BIL…', '', [], true).some((s) => s.label === 'TLH, BS'));
// Names that app uses are words of the field, not misreads.
for (const name of APP_NAMES) assert.ok(!looksMisread(name, []), name);
console.log('case-labels ok');
