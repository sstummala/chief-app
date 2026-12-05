// Made-up names and rotations shaped like the program's master schedule export.
import assert from 'node:assert/strict';
import {
  parseMasterGrids, teamOn, weekendCallFor, sameName, runForward, weekIndexOf, rotationMatches, type Grid,
} from '../master-schedule';
import { backupEntries, makeBackup } from '../backup';

const _ = null;
// Week columns C.. ; the export wrote 2026 for Jan–Jun 2027.
const dates: Grid[number] = [_, _, '2026-12-28', '2026-01-04', '2026-01-11', '2026-01-18', '2026-01-25', '2026-02-01', _];
const rotations: Grid = [
  [],
  dates,
  [_, _, _, 1, _, 2, _, 3, _],
  [_, 'Alder', 'Holiday', 'OB Days', _, 'Onc', _, 'UU GYN', 'Alder'],
  [_, 'Birch', 'Holiday', 'PAG', _, 'IHC Gyn', _, 'REI', 'Birch'],
  [_, _, _, 1, _, 2, _, 3, _],
  [_, 'Cedarwoodson', 'Holiday', 'IHC Gyn A', _, 'Float', _, 'Onc', 'Cedarwoodson'],
  [_, _, _, 1, _, 2, _, 3, _],
  [_, 'Dogwood', 'Holiday', 'ONC', _, 'UU Gyn', _, 'IHC Gyn', 'Dogwood'],
  [_, 'Elm', 'Holiday', 'UU Gyn', _, 'ONC', _, 'Clinics', 'Elm'],
  [_, _, '\nVacations', '\nElm', _, '\nCedarwoodsen\nAlder', _, _, _],
];
const r4Call: Grid = [
  [],
  ['Friday Date', 'Friday/Sunday', 'Saturday/Monday', _],
  ['2027-01-08', 'Dogwood', 'Elm', _],
  ['2027-01-15', 'Elm', 'Dogwood', '*Fri Holiday, shifts move'],
];
const r23Call: Grid = [
  [_, 'IMC', _, 'Home', 'UUMC', _, _],
  ['Friday Date', 'Fri/Sun', 'Sat/Mon', _, 'Fri/Sun', 'Sat/Mon', _],
  ['2027-01-08', 'Birch', 'Cedarwoodsen', 'Birch', 'Cedarwoodson', 'Birch', _],
];

const m = parseMasterGrids([
  { name: 'Rotations, Vacations', grid: rotations },
  { name: 'R4 Call', grid: r4Call },
  { name: 'R2-R3 Call', grid: r23Call },
], 'test.xlsx');

