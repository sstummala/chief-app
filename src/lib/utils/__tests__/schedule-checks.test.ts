// Made-up names.
import assert from 'node:assert/strict';
import { balance, callLine, scheduleConflicts } from '../schedule-checks';
import { defaultSettings, teachingTopic, weeklyEmail } from '../chief-emails';
import { calendarFile } from '../ics';
import type { MasterSchedule } from '../master-schedule';
import type { ConferenceEvent } from '../conferences';

assert.deepEqual(callLine('R2-R3 IMC Sat/Mon: Alder'), { shift: 'R2-R3 IMC Sat/Mon', names: ['Alder'] });
assert.deepEqual(callLine('R4 Fri/Sun: Alder / Birch'), { shift: 'R4 Fri/Sun', names: ['Alder', 'Birch'] });
assert.equal(callLine('R4 note: Fri Holiday, shifts move'), null);

const people = (pgy: 1 | 2 | 3 | 4, names: string[]) => names.map((name) => ({ name, pgy, rotations: ['Onc', 'Onc', 'Onc'] }));
const master: MasterSchedule = {
  fileName: 'x', importedAt: 'x',
  weeks: ['2027-01-04', '2027-01-11', '2027-01-18'],
  people: [...people(4, ['Alder', 'Birch', 'Cedar', 'Dogwood']), ...people(2, ['Elm', 'Fir'])],
  vacations: { '2027-01-11': ['Birch'], '2027-01-18': ['Elm'] },
  call: [
    { friday: '2027-01-08', lines: ['R4 Fri/Sun: Alder', 'R4 Sat: Alder', 'R4 note: holiday'] },
    { friday: '2027-01-15', lines: ['R4 Fri/Sun: Alder', 'R4 Sat: Birch'] },
    { friday: '2027-01-22', lines: ['R4 Fri/Sun: Alder', 'R2-R3 Sat: Fir'] },
  ],
};
const conferences: ConferenceEvent[] = [
  { id: 'mm1', date: '2027-01-21', kind: 'M&M', people: [{ name: 'Elm' }, { name: 'Fir' }] },
  { id: 'mm2', date: '2027-01-14', kind: 'M&M', people: [{ name: 'Birch', onVacation: true }] },
];

const c = scheduleConflicts(master, conferences, '2027-01-01').map((x) => x.text);
assert.deepEqual(c, [
  'Alder is on two call lines the weekend of 1/8',
  'Birch has R4 Sat call on 1/15 but is on vacation that week',
  'Elm is on M&M 1/21 but on vacation that week',
  'Alder has call three weekends in a row (1/8, 1/15, 1/22)',
]);
assert.equal(scheduleConflicts(master, conferences, '2027-01-16').length, 2, 'only from the given date');
assert.deepEqual(scheduleConflicts(null, conferences, '2027-01-01'), []);

const b = balance(master, conferences);
assert.equal(b.rows.find((r) => r.name === 'Alder')?.calls, 4);
assert.deepEqual(b.flags.map((f) => f.text), ['Alder (R4) has 4 weekend calls; most of the class has 0'], 'R2 class too small to compare');

// Teaching: one topic a week in turn; readings after "|".
const s = { ...defaultSettings(), teaching: { GynOnc: 'Topic A | Reading A\nTopic B' } };
const t1 = teachingTopic(s, 'GynOnc', '2027-01-04'), t2 = teachingTopic(s, 'GynOnc', '2027-01-13');
assert.notEqual(t1, t2);
assert.ok([t1, t2].includes('Topic A (reading: Reading A)') && [t1, t2].includes('Topic B'));
assert.equal(teachingTopic(s, 'GynOnc', '2027-01-18'), t1, 'wraps around');
assert.equal(teachingTopic(s, 'None', '2027-01-04'), null);
assert.ok(weeklyEmail('2027-01-04', null, [{ name: 'GynOnc', masterRotations: ['Onc'] }], [], s).body.includes(`Teaching topic this week\n- GynOnc: ${t1}`));
assert.ok(teachingTopic(defaultSettings(), 'UUMC GynOnc', '2027-01-04'), 'default topics');

// Calendar file: conferences and items, all-day, morning reminder, stable UIDs, folded lines.
const ics = calendarFile(
  [{ key: 'eval-ms::2027-01-11', due: '2027-01-15', text: 'Med student evals: ' + 'Ash, '.repeat(20) + 'Bay', source: 'eval', done: false }],
  conferences, '2027-01-10', new Date('2027-01-10T00:00:00Z'),
);
assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
assert.ok(ics.includes('DTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270116'));
assert.ok(ics.includes('TRIGGER;RELATED=START:PT7H'));
assert.ok(ics.includes('SUMMARY:M&M: Birch (vacation)'));
assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), 'folded');
assert.equal(calendarFile([], conferences, '2027-01-10', new Date(0)).match(/UID:.*/g)?.join(), calendarFile([], conferences, '2027-01-10', new Date(1e12)).match(/UID:.*/g)?.join(), 'stable UIDs');

console.log('schedule-checks ok');
