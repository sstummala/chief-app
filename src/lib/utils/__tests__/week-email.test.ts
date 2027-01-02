// Her Jan 1 sample of a Beeper week email: the layout, the R1 and R2 clinics
// on each day, the case lines, the consult pager and the Outlook bullets.
// Every name here is made up.
import assert from 'node:assert/strict';
import { formatWeekEmail } from '../nightly-plan';
import { emptyDayPlan, type DayPlan, type ScheduleResident } from '../schedule-builder';
import { phiTagFor, tagCases } from '../or-paste';
import { weekEmailHtml } from '../../email-html';
import { fridayOfWeek, weekendCallByDate } from '../master-schedule';
import { parseServiceEmail } from '../service-email';

const mon = '2027-01-04', tue = '2027-01-05', wed = '2027-01-06';
const team: ScheduleResident[] = [
  { id: 'a', name: 'Ash', pgyLevel: 4 },
  { id: 'o', name: 'Oak', pgyLevel: 3 },
  { id: 'f', name: 'Fir', pgyLevel: 2, clinicDays: [{ weekday: 2, half: 'AM' }] },
  { id: 'e', name: 'Elm', pgyLevel: 1, clinicDays: [{ weekday: 3, half: 'PM' }] },
  { id: 'l', name: 'Ann Lark', pgyLevel: 1, role: 'student' },
  { id: 'w', name: 'Ben Wren', pgyLevel: 1, role: 'student' },
];
const config = { services: ['Beeper'] };
const days: Record<string, DayPlan> = {
  [mon]: {
    ...emptyDayPlan(),
    roundingAttending: 'Gale',
    extraNote: 'Ash interview (0930-1345) > Oak',
    or: [
      { id: '1', label: 'Reed OR', room: 'E OR 4', residentIds: ['f', 'l'], cases: ['EUA, TLH/BS', 'TLH/BSO'] },
      { id: '2', label: 'Moss / Gale OR', room: 'E OR 5', residentIds: ['a', 'e'], cases: ['5.1 TLH/BS (Moss)', '5.2 Lsc BS (Gale) (Elm/Wren)'] },
    ],
    services: { Beeper: { pagerId: 'e' } },
  },
  [tue]: { ...emptyDayPlan(), roundingAttending: 'Gale', services: { Beeper: { pagerId: 'e', pagerPmId: 'a' } } },
  [wed]: { ...emptyDayPlan(), roundingAttending: 'Gale', conference: 'Robot Sim (0700-0800)', services: { Beeper: { pagerId: 'f' } } },
};
const email = formatWeekEmail(days, config, [mon, tue, wed, '2027-01-07'], team, { nights: 'Pine', signOff: 'Have a great weekend,\nAsh' });

assert.ok(email.startsWith('Hi team,\n\nHere is the tentative plan for the week of 1/4'), email);
assert.ok(email.includes('Our attending this week will be Dr. Gale. Our medical students this week are Ann Lark and Ben Wren – welcome, both of you!'), email);
assert.ok(email.includes('Our team this week:\nR1: Elm\nR2: Fir\nR3: Oak\nR4: Ash\nGyn Nights: Pine\n\nMed students: Ann Lark & Ben Wren'), email);
assert.ok(email.includes('\nMonday 1/4\n- Ash interview (0930-1345) > Oak\n- E OR 4 (Reed)\n   - 4.1: EUA, TLH/BS (Fir/Lark)\n   - 4.2: TLH/BSO (Fir/Lark)\n- E OR 5 (Moss/Gale)\n   - 5.1: TLH/BS – Moss (Ash/Elm)\n   - 5.2: Lsc BS – Gale (Elm/Wren)\n\nConsult Pager: Elm'), email);
// The R2's and R1's weekly clinic days, each on their day.
assert.ok(email.includes('\nTuesday 1/5\n- Fir AM Clinic\n\nConsult Pager: Elm AM > Ash PM'), email);
assert.ok(email.includes('\nWednesday 1/6\n- Robot Sim (0700-0800)\n- Elm PM Clinic\n\nConsult Pager: Fir'), email);
assert.ok(!email.includes('Thursday'), 'a day with nothing planned is left out');
assert.ok(!email.includes('Round w/'), 'the week attending is said once');
assert.ok(email.endsWith('Please let me know if there are any questions or concerns about the above!\n\nHave a great weekend,\nAsh'), email);
assert.ok(!/\bRowan|Ann Lark\)/.test(email.split('Monday')[1]), 'students go by last name in the days');

