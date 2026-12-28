// Run: npx tsx src/lib/utils/__tests__/team-list.test.ts
// Made-up names and numbers, shaped like the coordinator's student file.
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = globalThis;
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
};

import { parseMasterGrids, type Grid } from '../master-schedule';
import { blocksFor, defaultSettings, startOfRotationEmail, weeklyEmail } from '../chief-emails';
import { chiefServices } from '../team-sync';
import { addResident, loadResidents, type ScheduleResident } from '../schedule-builder';
import { awaySpans, coverKey, coverOptions, isAutoVacationLine, loadPhones, loadTeamData, mailNames, NO_TEAM_DATA, rowText, saveCover, setPhone, TEAM, teamRows, teamWithCover, tidyPhone, vacationLine } from '../team-list';
import { planStudentList, readStudentGrids, saveStudentList, serviceFor, type StudentList } from '../student-list';
import { nightTeam } from '../nightly-draft';
import { prefillHeader } from '../nightly-prefill';
import { formatWeekEmail } from '../nightly-plan';
import { addressesFor, loadAddressBook } from '../outlook';
import { evalsDue } from '../evaluations';
import { requestPayload, studentMask, type RequestDay } from '../plan-request';
import { emptyDayPlan } from '../schedule-builder';

const _ = null;
const grid: Grid = [
  [_, _, '2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'],
  [_, _, _, 1, 2, 3, 4],
  [_, 'Alder', 'Holiday', 'UU Gyn', 'UU Gyn', 'UU Gyn', 'Onc', 'Alder'],
  [_, 'Birch', 'Holiday', 'R1 Float', 'R1 Float', 'R1 Float', 'R1 Float', 'Birch'],
  [_, 'Cedar', 'Holiday', 'UU Gyn', 'UU Gyn', 'UU Gyn', 'PAG', 'Cedar'],
  [_, 'Dogwood', 'Holiday', 'R2 Float', 'R2 Float', 'R2 Float', 'REI', 'Dogwood'],
  [_, _, _, 1, 2, 3, 4],
  [_, 'Fir', 'Holiday', 'Onc', 'Onc', 'Onc', 'Onc', 'Fir'],
  [_, 'Gale', 'Holiday', 'Float', 'Float', 'Clinics', 'Clinics', 'Gale'],
  [_, _, _, 1, 2, 3, 4],
  [_, 'Hazel', 'Holiday', 'UU Gyn', 'UU Gyn', 'UU Gyn', 'Onc', 'Hazel'],
  [_, _, 'Vacations', _, 'Cedar', 'Alder', _],
];
const master = parseMasterGrids([{ name: 'Rotations', grid }], 't.xlsx');
const services = chiefServices([]);
const [onc, beeper] = services;
const settings = defaultSettings();

// Cell numbers.
assert.equal(tidyPhone('(555) 123-4567'), '555-123-4567');
assert.equal(tidyPhone('+1 555.123.4567'), '555-123-4567');
assert.equal(tidyPhone('555-1234 x2'), '555-1234 x2', 'anything else is kept as typed');

// Time away, as whole stretches.
assert.deepEqual(awaySpans(master, 'Cedar', '2027-01-04', '2027-01-24'), [{ start: '2027-01-11', end: '2027-01-15' }]);
const byDay = { ...master, away: { from: '2027-01-01', to: '2027-02-28', list: [{ name: 'Cedar', start: '2027-01-14', end: '2027-01-20' }] } };
assert.deepEqual(awaySpans(byDay, 'Cedar', '2027-01-18', '2027-01-24'), [{ start: '2027-01-14', end: '2027-01-19' }], 'a weekend in between does not split it, and the start is the real one');

