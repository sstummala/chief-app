// Made-up names.
import assert from 'node:assert/strict';
import {
  DEFAULT_TEMPLATES, parseTemplate, templateText, tasksFor, dueSoon, involves, reminderEmail, workdayOnOrBefore, stepKey,
} from '../conference-prep';
import type { ConferenceEvent } from '../conferences';

const mm: ConferenceEvent = { id: 'mm-2027-02-11', date: '2027-02-11', kind: 'M&M', title: 'GYN UU & HCI', people: [{ name: 'Alder' }, { name: 'Birch', onVacation: true }] };
const preop: ConferenceEvent = { id: 'preop-2027-01-06', date: '2027-01-06', kind: 'Pre-Op', people: [{ name: 'Elm' }], article: 'Alder', faculty: ['Fac One'] };
const grand: ConferenceEvent = { id: 'preop-2027-03-17', date: '2027-03-17', kind: 'Pre-Op', people: [], replacedBy: 'CASSC Grand Rounds' };

// Templates read as "days text", any order, sorted furthest first.
assert.deepEqual(parseTemplate('1 Send reminder\n-7 Pick: article\n3d Slides\njust text'), [
  { daysBefore: 7, text: 'Pick: article' }, { daysBefore: 3, text: 'Slides' }, { daysBefore: 1, text: 'Send reminder' }, { daysBefore: 0, text: 'just text' },
]);
assert.deepEqual(parseTemplate(templateText(DEFAULT_TEMPLATES['M&M'])), DEFAULT_TEMPLATES['M&M']);

// Weekend due dates move to Friday.
assert.equal(workdayOnOrBefore('2027-02-06'), '2027-02-05');
assert.equal(workdayOnOrBefore('2027-02-07'), '2027-02-05');
assert.equal(workdayOnOrBefore('2027-02-08'), '2027-02-08');

// M&M Thu 2/11: 10 days before is Mon 2/1; 7 days before Thu 2/4; vacation step added.
const t = tasksFor(mm, DEFAULT_TEMPLATES, {});
assert.equal(t[0].due, '2027-02-01');
assert.ok(t.some((x) => x.text.startsWith('Birch is on vacation: review their list with the moderator') && x.due === '2027-02-04'));
assert.equal(t[t.length - 1].due, '2027-02-10');
assert.deepEqual(tasksFor(grand, DEFAULT_TEMPLATES, {}), [], 'no prep when replaced');

// Ticks are kept per conference and step text.
const done = { [stepKey(mm.id, DEFAULT_TEMPLATES['M&M'][0].text)]: true };
assert.equal(tasksFor(mm, DEFAULT_TEMPLATES, done)[0].done, true);

// Due this week: overdue and upcoming, only conferences not yet past, filtered to "mine".
const due = dueSoon([mm, preop, grand], DEFAULT_TEMPLATES, done, '2027-02-03', 7);
assert.ok(due.every((d) => d.event.id === mm.id), 'preop already past');
assert.ok(!due.some((d) => d.text === DEFAULT_TEMPLATES['M&M'][0].text), 'ticked step hidden');
assert.ok(due.some((d) => d.due === '2027-02-10'));
assert.equal(dueSoon([mm], DEFAULT_TEMPLATES, {}, '2027-01-20', 7).length, 0, 'nothing due yet');
assert.ok(involves(mm, 'alder'));
assert.ok(involves(preop, 'Alder'), 'article presenter counts');
assert.ok(!involves(mm, 'Elm'));
assert.ok(involves(mm, ''));
assert.equal(dueSoon([mm, preop], DEFAULT_TEMPLATES, {}, '2026-12-30', 45, 'Elm').every((d) => d.event.id === preop.id), true);

// Reminder email.
const r = reminderEmail(mm, DEFAULT_TEMPLATES, 'Thanks,\nShilpa');
assert.equal(r.subject, 'M&M (GYN UU & HCI) Thu, Feb 11');
assert.ok(r.body.startsWith("Hi Alder,\n\nQuick reminder that you're on M&M (GYN UU & HCI) on Thu, Feb 11."));
assert.ok(r.body.includes('- By Tue, Feb 9: Send the list to the moderator'));
const rp = reminderEmail(preop, DEFAULT_TEMPLATES, 'S').body;
assert.ok(rp.startsWith('Hi Elm, Alder,'));
assert.ok(rp.includes('Alder, you have the article.'));

console.log('conference-prep tests passed');
