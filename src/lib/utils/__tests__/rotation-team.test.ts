// Made-up names.
import assert from 'node:assert/strict';
import { liveTeam, membersOn, orderedMembers, placesFor, placesOf, startTeam, teamBlock, teamFor, togglePlace, upsertTeam } from '../rotation-team';
import type { MasterSchedule } from '../master-schedule';
import type { DayPlan, ScheduleResident } from '../schedule-builder';

const roster: ScheduleResident[] = [
  { id: 'i', name: 'Ivy Intern', pgyLevel: 1 },
  { id: 'c', name: 'Cora Chief', pgyLevel: 4 },
  { id: 's', name: 'Sam Student', pgyLevel: 1, role: 'student' },
  { id: 't', name: 'Tess Third', pgyLevel: 3 },
];

// Residents come from the schedule every day; a team holds only what she changed on top of it (2026-12-25).
const beep = { name: 'Beeper', masterRotations: ['UU Gyn'] };
const master = {
  weeks: ['2027-01-04', '2027-01-11', '2027-01-18'], lastDay: '2027-01-24',
  people: [
    { name: 'Cora Chief', pgy: 4, rotations: ['UU Gyn', 'UU Gyn', 'Onc'] },
    { name: 'Ivy Intern', pgy: 1, rotations: ['UU Gyn', 'Onc', 'Onc'] },
    { name: 'Tess Third', pgy: 3, rotations: ['Onc', 'UU Gyn', 'UU Gyn'] },
  ],
  vacations: {}, call: [],
} as unknown as MasterSchedule;

// Her block runs on when an intern changes; without her, the block is the service's own.
assert.deepEqual(teamBlock(beep, '2027-01-12', master, 'Cora Chief'), { start: '2027-01-04', end: '2027-01-17' });
assert.deepEqual(teamBlock(beep, '2027-01-12', master, 'Nobody'), { start: '2027-01-11', end: '2027-01-17' });
assert.equal(teamBlock(beep, '2027-03-01', master, 'Cora Chief'), null);
assert.equal(teamBlock(beep, '2027-01-12', null, 'Cora Chief'), null);

const t = startTeam('Beeper', '2027-01-06', { start: '2027-01-04', end: '2027-01-17' });
assert.deepEqual(t, { id: 'Beeper|2027-01-04', service: 'Beeper', start: '2027-01-04', end: '2027-01-17', memberIds: [], live: true });
// Off the schedule: four weeks from that Monday.
const blank = startTeam('Beeper', '2027-02-10');
assert.equal(blank.start, '2027-02-08');
assert.equal(blank.end, '2027-03-07');

assert.deepEqual(membersOn(undefined, ['c', 'i']), ['c', 'i']);
assert.deepEqual(membersOn({ ...t, memberIds: ['s', 'c'], removedIds: ['i'] }, ['c', 'i']), ['c', 's']);

// A team saved before: residents were copied in, so they go; students and her other additions stay.
const old = { id: 'x', service: 'Beeper', start: '2027-01-04', end: '2027-01-17', memberIds: ['c', 'i', 's'], standing: { 3: 'Pre-op' } };
assert.deepEqual(liveTeam(old, roster, master), { ...old, memberIds: ['s'], live: true });
assert.deepEqual(liveTeam(old, roster, null).memberIds, ['c', 'i', 's'], 'no schedule to take them from');
const mine = { ...t, memberIds: ['i'] };
assert.deepEqual(liveTeam(mine, roster, master), mine, 'a resident she added herself stays');

let teams = upsertTeam([], t);
teams = upsertTeam(teams, { ...t, memberIds: ['s'] });
assert.equal(teams.length, 1);
assert.equal(teamFor(teams, 'Beeper', '2027-01-17')?.id, t.id);
assert.equal(teamFor(teams, 'Beeper', '2027-01-18'), undefined);
assert.equal(teamFor(teams, 'UUMC GynOnc', '2027-01-10'), undefined);
assert.deepEqual(orderedMembers(['i', 's', 't', 'c'], roster).map((r) => r.id), ['c', 't', 'i', 's']);

// Tap a name, pick where.
const plan: DayPlan = { clinic: [{ id: 'k', label: 'Reed KFK', residentIds: [] }], or: [{ id: 'o', label: 'Quill OR', room: 'KFK OR 2', residentIds: ['c'] }] };
const places = placesFor(plan, ['Onc'], ['Onc'], false);
assert.deepEqual(places.map((p) => p.label), ['Rounding', 'Pager', 'PM pager', 'Pager assist', 'KFK OR 2 (Quill)', 'Reed KFK clinic']);
assert.deepEqual(placesOf(plan, 'c', places), ['or:o']);
let p = togglePlace(plan, 'or:o', 'i');
assert.deepEqual(p.or[0].residentIds, ['c', 'i']);
p = togglePlace(p, 'or:o', 'c');
assert.deepEqual(p.or[0].residentIds, ['i']);
p = togglePlace(p, 'pager:Onc', 't');
assert.equal(p.services?.Onc.pagerId, 't');
p = togglePlace(p, 'pager:Onc', 'i');
assert.equal(p.services?.Onc.pagerId, 'i', 'the pager moves to the new holder');
p = togglePlace(p, 'round:Onc', 't');
p = togglePlace(p, 'clinic:k', 's');
assert.deepEqual(placesOf(p, 't', places), ['round:Onc']);
assert.deepEqual(placesOf(p, 's', places), ['clinic:k']);
assert.deepEqual(plan.or[0].residentIds, ['c'], 'the original plan is not changed');