// Who could cover: her rule by class. Never picked by itself.
const span = { start: '2027-01-11', end: '2027-01-15' };
assert.deepEqual(coverOptions(master, beeper, 'Cedar', span).floats.map((o) => o.name), ['Dogwood'], 'R2 out: the R2 float, not the R1 float');
assert.deepEqual(coverOptions(master, beeper, 'Hazel', span).floats.map((o) => o.name), ['Gale'], 'R4 out: a float of the upper classes');
assert.deepEqual(coverOptions(master, beeper, 'Hazel', { start: '2027-01-11', end: '2027-01-22' }).floats, [], 'on float only half the time');
assert.ok(!coverOptions(master, beeper, 'Cedar', span).others.some((o) => ['Alder', 'Cedar', 'Hazel'].includes(o.name)), 'nobody already on the service');

// The team stays the same; away is noted, coverage only when she picked it.
const rows = () => teamRows(beeper, '2027-01-04', '2027-01-24', master, loadTeamData());
assert.deepEqual(rows().map((r) => r.tag + r.name), ['R4Hazel', 'R2Cedar', 'R1Alder']);
assert.equal(rowText(rows()[1]), 'Cedar (on vacation 1/11–1/15, coverage TBD)');
saveCover('Cedar', '2027-01-11', 'Dogwood');
saveCover('Alder', '2027-01-18', TEAM);
setPhone('Cedar', '5551230001'); setPhone('Dogwood', '555 123 0002');
assert.equal(rowText(rows()[1]), 'Cedar (555-123-0001; on vacation 1/11–1/15, Dogwood covering 555-123-0002)');
assert.equal(rowText(rows()[2]), 'Alder (on vacation 1/18–1/22, the team is covering)');
assert.deepEqual(mailNames(rows()), ['Hazel', 'Cedar', 'Dogwood', 'Alder']);

// Whoever covers is on the nightly team for those days only.
assert.deepEqual(teamWithCover(master, '2027-01-12', beeper.masterRotations, loadTeamData().covers)!.team.map((t) => t.name), ['Hazel', 'Alder', 'Dogwood']);
assert.ok(!teamWithCover(master, '2027-01-05', beeper.masterRotations, loadTeamData().covers)!.team.some((t) => t.name === 'Dogwood'));
assert.ok(coverKey('Cedar', '2027-01-13') in loadTeamData().covers, 'a changed first day keeps the pick');

// The nightly coverage line follows her pick, and never replaces one she typed.
assert.equal(vacationLine(['Alder', 'Cedar'], {}), 'Alder, Cedar on vacation');
assert.equal(prefillHeader({ vacation: 'Cedar on vacation' }, null, ['Cedar'], '', { Cedar: 'Dogwood' }).header.vacation, 'Cedar on vacation (Dogwood covering)');
assert.equal(prefillHeader({ vacation: 'Cedar on vacation (Dogwood covering)' }, null, ['Cedar'], '', {}).header.vacation, 'Cedar on vacation');
assert.equal(prefillHeader({ vacation: 'Cedar out, ask me' }, null, ['Cedar'], '', { Cedar: 'Dogwood' }).header.vacation, 'Cedar out, ask me');
assert.equal(prefillHeader({ vacation: '' }, null, ['Cedar'], '', { Cedar: 'Dogwood' }).header.vacation, '', 'cleared stays cleared');
assert.ok(isAutoVacationLine('Alder on vacation (Fir covering); Cedar on vacation', ['Alder', 'Cedar']));

