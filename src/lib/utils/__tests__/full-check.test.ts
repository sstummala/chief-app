// Problems found in the full check of 2026-12-26. Made-up names and numbers.
import assert from 'node:assert/strict';
import { parseQuickAdd } from '../todos';
import { attendingsIn, myBlocks } from '../evaluations';
import { mentionsPatient, parseOrPaste, scrubProcedure, tagCases, untagCases, keepTagsFor, withPhi, withPhiWeek } from '../or-paste';
import { checkDay, clinicLines, dutiesFor, formatWeekEmail, hasTypedText, isEmptyPlan, keepTyped, standingNotes } from '../nightly-plan';
import { emptyDayPlan, type DayPlan, type ScheduleResident } from '../schedule-builder';
import { defaultSettings, startOfRotationEmail, weeklyEmail } from '../chief-emails';
import { balance, scheduleConflicts } from '../schedule-checks';
import { bestMatch, tidySpelling, type MasterSchedule } from '../master-schedule';
import { addNote, notesFor, removeNote } from '../people-notes';
import { addressesFor, addressesIn } from '../outlook';
import { parseServiceEmail } from '../service-email';
import { calendarFile } from '../ics';
import type { ChiefService } from '../team-sync';

const today = '2027-01-04'; // a Monday

// ── To-dos: only real day words set the date ──
for (const [typed, text] of [
  ['Call Alder this month', 'Call Alder this month'], ['Lunch with a friend', 'Lunch with a friend'],
  ['Gift for the wedding', 'Gift for the wedding'], ['Room 13/45', 'Room 13/45'], ['Report 2/30', 'Report 2/30'],
]) assert.deepEqual(parseQuickAdd(typed, today, []), { text, due: today }, typed);
for (const [word, due] of [['wed', '2027-01-06'], ['Thurs', '2027-01-07'], ['tuesday', '2027-01-05'], ['fri.', '2027-01-08'], ['2/3', '2027-02-03']]) {
  assert.deepEqual(parseQuickAdd(`Email Birch ${word}`, today, []), { text: 'Email Birch', due });
}

// ── Evals: an OR room with no surgeon is not an attending; "ONC" and "Onc" are one block ──
const week = (plan: DayPlan) => [{ weekMonday: today, rotationName: 'X', assignments: {}, dayPlans: { [today]: plan } }] as never;
assert.deepEqual(attendingsIn(week({ ...emptyDayPlan(), or: [{ id: 'a', label: 'OR', residentIds: [] }, { id: 'b', label: 'Zinnia OR', residentIds: [] }] }), today, today), ['Zinnia']);
const base: MasterSchedule = {
  fileName: 'x', importedAt: 'x', weeks: ['2027-01-04', '2027-01-11'],
  people: [{ name: 'Alder', pgy: 4, rotations: ['ONC', 'Onc'] }], vacations: {}, call: [],
};
assert.deepEqual(myBlocks(base, 'Alder'), [{ rotation: 'ONC', start: '2027-01-04', end: '2027-01-17' }]);

// ── Epic paste: nothing about the patient stays in the case line ──
for (const line of [
  'TLH, BS 45 y.o. F', 'TLH, BS 45 y.o. female', 'TLH, BS 45-year-old', 'De La Cruz, Maria TLH, BS', 'Garcia Lopez, Maria Elena TLH, BS',
  'DE LA CRUZ,MARIA TLH, BS', 'TLH, BS 03-14-1980', 'TLH, BS DOB: 3/14/80', 'TLH, BS (45 yo)', 'TLH, BS E1234567', 'TLH, BS CSN 123456789012',
]) assert.equal(scrubProcedure(line), 'TLH, BS', line);
assert.ok(mentionsPatient('TLH 45 y.o. F', []));
// Ordinary procedure words stay.
for (const line of ['Total laparoscopic hysterectomy, Bilateral salpingectomy', 'Radical Vulvectomy, Left Sentinel node biopsy', 'Hysteroscopy, Endometrial ablation', '58571 TLH']) {
  assert.equal(scrubProcedure(line), line);
}
assert.equal(parseOrPaste('OR 3\n0730 De La Cruz, Maria 45 y.o. F 1234567 TLH, BS')[0].procedure, 'TLH, BS');