// Dates run forward into 2027.
assert.deepEqual(m.weeks, ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01']);
assert.equal(runForward([new Date('2026-12-28'), new Date('2026-01-04')])[1].getUTCFullYear(), 2027);

// Classes from block rows: last = R4, before = R3, first block split R1/R2 by R2 rotations.
assert.deepEqual(m.people.map((p) => `${p.name}:${p.pgy}`), ['Alder:1', 'Birch:2', 'Cedarwoodson:3', 'Dogwood:4', 'Elm:4']);
// Rotations carry across a block's weeks.
assert.deepEqual(m.people[0].rotations, ['Holiday', 'OB Days', 'OB Days', 'Onc', 'Onc', 'UU GYN']);

// Team on a date, R4 first; vacation pulled out.
const jan6 = teamOn(m, '2027-01-06', ['Onc']);
assert.deepEqual(jan6?.team.map((t) => t.name), ['Dogwood']);
assert.deepEqual(jan6?.onVacation, []);
const jan20 = teamOn(m, '2027-01-20', ['Onc']);
assert.deepEqual(jan20?.team.map((t) => t.name), ['Elm']);
assert.deepEqual(jan20?.onVacation, ['Alder']);
const jan5ihc = teamOn(m, '2027-01-05', ['IHC Gyn']);
assert.deepEqual(jan5ihc?.team.map((t) => `${t.name} ${t.rotation}`), ['Cedarwoodson IHC Gyn A']);
assert.equal(teamOn(m, '2027-03-01', ['Onc']), null, 'outside the schedule');
assert.equal(weekIndexOf(m, '2027-02-07'), 5);
assert.equal(weekIndexOf(m, '2027-02-08'), -1);
assert.ok(rotationMatches('IHC gyn B', ['IHC Gyn']));
assert.ok(!rotationMatches('IHC Gynecology', ['IHC Gyn']));
assert.ok(!rotationMatches('SICU', ['Onc']));

// Vacation names with a typo still match (Cedarwoodsen ~ Cedarwoodson).
assert.ok(sameName('Cedarwoodsen', 'Cedarwoodson'));
assert.ok(!sameName('Elm', 'Elk'));
assert.deepEqual(teamOn(m, '2027-01-19', ['IHC Gyn'])?.onVacation, [], 'Cedarwoodson is on Float that week');

// Weekend call: both sheets merged by Friday; group headings carried; note kept; typo fixed.
const w1 = weekendCallFor(m, '2027-01-06');
assert.deepEqual(w1?.lines, [
  'R4 Friday/Sunday: Dogwood', 'R4 Saturday/Monday: Elm',
  'R2-R3 IMC Fri/Sun: Birch', 'R2-R3 IMC Sat/Mon: Cedarwoodson', 'R2-R3 Home: Birch',
  'R2-R3 UUMC Fri/Sun: Cedarwoodson', 'R2-R3 UUMC Sat/Mon: Birch',
]);
assert.equal(weekendCallFor(m, '2027-01-09')?.friday, '2027-01-08', 'Saturday looks back to its Friday');
assert.ok(weekendCallFor(m, '2027-01-14')?.lines.includes('R4 note: Fri Holiday, shifts move'));

// Backups: only nightly-plan and chief keys are taken from a case conference backup.
const fromOldApp = backupEntries({ exportVersion: 1, data: { 'obgyn-schedule-weeks-v1': '{}', 'obgyn-cases': '[]', 'chief-x': '1' } });
assert.ok('entries' in fromOldApp && fromOldApp.entries.map(([k]) => k).join() === 'obgyn-schedule-weeks-v1,chief-x');
assert.ok('error' in backupEntries({ data: { 'obgyn-cases': '[]' } }));
assert.ok('error' in backupEntries('nope'));
const store = new Map([['obgyn-schedule-residents-v1', '[]'], ['other', 'x']]);
const keys = [...store.keys()];
const b = makeBackup({ length: keys.length, key: (i) => keys[i], getItem: (k) => store.get(k) ?? null }, 'http://localhost');
assert.deepEqual(Object.keys(b.data), ['obgyn-schedule-residents-v1']);

console.log('master-schedule tests passed');

// ── team-sync ──
import('../team-sync').then(({ chiefServices, missingFromRoster, plannerPeople }) => {
  const services = chiefServices(['UUMC GynOnc', 'GYN Oncology']);
  assert.deepEqual(services.map((s) => s.name), ['UUMC GynOnc', 'UUMC Beeper (benign)', 'IHC / IMED Gyn', 'GYN Oncology']);
  assert.deepEqual(services[3].masterRotations, ['Onc']);
  assert.deepEqual(services[2].masterRotations, ['IHC Gyn']);

  type R = import('../schedule-builder').ScheduleResident;
  const roster: R[] = [
    { id: 'a', name: 'Dogwood', pgyLevel: 4 },
    { id: 'b', name: 'Alder', pgyLevel: 1 },
    { id: 's', name: 'Student One', pgyLevel: 1, role: 'student' },
    { id: 'z', name: 'Zelkova', pgyLevel: 2 },
  ];
  const team = [{ name: 'Dogwood', pgy: 4 as const, rotation: 'ONC' }, { name: 'Elm', pgy: 4 as const, rotation: 'ONC' }];
  assert.deepEqual(missingFromRoster(team, roster).map((t) => t.name), ['Elm']);
  assert.deepEqual(plannerPeople(roster, team, '{"pagerId":"z"}').map((r) => r.id), ['a', 's', 'z']);
  assert.deepEqual(plannerPeople(roster, null, '').length, 4);
  console.log('team-sync tests passed');
});
