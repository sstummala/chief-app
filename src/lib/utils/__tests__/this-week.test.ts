// Made-up names.
import assert from 'node:assert/strict';
import { attendingsIn, evalsDue, myBlocks, studentsIn } from '../evaluations';
import { buildWeek, upcoming, type WeekInput } from '../this-week';
import { missingAddresses } from '../outlook';
import { DEFAULT_TEMPLATES } from '../conference-prep';
import { defaultSettings } from '../chief-emails';
import { chiefServices } from '../team-sync';
import type { MasterSchedule } from '../master-schedule';
import type { DayPlan, ScheduleResident, WeekSchedule } from '../schedule-builder';

const master: MasterSchedule = {
  fileName: 'x.xlsx', importedAt: '2027-01-01',
  weeks: ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'],
  people: [
    { name: 'Chiefson', pgy: 4, rotations: ['Onc', 'Onc', 'IHC Gyn', 'IHC Gyn'] },
    { name: 'Juniorly', pgy: 2, rotations: ['Onc', 'Onc', 'Onc', 'UU Gyn'] },
  ],
  vacations: {}, call: [],
};

// Her blocks, matched with a small typo in her name.
assert.deepEqual(myBlocks(master, 'Chiefsen'), [
  { rotation: 'Onc', start: '2027-01-04', end: '2027-01-17' },
  { rotation: 'IHC Gyn', start: '2027-01-18', end: '2027-01-31' },
]);
assert.deepEqual(myBlocks(master, ''), []);

const roster: ScheduleResident[] = [
  { id: 'r1', name: 'Juniorly', pgyLevel: 2 },
  { id: 's1', name: 'Student Ash', pgyLevel: 1, role: 'student' },
  { id: 's2', name: 'Student Bay', pgyLevel: 1, role: 'student' },
];
const plan = (p: Partial<DayPlan>): DayPlan => ({ clinic: [], or: [], ...p });
const weeks: WeekSchedule[] = [{
  rotationName: 'UUMC GynOnc', weekMonday: '2027-01-11', assignments: {},
  header: { roundingByWeekday: { 1: 'Dr Rowan' } },
  dayPlans: {
    '2027-01-12': plan({ roundingAttending: 'Dr Oak vs Dr Pine', or: [{ id: 'b', label: 'Dr Elm OR', residentIds: ['r1', 's1'] }] }),
    '2027-01-13': plan({ services: { Onc: { attending: 'Dr Oak', teamIds: ['s2'] } } }),
  },
}];

assert.deepEqual(studentsIn(weeks, roster, '2027-01-11', '2027-01-17'), ['Student Ash', 'Student Bay']);
assert.deepEqual(studentsIn(weeks, roster, '2027-01-18', '2027-01-24'), []);
assert.deepEqual(attendingsIn(weeks, '2027-01-04', '2027-01-17'), ['Dr Oak', 'Dr Pine', 'Dr Elm', 'Dr Rowan']);

const evals = evalsDue(master, 'Chiefson', weeks, roster, '2027-01-11', '2027-01-17');
assert.deepEqual(evals.map((e) => [e.due, e.kind]), [['2027-01-15', 'student'], ['2027-01-15', 'rotation'], ['2027-01-15', 'attending']]);
assert.equal(evals[2].text, 'MedHub attending evals (Onc): Dr Oak, Dr Pine, Dr Elm, Dr Rowan');

// The week list: today Mon 1/11.
const input: WeekInput = {
  today: '2027-01-11', myName: 'Chiefson', master, weeks, roster,
  conferences: [{ id: 'mm-2027-01-14', date: '2027-01-14', kind: 'M&M', title: 'OB', people: [{ name: 'Chiefson' }] },
    { id: 'mm-2027-01-21', date: '2027-01-21', kind: 'M&M', title: 'GYN', people: [{ name: 'Juniorly' }] },
    { id: 'mm-2027-01-20', date: '2027-01-20', kind: 'M&M', title: 'LDS', people: [{ name: 'Someone Else' }] }],
  templates: DEFAULT_TEMPLATES, prepDone: {}, todoDone: {}, todos: [],
  services: chiefServices([]), emailSettings: defaultSettings(),
};
const w = buildWeek(input);
const texts = w.now.map((i) => i.text);
assert.ok(texts.some((t) => t.startsWith('M&M 1/14 (OB): ')), 'her conference steps');
assert.ok(!texts.some((t) => t.startsWith('M&M 1/21') || t.startsWith('M&M 1/20')), 'not other people\'s prep steps');
// …but a reminder to send them, 10 days before M&M, with the message ready: Juniorly is on her Onc team that week.
const remind = w.now.find((i) => i.text === 'Remind Juniorly: M&M (GYN) Thu, Jan 21');
assert.equal(remind?.due, '2027-01-11');
assert.ok(remind?.email?.body.startsWith('Hi Juniorly,'));
assert.ok(w.comingUp.some((i) => i.text.startsWith('Final nudge to Juniorly') && i.due === '2027-01-19'));
// Not on her team: no reminders.
assert.ok(![...w.now, ...w.comingUp].some((i) => i.text.includes('Someone Else')));
// Her row missing from the schedule: the app cannot tell her team, so it reminds everyone.
assert.ok(buildWeek({ ...input, myName: 'Nobody' }).now.some((i) => i.text.includes('Someone Else')));
assert.ok(texts.includes('Send the weekly email (week of 1/18)'));
assert.ok(w.now.find((i) => i.text.startsWith('Send the weekly'))?.email?.body.includes('Hi all'));
assert.ok(texts.some((t) => t.startsWith('Med student evals')));
assert.ok(w.now.every((i) => i.due <= '2027-01-17'));
// IHC block starts 1/18: start-of-rotation email due Fri 1/15. Its evals are due Fri 1/29.
assert.ok(texts.some((t) => t.includes('start-of-rotation email (starts 1/18)')));
assert.ok(!w.comingUp.some((i) => i.text === 'MedHub rotation eval: IHC Gyn'));
assert.ok(buildWeek({ ...input, today: '2027-01-18' }).comingUp.some((i) => i.text === 'MedHub rotation eval: IHC Gyn' && i.due === '2027-01-29'));

