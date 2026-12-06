// Made-up names.
import assert from 'node:assert/strict';
import { parseQuickAdd } from '../todos';
import { buildWeek, type WeekInput } from '../this-week';
import { DEFAULT_TEMPLATES } from '../conference-prep';
import { defaultSettings } from '../chief-emails';

const today = '2027-01-13'; // Wednesday
const people = ['Alder', 'Birchwood', 'Student Ash'];

assert.deepEqual(parseQuickAdd('Check in with Alder about feedback fri', today, people),
  { text: 'Check in with Alder about feedback', due: '2027-01-15', person: 'Alder' });
assert.deepEqual(parseQuickAdd('Renew BLS', today, people), { text: 'Renew BLS', due: today });
assert.deepEqual(parseQuickAdd('Sign schedule tomorrow', today, people), { text: 'Sign schedule', due: '2027-01-14' });
assert.equal(parseQuickAdd('Read PB 222 wed', today, people)?.due, today, 'today counts');
assert.equal(parseQuickAdd('Read PB 222 tuesday', today, people)?.due, '2027-01-19');
assert.deepEqual(parseQuickAdd('Meet Birchwod by 1/20', today, people), { text: 'Meet Birchwod', due: '2027-01-20', person: 'Birchwood' });
assert.equal(parseQuickAdd('Plan graduation 12/5', today, people)?.due, '2027-12-05', 'past month rolls to next year');
assert.equal(parseQuickAdd('Plan graduation 1/2', today, people)?.due, '2027-01-02', 'recent past stays this year');
assert.deepEqual(parseQuickAdd('fri', today, people), { text: 'fri', due: today }, 'a lone day is the text');
assert.equal(parseQuickAdd('   ', today, people), null);
assert.equal(parseQuickAdd('Email Ash re evals', today, people)?.person, 'Student Ash');

const input: WeekInput = {
  today, myName: '', master: null, weeks: [], roster: [], conferences: [],
  templates: DEFAULT_TEMPLATES, prepDone: {}, todoDone: {}, services: [], emailSettings: defaultSettings(),
  todos: [
    { id: 'a', text: 'Old and open', due: '2026-11-01' },
    { id: 'b', text: 'Old and done', due: '2026-11-01', done: true },
    { id: 'c', text: 'Friday', due: '2027-01-15', person: 'Alder' },
    { id: 'd', text: 'Far off', due: '2027-03-01' },
  ],
};
const w = buildWeek(input);
assert.deepEqual(w.now.map((i) => i.text), ['Old and open', 'Friday'], 'open to-dos stay however old');
assert.equal(w.now[1].person, 'Alder');
assert.deepEqual(w.comingUp.map((i) => i.text), ['Far off'], 'later to-dos are kept under Coming up');

console.log('todos ok');

// Home page helpers.
import { firstNameFrom, greetingFor, splitWeek } from '../home';
assert.equal(firstNameFrom('Thanks,\nShilpa'), 'Shilpa');
assert.equal(firstNameFrom('Best,\nShilpa Tummala, MD'), 'Shilpa');
assert.equal(firstNameFrom('Thanks,'), '');
assert.equal(greetingFor(8), 'Good morning');
assert.equal(greetingFor(14), 'Good afternoon');
assert.equal(greetingFor(22), 'Good evening');
const sw = splitWeek(w.now, today);
assert.deepEqual(sw.today.map((i) => i.text), ['Old and open']);
assert.deepEqual(sw.thisWeek.map((i) => i.text), ['Friday']);
console.log('home ok');
import { summaryLine, todayNote } from '../home';
assert.equal(summaryLine(20, 2, 5), 'Long day? Just 2 things left today, 5 this week.');
assert.equal(summaryLine(9, 0, 3), "You're clear today. 3 things later this week.");
assert.equal(summaryLine(9, 0, 0), 'Nothing due this week. Enjoy it.');
assert.equal(todayNote(sw.today, today), 'Start with the one that slipped, then you\'re clear.');
assert.equal(todayNote([], today), undefined);