// ── A day where she only typed a note keeps it when the app fills the day in ──
const people: ScheduleResident[] = [
  { id: 'a', name: 'Alder', pgyLevel: 4, continuity: { weekday: 1, half: 'PM' } }, { id: 'b', name: 'Birch', pgyLevel: 3 },
];
const typed: DayPlan = { ...emptyDayPlan(), extraNote: 'Tour at noon', services: { Onc: { census: '4' } } };
assert.ok(isEmptyPlan(typed) && hasTypedText(typed) && !hasTypedText(emptyDayPlan()));
const kept = keepTyped({ ...emptyDayPlan(), conference: 'TPC', services: { Onc: { attending: 'Zinnia' } } }, typed);
assert.equal(kept.extraNote, 'Tour at noon');
assert.equal(kept.conference, 'TPC');
assert.deepEqual(kept.services!.Onc, { attending: 'Zinnia', census: '4' });
const cfg = { services: ['Onc'], pagers: ['Onc'], overnight: true };
assert.match(formatWeekEmail({ [today]: typed }, cfg, [today], people), /Tour at noon/);

// ── "clinic" once; someone out has no clinic; every role is checked for time off ──
const clinic: DayPlan = { ...emptyDayPlan(), clinic: [{ id: 'c', label: 'Zinnia clinic', residentIds: ['b'] }] };
assert.match(formatWeekEmail({ [today]: clinic }, cfg, [today], people), /- Clinic: Birch \(Zinnia\)/);
const out = { [`a__${today}`]: '' } as never;
assert.deepEqual(standingNotes(people, today, emptyDayPlan(), out), []);
assert.deepEqual(standingNotes(people, today, emptyDayPlan()), []);
assert.deepEqual(clinicLines(emptyDayPlan(), people, today), ['PM Clinic: Alder']);
assert.deepEqual(clinicLines(emptyDayPlan(), people, today, out), ['Clinic: None'], 'someone out has no clinic');
assert.deepEqual(dutiesFor(people[0], emptyDayPlan(), ['Onc'], today, out), ['out']);
const warns = checkDay({ ...emptyDayPlan(), overnightId: 'a', services: { Onc: { pagerId: 'b', pagerBackupId: 'a', teamIds: ['a', 'b'] } } }, cfg, today, people, out).map((c) => c.text);
for (const t of ['Alder is on overnight onc PRN but is marked out.', 'Alder is the Onc pager assist but is marked out.', 'Alder is rounding on Onc but is marked out.']) assert.ok(warns.includes(t), t);

// ── Emails say only what is known ──
const svc = (name: string) => ({ name, masterRotations: ['Onc'] }) as unknown as ChiefService;
const settings = defaultSettings();
const block = { start: today, end: '2027-01-10', team: [{ name: 'Alder', pgy: 4 }] };
assert.match(startOfRotationEmail(block, svc('UUMC GynOnc'), null, [], settings).body, /forward pagers \(PA can cover\)/);
assert.doesNotMatch(startOfRotationEmail(block, svc('UUMC Beeper (benign)'), null, [], settings).body, /PA can cover/);
const holiday: MasterSchedule = { ...base, call: [{ friday: '2027-01-08', lines: ['R4 Thursday: Alder'], fromCalendar: ['R4'] }] };
assert.doesNotMatch(weeklyEmail(today, holiday, [], [], settings).body, /didactics/);
assert.match(weeklyEmail(today, base, [], [], settings).body, /didactics/);

// ── Heads-up: exact days away, and a shift's chief is not a second call ──
const mm = [{ id: 'm', date: '2027-01-07', kind: 'M&M' as const, people: [{ name: 'Alder' }] }];
const away = (start: string, end: string): MasterSchedule => ({ ...base, vacations: { [today]: ['Alder'] }, away: { from: '2027-01-01', to: '2027-06-30', list: [{ name: 'Alder', start, end }] } as never });
assert.equal(scheduleConflicts(away('2027-01-04', '2027-01-05'), mm, today).length, 0, 'away Monday only, presenting Thursday');
assert.equal(scheduleConflicts(away('2027-01-04', '2027-01-09'), mm, today).length, 1);
const chief: MasterSchedule = { ...base, call: [{ friday: '2027-01-08', lines: ['R4 Fri/Sun: Alder', 'R4 Fri/Sun chief: Alder'] }] };
assert.equal(scheduleConflicts(chief, [], today).length, 0);
assert.equal(balance(chief, []).rows[0].calls, 1);
assert.equal(balance(base, [{ ...mm[0], people: [{ name: 'Alder', onVacation: true }] }]).rows[0].presentations, 0);

// ── Two people whose names differ by a letter or two ──
const two = [{ name: 'Hawthorn' }, { name: 'Hawthorne' }];
assert.equal(bestMatch(two, 'Hawthorne', (p) => p.name)?.name, 'Hawthorne');
assert.equal(bestMatch(two, 'Hawthornn', (p) => p.name), undefined, 'could be either');
const tidy = tidySpelling({
  ...base, people: [{ name: 'Hawthorn', pgy: 4, rotations: ['A', 'A'] }, { name: 'Hawthorne', pgy: 1, rotations: ['B', 'B'] }],
  vacations: { [today]: ['Hawthorne'], '2027-01-11': ['Hawthorne'] },
});
assert.deepEqual(tidy.people.map((p) => p.name), ['Hawthorn', 'Hawthorne']);
assert.deepEqual(tidy.vacations[today], ['Hawthorne']);

