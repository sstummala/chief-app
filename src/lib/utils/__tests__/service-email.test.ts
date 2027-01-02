// Run: npx tsx src/lib/utils/__tests__/service-email.test.ts
// Made-up names, rooms and numbers.
import assert from 'node:assert/strict';
import { parseServiceEmail } from '../service-email';
import { addressesFor, addressesIn, outlookHref, tooLong } from '../outlook';

const text = `From: Alder Chief <Alder.Chief@example.edu>
To: Birch Junior <Birch.Junior@example.edu>; Cedar Intern <cedar.intern@example.edu>
Subject: Gyn week

Team:
R4: Alder Chief (555) 123-4567
R1: Cedar Intern (555) 765-4321

On Call Schedule:
Onc - Quill
Benign - M: Reed| T: Sage| W: Teal| T: Umber| F: Vale| Sat: Wren| Sun: Yew

ON Onc PRN call:
M: Birch
T: Alder
W: Alder
T: Birch
F: Home call

Onc Attending Rounding
Mon – Quill; Tues – Rowan; Wed - Quill; Thurs - Rowan; Fri – Quill

Mon 1/11
Birch PM clinic
  *   Onc Floor/Pager: Alder
  *   Benign Floor/Pager: Cedar (with Alder back up)
  *   Onc OR: None
  *   Benign OR:
     *   IMC OR9 with Reed (TLH, BS | hysteroscopy)
        *   Birch
  *   MFM OR: None

Tues 1/12
  *   Onc Floor/Pager: Alder
  *   Benign Floor/Pager: Birch AM > Cedar PM
  *   Onc OR:
     *   IMC OR 6 with Quill (RA TLH, BSO, SLND)
        *   Alder/Cedar

Weekend call schedule:
UU Fri/Sun: Dogwood
IMC Sat Elm

Alder`;

// The roster names people as the email does.
const team: import('../schedule-builder').ScheduleResident[] = [{ id: 'a', name: 'Alder', pgyLevel: 4 }, { id: 'b', name: 'Birch', pgyLevel: 2 }, { id: 'c', name: 'Cedar', pgyLevel: 1 }];
const w = parseServiceEmail(text, team, ['Onc', 'Benign', 'LDS'], '2027-01-08')!;
assert.equal(w.monday, '2027-01-11');
assert.deepEqual(w.header.onCall?.[1].byDay, { 1: 'Reed', 2: 'Sage', 3: 'Teal', 4: 'Umber', 5: 'Vale', 6: 'Wren', 0: 'Yew' }, 'second T is Thursday');
assert.equal(w.header.onCall?.[0].byDay[3], 'Quill');
assert.deepEqual(w.header.roundingByWeekday, { 1: 'Quill', 2: 'Rowan', 3: 'Quill', 4: 'Rowan', 5: 'Quill' });
assert.equal(w.header.weekendCall, 'UU Fri/Sun: Dogwood\nIMC Sat Elm');
const mon = w.days['2027-01-11'], tue = w.days['2027-01-12'];
assert.equal(mon.overnightId, 'b');
assert.equal(tue.overnightId, 'a');
assert.equal(mon.extraNote, 'Birch PM clinic');
assert.equal(mon.services?.Benign.pagerId, 'c');
assert.equal(tue.services?.Benign.pagerId, 'b');
assert.equal(tue.services?.Benign.pagerNote, 'AM > Cedar PM');
assert.deepEqual(mon.or.map((b) => [b.label, b.room, b.site, b.service, b.cases, b.residentIds]), [['Reed OR', 'IMC OR9', 'IMC', 'Benign', ['TLH, BS', 'hysteroscopy'], ['b']]]);
assert.deepEqual(tue.or[0].residentIds, ['a', 'c']);
assert.ok(!JSON.stringify(w).includes('555'), 'phone numbers are never kept');

// Address book from the To/From lines, for Open in Outlook.
const book = addressesIn(text);
assert.equal(book.Junior, 'Birch.Junior@example.edu');
assert.deepEqual(addressesFor(['Intern', 'Nobody', 'Chief'], book), ['cedar.intern@example.edu', 'Alder.Chief@example.edu']);

