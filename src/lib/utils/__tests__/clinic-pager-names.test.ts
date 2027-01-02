// Her Dec 31 notes on the nightly email: one clinic line per half day,
// recurring clinic days, AM/PM pager and an assist, students by last name.
import assert from 'node:assert/strict';
import { checkDay, clinicLines, dutiesFor, formatNightEmail, formatWeekEmail, pagerLine } from '../nightly-plan';
import { clinicDaysOf, clinicHalfOf, clinicHalvesOn, emailName, emptyDayPlan, type DayPlan, type ScheduleResident } from '../schedule-builder';
import { placesFor, placesOf, togglePlace } from '../rotation-team';
import { emailHtml, weekEmailHtml } from '../../email-html';

const wed = '2027-01-06';
const team: ScheduleResident[] = [
  { id: 'c', name: 'Chief', pgyLevel: 4 },
  { id: 'j', name: 'Junior', pgyLevel: 2, continuity: { weekday: 3, half: 'AM' }, clinicDays: [{ weekday: 3, half: 'AM' }, { weekday: 5, half: 'PM' }] },
  { id: 'i', name: 'Intern', pgyLevel: 1, clinicDays: [{ weekday: 3, half: 'PM' }, { weekday: 3, half: 'AM' }] },
  { id: 's', name: 'Rowan Alder', pgyLevel: 1, role: 'student' },
  { id: 't', name: 'Sky Birch', pgyLevel: 1, role: 'student' },
  { id: 'u', name: 'Uma Birch', pgyLevel: 1, role: 'student' },
];
const byId = new Map(team.map((r) => [r.id, r]));

// Recurring clinic days: as many as set, the old single entry still counts, no repeats.
assert.deepEqual(clinicDaysOf(team[1]), [{ weekday: 3, half: 'AM' }, { weekday: 5, half: 'PM' }]);
assert.deepEqual(clinicHalvesOn(team[2], 3), ['AM', 'PM']);
assert.deepEqual(clinicHalvesOn(team[1], 4), []);

// A clinic block's half day: set, else from its note or name.
assert.equal(clinicHalfOf({ label: 'Clinic', half: 'PM' }), 'PM');
assert.equal(clinicHalfOf({ label: 'Zinnia', note: 'AM only' }), 'AM');
assert.equal(clinicHalfOf({ label: 'Zinnia' }), undefined);

// One line per half day: placed blocks and recurring clinic together.
const day: DayPlan = { ...emptyDayPlan(), clinic: [{ id: 'k', label: 'Clinic', half: 'PM', residentIds: ['c'] }, { id: 'z', label: 'Zinnia clinic', note: 'AM only', residentIds: ['s'] }] };
assert.deepEqual(clinicLines(day, team, wed), ['AM Clinic: Rowan Alder (Zinnia), Junior', 'PM Clinic: Chief', 'Clinic: Intern']);
assert.deepEqual(clinicLines(emptyDayPlan(), team, '2027-01-07'), ['Clinic: None']);
assert.deepEqual(clinicLines({ ...emptyDayPlan(), clinic: [{ id: 'k', label: 'Clinic', residentIds: ['j'] }] }, team, wed), ['Clinic: Junior, Intern'], 'someone placed is not listed twice');
assert.deepEqual(dutiesFor(team[1], emptyDayPlan(), ['Onc'], wed, {}), ['AM clinic']);

// Students go by last name in the emails; a shared last name gets an initial.
assert.equal(emailName(team[3], team), 'Alder');
assert.equal(emailName(team[4], team), 'S. Birch');
assert.equal(emailName(team[0], team), 'Chief');
const night = formatNightEmail(day, { services: ['Onc'], emailStyle: 'sections' }, wed, team);
assert.ok(night.includes('\nAM Clinic: Alder (Zinnia), Junior\nPM Clinic: Chief\nClinic: Intern\n'), night);
assert.ok(!night.includes('Rowan'), 'no student first names');
const wk = formatWeekEmail({ [wed]: day }, { services: ['Onc'] }, [wed], team);
assert.ok(wk.includes('- AM Clinic: Alder (Zinnia), Junior'), wk);
assert.ok(wk.includes('- MS: Alder'), wk);

