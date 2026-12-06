// Run: npx tsx src/lib/utils/__tests__/case-conference-link.test.ts
import assert from 'node:assert/strict';
import {
  applyListDone, casesSince, isListStep, listLinkFor, listMadeText, listTemplateFor, parseListDone,
} from '../case-conference-link';
import { DEFAULT_TEMPLATES, stepKey, tasksFor } from '../conference-prep';
import type { ConferenceEvent } from '../conferences';

// Made-up names.
const mm: ConferenceEvent = { id: 'mm-2027-01-21', date: '2027-01-21', kind: 'M&M', title: 'GYN UU & HCI', people: [{ name: 'Aspen' }] };
const mmOb: ConferenceEvent = { ...mm, id: 'mm-ob', title: 'OB' };
const preop: ConferenceEvent = { id: 'preop-2027-01-20', date: '2027-01-20', kind: 'Pre-Op', people: [{ name: 'Cedar' }] };
const jc: ConferenceEvent = { id: 'jc-1', date: '2027-02-02', kind: 'Journal club', people: [] };
const replaced: ConferenceEvent = { ...preop, id: 'p-x', replacedBy: 'Grand Rounds' };

// Templates
assert.equal(listTemplateFor(preop), 'preop');
assert.equal(listTemplateFor(mm), 'mm-gyn');
assert.equal(listTemplateFor(mmOb), 'mm-ob');
assert.equal(listTemplateFor(jc), null);
assert.equal(listTemplateFor(replaced), null);

// The default list steps are recognised; others are not.
assert.deepEqual(DEFAULT_TEMPLATES['M&M'].filter((s) => isListStep(s.text)).length, 1);
assert.deepEqual(DEFAULT_TEMPLATES['Pre-Op'].filter((s) => isListStep(s.text)).length, 1);
assert.equal(isListStep('Send the list to the moderator'), false);

// Link
const link = listLinkFor(mm, 'http://localhost:3000/', 'http://localhost:3001')!;
const u = new URL(link);
assert.equal(u.origin + u.pathname, 'http://localhost:3000/dashboard/lists');
assert.equal(u.searchParams.get('template'), 'mm-gyn');
assert.equal(u.searchParams.get('date'), '2027-01-21');
assert.equal(u.searchParams.get('title'), 'M&M (GYN UU & HCI)');
assert.equal(u.searchParams.get('chief'), 'mm-2027-01-21');
assert.equal(u.searchParams.get('back'), 'http://localhost:3001');
assert.equal(listLinkFor(jc, 'http://localhost:3000', 'x'), null);

// Cases since the last M&M of the same kind (GYN with GYN, OB with OB); replaced dates don't count.
const prevGyn: ConferenceEvent = { ...mm, id: 'mm-prev', date: '2026-12-17' };
const prevOb: ConferenceEvent = { ...mmOb, id: 'mm-ob-prev', date: '2027-01-07' };
const prevReplaced: ConferenceEvent = { ...mm, id: 'mm-r', date: '2027-01-07', replacedBy: 'Grand Rounds' };
const older: ConferenceEvent = { ...mm, id: 'mm-old', date: '2026-11-19' };
const all = [older, prevGyn, prevOb, prevReplaced, mm, mmOb, preop];
assert.equal(casesSince(mm, all), '2026-12-18');
assert.equal(casesSince({ ...mmOb, date: '2027-02-04' }, all), '2027-01-08');
assert.equal(casesSince(older, all), null, 'first M&M on the calendar');
assert.equal(casesSince(preop, all), null, 'Pre-Op lists are not built from past cases');
assert.equal(new URL(listLinkFor(mm, 'http://localhost:3000', 'http://localhost:3001', all)!).searchParams.get('since'), '2026-12-18');
assert.equal(u.searchParams.get('since'), null, 'no calendar given: no since');

// Return
assert.deepEqual(parseListDone('?listDone=mm-2027-01-21&cases=6'), { eventId: 'mm-2027-01-21', cases: 6 });
assert.deepEqual(parseListDone('?listDone=mm-2027-01-21'), { eventId: 'mm-2027-01-21' });
assert.deepEqual(parseListDone('?listDone=x&cases=abc'), { eventId: 'x' });
assert.equal(parseListDone('?foo=1'), null);
assert.equal(parseListDone(''), null);

const r = applyListDone({ eventId: mm.id, cases: 6 }, [mm, preop], DEFAULT_TEMPLATES, { keep: true }, {}, '2026-12-06')!;
assert.equal(r.event.id, mm.id);
assert.equal(r.prepDone.keep, true, 'other ticks kept');
assert.equal(r.prepDone[stepKey(mm.id, 'Build the list in the case conference app (de-identified)')], true);
assert.deepEqual(r.lists, { [mm.id]: { madeOn: '2026-12-06', cases: 6 } });
// The next step still open is sending it to the moderator.
assert.equal(tasksFor(mm, DEFAULT_TEMPLATES, r.prepDone).filter((t) => !t.done).map((t) => t.text).includes('Send the list to the moderator'), true);
assert.equal(applyListDone({ eventId: 'gone' }, [mm], DEFAULT_TEMPLATES, {}, {}, '2026-12-06'), null);

assert.equal(listMadeText({ madeOn: '2026-12-06', cases: 6 }), 'List made 12/6 · 6 cases');
assert.equal(listMadeText({ madeOn: '2026-12-06', cases: 1 }), 'List made 12/6 · 1 case');
assert.equal(listMadeText({ madeOn: '2026-12-06' }), 'List made 12/6');

console.log('case-conference-link: ok');
