// Run: npx tsx src/lib/utils/__tests__/conference-reminders.test.ts
import assert from 'node:assert/strict';
import { teamKey, remindersFor, roles, groupLabel, countdown, whoToRemind, myTeamOn, forMyTeam } from '../conference-reminders';
import type { MasterSchedule } from '../master-schedule';
import { DEFAULT_TEMPLATES } from '../conference-prep';
import type { ConferenceEvent } from '../conferences';

// Made-up names.
const mm: ConferenceEvent = { id: 'mm-2027-01-21', date: '2027-01-21', kind: 'M&M', title: 'GYN UU & HCI', people: [{ name: 'Aspen' }, { name: 'Birch', onVacation: true }] };
const preop: ConferenceEvent = { id: 'preop-2027-01-20', date: '2027-01-20', kind: 'Pre-Op', people: [{ name: 'Cedar' }, { name: 'Chiefson' }], article: 'Dogwood', faculty: ['Dr Elm'] };
const replaced: ConferenceEvent = { id: 'preop-2027-03-17', date: '2027-03-17', kind: 'Pre-Op', people: [], replacedBy: 'Grand Rounds' };

const r = remindersFor(mm, DEFAULT_TEMPLATES, 'Thanks,\nS');
assert.deepEqual(r.map((x) => [x.stage, x.due]), [['early', '2027-01-11'], ['final', '2027-01-19']]);
assert.equal(r[0].text, 'Remind Aspen: M&M (GYN UU & HCI) Thu, Jan 21', 'vacation presenter not reminded');
assert.match(r[0].email.body, /^Hi Aspen,/);
assert.match(r[0].email.body, /Timeline/);
assert.match(r[1].email.body, /moderator/);
assert.match(r[1].email.body, /Thanks,\nS$/);

// Pre-Op: 7 days before; her own name left out; article presenter included.
const p = remindersFor(preop, DEFAULT_TEMPLATES, '', 'Chiefson');
assert.equal(p[0].due, '2027-01-13');
assert.deepEqual(whoToRemind(preop, 'Chiefson'), ['Cedar', 'Dogwood']);
assert.match(p[0].email.body, /^Hi Cedar, Dogwood,/);
// Weekend due date moves to Friday: Sat 1/16 conference − 2 = Thu; Mon 1/18 − 2 = Sat → Fri 1/15.
assert.equal(remindersFor({ ...mm, date: '2027-01-18' }, DEFAULT_TEMPLATES, '')[1].due, '2027-01-15');
assert.deepEqual(remindersFor(replaced, DEFAULT_TEMPLATES, ''), []);
assert.deepEqual(remindersFor({ ...preop, people: [{ name: 'Chiefson' }], article: undefined }, DEFAULT_TEMPLATES, '', 'Chiefson'), [], 'only her: no reminder');

assert.deepEqual(roles(preop), [{ role: 'Lists', names: ['Cedar', 'Chiefson'], vacation: [] }, { role: 'Article', names: ['Dogwood'] }, { role: 'Faculty', names: ['Dr Elm'] }]);
assert.deepEqual(roles(mm), [{ role: 'Presenting', names: ['Aspen'], vacation: ['Birch'] }]);
assert.deepEqual(roles(replaced), []);

assert.equal(groupLabel('2027-01-15', '2027-01-13'), 'This week');
assert.equal(groupLabel('2027-01-18', '2027-01-13'), 'Next week');
assert.equal(groupLabel('2027-01-21', '2027-01-17'), 'This week', 'Sunday looks at the week ahead');
assert.equal(groupLabel('2027-02-03', '2027-01-13'), 'February 2027');
assert.equal(countdown('2027-01-13', '2027-01-13'), 'today');
assert.equal(countdown('2027-01-14', '2027-01-13'), 'tomorrow');
assert.equal(countdown('2027-01-18', '2027-01-13'), 'in 5 days');
assert.equal(countdown('2027-02-10', '2027-01-13'), 'in 4 weeks');

// Her team: same rotation as her that week; upcoming team counts by the conference date.
const master: MasterSchedule = { fileName: 'x', importedAt: 'x', weeks: ['2027-01-04', '2027-01-11', '2027-01-18'], vacations: {}, call: [], people: [
  { name: 'Chiefson', pgy: 4, rotations: ['Onc', 'IHC Gyn', 'IHC Gyn'] },
  { name: 'Aspen', pgy: 2, rotations: ['UU Gyn', 'IHC Gyn', 'IHC Gyn'] },
  { name: 'Cedar', pgy: 1, rotations: ['Onc', 'Onc', 'Onc'] },
] };
assert.deepEqual(myTeamOn(master, 'Chiefson', '2027-01-05'), ['Cedar']);
assert.deepEqual(myTeamOn(master, 'Chiefson', '2027-01-12'), ['Aspen']);
assert.equal(myTeamOn(master, 'Chiefson', '2027-03-01'), null);
assert.deepEqual(myTeamOn({ ...master, people: master.people.map((p) => ({ ...p, rotations: ['Holiday', ...p.rotations.slice(1)] })) }, 'Chiefson', '2027-01-05'), [], 'holiday is not a team');
// M&M 1/21 (reminder due 1/11): Aspen joins her IHC team → kept.
assert.equal(forMyTeam(r, master, 'Chiefson').length, 2);
// Pre-Op 1/20 with Cedar (on Onc while she is at IHC) → dropped.
assert.equal(forMyTeam(remindersFor({ ...preop, article: undefined, people: [{ name: 'Cedar' }] }, DEFAULT_TEMPLATES, ''), master, 'Chiefson').length, 0);

// Her own conference keeps its reminders whatever the team.
assert.equal(forMyTeam(remindersFor({ ...mm, people: [{ name: 'Chiefson' }, { name: 'Outsider' }] }, DEFAULT_TEMPLATES, '', 'Chiefson'), master, 'Chiefson').length, 2);
assert.equal(teamKey('UU GYN'), teamKey('UU Gyn'));
assert.equal(teamKey('IHC Gyn A'), teamKey('IHC gyn B'));
assert.equal(teamKey('ONC'), 'onc');
assert.equal(teamKey('OBD'), teamKey('OB Days'));

console.log('conference-reminders ok');
