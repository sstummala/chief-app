// Made-up names.
import assert from 'node:assert/strict';
import { scheduleConflicts, shiftClasses, suggestCover } from '../schedule-checks';
import { applyCallSwaps, type MasterSchedule } from '../master-schedule';
import { addNote, lastCheckIn, notesFor, removeNote } from '../people-notes';
import { weekAhead, type WeekInput } from '../this-week';
import { DEFAULT_TEMPLATES } from '../conference-prep';
import { defaultSettings } from '../chief-emails';

assert.deepEqual(shiftClasses('R4 Friday/Sunday'), [4]);
assert.deepEqual(shiftClasses('R2-R3 IMC Sat/Mon'), [2, 3]);
assert.deepEqual(shiftClasses('Home'), []);

const rot = ['Onc', 'Onc', 'Onc', 'Onc'];
const master: MasterSchedule = {
  fileName: 'x', importedAt: 'x',
  weeks: ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'],
  people: [
    { name: 'Alder', pgy: 4, rotations: rot }, { name: 'Birch', pgy: 4, rotations: rot },
    { name: 'Cedar', pgy: 4, rotations: rot }, { name: 'Dogwood', pgy: 4, rotations: rot },
    { name: 'Elm', pgy: 3, rotations: rot },
  ],
  vacations: { '2027-01-11': ['Birch', 'Dogwood'] },
  call: [
    { friday: '2027-01-08', lines: ['R4 Fri/Sun: Cedar'] },
    { friday: '2027-01-15', lines: ['R4 Fri/Sun: Birch', 'R4 Sat/Mon: Alder'] },
    { friday: '2027-01-22', lines: ['R4 Fri/Sun: Alder'] },
  ],
};

// Birch is on vacation the week of 1/15. Alder is on call that weekend, Cedar the weekend before,
// Dogwood is also on vacation, Elm is the wrong class: nobody is free.
assert.equal(suggestCover(master, '2027-01-15', 'R4 Fri/Sun', 'Birch'), null);
const m2 = { ...master, call: master.call.filter((c) => c.friday !== '2027-01-08') };
assert.equal(suggestCover(m2, '2027-01-15', 'R4 Fri/Sun', 'Birch'), 'Cedar');

const c = scheduleConflicts(m2, [], '2027-01-01');
assert.equal(c[0].text, 'Birch has R4 Fri/Sun call on 1/15 but is on vacation that week');
assert.deepEqual(c[0].fix, { kind: 'swap', swap: { friday: '2027-01-15', shift: 'R4 Fri/Sun', from: 'Birch', to: 'Cedar' }, label: 'Give R4 Fri/Sun on 1/15 to Cedar' });

// Accepting the swap fixes the conflict.
const fixed = applyCallSwaps(m2, [c[0].fix!.kind === 'swap' ? c[0].fix!.swap : (null as never)]);
assert.deepEqual(fixed.call.find((x) => x.friday === '2027-01-15')?.lines, ['R4 Fri/Sun: Cedar', 'R4 Sat/Mon: Alder']);
assert.equal(scheduleConflicts(fixed, [], '2027-01-01').length, 0);
// A swap for a line that no longer names that person does nothing.
assert.deepEqual(applyCallSwaps(m2, [{ friday: '2027-01-15', shift: 'R4 Fri/Sun', from: 'Elm', to: 'Cedar' }]).call, m2.call);

// Presenter on vacation: fix marks them.
const conf = scheduleConflicts(m2, [{ id: 'mm1', date: '2027-01-14', kind: 'M&M', people: [{ name: 'Dogwood' }] }], '2027-01-14');
assert.deepEqual(conf[0].fix, { kind: 'vacay', eventId: 'mm1', name: 'Dogwood', label: 'Mark Dogwood on vacation for it' });

// People notes.
let notes = addNote({}, 'Hawthorn', { id: '1', date: '2027-01-05', kind: 'Feedback', text: 'Great OR prep' });
notes = addNote(notes, 'Hawthorne', { id: '2', date: '2027-01-12', kind: 'Wellness', text: 'Tired after nights' });
assert.equal(notesFor(notes, 'Hawthorn').length, 2, 'typo matches the same card');
assert.equal(lastCheckIn(notesFor(notes, 'Hawthorn')), '2027-01-12');
notes = removeNote(notes, 'Hawthorn', '2');
assert.equal(lastCheckIn(notesFor(notes, 'Hawthorn')), null);
assert.deepEqual(removeNote(notes, 'Hawthorn', '1'), {});

// Week ahead (today Sunday 1/10).
const input: WeekInput = {
  today: '2027-01-10', myName: 'Alder', master: m2, weeks: [], roster: [],
  conferences: [{ id: 'mm1', date: '2027-01-14', kind: 'M&M', title: 'OB', people: [{ name: 'Elm' }] }],
  templates: DEFAULT_TEMPLATES, prepDone: {}, todoDone: {}, services: [{ name: 'GynOnc', masterRotations: ['Onc'] }],
  emailSettings: { ...defaultSettings(), teaching: { GynOnc: 'Topic A' } },
  todos: [{ id: 't', text: 'Meet Elm', due: '2027-01-13', person: 'Elm' }],
};
const wa = weekAhead(input);
assert.equal(wa.monday, '2027-01-11');
assert.ok(wa.text.startsWith('Week of Mon, 1/11'));
assert.ok(wa.text.includes('Conferences\n- '));
assert.ok(wa.text.includes('- Wed, 1/13: Meet Elm (follow-up)'));
assert.ok(wa.text.includes('Your weekend call\n- R4 Sat/Mon (Fri 1/15)'));
assert.ok(wa.text.includes('Teaching\n- GynOnc: Topic A'));
assert.ok(wa.text.includes('Watch for\n- Birch has R4 Fri/Sun call on 1/15'));

console.log('fixes ok');
