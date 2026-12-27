import assert from 'node:assert/strict';
import { looksMisread, suggestNames, usedNames, withThisWeek } from '../case-names';
import { readableCase as R } from '../case-wording';
import { emptyDayPlan, orName } from '../schedule-builder';
import { addCases, casesNotIn } from '../or-paste';
import { checkWeek } from '../nightly-plan';
import { attendingsIn } from '../evaluations';

const or = (label: string, room: string, cases: string[], residentIds: string[] = []) => ({ id: room, label, room, residentIds, cases });
const weeks = [{ dayPlans: {
  '2027-01-04': { ...emptyDayPlan(), or: [
    or('Quill OR', 'HCH OR 07', ['7:30 AM ROBOTIC SACROCOLPOPEXY, SUPRACERVICAL HYSTERECTOMY, BSO, MIDURETHRAL SLING, CYSTOSCOPY', '0900 VULVECTOMY, PARTIAL', '1000 VULVEC…']),
    or('Marsh / Sage OR', 'KFK OR 2', ['1100 VULVECTOMY, RADICAL (Sage)']),
  ] },
} }];
const used = usedNames(weeks);
assert.deepEqual(used.map((u) => [u.name, Object.keys(u.by)]).slice(1), [[R('VULVECTOMY, PARTIAL'), ['quill']], [R('VULVECTOMY, RADICAL'), ['sage']]], 'a name still cut off is not a used name');

// That attending's own names first, each with where it comes from.
assert.deepEqual(suggestNames('VULVEC…', 'Sage', used, true).slice(0, 2), [{ name: R('VULVECTOMY, RADICAL'), why: 'Sage, once' }, { name: R('VULVECTOMY, PARTIAL'), why: 'in your plans' }]);
assert.equal(suggestNames('VULVEC…', 'Quill', used, true)[0].name, R('VULVECTOMY, PARTIAL'));
assert.ok(suggestNames('HYSTERECT…', '', [], true).every((s) => s.why === 'common name' || s.why.startsWith('word completed')));
assert.deepEqual(suggestNames('ZZYGOTIC THING', 'Quill', used, true), [], 'nothing is made up');
// Unread and misread words.
assert.equal(suggestNames('ROBOTIC SACROCOLPOPE SUPRACERVICAI [?] BSO, MIDURETHRAL SLING, CYSTOSCOPY', 'Quill', used, false)[0]?.name, used[0].name);
assert.equal(suggestNames('TOTAL HYSTERECTOMY BILATERAL SALPINGO-OOPHORECTOM CYSTOSCOPY', '', [], false)[0]?.name, R('TOTAL HYSTERECTOMY BILATERAL SALPINGO-OOPHORECTOMY CYSTOSCOPY'));
assert.ok(!suggestNames('VULVECTOMY, PARTIAL', 'Quill', used, false).some((s) => s.name === R('VULVECTOMY, RADICAL')), 'a different operation is not a spelling');
assert.ok(looksMisread('HYSTEROSCOP\\', []) && looksMisread('PERINEORRHAP', []));
assert.ok(looksMisread('LAPAROSCOPY, WITH CHROMOPERTU', []));
assert.ok(!looksMisread('TLH, BSO, cystoscopy', []) && !looksMisread('EXAM UNDER ANESTHESIA', []));
assert.equal(suggestNames('PELVIC WASH…', 'Quill', withThisWeek([], [{ procedure: 'PELVIC WASHINGS, STAGING', surgeon: 'Quill' }]), true)[0].why, 'Quill, once here');

// Whose room it is comes from Epic, not from the day it was copied from.
const old = [or('Thornbury OR', 'HCH OR 07', [], ['a']), or('Quill OR', 'KFK OR 2', [], ['b'])];
const moved = addCases(old, [{ room: 'HCH OR 07', surgeon: 'Quill', time: '0730', procedure: 'TLH' }]);
const seven = moved.find((b) => b.room === 'HCH OR 07' && b.cases.some((c) => c));
assert.equal(orName(seven!), 'HCH OR 07 (Quill)');
// Two attendings in one room: each line says whose it is, and nothing is added twice.
const two = [{ room: 'OR 3', surgeon: 'Quill', time: '1000', procedure: 'TLH' }, { room: 'OR 3', surgeon: 'Marsh', time: '0730', procedure: 'LEEP' }];
const shared = addCases(addCases([], two), two);
assert.equal(shared.length, 1);
assert.equal(orName(shared[0]), 'OR 3 (Quill / Marsh)');
assert.deepEqual(shared[0].cases, ['0730 LEEP (Marsh)', '1000 TLH (Quill)']);
assert.equal(orName({ label: 'Quill OR', room: '03' }), 'OR 03 (Quill)');
const both = [{ dayPlans: { '2027-01-04': { ...emptyDayPlan(), or: shared } } }] as unknown as Parameters<typeof attendingsIn>[0];
assert.deepEqual(attendingsIn(both, '2027-01-04', '2027-01-04'), ['Quill', 'Marsh']);