// Outlook links.
const d = { to: ['a@x.edu', 'b@x.edu'], subject: 'M&M Thu', body: 'Hi all,\n\nSee you there.' };
assert.equal(outlookHref(d, 'desktop'), 'mailto:a@x.edu,b@x.edu?subject=M%26M%20Thu&body=Hi%20all%2C%0A%0ASee%20you%20there.');
assert.equal(outlookHref(d, 'web'), 'https://outlook.office.com/mail/deeplink/compose?to=a%40x.edu%2Cb%40x.edu&subject=M%26M%20Thu&body=Hi%20all%2C%0A%0ASee%20you%20there.');
assert.equal(tooLong(d), false);
assert.equal(tooLong({ ...d, body: 'x'.repeat(7000) }), true);

// UU Onc layout: "Monday, 8/3", "Round w/", rooms with attending in brackets, numbered cases.
import { formatWeekEmail } from '../nightly-plan';
const uuRoster = [
  { id: 'a', name: 'Alder Chief', pgyLevel: 4 as const },
  { id: 'b', name: 'Birch Hyphen-Name', pgyLevel: 1 as const },
  { id: 'c', name: 'Cedar Senior', pgyLevel: 4 as const },
];
const uu = `Hi team!
Monday, 8/3
  *  Round w/ Quill
  *  OR Coverage
     *  KFK OR 2 (Quill): Chief, Hyphen-Name, MS2
        *  2.1: Lsc USO
        *  2.2: XL, TAH
  *  Reed Clinic (KFK): Senior, MS2
  *  Pager: Senior > Pa Person
Wednesday, 8/5
  *  AM Conference (Pre op with Sage) - SENIOR
  *  Round w/ Sage
  *  OR Coverage
     *  None
  *  Hyphen-Name PM Clinic
Weekend team
Friday/Sunday: Chief, Other
Sat: Senior
 Alder`;
const u = parseServiceEmail(uu, uuRoster, ['Onc'], '2026-07-30')!;
assert.equal(u.monday, '2026-08-03');
const um = u.days['2026-08-03'];
assert.equal(um.roundingAttending, 'Quill');
assert.deepEqual(um.or.map((b) => [b.label, b.room, b.residentIds, b.cases]), [['Quill OR', 'KFK OR 2', ['a', 'b'], ['2.1: Lsc USO', '2.2: XL, TAH']]]);
assert.deepEqual(um.clinic.map((b) => [b.label, b.residentIds]), [['Reed KFK', ['c']]]);
assert.equal(um.services?.Onc.pagerId, 'c');
assert.equal(um.services?.Onc.pagerNote, '> Pa Person');
const uw = u.days['2026-08-05'];
assert.equal(uw.conference, 'AM Conference (Pre op with Sage) - SENIOR');
assert.equal(uw.or.length, 0);
assert.equal(uw.extraNote, 'Hyphen-Name PM Clinic');
assert.equal(u.header.weekendCall, 'Friday/Sunday: Chief, Other\nSat: Senior');

// HCI layout: weekday rounding list up top, "MONDAY: Quill rounding", Clinic:/OR: sub-lists.
const hci = `Subject: HCI Gyn Onc Tentative Schedule 8/24-8/30
Team:
R4: Alder Chief
Rounding:
Monday: Quill
Tuesday: Reed
Gyn Onc on-call: Quill
MONDAY: Quill rounding
  *  Conference: TPC at 0800 - Chief
  *  Floor/consults: Senior
  *  Clinic:
     *  Reed KFK: Hyphen-Name
  *  OR:
     *  Quill OR: Chief, Senior
        *  HCH OR 02 0930: Dx lsc, USO
TUESDAY: Reed rounding
  *  OR:
     *  Sage OR: Senior
        *  KFK OR 02
           *  0730: TLH, BS
Madison Example, MD, R4`;
const h = parseServiceEmail(hci, uuRoster, ['Onc'], '2026-08-20')!;
assert.equal(h.monday, '2026-08-24');
assert.deepEqual(h.header.roundingByWeekday, { 1: 'Quill', 2: 'Reed' });
assert.equal(h.header.onCall?.[0].label, 'Gyn Onc');
const hm = h.days['2026-08-24'];
assert.equal(hm.conference, 'TPC at 0800 - Chief');
assert.equal(hm.services?.Onc.pagerId, 'c');
assert.deepEqual(hm.clinic.map((b) => [b.label, b.residentIds]), [['Reed KFK', ['b']]]);
assert.deepEqual(hm.or.map((b) => [b.label, b.room, b.residentIds, b.cases]), [['Quill OR', 'HCH OR 02', ['a', 'c'], ['0930: Dx lsc, USO']]]);
assert.deepEqual(h.days['2026-08-25'].or.map((b) => [b.label, b.room, b.cases]), [['Sage OR', 'KFK OR 02', ['0730: TLH, BS']]]);
assert.equal(h.days['2026-08-25'].extraNote, undefined, 'signature is not a note');