// ── The coordinator's file ──
const wrongYear = (d: string) => `2026-${d}`; // as in the real one
const schedule: Grid = [
  ['Jan 4 - Jan 29'],
  ['LIC Students', wrongYear('01-04'), wrongYear('01-11'), wrongYear('01-18'), wrongYear('01-25'), '*Shelf exam 1.26'],
  ['Rowan Quill - TRACK ONE', 'IMC OBN (Su, M, Tu, W swing, Th swing)', 'UU GYN'],
  ['Sage Alder - TRACK-TWO', 'UU GYN', 'UU GYN'],
  ['Teal Umber - TRACK THREE', _, _, 'UU GYN ONC', 'UU OBD'],
  [],
  ['UU', wrongYear('01-04'), wrongYear('01-11'), wrongYear('01-18'), wrongYear('01-25')],
  [_, 'GYN Hazel', 'GYN Hazel', 'GYN Hazel', 'GYN Fir'],
  ['IMC OB', 'OBD Gale', 'OBD Gale', 'OBD Gale', 'OBD Gale'],
];
const contacts: Grid = [
  ['Students'], ['Last Name', 'First Name', 'UNID', 'Email'],
  ['Quill', 'ROWAN', '09990001', 'rowan.quill@example.edu'], ['Alder', 'Sage', '09990002', 'sage.alder@example.edu'], ['Umber', 'Teal', '09990003', 'teal.umber@example.edu'],
  [], ['Residents'], ['Name', 'Email', 'Phone'],
  ['Robin Hazel', 'robin.hazel@example.edu', '555-123-0003'], ['Sam Alder', 'sam.alder@example.edu', '555-123-0004'], ['Nobody Known', 'n@example.edu', '555-123-0005'],
];
const list = readStudentGrids([{ name: 'Schedule', grid: schedule }, { name: 'Contacts', grid: contacts }], '2026-12-28') as StudentList;
assert.equal(`${list.start} ${list.end}`, '2027-01-04 2027-01-29', 'the year with a Monday, and the last day from the title');
assert.deepEqual(list.stays.map((s) => `${s.name}|${s.place}|${s.start}|${s.end}`), [
  'Rowan Quill|IMC OBN|2027-01-04|2027-01-10', 'Rowan Quill|UU GYN|2027-01-11|2027-01-17',
  'Sage Alder|UU GYN|2027-01-04|2027-01-17',
  'Teal Umber|UU GYN ONC|2027-01-18|2027-01-24', 'Teal Umber|UU OBD|2027-01-25|2027-01-29',
], 'the residents\' tables below are not students');
assert.deepEqual(list.remarks, ['Shelf exam 1.26']);
assert.equal(list.students[0].name, 'Rowan Quill');
assert.ok(!JSON.stringify(list).includes('0999'), 'ID numbers are not kept');
assert.equal(serviceFor('UU GYN', services), beeper);
assert.equal(serviceFor('UU GYN ONC', services), onc);
assert.equal(serviceFor('IHC GYN', services)?.name, 'IHC / IMED Gyn');
assert.equal(serviceFor('IMC OBD', services), null);
assert.ok('problem' in readStudentGrids([{ name: 'x', grid: [['MRN', 'Patient']] }], '2026-12-28'));
assert.ok('problem' in readStudentGrids([{ name: 'x', grid: [['a', 'b']] }], '2026-12-28'));

const plan = planStudentList(list, services, master, []);
assert.deepEqual(plan.elsewhere, ['IMC OBN', 'UU OBD']);
assert.deepEqual(plan.phones, { Hazel: '555-123-0003', Alder: '555-123-0004' });
assert.deepEqual(plan.unmatched, ['Nobody Known']);
// Under another last name on the schedule: only when she says who it is.
{
  const free = plan.missing[0];
  const told = planStudentList({ ...list, residents: list.residents.map((r) => (r.name === 'Nobody Known' ? { ...r, phone: '555-123-0042' } : r)) }, services, master, [], { 'Nobody Known': free });
  assert.equal(told.phones[free], '555-123-0042');
  assert.ok(!Object.values(plan.phones).includes('555-123-0042'));
}
saveStudentList(list, plan);
assert.equal(loadPhones().Hazel, '555-123-0003');
assert.deepEqual(loadResidents().map((r) => r.name), ['Rowan Quill', 'Sage Alder', 'Teal Umber']);
assert.deepEqual(addressesFor(['Alder'], loadAddressBook()), ['sam.alder@example.edu'], 'the resident');
assert.deepEqual(addressesFor(['Sage Alder'], loadAddressBook()), ['sage.alder@example.edu'], 'the student with the same last name');

// A second version of the file replaces the first one's dates, not hers.
const typed = addResident('Vale Wren', 1, { role: 'student', stints: [{ service: beeper.name, start: '2027-01-18', end: '2027-01-24' }] });
assert.equal(typed.length, 4);
const second = { ...list, stays: list.stays.filter((s) => s.name !== 'Teal Umber') };
saveStudentList(second, planStudentList(second, services, master, []));
assert.equal(loadResidents().length, 4, 'nobody twice');
assert.deepEqual(loadResidents().find((r) => r.name === 'Teal Umber')!.stints, []);
assert.equal(loadResidents().find((r) => r.name === 'Vale Wren')!.stints!.length, 1);
saveStudentList(list, plan);

