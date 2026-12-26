// The call and coverage calendars over the master schedule. Made-up names and dates.
import assert from 'node:assert/strict';
import { loadCalendar, copyIsOld, refreshCalendar, saveCalendar,
  applyCalendar, calendarDifferences, calendarKind, callFriday, mergeSnapshot, missingCalendars, readAwayTitle, readCalendars, readCallTitle,
  type CalendarSnapshot,
} from '../call-calendar';
import { cleanLink, CALENDAR_SCRIPT } from '../calendar-link';
import { applyCallSwaps, awayOn, callDayOffsets, dayRoster, sameName, teamOn, type MasterSchedule } from '../master-schedule';
import { balance, scheduleConflicts } from '../schedule-checks';
import { sundayPostCall } from '../nightly-draft';
import type { ScheduleResident } from '../schedule-builder';

const person = (name: string, pgy: 1 | 2 | 3 | 4, rotation = 'Onc') => ({ name, pgy, rotations: [rotation, rotation, rotation, rotation] });
const master: MasterSchedule = {
  fileName: 'x', importedAt: '', weeks: ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'],
  people: [person('Alder', 4), person('Birch', 4), person('Magnolia', 2), person('Hawthorne', 2), person('Rowan', 3), person('Juniper', 1)],
  vacations: { '2027-01-04': ['Birch'], '2027-01-11': ['Rowan'], '2027-01-25': ['Alder'] },
  call: [
    { friday: '2027-01-08', lines: ['R4 Friday/Sunday: Alder', 'R4 Saturday/Monday: Birch', 'R2-R3 Home: Rowan'] },
    { friday: '2027-01-15', lines: ['R4 Friday/Sunday: Birch', 'R4 Saturday/Monday: Alder', 'R4 note: Mon holiday', 'R2-R3 UUMC Fri/Sun: Hawthorne', 'R2-R3 UUMC Fri/Sun chief: Rowan'] },
    { friday: '2027-01-29', lines: ['R4 Friday/Sunday: Birch'] },
  ],
};
const day = (title: string, start: string, end?: string) => ({ title, start, end: end ?? new Date(Date.parse(start) + 86400000).toISOString().slice(0, 10) });
const snap: CalendarSnapshot = {
  fetchedAt: '2027-01-01T00:00:00Z',
  calendars: [
    { name: 'UT ObGyn: R4 Call Schedule', events: [
      day('Alder', '2027-01-08'), day('Birch', '2027-01-09'), day('Alder', '2027-01-10'),
      day('birch', '2027-01-15'), day('Alder', '2027-01-16'), day('Birch', '2027-01-17'), day('Alder', '2027-01-18'),
    ] },
    { name: 'UT ObGyn: R2/R3 Call Schedule', events: [
      day('UU:Magnloia', '2027-01-15'), day('UU: Magnolia', '2027-01-17'), day('HOME:Rowan', '2027-01-15', '2027-01-19'),
      day('IMC:Hawthorne (day) & Magnolia (night)', '2027-01-16'), day('IMC:Hawthorne', '2027-01-18'),
    ] },
    { name: 'UT ObGyn: R1 Call Schedule', events: [day('T. Juniper', '2027-01-15'), day('Juniper', '2027-01-16'), day('Cypress Day & Juniper Night', '2027-01-17')] },
    { name: 'UT ObGyn: Coverage', events: [day('Rowan (Onc)', '2027-01-11', '2027-01-16'), day('Birch (Onc)', '2027-01-20', '2027-01-22')] },
  ],
};

// Titles, as the coordinators write them.
assert.deepEqual(readCallTitle('HOME: Rowan'), { site: 'Home', people: [{ name: 'Rowan', part: '' }] });
assert.deepEqual(readCallTitle('IMC:Elm (day) & Fir (night)').people, [{ name: 'Elm', part: 'day' }, { name: 'Fir', part: 'night' }]);
assert.deepEqual(readCallTitle('Elm Day & Fir-Oak Night').people, [{ name: 'Elm', part: 'day' }, { name: 'Fir-Oak', part: 'night' }]);
assert.deepEqual(readCallTitle('Elm/Fir-Oak').people.map((p) => p.name), ['Elm', 'Fir-Oak']);
assert.deepEqual(readAwayTitle('Fir-Oak (IHC GYN)'), { names: ['Fir-Oak'], service: 'IHC GYN' });
assert.equal(calendarKind('UT ObGyn: R2/R3 Call Schedule'), 'R2-R3');
assert.equal(calendarKind('Birthdays'), null);
assert.equal(callFriday('2027-01-18'), '2027-01-15', 'holiday Monday');
assert.equal(callFriday('2027-06-17'), '2027-06-18', 'Thursday before a Friday holiday');