// A GynOnc week keeps its own layout.
assert.ok(formatWeekEmail(days, { services: ['Onc'] }, [mon], team).includes('Monday, 1/4\n'));

// Initials and MRNs, when she turned them on, go on the right case of the right room.
const store = tagCases({ tags: {}, include: {} }, mon, [{ room: 'E OR 4', time: '', procedure: 'TLH/BSO', initials: 'AB', mrn: '1111111' }]);
assert.equal(phiTagFor(store, mon, days[mon].or[0], 'TLH/BSO'), 'AB 1111111');
assert.equal(phiTagFor(store, mon, days[mon].or[1], 'TLH/BSO'), undefined, 'another room');
assert.equal(phiTagFor(store, tue, days[mon].or[0], 'TLH/BSO'), undefined, 'another day');
const tagged = formatWeekEmail(days, config, [mon], team, {}, {}, undefined, (d, b, l) => phiTagFor(store, d, b, l));
assert.ok(tagged.includes('   - 4.2: TLH/BSO (Fir/Lark) — AB 1111111'), tagged);

// The Outlook copy: real bullets nested by indent, top ones bold, cases plain, Garamond.
const html = weekEmailHtml(email);
assert.ok(html.includes('font-family:Garamond'));
assert.ok(html.includes('<b>Monday 1/4</b>'));
assert.ok(html.includes('<li style="font-family:Garamond,serif;font-size:12pt;color:black"><b>E OR 4 (Reed)</b></li><ul style="margin-top:0;margin-bottom:0"><li style="font-family:Garamond,serif;font-size:12pt;color:black">4.1: EUA, TLH/BS (Fir/Lark)</li>'), html);
assert.ok(html.includes('<b>Consult Pager:</b> Elm'));
assert.ok(!html.includes('<b>Hi team,</b>') && !html.includes('<b>R1:'));
assert.equal((html.match(/<ul/g) ?? []).length, (html.match(/<\/ul>/g) ?? []).length, 'every list is closed');

// The call weekend, grouped by date (her Jan 1 ask): Fri/Sun on both days, Sat/Mon on Saturday, home call all three.
assert.equal(fridayOfWeek('2027-01-04'), '2027-01-08');
assert.equal(fridayOfWeek('2027-01-10'), '2027-01-08');
assert.deepEqual(weekendCallByDate('2027-01-08', ['R4 Fri/Sun: Ash', 'R2-R3 IMC Sat/Mon: Oak', 'R2-R3 Home: Fir', 'R2-R3 note: Monday is a holiday', 'Free text']), [
  'Friday 1/8', '- R4: Ash', '- R2-R3 Home: Fir',
  'Saturday 1/9', '- R2-R3 IMC: Oak', '- R2-R3 Home: Fir',
  'Sunday 1/10', '- R4: Ash', '- R2-R3 Home: Fir',
  'R2-R3 note: Monday is a holiday', 'Free text',
]);
assert.deepEqual(weekendCallByDate('2027-01-08', ['R4 Friday to Monday: Ash'], ['R4']).filter((l) => !l.startsWith('-')), ['Friday 1/8', 'Saturday 1/9', 'Sunday 1/10', 'Monday 1/11'], 'calendar days as written');
const withCall = formatWeekEmail(days, config, [mon, tue, wed], team, { weekendCall: 'R4 Fri/Sun: Ash\nR2-R3 Home: Fir' });
assert.ok(withCall.includes('\n\nWeekend call:\nFriday 1/8\n- R4: Ash\n- R2-R3 Home: Fir\nSaturday 1/9\n- R2-R3 Home: Fir\nSunday 1/10\n- R4: Ash\n- R2-R3 Home: Fir\n\nPlease let me know'), withCall);
assert.ok(weekEmailHtml(withCall).includes('<b>Saturday 1/9</b>'));

