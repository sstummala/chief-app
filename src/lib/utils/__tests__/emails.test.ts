// Made-up names, shaped like the coordinator's assignment email and the master schedule.
import assert from 'node:assert/strict';
import { parseAssignmentEmail, parseDayMonth, mergeEvents, eventLine } from '../conferences';
import { weeklyEmail, startOfRotationEmail, blocksFor, defaultSettings, mondayOfIso } from '../chief-emails';
import { parseMasterGrids, type Grid } from '../master-schedule';
import { chiefServices } from '../team-sync';

// ── dates without a year ──
assert.equal(parseDayMonth('16-Dec', '2026-12-05'), '2026-12-16');
assert.equal(parseDayMonth('6-Jan', '2026-12-05'), '2027-01-06');
assert.equal(parseDayMonth('16-Jun', '2026-12-05'), '2027-06-16');
assert.equal(parseDayMonth('Alder, Birch', '2026-12-05'), null);

const email = `Hi all,

Pre Op
Date
Faculty Members
Article
Lists Gyn/Onc

General/ONC

Gyn/Onc
16-Dec
Fac One, Fac Two
Alder
Birch, Cedar
6-Jan
Fac Three, Fac One
Dogwood
Elm, n/a
17-Mar
CASSC Grand Rounds
-
-


M&M - Please note if you are on vacation you should discuss your list with the moderator

10-Dec
GYN UU & HCI
Elm, Fir
18-Feb
OB
Birch (vacay), Elm


Coordinator Name
`;
const ev = parseAssignmentEmail(email, '2026-12-05');
assert.deepEqual(ev.map((e) => `${e.date} ${e.kind}`), [
  '2026-12-10 M&M', '2026-12-16 Pre-Op', '2027-01-06 Pre-Op', '2027-02-18 M&M', '2027-03-17 Pre-Op',
]);
const dec16 = ev.find((e) => e.id === 'preop-2026-12-16')!;
assert.deepEqual(dec16.faculty, ['Fac One', 'Fac Two']);
assert.equal(dec16.article, 'Alder');
assert.deepEqual(dec16.people.map((p) => p.name), ['Birch', 'Cedar']);
assert.deepEqual(ev.find((e) => e.id === 'preop-2027-01-06')!.people.map((p) => p.name), ['Elm'], 'n/a dropped');
assert.equal(ev.find((e) => e.id === 'preop-2027-03-17')!.replacedBy, 'CASSC Grand Rounds');
const feb18 = ev.find((e) => e.id === 'mm-2027-02-18')!;
assert.equal(feb18.title, 'OB');
assert.deepEqual(feb18.people, [{ name: 'Birch', onVacation: true }, { name: 'Elm' }]);
assert.equal(eventLine(feb18), 'Thu 2/18 M&M (OB): Birch (on vacation), Elm');
assert.equal(eventLine(dec16), 'Wed 12/16 Pre-Op: lists Birch, Cedar; article Alder; faculty Fac One, Fac Two');
assert.equal(eventLine(ev.find((e) => e.id === 'preop-2027-03-17')!), 'Wed 3/17 Pre-Op: none (CASSC Grand Rounds)');

// Pasting again replaces the same dates and keeps journal club added by hand.
const jc = { id: 'jc-1', date: '2027-01-14', kind: 'Journal club' as const, title: 'Article', people: [{ name: 'Fir' }] };
const merged = mergeEvents([jc, { ...dec16, article: 'old' }], ev);
assert.equal(merged.length, 6);
assert.equal(merged.find((e) => e.id === 'preop-2026-12-16')!.article, 'Alder');