// Ticked items stay listed until their day passes, then drop off.
const key = w.now.find((i) => i.text === 'Send the weekly email (week of 1/18)')!.key;
const ticked = buildWeek({ ...input, todoDone: { [key]: true } });
assert.equal(ticked.now.find((i) => i.key === key)?.done, true);
const later = buildWeek({ ...input, today: '2027-01-16', todoDone: { [key]: true } });
assert.ok(!later.now.some((i) => i.key === key));
// Unticked overdue items stay.
assert.ok(later.now.some((i) => i.due < '2027-01-16' && !i.done));

console.log('this-week ok');

// Only her emails, addressed to her team (2026-12-25). A second service runs alongside; she is on OB Days in week 3.
const busy: MasterSchedule = {
  ...master,
  people: [
    { name: 'Chiefson', pgy: 4, rotations: ['Onc', 'Onc', 'OB Days', 'IHC Gyn'] },
    { name: 'Juniorly', pgy: 2, rotations: ['Onc', 'Onc', 'Onc', 'UU Gyn'] },
    { name: 'Midway', pgy: 3, rotations: ['UU Gyn', 'Onc', 'UU Gyn', 'IHC Gyn'] },
    { name: 'Otherly', pgy: 4, rotations: ['UU Gyn', 'UU Gyn', 'IHC Gyn', 'Onc'] },
  ],
  vacations: { '2027-01-11': ['Midway'] },
};
const emailsFrom = (over: Partial<WeekInput>) => upcoming({ ...input, master: busy, today: '2026-12-28', weeks: [], ...over }, 40).filter((i) => i.source === 'email');
const mail = emailsFrom({});
assert.deepEqual(mail.filter((i) => i.key.startsWith('email-start')).map((i) => i.key), [
  'email-start::UUMC GynOnc::2027-01-04', 'email-start::UUMC GynOnc::2027-01-11', 'email-start::IHC / IMED Gyn::2027-01-25',
]);
assert.deepEqual(mail.filter((i) => i.key.startsWith('email-weekly')).map((i) => i.key.slice(-10)), ['2027-01-04', '2027-01-11', '2027-01-25'], 'none for her OB Days week');
const second = mail.find((i) => i.key === 'email-weekly::2027-01-11')!;
assert.deepEqual([...second.to!].sort(), ['Juniorly', 'Midway'], 'her team without her; someone away that week is still included');
assert.ok(second.email!.body.includes('UUMC GynOnc: ') && !second.email!.body.includes('Beeper'), 'her service only');
const welcome = mail.find((i) => i.key === 'email-start::UUMC GynOnc::2027-01-11')!;
assert.deepEqual([...welcome.to!].sort(), ['Juniorly', 'Midway']);
assert.ok(welcome.email!.body.startsWith('Hi Midway, Juniorly,'), welcome.email!.body.slice(0, 40));
// Not on the schedule: the app cannot tell, so every service is listed as before.
assert.ok(emailsFrom({ myName: 'Nobody' }).filter((i) => i.key.startsWith('email-start')).length > 3);
assert.equal(emailsFrom({ myName: 'Nobody' }).filter((i) => i.key.startsWith('email-weekly')).length, 4);

// Who has no address yet.
assert.deepEqual(missingAddresses(['Midway', 'Juniorly'], { Juniorly: 'j@example.edu' }), ['Midway']);

// ── The early reminder drops once the final nudge is due; a Pre-Op shows her only her half (2026-12-25) ──
const preop = { id: 'po', date: '2027-01-06', kind: 'Pre-Op' as const, people: [{ name: 'Chiefson' }, { name: 'Midway' }], article: 'Juniorly' };
const preopItems = (today: string, over = {}) =>
  buildWeek({ ...input, master: busy, weeks: [], conferences: [{ ...preop, ...over }], today }).now.filter((i) => i.source === 'conference').map((i) => i.text);
assert.ok(preopItems('2027-01-02').some((t) => t.startsWith('Remind ')), 'a missed early reminder is still useful before the nudge');
assert.ok(!preopItems('2027-01-04').some((t) => t.startsWith('Remind ')));
assert.ok(preopItems('2027-01-04').some((t) => t.startsWith('Final nudge')));
assert.ok(!preopItems('2027-01-02').some((t) => /Article: pick/.test(t)), 'the article is Juniorly\'s');
assert.ok(preopItems('2027-01-02').some((t) => /Send the list/.test(t)));
const mineIsArticle = preopItems('2027-01-02', { people: [{ name: 'Midway' }], article: 'Chiefson' });
assert.ok(mineIsArticle.some((t) => /Article: pick/.test(t)) && !mineIsArticle.some((t) => /Send the list/.test(t)));

// ── A holiday week is not a rotation to evaluate ──
const withHoliday = { ...busy, people: busy.people.map((p) => (p.name === 'Chiefson' ? { ...p, rotations: ['Holiday', 'Onc', 'Onc', 'Onc'] } : p)) };
assert.ok(!upcoming({ ...input, master: withHoliday, today: '2026-12-28', weeks: [] }, 60).some((i) => /Holiday/.test(i.text)));

console.log('this-week reminders ok');
