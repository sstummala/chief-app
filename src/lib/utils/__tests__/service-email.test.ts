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

console.log('service-email ok');