// Her edited week email reads back into the plan (2027-01-01, her ask), and the
// app writes the same week again. Plain lines, as she edits it in Outlook.
const edited = `Hi team,

Here is the tentative plan for the week of 1/4, subject to change. Our attending this week is Dr. Gale. Let me know if there are any questions or concerns.

Our team this week:
R1: Elm (555-123-0001)
R2: Fir (on vacation 1/4–1/8) > Coverage: Oak (555-123-0002)
R4: Ash (555-123-0003)
Gyn Nights: Pine (555-123-0004)

Med students: Ann Lark & Ben Wren

Monday 1/4
E OR 04 (Reed)
0730 Laparoscopic bilateral salpingectomy (Elm/Lark)
1113 TLH, BS (Ash/Lark)
E OR 05 (Moss/Gale)
0730 TLH, BS – Moss (Oak/Wren)

Consult Pager: Ash AM > Elm PM

Tuesday 1/5
Clinic: Oak AM
Pre-Op: lists Ash, Oak; article Elm; faculty Reed, Moss
E OR 07 (Gale)
0745 Diagnostic laparoscopy (Elm/Lark - until didactics)
1433 EUA (no resident coverage, didactics PM)

Consult Pager: Oak AM > didactics coverage PM

Weekend team:
UUMC Friday/Sunday: Birch (R4), Oak (R2)
UUMC Saturday: Cedar (R4)
Home Call: Alder

Please let me know if there are any questions or concerns about the above!

Thanks,
-Ash`;
const crew = team;
const back = parseServiceEmail(edited, crew, ['Beeper'], '2027-01-01')!;
assert.equal(back.monday, mon);
assert.equal(back.header.roundingByWeekday?.[3], 'Gale');
assert.equal(back.header.nights, 'Pine', 'no cell number kept');
assert.ok(!JSON.stringify(back).includes('555'), 'no cell numbers at all');
assert.equal(back.header.signOff, 'Thanks,\n-Ash');
assert.equal(back.header.weekendCall, 'UUMC Friday/Sunday: Birch (R4), Oak (R2)\nUUMC Saturday: Cedar (R4)\nHome Call: Alder');
const m1 = back.days[mon];
assert.deepEqual(m1.or.map((b) => [b.label, b.room, b.cases?.length]), [['Reed OR', 'E OR 04', 2], ['Moss / Gale OR', 'E OR 05', 1]]);
assert.deepEqual(m1.or[0].residentIds, ['e', 'l', 'a'], 'the people on its cases are on the room');
assert.deepEqual([m1.services?.Beeper.pagerId, m1.services?.Beeper.pagerPmId], ['a', 'e']);
const t1 = back.days[tue];
assert.deepEqual(t1.clinic.map((c) => [c.residentIds, c.half]), [[['o'], 'AM']]);
assert.equal(t1.conference, 'Pre-Op: lists Ash, Oak; article Elm; faculty Reed, Moss');
assert.deepEqual([t1.services?.Beeper.pagerId, t1.services?.Beeper.pagerNote], ['o', 'AM > didactics coverage PM']);
const again = formatWeekEmail(back.days, config, [mon, tue], crew, back.header, { 'f__2027-01-04': 'vacation', 'f__2027-01-05': 'vacation' });
assert.ok(again.includes('- E OR 04 (Reed)\n   - 0730 Laparoscopic bilateral salpingectomy (Elm/Lark)\n   - 1113 TLH, BS (Ash/Lark)'), again);
assert.ok(again.includes('   - 0730 TLH, BS – Moss (Oak/Wren)'), again);
assert.ok(again.includes('   - 1433 EUA (no resident coverage, didactics PM)'), 'a case she wrote with no resident gets none');
assert.ok(again.includes('Consult Pager: Ash AM > Elm PM') && again.includes('Consult Pager: Oak AM > didactics coverage PM'), again);
assert.ok(again.includes('- Oak AM Clinic') && again.includes('Our attending this week will be Dr. Gale.'), again);
assert.ok(again.includes('Weekend call:\nFriday 1/8\n- UUMC: Birch (R4), Oak (R2)\n- Home Call: Alder\nSaturday 1/9\n- UUMC: Cedar (R4)'), again);
assert.ok(again.endsWith('Thanks,\n-Ash'));

// The app's own week email reads back to the same week, weekend grouped by date included.
const own = formatWeekEmail(days, config, [mon, tue, wed], team, { nights: 'Pine', weekendCall: 'R4 Fri/Sun: Ash\nR2-R3 Home: Fir\nR2-R3 IMC Sat: Oak', signOff: 'Thanks,\nAsh' });
const read = parseServiceEmail(own, team, ['Beeper'], '2027-01-01')!;
assert.equal(formatWeekEmail(read.days, config, [mon, tue, wed], team, read.header), own);

console.log('week email ok');