// ── A note saved under one spelling can be deleted from the other ──
const notes = addNote({}, 'Hawthorn', { id: '1', date: today, kind: 'Note', text: 'x' });
assert.deepEqual(notesFor(removeNote(notes, 'Hawthorne', '1'), 'Hawthorn'), []);

// ── Never an address that could be someone else's ──
const book = addressesIn('To: Ann Alder <ann.alder@example.edu>; Tom Alder <tom.alder@example.edu>; Bo Birch <bo.birch@example.edu>');
assert.deepEqual(book, { Birch: 'bo.birch@example.edu' });
assert.deepEqual(addressesFor(['T. Birch'], book), []);

// ── Weekly email: double last names, and a week it had to assume ──
const roster: ScheduleResident[] = [{ id: 'h', name: 'Holly-Pine', pgyLevel: 3 }, { id: 'b', name: 'Birch', pgyLevel: 2 }];
const ihc = parseServiceEmail('Mon 1/4\nOnc Floor/Pager: Holly-Pine AM > Birch PM', roster, ['Onc'], today)!;
assert.equal(ihc.days[today].services!.Onc.pagerId, 'h');
assert.deepEqual(ihc.unmatched, []);
assert.equal(parseServiceEmail('MONDAY: Zinnia rounding\nPager: Birch', roster, ['Onc'], today)!.weekAssumed, true);
assert.equal(parseServiceEmail('Monday, 1/4\nPager: Birch', roster, ['Onc'], today)!.weekAssumed, undefined);

// ── Calendar file: semicolons are escaped, or the calendar cuts the title there ──
assert.match(calendarFile([], [{ id: 'j', date: '2027-01-07', kind: 'M&M', title: 'A; B', people: [] }], today), /A\\; B/);

// ── Initials and MRNs go on the right day and the right room ──
const line = { room: 'OR 1', time: '0730', procedure: 'TLH, BS' };
let store = tagCases({ tags: {}, include: {} }, '2027-01-04', [{ ...line, initials: 'AB', mrn: '1111111' }]);
store = tagCases(store, '2027-01-05', [{ ...line, initials: 'CD', mrn: '2222222' }]);
assert.equal(
  withPhiWeek('Monday, 1/4\n   - OR 1: Elm\n      - 0730 TLH, BS\nTuesday, 1/5\n   - OR 1: Elm\n      - 0730 TLH, BS', ['2027-01-04', '2027-01-05'], store),
  'Monday, 1/4\n   - OR 1: Elm\n      - 0730 TLH, BS — AB 1111111\nTuesday, 1/5\n   - OR 1: Elm\n      - 0730 TLH, BS — CD 2222222',
);
const twoRooms = tagCases({ tags: {}, include: {} }, today, [{ ...line, initials: 'AB', mrn: '1111111' }, { ...line, room: 'OR 2', initials: 'CD', mrn: '2222222' }]);
const rooms = 'OR 1 (Quill): Elm\n  0730 TLH, BS\nOR 2 (Marsh): Birch\n  0730 TLH, BS\nOR 3: Cedar\n  0730 TLH, BS';
const right = 'OR 1 (Quill): Elm\n  0730 TLH, BS — AB 1111111\nOR 2 (Marsh): Birch\n  0730 TLH, BS — CD 2222222\nOR 3: Cedar\n  0730 TLH, BS';
assert.equal(withPhi(rooms, today, twoRooms), right);
// The same when the second room comes later, and a case added again without its tag loses the old patient.
const later = tagCases(tagCases({ tags: {}, include: {} }, today, [{ ...line, initials: 'AB', mrn: '1111111' }]), today, [{ ...line, room: 'OR 02', initials: 'CD', mrn: '2222222' }]);
assert.equal(withPhi(rooms, today, later), right);
assert.equal(withPhi(rooms, today, untagCases(later, today, [line])), right.replace(' — AB 1111111', ''));
assert.equal(withPhi(rooms, today, tagCases(later, today, [line])), right.replace(' — AB 1111111', ''));
assert.deepEqual(keepTagsFor(later, today, [{ id: 'x', label: 'Quill OR', room: 'OR 1', residentIds: [], cases: ['0730 TLH, BS'] }]).tags[today], { '1|0730 TLH, BS': 'AB 1111111' });
assert.match(withPhi(rooms, today, tagCases({ tags: {}, include: {} }, today, [{ ...line, mrn: '1111111' }, { ...line, mrn: '2222222' }])), /1111111 or 2222222, check which/);
