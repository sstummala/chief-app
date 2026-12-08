// Made-up names shaped like the program's export: the last week written as
// text ("June 21-23"), a call row under a merged date cell ("Chief: …"), a name
// spelled two ways, and where each person is on a given day.
import assert from 'node:assert/strict';
import {
  parseMasterGrids, dayRoster, callDayOffsets, shouldLoadSeed, textWeek, weekIndexOf, PARSER_VERSION, type Grid,
} from '../master-schedule';

const _ = null;
// The first date row ends in text; the second date row (lower class) has every date.
const rotations: Grid = [
  [_, _, '2026-05-31', '2026-06-07', '2026-06-14', 'June 21-23', _],
  [_, _, 1, _, 2, _, _],
  [_, 'Maplewoodii', 'OB Days', _, 'Onc', _, 'Maplewoodii'],
  [_, 'Rowan', 'PAG', _, 'UU Gyn', _, 'Rowan'],
  [_, _, '2026-05-31', '2026-06-07', '2026-06-14', '2026-06-21', _],
  [_, _, 1, _, 2, _, _],
  [_, 'Hawthorne', 'Gyn NIghts', _, 'UU Gyn', _, 'Hawthorne'],
  [_, 'Sycamore', 'Gyn Nights', _, 'ONC', _, 'Sycamore'],
  [_, 'Larchmont', 'Gyn Nights', _, 'Clinics', _, 'Larchmont'],
  [_, _, '\nVacations', '\nMaplewoodi', _, '\nSycamore', _],
];
const r4: Grid = [
  ['Friday Date', 'Friday/Sunday', 'Saturday/Monday', _],
  ['2027-06-04', 'Hawthorne', 'Sycamore', _],
  ['2027-06-18', 'Sycamore', 'Hawthorne', '*Fri Holiday, so Thurs PM/Sat 24 and Friday 24/Sunday AM are the shifts'],
];
const r23: Grid = [
  [_, 'UUMC', _, 'Home'],
  ['Friday Date', 'Fri/Sun', 'Sat/Mon', _],
  ['2027-06-04', 'Rowan (+gyn)', 'Maplewoodi', 'Rowan'],
  [_, 'Chief: Larchmont', 'Chief: Hawthorne', _],
];

const m = parseMasterGrids([
  { name: 'Rotations, Vacations', grid: rotations },
  { name: 'R4 Call', grid: r4 },
  { name: 'R2-R3 Call', grid: r23 },
], 'test.xlsx');

// The text heading counts as a week and sets the last day.
assert.deepEqual(textWeek('June 21-23'), { month: 5, day: 21, endDay: 23 });
assert.equal(textWeek('Holiday'), null);
assert.deepEqual(m.weeks, ['2026-05-31', '2026-06-07', '2026-06-14', '2026-06-21']);
assert.equal(m.lastDay, '2026-06-23');
assert.equal(weekIndexOf(m, '2026-06-23'), 3);
assert.equal(weekIndexOf(m, '2026-06-24'), -1, 'after the last day');
assert.equal(m.parserVersion, PARSER_VERSION);

// Spelling: the one written most often wins (Maplewoodi: vacation + call; Maplewoodii: grid only).
assert.deepEqual(m.people.map((p) => p.name), ['Maplewoodi', 'Rowan', 'Hawthorne', 'Sycamore', 'Larchmont']);
assert.deepEqual(m.vacations['2026-06-07'], ['Maplewoodi']);
// Rotations differing only in capitals: the common way.
assert.equal(m.people[2].rotations[0], 'Gyn Nights');

// The undated row joins the weekend above; "Chief: X" becomes a chief line for that shift.
const jun4 = m.call.find((c) => c.friday === '2027-06-04')!;
assert.deepEqual(jun4.lines, [
  'R4 Friday/Sunday: Hawthorne', 'R4 Saturday/Monday: Sycamore',
  'R2-R3 UUMC Fri/Sun: Rowan (+gyn)', 'R2-R3 UUMC Sat/Mon: Maplewoodi', 'R2-R3 Home: Rowan',
  'R2-R3 UUMC Fri/Sun chief: Larchmont', 'R2-R3 UUMC Sat/Mon chief: Hawthorne',
]);

// Which days a shift covers.
assert.deepEqual(callDayOffsets('R4 Friday/Sunday'), [0, 2]);
assert.deepEqual(callDayOffsets('R2-R3 UUMC Sat/Mon chief'), [1], 'Sat/Mon on the sheet is a Saturday 24');
assert.deepEqual(callDayOffsets('R2-R3 Home'), [0, 1, 2]);

// Where everyone is on a day (made-up 2027 call against a 2026 grid: call only, outside the weeks).
const sat = dayRoster(m, '2027-06-05');
assert.equal(sat.outside, true);
const callOf = (d: ReturnType<typeof dayRoster>, n: string) => d.people.find((p) => p.name === n)!.call;
assert.deepEqual(callOf(sat, 'Sycamore'), ['R4 Saturday/Monday']);
assert.deepEqual(callOf(sat, 'Maplewoodi'), ['R2-R3 UUMC Sat/Mon'], 'call name typo still finds the person');
assert.deepEqual(callOf(sat, 'Rowan'), ['R2-R3 Home'], '"(+gyn)" is not part of the name; Home covers Saturday');
assert.deepEqual(callOf(sat, 'Hawthorne'), ['R2-R3 UUMC Sat/Mon chief']);
const mon = dayRoster(m, '2027-06-07');
assert.deepEqual(callOf(mon, 'Sycamore'), [], 'Saturday 24: not on call Monday');
assert.deepEqual(callOf(mon, 'Rowan'), [], 'Home is Fri to Sun');
assert.deepEqual(callOf(dayRoster(m, '2027-06-08'), 'Sycamore'), [], 'Tuesday: no weekend call');

// Rotation and vacation by day, inside the weeks.
const jun9 = dayRoster(m, '2026-06-09');
const maple = jun9.people.find((p) => p.name === 'Maplewoodi')!;
assert.equal(maple.rotation, 'OB Days');
assert.equal(maple.onVacation, true);
assert.equal(jun9.people.find((p) => p.name === 'Sycamore')!.onVacation, false);
assert.equal(dayRoster(m, '2026-06-22').people.find((p) => p.name === 'Sycamore')!.rotation, 'ONC', 'last (text) week carries the block');

// The holiday note shows from the Thursday before.
assert.ok(dayRoster(m, '2027-06-17').callNotes[0].startsWith('Fri Holiday'));
assert.deepEqual(callOf(dayRoster(m, '2027-06-17'), 'Sycamore'), [], 'the shifts themselves are left as written');
assert.deepEqual(dayRoster(m, '2027-06-15').callNotes, []);

// Auto-load from the copy on the Mac: only when empty, or the same file read by an older reader.
assert.equal(shouldLoadSeed(null, 'x.xlsx'), true);
assert.equal(shouldLoadSeed({ fileName: 'x.xlsx', parserVersion: undefined }, 'x.xlsx'), true);
assert.equal(shouldLoadSeed({ fileName: 'x.xlsx', parserVersion: PARSER_VERSION }, 'x.xlsx'), false);
assert.equal(shouldLoadSeed({ fileName: 'mine.xlsx', parserVersion: undefined }, 'x.xlsx'), false, 'a file she picked is kept');

console.log('master-schedule day tests passed');