// Beeper layout: bare weekday headings, "Area E OR 4", resident/student pairs, cases "4.1 … - Attending".
const beeper = `Hi everyone!
Alder Chief, R4    555-123-4567
Attending: Dr. Quill (Mon), Dr. Reed (Tues-Fri)
Monday
Pager: Hyphen-Name
Area E OR 4
Hyphen-Name/Senior
4.1 TVT - Sage
Chief (Senior for case #2)/Hyphen-Name
4.2 TVH, A/P repair - Sage
Area E OR 5 - Senior/Chief
5.1 TLH, BS - Teal
Tuesday
Pager: Senior AM/Chief PM
Clinic: Senior AM
KFK OR 2
Chief
K2.1 Lsc cystectomy - Umber
Didactics in the PM`;
const bp = parseServiceEmail(beeper, uuRoster, ['Beeper'], '2027-01-20')!;
assert.equal(bp.monday, '2027-01-25', 'no dates: next week');
assert.deepEqual(bp.header.roundingByWeekday, { 1: 'Quill', 2: 'Reed', 3: 'Reed', 4: 'Reed', 5: 'Reed' });
const bm = bp.days['2027-01-25'];
assert.deepEqual(bm.or.map((b) => [b.label, b.room, b.residentIds, b.cases]), [
  ['Sage OR', 'Area E OR 4', ['b', 'c'], ['4.1 TVT - Sage']],
  ['Sage OR', 'Area E OR 4', ['a', 'b'], ['4.2 TVH, A/P repair - Sage']],
  ['Teal OR', 'Area E OR 5', ['c', 'a'], ['5.1 TLH, BS - Teal']],
]);
assert.equal(bm.or[1].note, 'Chief (Senior for case #2)/Hyphen-Name');
const bt = bp.days['2027-01-26'];
assert.equal(bt.services?.Beeper.pagerId, 'c');
assert.equal(bt.services?.Beeper.pagerNote, 'AM/Chief PM');
assert.deepEqual(bt.clinic.map((b) => [b.residentIds, b.note]), [[['c'], 'AM']]);
assert.deepEqual(bt.or.map((b) => [b.label, b.room, b.cases]), [['Umber OR', 'KFK OR 2', ['K2.1 Lsc cystectomy - Umber']]]);
assert.equal(bt.extraNote, 'Didactics in the PM');
assert.ok(!JSON.stringify(bp).includes('555'), 'phone numbers are never kept');

// Whole-week email, UU layout.
const week = formatWeekEmail(u.days, { services: ['Onc'] }, ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07'], uuRoster, { ...u.header, signOff: 'Alder' });
assert.ok(week.includes('tentative schedule for the week of 8/3'));
assert.ok(week.includes('Monday, 8/3\n- Round w/ Quill\n- OR Coverage\n   - KFK OR 2 (Quill): Alder Chief, Birch Hyphen-Name\n      - 2.1: Lsc USO'));
assert.ok(week.includes('- Clinic: Cedar Senior (Reed KFK)'), week);
assert.ok(week.includes('Wednesday, 8/5\n- Round w/ Sage\n- Conference: AM Conference'));
assert.ok(!week.includes('Tuesday'), 'empty days are left out');
assert.ok(week.includes('Weekend team\nFriday 8/7\n- Chief, Other\nSaturday 8/8\n- Senior\nSunday 8/9\n- Chief, Other'), week);
assert.ok(week.endsWith('Alder'));

console.log('service-email ok');