const m = applyCalendar(master, snap);
assert.deepEqual(m.call.find((c) => c.friday === '2027-01-15')!.lines, [
  'R4 Friday/Sunday: Birch', 'R4 Saturday/Monday: Alder',
  'R2-R3 UUMC Fri/Sun chief: Rowan',
  'R2-R3 IMC Saturday: Hawthorne (day) / Magnolia (night)', 'R2-R3 IMC Monday: Hawthorne',
  'R2-R3 Home Friday to Monday: Rowan', 'R2-R3 UUMC Friday/Sunday: Magnolia',
  'R1 Friday: T. Juniper', 'R1 Saturday: Juniper', 'R1 Sunday: Cypress (day) / Juniper (night)',
]);
// Before the R2/R3 calendar starts, and after the R4 one ends, the export stands.
assert.ok(m.call[0].lines.includes('R2-R3 Home: Rowan'));
assert.deepEqual(m.call.find((c) => c.friday === '2027-01-29')!.lines, ['R4 Friday/Sunday: Birch']);
assert.equal(applyCalendar(master, null), master);

// Holiday Monday: the calendar's Saturday/Monday is both days; the sheet's heading is Saturday only.
assert.deepEqual(callDayOffsets('R4 Saturday/Monday'), [1]);
assert.deepEqual(callDayOffsets('R4 Saturday/Monday', true), [1, 3]);
assert.deepEqual(callDayOffsets('R2-R3 Home Thursday to Saturday', true), [-1, 0, 1]);
const on = (d: string) => dayRoster(m, d).people.filter((p) => p.call.length).map((p) => p.name);
assert.deepEqual(on('2027-01-18'), ['Alder', 'Hawthorne', 'Rowan']);
assert.deepEqual(on('2027-01-11'), []);
assert.deepEqual(dayRoster(m, '2027-01-18').callNotes, [], 'the sheet note is not needed any more');

// Away: by day where the calendar has it; the export after its last event.
assert.deepEqual(m.vacations, { '2027-01-11': ['Rowan'], '2027-01-18': ['Birch'], '2027-01-25': ['Alder'], '2027-01-04': ['Birch'] });
assert.deepEqual(awayOn(m, '2027-01-19'), []);
assert.deepEqual(awayOn(m, '2027-01-20'), ['Birch']);
assert.deepEqual(teamOn(m, '2027-01-21', ['Onc'])!.onVacation, ['Birch']);
assert.deepEqual(awayOn(m, '2027-01-26'), ['Alder']);

// "T. Juniper" and "Juniper" are two people; "Magnloia" is a typo.
assert.equal(sameName('T. Juniper', 'Juniper'), false);
assert.equal(sameName('Magnloia', 'Magnolia'), true);
const roster = [...master.people, { name: 'Cypress', pgy: 1 }].map((p) => ({ id: p.name, name: p.name, pgyLevel: p.pgy })) as unknown as ScheduleResident[];
assert.deepEqual(sundayPostCall(m, '2027-01-18', roster), ['Birch', 'Rowan', 'Magnolia', 'Juniper'], 'Rowan is the shift chief; the day half is left out');
assert.deepEqual(sundayPostCall(m, '2027-01-19', roster), ['Alder', 'Hawthorne'], 'after a holiday Monday');
assert.deepEqual(sundayPostCall(master, '2027-01-19', roster), []);
assert.deepEqual(sundayPostCall(master, '2027-01-11', roster), ['Alder']);

// One person on several days at one place is one weekend of call, not a double booking.
const texts = scheduleConflicts(m, [], '2027-01-01').map((c) => c.text);
assert.ok(!texts.some((t) => /Hawthorne is on two/.test(t)));
assert.ok(texts.some((t) => /Magnolia is on two/.test(t)), 'two places the same weekend');
assert.equal(balance(m, []).rows.find((r) => r.name === 'Hawthorne')!.calls, 1);
// Interns from other programs are on the R1 calendar only: no checks on them.
const visitor = applyCalendar(master, { ...snap, calendars: [{ name: 'UT ObGyn: R1 Call Schedule', events: ['2027-01-08', '2027-01-15', '2027-01-22'].flatMap((d) => [day('Visitor', d), day('Juniper', d)]) }] });
assert.deepEqual(scheduleConflicts(visitor, [], '2027-01-20').map((c) => c.text.split(' ')[0]), ['Juniper']);
// A swap keeps "(day)".
assert.ok(applyCallSwaps(m, [{ friday: '2027-01-15', shift: 'R2-R3 IMC Saturday', from: 'Hawthorne', to: 'Rowan' }])
  .call.find((c) => c.friday === '2027-01-15')!.lines.includes('R2-R3 IMC Saturday: Rowan (day) / Magnolia (night)'));