// Pager: one holder, an AM/PM split, an assist.
assert.equal(pagerLine({ pagerId: 'c' }, byId), 'Chief');
assert.equal(pagerLine({ pagerId: 'c', pagerPmId: 'j', pagerBackupId: 'i' }, byId), 'Chief AM, Junior PM; Intern assist');
assert.equal(pagerLine({ pagerPmId: 'j' }, byId), 'TBD AM, Junior PM');
assert.equal(pagerLine({ pagerId: 'c', pagerPmId: 'c' }, byId), 'Chief', 'the same person both halves is just them');
const split: DayPlan = { ...emptyDayPlan(), services: { Onc: { pagerId: 'c', pagerPmId: 'j', teamIds: ['c'] } } };
assert.deepEqual(dutiesFor(team[0], split, ['Onc'], '2027-01-07', {}), ['Onc rounding', 'Onc AM pager']);
assert.deepEqual(dutiesFor(team[1], split, ['Onc'], '2027-01-07', {}), ['Onc PM pager']);

// The formatted copy for Outlook: same words, labels in bold, nothing added.
const html = emailHtml('Wednesday 1/6\nPM Clinic: Chief\n\nOR:\n  KFK OR 2 (Quill): Chief\n    0730 TLH, BS & <x>');
assert.ok(html.includes('<b>Wednesday 1/6</b>'));
assert.ok(html.includes('<b>PM Clinic:</b> Chief'));
assert.ok(html.includes('<b>OR:</b>'));
assert.ok(html.includes('0730 TLH, BS &amp; &lt;x&gt;'));
assert.ok(html.includes('<div><br></div>'));
assert.equal(html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'), 'Wednesday 1/6PM Clinic: Chief' + 'OR:KFK OR 2 (Quill): Chief0730 TLH, BS & <x>');

// Placed for one half day, the other weekly half still prints; the chips name the half (2027-01-02).
const halfDay: DayPlan = { ...emptyDayPlan(), clinic: [{ id: 'k', label: '', half: 'AM', residentIds: ['i'] }] };
assert.deepEqual(clinicLines(halfDay, team, wed), ['AM Clinic: Intern, Junior', 'PM Clinic: Intern']);
assert.deepEqual(dutiesFor(team[2], halfDay, ['Onc'], wed, {}), ['AM clinic', 'PM clinic']);

// Tap a name: the PM pager and the assist are places of their own, one part per person.
const labels = (p: DayPlan, id: string) => { const all = placesFor(p, ['Onc'], ['Onc'], false); const at = placesOf(p, id, all); return all.filter((x) => at.includes(x.key)).map((x) => x.label); };
assert.deepEqual(labels(split, 'c'), ['Rounding', 'AM pager']);
assert.deepEqual(labels(split, 'j'), ['PM pager']);
let q = togglePlace(split, 'pagerassist:Onc', 'i');
assert.deepEqual(labels(q, 'i'), ['Pager assist']);
q = togglePlace(q, 'pagerassist:Onc', 'j');
assert.deepEqual([q.services!.Onc.pagerId, q.services!.Onc.pagerPmId, q.services!.Onc.pagerBackupId], ['c', null, 'j'], 'moved from PM to assist');
q = togglePlace(q, 'pagerassist:Onc', 'j');
assert.equal(q.services!.Onc.pagerBackupId, null);
assert.deepEqual(labels(q, 'c'), ['Rounding', 'Pager'], 'nobody else at noon: all day');

// Only the half of the pager someone holds clashes with their clinic.
const warns = (p: DayPlan) => checkDay(p, { services: ['Onc'] }, wed, team, {}).map((c) => c.text).filter((t) => /pager/.test(t));
const hold = (pagerId: string | null, pagerPmId?: string): DayPlan => ({ ...emptyDayPlan(), services: { Onc: { pagerId, pagerPmId } } });
const pmOnly = team.map((r) => (r.id === 'c' ? { ...r, clinicDays: [{ weekday: 3 as const, half: 'PM' as const }] } : r));
const warnsPm = (p: DayPlan) => checkDay(p, { services: ['Onc'] }, wed, pmOnly, {}).map((c) => c.text).filter((t) => /pager/.test(t));
assert.deepEqual(warnsPm(hold('c', 'j')), [], 'AM pager and PM clinic do not clash');
assert.deepEqual(warnsPm(hold('j', 'c')).filter((t) => /Chief/.test(t) && /PM clinic/.test(t)).length, 1);
assert.ok(warns(hold(null, 'j')).some((t) => /pager in the AM/.test(t)));

// The GynOnc week bolds the labels only; the Beeper week keeps its bold bullets.
const oncHtml = weekEmailHtml(wk);
assert.ok(oncHtml.includes('<b>AM Clinic:</b> Alder (Zinnia), Junior') && oncHtml.includes('<b>Team</b>'), oncHtml);
assert.ok(weekEmailHtml('Wednesday 1/6\n- Junior AM Clinic').includes('<b>Junior AM Clinic</b>'));

console.log('clinic, pager and names ok');
