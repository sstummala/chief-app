// Run: npx tsx src/lib/utils/__tests__/nightly-draft.test.ts
// Made-up names only.
import assert from 'node:assert/strict';

const store = new Map<string, string>();
const g = globalThis as unknown as { window: unknown; localStorage: unknown };
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
g.window = globalThis;

async function main() {
  const sb = await import('../schedule-builder');
  const nd = await import('../nightly-draft');
  const { chiefServices } = await import('../team-sync');
  type Master = import('../master-schedule').MasterSchedule;

  const services = chiefServices([]);
  const onc = services.find((s) => s.name === 'UUMC GynOnc')!;
  const beeper = services.find((s) => /Beeper/.test(s.name))!;

  const master = {
    weeks: ['2027-01-04', '2027-01-11'], lastDay: '2027-01-17',
    people: [
      { name: 'Alder', pgy: 4, rotations: ['Onc', 'OB Days'] },
      { name: 'Birch', pgy: 3, rotations: ['Onc', 'Onc'] },
      { name: 'Cedar', pgy: 1, rotations: ['Onc', 'Onc'] },
      { name: 'Dogwood', pgy: 4, rotations: ['UU Gyn', 'Onc'] },
      { name: 'Elm', pgy: 3, rotations: ['Onc', 'Onc'] },
    ],
    vacations: { '2027-01-04': ['Elm'] },
    call: [{ friday: '2027-01-08', lines: ['R2-R3 Friday/Sunday: Birch'] }],
  } as unknown as Master;

  // ── which service ──
  const which = (date: string, me: string, used: string | null = null, teams: Parameters<typeof nd.serviceForNight>[4] = []) =>
    nd.serviceForNight(services, date, master, me, teams, used)?.name ?? null;
  assert.equal(which('2027-01-05', 'Alder'), onc.name, 'her rotation picks the service');
  assert.equal(which('2027-01-05', 'Alder', beeper.name), onc.name, 'her rotation wins over the last tab');
  assert.equal(which('2027-01-12', 'Alder', onc.name), null, 'OB Days has no nightly email');
  assert.equal(which('2027-01-05', 'Elm', onc.name), null, 'on vacation');
  assert.equal(which('2026-12-20', 'Alder', beeper.name), beeper.name, 'outside the schedule: the last one used');
  assert.equal(which('2026-12-20', 'Alder'), null);
  const setTeam = [{ id: 'x', service: beeper.name, start: '2027-01-11', end: '2027-01-17', memberIds: [] }];
  assert.equal(which('2027-01-12', 'Alder', null, setTeam), beeper.name, 'a team she set counts when her rotation has no nightly email');
  const elsewhere = [{ id: 'x', service: beeper.name, start: '2027-01-04', end: '2027-01-10', memberIds: [] }];
  assert.equal(which('2027-01-05', 'Alder', beeper.name, elsewhere), onc.name, 'her own service wins over a team set elsewhere');
  assert.equal(which('2027-01-05', 'Elm', null, [{ ...elsewhere[0], service: onc.name }]), null, 'on vacation, whatever was set');

  // ── nothing known: no draft ──
  assert.equal(nd.draftNight(onc, '2026-12-22', null, []), null);

  // ── from the master schedule alone ──
  for (const p of master.people) sb.addResident(p.name, p.pgy);
  const id = (n: string) => sb.loadResidents().find((r) => r.name === n)!.id;

  // ── the team comes from the schedule each day, plus what she changed ──
  const ivyId = sb.addResident('Student Ivy', 1, { role: 'student' }).at(-1)!.id;
  const team = [{ id: 't', service: onc.name, start: '2027-01-04', end: '2027-01-17', memberIds: [ivyId], removedIds: [id('Cedar')], live: true as const }];
  const on = (date: string) => nd.nightTeam(onc, date, sb.loadResidents(), master, team, '').people.map((r) => r.name).sort();
  assert.deepEqual(on('2027-01-05'), ['Alder', 'Birch', 'Student Ivy'], 'Elm is away, Cedar was taken off');
  assert.deepEqual(on('2027-01-12'), ['Birch', 'Dogwood', 'Elm', 'Student Ivy'], 'a new week brings its own residents');
  const olderTeam = [{ id: 't', service: onc.name, start: '2027-01-04', end: '2027-01-17', memberIds: [id('Alder'), id('Birch'), ivyId] }];
  assert.ok(!nd.nightTeam(onc, '2027-01-12', sb.loadResidents(), master, olderTeam, '').people.some((r) => r.name === 'Alder'), 'an older saved team does not keep who rotated off');
  const december = [{ ...olderTeam[0], start: '2026-12-01', end: '2026-12-31' }];
  assert.ok(nd.nightTeam(onc, '2026-12-15', sb.loadResidents(), master, december, '').people.some((r) => r.name === 'Alder'), 'before the schedule starts, an older team is kept whole');
  sb.removeResident(ivyId);

  const before = JSON.stringify([...store]);
  const first = nd.draftNight(onc, '2027-01-05', master, [])!;
  assert.equal(JSON.stringify([...store]), before, 'drafting saves nothing');
  assert.ok(first.body.includes('Alder') && first.body.includes('Birch') && first.body.includes('Cedar'), first.body);
  assert.ok(!/\bRounds:.*Elm/.test(first.body), 'on vacation: not on the team');
  assert.equal(first.startedFrom, null);
  assert.ok(first.picked.some((p) => /pager/i.test(p)), 'someone is suggested for the pager');
  assert.ok(first.needs.some((n) => /OR cases/.test(n)));
  assert.ok(first.needs.some((n) => /Rounding attending/.test(n)));
  assert.ok(!first.needs.some((n) => /pager/i.test(n)), 'the pager is filled, so not asked for');

  // ── saved only when she acts, then shown as she left it ──
  nd.saveNightDraft(first);
  const again = nd.draftNight(onc, '2027-01-05', master, [])!;
  assert.equal(again.planned, true);
  assert.deepEqual(again.picked, []);
  assert.equal(again.body, first.body);

  // ── carried over from the last planned day; cases are not ──
  const wk = sb.loadWeekSchedule(onc.name, '2027-01-04');
  const p = sb.loadDayPlan(wk, '2027-01-05');
  sb.setDayPlan(wk, '2027-01-05', { ...p, services: { Onc: { ...p.services!.Onc, attending: 'Zinnia' } }, or: [{ id: 'o', label: 'Zinnia OR', residentIds: [id('Alder'), id('Cedar')], cases: ['TLH, BS'] }] });
  sb.setUnavailable(id('Cedar'), '2027-01-06');
  const wed = nd.draftNight(onc, '2027-01-06', master, [])!;
  assert.equal(wed.startedFrom, 'Tuesday 1/5');
  assert.ok(wed.body.includes('w/ Zinnia'));
  assert.ok(!wed.body.includes('TLH'), 'yesterday\'s cases are not repeated');
  assert.ok(!wed.body.includes('Cedar'), 'out that day');
  assert.ok(!wed.needs.some((n) => /Rounding attending/.test(n)));

  // ── a day planned meanwhile is not overwritten ──
  sb.setDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), '2027-01-06', { ...sb.emptyDayPlan(), services: { Onc: { attending: 'Yarrow' } } });
  nd.saveNightDraft(wed);
  assert.equal(sb.loadDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), '2027-01-06').services!.Onc.attending, 'Yarrow');

  // ── Monday after weekend call: post-call people are not suggested ──
  const mon = nd.draftNight(onc, '2027-01-11', master, [])!;
  assert.ok(!mon.picked.some((x) => /Birch/.test(x)), mon.picked.join('; '));

  // ── blank attending call rows are asked for ──
  const w2 = sb.loadWeekSchedule(onc.name, '2027-01-11');
  sb.saveWeekSchedule({ ...w2, header: { onCall: [{ label: 'Onc', byDay: { 2: 'Zinnia' } }] } });
  assert.ok(nd.draftNight(onc, '2027-01-11', master, [])!.needs.includes('Attending on call: Onc.'));
  assert.ok(!nd.draftNight(onc, '2027-01-12', master, [])!.needs.some((n) => /Attending on call/.test(n)));

  // ── initials and MRNs never reach the draft or the saved plan ──
  store.set('local-or-phi-v1', JSON.stringify({ tags: { '2027-01-05': { 'TLH, BS': 'QQ 7654321' } }, include: { '2027-01-05': true } }));
  const phi = nd.draftNight(onc, '2027-01-05', master, [])!;
  assert.ok(phi.body.includes('TLH, BS'));
  assert.ok(!JSON.stringify(phi).includes('7654321'));

  // ── conferences and didactics reach a new day's email ──
  for (const k of [...store.keys()]) if (/week/i.test(k)) store.delete(k);
  store.set('chief-conferences-v1', JSON.stringify([
    { id: 'a', date: '2027-01-06', kind: 'Pre-Op', people: [{ name: 'Birch' }], article: 'Cedar' },
    { id: 'b', date: '2027-01-07', kind: 'M&M', title: 'OB', people: [{ name: 'Birch' }] },
  ]));
  assert.match(nd.draftNight(onc, '2027-01-06', master, [])!.body, /Conference: Pre-Op: lists Birch; article Cedar/);
  const thu = nd.draftNight(onc, '2027-01-07', master, [])!;
  assert.match(thu.body, /Conference: M&M \(OB\): Birch\. Afternoon didactics/);
  assert.ok(!thu.needs.some((n) => /didactics/i.test(n)));
  assert.match(nd.draftNight(onc, '2027-01-05', master, [])!.body, /Conference: None/);
  assert.equal(nd.conferenceNote('2027-01-14', 'Didactics PM'), undefined, 'her repeating item already says it');
  assert.equal(nd.conferenceNote('2027-01-06', 'Pre-op 0700'), 'Pre-op 0700. Pre-Op: lists Birch; article Cedar');
  store.delete('chief-conferences-v1');
  assert.equal(nd.draftNight(onc, '2026-12-24', master, []), null, 'didactics alone do not make an email');

  // ── a holiday Monday: the call team covers, so the next email is Tuesday's ──
  const holiday = { ...master, call: [{ friday: '2027-01-08', fromCalendar: ['R4', 'R2-R3', 'R1'], lines: [
    'R4 Friday/Sunday: Dogwood', 'R4 Saturday/Monday: Alder', 'R2-R3 Home Friday to Monday: Elm', 'R2-R3 UUMC Monday: Birch', 'R1 Sunday: Cedar',
  ] }] } as unknown as Master;
  const { holidayCall } = await import('../master-schedule');
  assert.deepEqual(holidayCall(holiday, '2027-01-11'), ['R4: Alder', 'R2-R3 Home: Elm', 'R2-R3 UUMC: Birch']);
  assert.deepEqual(holidayCall(holiday, '2027-01-12'), []);
  assert.deepEqual(holidayCall(master, '2027-01-11'), [], 'the sheet alone does not say');
  assert.equal(nd.nextEmailDay(holiday, '2027-01-11'), '2027-01-12');
  assert.equal(nd.nextEmailDay(holiday, '2027-01-08'), '2027-01-08');
  const off = { ...master, people: master.people.map((p) => ({ ...p, rotations: ['Holiday', 'Onc'] })) } as unknown as Master;
  assert.equal(nd.serviceForNight(services, '2027-01-05', off, 'Alder', [], onc.name), null, 'nothing to write in a holiday week');

  console.log('nightly-draft ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