// Differences, from a date on; R1 has no sheet so it is not compared.
const diff = calendarDifferences(master, snap, '2027-01-12');
assert.ok(diff.includes('Mon 1/18, R4 call: Alder (export: nobody)'));
assert.ok(diff.includes('Fri 1/15, R2-R3 UUMC call: Magnolia (export: Hawthorne)'));
assert.ok(diff.includes('Week of 1/18, away: Birch (not on the export)'));
assert.ok(!diff.some((d) => /R1|1\/8/.test(d)));

// What comes back from the link, and a calendar that goes missing.
assert.equal(readCalendars({ error: 'x' }), null);
const read = readCalendars({ calendars: [{ name: 'UT ObGyn: R4 Call Schedule', events: [day('Alder', '2027-01-08'), { title: '', start: '2027-01-08', end: '2027-01-09' }, { title: 'X', start: 'soon', end: '' }] }, { name: 'Other', events: [] }] })!;
assert.deepEqual(read.map((c) => c.events.length), [1]);
const kept = mergeSnapshot(snap, read, '2027-01-02T00:00:00Z');
assert.deepEqual(kept.kept, ['R2/R3 call', 'R1 call', 'Coverage (who is away)']);
assert.deepEqual(missingCalendars(kept.snap), []);

// The link.
const link = 'https://script.google.com/macros/s/AKfycbxMadeUp_Script-Id0123456789/exec';
assert.equal(cleanLink(` ${link}?x=1 `), link);
assert.equal(cleanLink('https://script.google.com.evil.example/macros/s/AKfycbxMadeUp_Script-Id0123456789/exec'), null);
assert.equal(cleanLink('http://localhost:3000/exec'), null);

// The script itself, run against a stand-in for Google's calendar service.
const fakeEvent = { isAllDayEvent: () => true, getAllDayStartDate: () => new Date(Date.UTC(2027, 0, 8)), getAllDayEndDate: () => new Date(Date.UTC(2027, 0, 9)), getTitle: () => 'Alder' };
const timed = { isAllDayEvent: () => false, getStartTime: () => new Date(Date.UTC(2027, 0, 9, 17)), getTitle: () => 'Birch' };
const cal = (n: string) => ({ getName: () => n, getEvents: () => [fakeEvent, timed] });
const out = new Function('CalendarApp', 'Utilities', 'Session', 'ContentService', `${CALENDAR_SCRIPT}; return doGet();`)(
  { getAllCalendars: () => [cal('UT ObGyn: R4 Call Schedule'), cal('Family')] },
  { formatDate: (d: Date) => d.toISOString().slice(0, 10) },
  { getScriptTimeZone: () => 'UTC' },
  { MimeType: { JSON: 1 }, createTextOutput: (s: string) => ({ setMimeType: () => s }) },
);
assert.deepEqual(JSON.parse(out), { calendars: [{ name: 'UT ObGyn: R4 Call Schedule', events: [day('Alder', '2027-01-08'), day('Birch', '2027-01-09')] }] });

// Not linked: a copy kept on her Mac is used, and never replaces a later reading.
async function copyTest() {
  const saved = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = globalThis;
  g.localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) };
  let answer: unknown = { linked: false, copy: { fetchedAt: '2026-12-25T00:00:00.000Z', calendars: snap.calendars } };
  g.fetch = async () => ({ ok: true, json: async () => answer });
  assert.deepEqual(await refreshCalendar(), { linked: false, copyFrom: '2026-12-25T00:00:00.000Z' });
  assert.equal(loadCalendar()!.calendars.length, snap.calendars.length);
  // A copy saved minutes ago is still a copy, not a link.
  const now = new Date().toISOString();
  answer = { linked: false, copy: { fetchedAt: now, calendars: snap.calendars } };
  await refreshCalendar();
  assert.deepEqual(await refreshCalendar(), { linked: false, copyFrom: now });
  assert.equal(copyIsOld('2026-12-25T00:00:00.000Z', Date.parse('2026-12-27T00:00:00.000Z')), false);
  assert.equal(copyIsOld('2026-12-25T00:00:00.000Z', Date.parse('2026-12-29T00:00:00.000Z')), true);
  answer = { linked: false, copy: { fetchedAt: '2026-12-25T00:00:00.000Z', calendars: snap.calendars } };
  saveCalendar({ ...snap, fetchedAt: '2026-12-28T00:00:00.000Z' });
  assert.equal((await refreshCalendar(true)).copyFrom, '2026-12-28T00:00:00.000Z');
  saveCalendar(null);
  answer = { linked: false, copy: null };
  assert.deepEqual(await refreshCalendar(), { linked: false });
  assert.equal(loadCalendar(), null);
  console.log('call-calendar ok');
}
copyTest().catch((e) => { console.error(e); process.exit(1); });