console.log('rotation-team ok');

// The repeating week shows in the emails by itself.
import { clinicLines, formatNightEmail, formatWeekEmail, standingNotes } from '../nightly-plan';
const team2: ScheduleResident[] = [
  { id: 'c', name: 'Cora Chief', pgyLevel: 4 },
  { id: 'i', name: 'Ivy Intern', pgyLevel: 1, continuity: { weekday: 3, half: 'PM' } },
  { id: 'p', name: 'Pat Assistant', pgyLevel: 1, role: 'pa', offWeekdays: [3] },
];
const wed = '2027-01-06';
const day: DayPlan = { clinic: [], or: [{ id: 'o', label: 'Quill OR', residentIds: ['c'] }] };
assert.deepEqual(standingNotes(team2, wed, day), ['Pat Assistant off'], 'recurring clinic is on the clinic line now');
assert.deepEqual(clinicLines(day, team2, wed), ['PM Clinic: Ivy Intern']);
assert.deepEqual(clinicLines({ ...day, extraNote: 'Intern PM clinic' }, team2, wed), ['Clinic: None'], 'not repeated when already written');
const night = formatNightEmail(day, { services: ['Onc'], emailStyle: 'sections' }, wed, team2, { standing: { 3: 'Pre-op 0700' } });
assert.ok(night.includes('Conference: Pre-op 0700'), night);
assert.ok(night.includes('\nPM Clinic: Ivy Intern\n'), night);
assert.ok(formatNightEmail({ ...day, conference: 'M&M' }, { services: ['Onc'], emailStyle: 'sections' }, wed, team2, { standing: { 3: 'Pre-op 0700' } }).includes('Conference: M&M'), 'typed conference wins');
const ihc = formatNightEmail(day, { services: ['Onc', 'Benign'], emailStyle: 'by-person' }, wed, team2, {});
assert.ok(ihc.includes('R1: Ivy Intern - PM clinic'), ihc);
const wk = formatWeekEmail({ [wed]: day }, { services: ['Onc'] }, ['2027-01-04', '2027-01-05', wed], team2, { standing: { 3: 'Pre-op 0700' } });
assert.ok(wk.includes('Team\n- R4: Cora Chief\n- R1: Ivy Intern, Wednesday PM clinic\n- PA: Pat Assistant, off Wednesday'), wk);
assert.ok(wk.includes('- Conference: Pre-op 0700'));
assert.ok(wk.includes('- PM Clinic: Ivy Intern'), wk);

console.log('standing week ok');

// Suggest the day, conflict flags, changes only.
import { checkDay, suggestDay, changedLines, sundayCallIds } from '../nightly-plan';
const crew: ScheduleResident[] = [
  { id: 'c', name: 'Cora Chief', pgyLevel: 4 },
  { id: 't', name: 'Tess Third', pgyLevel: 3 },
  { id: 'i', name: 'Ivy Intern', pgyLevel: 1, continuity: { weekday: 3, half: 'PM' } },
  { id: 's', name: 'Sam Student', pgyLevel: 1, role: 'student' },
];
const cfg = { services: ['Onc'], pagers: ['Onc'] };
const empty: DayPlan = { clinic: [], or: [{ id: 'o1', label: 'Quill OR', residentIds: [] }, { id: 'o2', label: 'Reed OR', residentIds: ['c'] }] };
const sd = suggestDay(empty, cfg, '2027-01-05', crew, {}, new Map(), ['t']);
assert.ok(!sd.plan.or[0].residentIds.includes('t'), 'post-call left out');
assert.deepEqual(sd.plan.or[1].residentIds.slice(0, 1), ['c'], 'what she set stays');
assert.ok(sd.plan.services?.Onc.pagerId, 'pager filled');
assert.ok(sd.plan.or.some((b) => b.residentIds.includes('s')), 'student placed with a resident');
assert.ok(sd.filled.length >= 2);
assert.deepEqual(empty.or[0].residentIds, [], 'input not changed');

const wedPlan: DayPlan = { clinic: [{ id: 'k', label: 'Reed KFK', residentIds: ['c'] }], or: [{ id: 'o', label: 'Quill OR', residentIds: ['c', 'i'] }], services: { Onc: { pagerId: 't' } } };
const flags = checkDay(wedPlan, cfg, '2027-01-06', crew, {}, ['t']).map((x) => x.text);
assert.ok(flags.some((f) => /Cora Chief is double-booked/.test(f)), flags.join('\n'));
assert.ok(flags.some((f) => /Ivy Intern has PM clinic Wednesdays but is in the OR/.test(f)));
assert.ok(flags.some((f) => /Tess Third holds the Onc pager but is post-call/.test(f)));
assert.deepEqual(sundayCallIds(['R4 Fri/Sun: Chief, Other', 'R1 Sat: Intern'], crew), ['c']);

assert.deepEqual(changedLines('Mon 1/4\nPager: Cora Chief\nOR:\n  Quill OR: Tess Third', 'Mon 1/4\nPager: Ivy Intern\nOR:\n  Quill OR: Tess Third'), ['Pager: Ivy Intern']);
console.log('suggest/flags/changes ok');