// In the emails.
const block = blocksFor(master, beeper).find((b) => b.start === '2027-01-04')!;
const start = startOfRotationEmail(block, beeper, master, [], settings, 'Hazel', loadTeamData()).body;
assert.ok(start.includes('- R4: Hazel (555-123-0003)'), start);
assert.ok(start.includes('- Students: Sage Alder (here 1/4–1/15), Rowan Quill (here 1/11–1/15), Vale Wren (here 1/18–1/22)'), start);
assert.ok(!start.includes('Teal Umber'), 'on another service');
const weekly = weeklyEmail('2027-01-11', master, [beeper], [], settings, loadTeamData()).body;
assert.ok(weekly.includes('UUMC Beeper (benign) team\n- R4: Hazel (555-123-0003)\n- R2: Cedar (555-123-0001; on vacation 1/11–1/15, Dogwood covering 555-123-0002)'), weekly);
assert.ok(weekly.includes('- Students: Rowan Quill, Sage Alder'), weekly);
assert.ok(!weekly.includes('Vacation this week'), 'said once');
assert.ok(!/555/.test(weeklyEmail('2027-01-11', master, services, [], settings, loadTeamData()).body), 'no cell numbers when several services are in one email');
const week = formatWeekEmail({}, { services: ['Beeper'] }, ['2027-01-11'], [], {}, {}, teamRows(beeper, '2027-01-11', '2027-01-17', master, loadTeamData()));
assert.ok(week.includes('- R2: Cedar (555-123-0001; on vacation'), week);

// The nightly plan offers each student on their own days.
for (const m of ['Hazel', 'Cedar', 'Alder', 'Dogwood']) addResident(m, 1);
const on = (d: string) => nightTeam(beeper, d, loadResidents(), master, [], '').people.filter((r) => r.role === 'student').map((r) => r.name);
assert.deepEqual(on('2027-01-05'), ['Sage Alder']);
assert.deepEqual(on('2027-01-12'), ['Rowan Quill', 'Sage Alder']);
assert.deepEqual(nightTeam(beeper, '2027-01-12', loadResidents(), master, [], '').cover, { Cedar: 'Dogwood' });

// Student evals: the ones on her service that week.
const evals = evalsDue(master, 'Hazel', [], loadResidents(), '2027-01-22', '2027-01-22').filter((e) => e.kind === 'student');
assert.deepEqual(evals.map((e) => e.text), ['Med student evals: Vale Wren'], 'not the GynOnc student');

// Students' names stay out of a request to Claude.
const people = loadResidents();
const day = { dateIso: '2027-01-12', people, places: [], out: [], stamp: '', draft: { plan: { ...emptyDayPlan(), extraNote: 'Rowan late, Alder early' }, header: {}, planned: true } } as unknown as RequestDay;
const mask = studentMask([day]);
assert.equal(mask.hide('Put Sage Alder with Alder, and rowan in clinic'), 'Put Student 2 with Alder, and Student 1 in clinic');
assert.equal(mask.show('Student 1 moved'), 'Rowan Quill moved');
const sent = JSON.stringify(requestPayload(beeper, '2027-01-12', [day]));
assert.ok(!/Rowan|Quill|Sage|Umber|Wren/.test(sent), sent);
assert.ok(!sent.includes('555'), 'nor cell numbers');

// A student saved before dates existed is still offered every day.
const old: ScheduleResident = { id: 'x', name: 'Old Student', pgyLevel: 1, role: 'student' };
assert.ok(nightTeam(beeper, '2027-01-05', [old], master, [], '').people.includes(old));
assert.deepEqual(teamRows(beeper, '2027-01-04', '2027-01-10', null, NO_TEAM_DATA), []);

console.log('team-list tests passed');