// The whole-week check: every day, and one screenshot used for two days.
const plan = { ...emptyDayPlan(), or: shared };
const config = { emailStyle: 'by-site' } as unknown as Parameters<typeof checkWeek>[1];
const found = checkWeek([{ dateIso: '2027-01-11', plan }, { dateIso: '2027-01-12', plan }, { dateIso: '2027-01-13', plan: emptyDayPlan() }], config, [], { } as Parameters<typeof checkWeek>[3]);
assert.deepEqual(found.map((d) => d.dateIso), ['2027-01-11', '2027-01-12']);
assert.match(found[1].checks[0].text, /same as Monday's/);
assert.ok(found[0].checks.some((c) => /OR 3 \(Quill \/ Marsh\) has no one assigned/.test(c.text)));
// Real operations a letter or two apart are never "corrected" into each other.
for (const real of ['HYSTEROTOMY', 'URETHROLYSIS', 'COLOSTOMY', 'ILEOSTOMY', 'DILATATION AND CURETTAGE', 'PRESACRAL NEURECTOMY', 'CYSTOTOMY']) {
  assert.ok(!looksMisread(real, []), real);
}
assert.ok(looksMisread('HYSTERECTOMV, VAGINAL', []) && looksMisread('LAPAROSC0PY', []) === false);
assert.equal(suggestNames('[?] [?] P…', 'Quill', used, true)[0]?.why, 'Quill, once', 'hardly readable: what this attending does');
const stems = suggestNames('LAPAROSCOP…', '', [], true).map((s) => s.name);
assert.ok(stems.some((n) => /laparoscopic\b/i.test(n)) && stems.some((n) => /laparoscopy\b/i.test(n)), stems.join('; '));

// An updated list: canceled, moved to another time, moved to another room.
const mon = addCases([], [
  { room: 'KFK OR 5', surgeon: 'Kim', time: '7:30 AM', procedure: 'SUCTION D&C' }, { room: 'KFK OR 5', surgeon: 'Kim', time: '10:00 AM', procedure: 'LABIAPLASTY' },
  { room: 'KFK OR 12', surgeon: 'Holm', time: '9:00 AM', procedure: 'HYMENECTOMY' },
]);
mon[0].residentIds = ['elm'];
const now = [{ room: 'KFK OR 05', surgeon: 'Kim', time: '11:30 AM', procedure: 'LABIAPLASTY' }, { room: 'KFK OR 8', surgeon: 'Holm', time: '9:00 AM', procedure: 'HYMENECTOMY' }];
assert.deepEqual(casesNotIn(mon, now).map((c) => `${c.room} ${c.line}`), ['KFK OR 5 7:30 AM Suction D&C', 'KFK OR 5 10:00 AM Labiaplasty', 'KFK OR 12 9:00 AM Hymenectomy']);
assert.deepEqual(addCases(mon, now, true).map((b) => [orName(b), b.cases, b.residentIds]), [['KFK OR 5 (Kim)', ['11:30 AM Labiaplasty'], ['elm']], ['KFK OR 8 (Holm)', ['9:00 AM Hymenectomy'], []]]);
assert.equal(addCases(mon, now).flatMap((b) => b.cases).length, 5, 'kept when she keeps them');
assert.deepEqual(casesNotIn(mon, mon.flatMap((b) => b.cases.map((l) => ({ room: b.room!, time: l.slice(0, l.indexOf('M') + 1), procedure: l.slice(l.indexOf('M') + 2) })))), []);

// A case without a time, and two at once, are said before the email goes.
const odd = { ...emptyDayPlan(), or: [{ ...shared[0], cases: ['0730 LEEP', '0730 TLH', 'CYSTOSCOPY'] }] };
const said = checkWeek([{ dateIso: '2027-01-11', plan: odd }], config, [], {} as Parameters<typeof checkWeek>[3])[0].checks.map((c) => c.text).join('\n');
assert.match(said, /"Cystoscopy" has no time/);
assert.match(said, /two cases at 0730/);
console.log('case-names ok');