// ── emails ──
const _ = null;
const grid: Grid = [
  [_, _, '2026-12-28', '2026-01-04', '2026-01-11', '2026-01-18'],
  [_, _, _, 1, 2, 3],
  [_, 'Alder', 'Holiday', 'Onc', 'Onc', 'UU Gyn', 'Alder'],
  [_, 'Birch', 'Holiday', 'PAG', 'IHC Gyn', 'IHC Gyn', 'Birch'],
  [_, _, _, 1, 2, 3],
  [_, 'Elm', 'Holiday', 'ONC', 'ONC', 'ONC', 'Elm'],
  [_, _, 'Vacations', _, 'Alder', _],
];
const callGrid: Grid = [['Friday Date', 'Fri/Sun', 'Sat/Mon'], ['2027-01-08', 'Elm', 'Alder']];
const master = parseMasterGrids([{ name: 'Rotations', grid }, { name: 'R4 Call', grid: callGrid }], 't.xlsx');
const services = chiefServices([]);
const settings = { ...defaultSettings(), weeklyReminders: 'Evals due Friday' };

assert.equal(mondayOfIso('2027-01-10'), '2027-01-04');
const w = weeklyEmail('2027-01-06', master, services, [...ev, jc], settings);
assert.equal(w.subject, 'Week of Jan 4');
assert.ok(w.body.startsWith("Hi all,\n\nHere's the week of Jan 4."));
assert.ok(w.body.includes('- Wed 1/6 Pre-Op: lists Elm; article Dogwood; faculty Fac Three, Fac One'));
assert.ok(w.body.includes('- Thu: didactics from 1230, forward pagers'));
assert.ok(w.body.includes('UUMC GynOnc team\n- R4: Elm\n- R3: Alder'));
assert.ok(w.body.includes('Weekend call (Fri 1/8)\n- R4 Fri/Sun: Elm\n- R4 Sat/Mon: Alder'));
assert.ok(w.body.includes('Reminders\n- Evals due Friday'));
assert.ok(w.body.endsWith('Thanks,\nShilpa'));
assert.ok(!w.body.includes('Vacation this week'));
assert.ok(weeklyEmail('2027-01-13', master, services, [], settings).body.includes('- UUMC GynOnc: Elm (R4), Alder (R3; on vacation 1/11–1/15, coverage to be confirmed)'));

// Blocks: the GynOnc team changes when Alder moves to UU Gyn.
const onc = services[0];
const blocks = blocksFor(master, onc);
assert.deepEqual(blocks.map((b) => `${b.start}..${b.end} ${b.team.map((t) => t.name).join('+')}`), [
  '2027-01-04..2027-01-17 Elm+Alder', '2027-01-18..2027-01-24 Elm',
]);
const welcome = startOfRotationEmail(blocks[0], onc, master, [...ev, jc], settings);
assert.equal(welcome.subject, 'UUMC GynOnc: welcome, Jan 4–Jan 17');
assert.ok(welcome.body.startsWith('Hi Elm, Alder,\n\nWelcome to UUMC GynOnc!'));
assert.ok(welcome.body.includes('Team\n- R4: Elm\n- R3: Alder ('));
assert.ok(welcome.body.includes('- Before rolling: negative UPT, T&S, CBC with diff, BMP/CMP'), 'her GynOnc expectations');
assert.ok(welcome.body.includes('Your conferences this block\n- Wed 1/6 Pre-Op'));
assert.ok(welcome.body.includes('- R3: Alder (on vacation 1/11–1/15, coverage to be confirmed)'));
assert.ok(!startOfRotationEmail(blocks[0], services[1], master, [], settings).body.includes('Expectations'), 'no default for Beeper');

// IHC Gyn Onc defaults (modelled on her examples): roles sit next to names, sub-headings, logistics.
const ihc = { ...onc, name: 'IHC / IMED Gyn' };
const ihcMail = startOfRotationEmail(blocks[0], ihc, master, [], defaultSettings()).body;
assert.ok(ihcMail.includes('- R4: Elm. Lead the service'), ihcMail);
assert.ok(ihcMail.includes('coverage to be confirmed). Round as the chief assigns'));
assert.ok(ihcMail.includes('Expectations\nRounding\n- SOAP presentation'));
assert.ok(ihcMail.includes('\n\nOR\n- Come prepared'));
assert.ok(ihcMail.includes('- IMED day (6a–6p)'));
assert.ok(!/\d{3}[-.]\d{3}[-.]\d{4}/.test(ihcMail), 'no phone numbers');
assert.ok(!ihcMail.includes('- R1:'), 'role lines not repeated under Expectations');

console.log('emails tests passed');
