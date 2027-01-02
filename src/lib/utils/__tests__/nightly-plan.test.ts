// Run: npx tsx src/lib/utils/__tests__/nightly-plan.test.ts
import assert from 'node:assert/strict';

// Minimal localStorage so the storage helpers run under node.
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
  const np = await import('../nightly-plan');
  type R = import('../schedule-builder').ScheduleResident;
  type Plan = import('../schedule-builder').DayPlan;

  // Made-up team.
  const team: R[] = [
    { id: 'a', name: 'Alpha', pgyLevel: 4 },
    { id: 'b', name: 'Bravo', pgyLevel: 3 },
    { id: 'c', name: 'Charlie', pgyLevel: 2 },
    { id: 'd', name: 'Delta', pgyLevel: 1, continuity: { weekday: 3, half: 'PM' } },
    { id: 'e', name: 'Echo', pgyLevel: 1, role: 'student' },
    { id: 'f', name: 'Foxtrot', pgyLevel: 1, role: 'pa', offWeekdays: [3] },
  ];
  const TUE = '2026-10-20', WED = '2026-10-21', THU = '2026-10-22', FRI = '2026-10-23';
  const ONC = { services: ['Onc'] };
  const BEEPER = { services: ['Beeper'] };
  const IHC = { services: ['Onc', 'Benign', 'LDS'], pagers: ['Onc', 'Benign'], emailStyle: 'by-person' as const, overnight: true };

  const blank = sb.emptyDayPlan();
  const or = (ids: string[], label = 'Dood OR', extra: object = {}) => ({ id: label, label, residentIds: ids, cases: [], ...extra });
  const withPager = (p: Plan, svc: string, id: string): Plan => ({ ...p, services: { ...(p.services ?? {}), [svc]: { ...(p.services?.[svc] ?? {}), pagerId: id } } });

  // ── a page left open never undoes what was saved elsewhere since ──
  {
    const old = sb.loadWeekSchedule('Stale', sb.mondayOf(TUE)); // the page opened here
    sb.setDayPlan(sb.loadWeekSchedule('Stale', sb.mondayOf(TUE)), WED, { ...blank, or: [or(['b'])] }); // another tab
    sb.setWeekHeader(sb.loadWeekSchedule('Stale', sb.mondayOf(TUE)), { weekendCall: 'Fri Alpha' });
    const after = sb.setDayPlan(old, TUE, { ...blank, or: [or(['a'])] });
    assert.deepEqual(sb.loadDayPlan(after, WED).or[0].residentIds, ['b'], 'the other day is kept');
    assert.equal(after.header?.weekendCall, 'Fri Alpha', 'the header is kept');
    const again = sb.setWeekHeader(old, { signOff: 'Dr. A' } as never);
    assert.deepEqual(sb.loadDayPlan(again, TUE).or[0].residentIds, ['a']);
    assert.equal(again.header?.weekendCall, 'Fri Alpha');
    assert.deepEqual(sb.loadWeekSchedule('Stale', sb.mondayOf(TUE)), again, 'what is shown is what is stored');
  }

  // ── dates and tags ──
  assert.equal(sb.mondayOf(THU), '2026-10-19');
  assert.equal(sb.nextWorkday(new Date(2026, 9, 23, 20)), '2026-10-26', 'Friday night plans Monday');
  assert.equal(sb.nextWorkday(new Date(2026, 9, 19, 20)), TUE);
  assert.deepEqual(sb.previousWorkdays('2026-10-26', 2), ['2026-10-23', '2026-10-22']);
  assert.equal(sb.personTag(team[4]), 'MS');

  // ── checks: GynOnc ──
  const texts = (p: Plan, cfg: object, d = TUE) => np.checkDay(p, cfg, d, team, {}).map((c) => c.text);
  let t = texts({ ...blank, or: [or(['d', 'e'])] }, ONC);
  assert.ok(t.some((x) => /No one is holding the Onc pager/.test(x)));
  assert.ok(t.some((x) => /no R3 or R4/.test(x)), 'junior-only onc room is flagged');
  t = texts(withPager({ ...blank, or: [or(['a', 'c'])] }, 'Onc', 'b'), ONC);
  assert.ok(t.some((x) => /R2s usually aren't on GynOnc/.test(x)));
  assert.deepEqual(texts(withPager({ ...blank, or: [or(['b', 'e'])] }, 'Onc', 'a'), ONC), [], 'R3 + student is clean');

  // ── checks: benign ──
  t = texts(withPager({ ...blank, or: [or(['d', 'e'], 'Hopwood OR')] }, 'Beeper', 'c'), BEEPER);
  assert.ok(t.some((x) => /only an R1/.test(x)), 'R1 alone on a benign room gets the scope reminder');
  assert.ok(!t.some((x) => /no R3 or R4/.test(x)), 'onc rule does not apply to benign rooms');

  // ── checks: IHC (two pagers + overnight; LDS has no pager) ──
  t = texts(withPager(blank, 'Onc', 'b'), IHC);
  assert.ok(t.some((x) => /Benign pager/.test(x)));
  assert.ok(!t.some((x) => /LDS pager/.test(x)));
  assert.ok(t.some((x) => /overnight onc PRN/.test(x)));
  t = texts({ ...blank, or: [or(['c'], 'Straubhar OR', { service: 'Onc' })] }, IHC);
  assert.ok(t.some((x) => /Straubhar OR has no R3 or R4/.test(x)), 'block service decides the rule');

  // ── availability, continuity, didactics ──
  t = texts(withPager({ ...blank, or: [or(['a', 'f'])] }, 'Onc', 'b'), ONC, WED);
  assert.ok(t.some((x) => /Foxtrot is assigned but off Wednesdays/.test(x)));
  assert.ok(!t.some((x) => /continuity clinic/.test(x)), "continuity clinic prints by itself now, so no reminder");
  const out = sb.setUnavailable('b', TUE, 'vacation');
  assert.ok(np.checkDay(withPager(blank, 'Onc', 'b'), ONC, TUE, team, out).some((c) => /Bravo holds the Onc pager but is marked out/.test(c.text)));
  sb.clearUnavailable('b', TUE);
  assert.ok(texts(withPager(blank, 'Onc', 'b'), ONC, THU).some((x) => /didactics.*Foxtrot can cover/.test(x)));
  assert.ok(!texts({ ...withPager(blank, 'Onc', 'b'), conference: np.DIDACTICS_LINE }, ONC, THU).some((x) => /didactics/.test(x)));

  // ── suggestions ──
  const tally = new Map(team.map((r) => [r.id, { or: 0, clinic: 0, pager: 0, night: 0, days: 0 }]));
  tally.get('a')!.or = 5;
  tally.get('b')!.pager = 3;
  const plan: Plan = { ...blank, or: [or([], 'Maurer OR')] };
  assert.deepEqual(np.suggestOrTeam(plan, 'Maurer OR', ONC, TUE, team, {}, tally), ['b', 'd'], 'onc: senior with fewest OR days + R1');
  assert.deepEqual(np.suggestOrTeam(plan, 'Maurer OR', ONC, WED, team, {}, tally), ['b', 'e'], 'skips the R1 on her continuity day');
  assert.deepEqual(np.suggestOrTeam(plan, 'Maurer OR', BEEPER, TUE, team, {}, tally), ['b', 'e'], 'benign: resident with fewest OR days + student');
  assert.equal(np.suggestPager(plan, 'Onc', TUE, team, {}, tally)?.id, 'a', 'fewest pager days; R4 before R2 on a tie');
  assert.equal(np.suggestPager({ ...plan, or: [or(['a'])] }, 'Onc', TUE, team, {}, tally)?.id, 'c', 'prefers someone not operating');
  assert.equal(np.suggestPager(withPager(plan, 'Onc', 'a'), 'Benign', TUE, team, {}, tally)?.id, 'c', 'benign pager: the R2, not someone holding the other pager');
  assert.equal(np.suggestPager(withPager(plan, 'Onc', 'a'), 'Benign', TUE, [...team.slice(0, 2), { ...team[2], continuity: { weekday: 2, half: 'AM' } }, team[3]], {}, tally)?.id, 'd', 'skips the R2 on her continuity day for the R1');
  assert.ok(!np.formatNightEmail(blank, IHC, TUE, team).includes('Rounding:'), 'no empty Rounding heading');

  // ── overnight alternates ──
  sb.setDayPlan(sb.loadWeekSchedule('IHC', sb.mondayOf(TUE)), TUE, { ...blank, overnightId: 'a', or: [or(['a'])] });
  assert.equal(np.suggestOvernight('IHC', WED, team, {}, tally)?.id, 'b', 'whoever did not take last night');

  // ── carry forward ──
  const next = np.startFrom({
    ...blank,
    services: { Onc: { attending: 'Dood', time: '0700', location: 'HCH pre-op', pagerId: 'b' } },
    or: [{ id: 'x', label: 'KTS OR', residentIds: ['a'], room: 'KFK OR 02', cases: ['2.1 TLH, BS'] }],
  });
  assert.equal(next.services?.Onc.location, 'HCH pre-op');
  assert.equal(next.services?.Onc.pagerId, undefined, 'pager starts empty');
  assert.deepEqual(next.or[0].cases, [], 'cases start empty');
  assert.equal(next.or[0].room, 'KFK OR 02');

  // ── email: sections (UUMC) ──
  const email = np.formatNightEmail({
    ...blank,
    services: { Onc: { attending: 'Maurer', time: '0830', location: 'HCH pre-op', teamIds: ['a', 'e'], pagerId: 'd', pagerBackupId: 'a', pagerNote: 'AM > Bravo PM' } },
    clinic: [{ id: 'c1', label: 'Bedell SoJo', residentIds: [] }],
    or: [{ id: 'o1', label: 'KTS OR', room: 'KFK OR 02', residentIds: ['b', 'd'], cases: ['2.1 EUA, vulvar biopsies > Delta'] }],
    personNotes: { d: 'do NOT come to HCH in the AM' },
  }, ONC, FRI, team, { onCall: [{ label: 'Gyn Onc', byDay: { 5: 'Dood' } }], weekendCall: 'UofU Sat: Alpha', signOff: 'Thanks,\nTeam' });
  assert.match(email, /^Friday 10\/23\nRounds: \(Alpha, Echo\) w\/ Maurer at 0830 in HCH pre-op/);
  assert.match(email, /\nClinic: No resident\/student \(Bedell SoJo\)\n/);
  assert.match(email, /Pager: Delta AM > Bravo PM; Alpha assist/);
  assert.match(email, /KFK OR 02 \(KTS\): Bravo, Delta\n {4}2\.1 EUA, vulvar biopsies > Delta/);
  assert.match(email, /Delta: do NOT come to HCH in the AM/);
  assert.match(email, /Gyn Onc on call: Dood/);
  assert.match(email, /Weekend call:\nSaturday 10\/24\n- UofU: Alpha/);
  assert.match(email, /Thanks,\nTeam$/);
  assert.ok(!np.formatNightEmail(blank, ONC, TUE, team, { weekendCall: 'x' }).includes('Weekend'), 'weekend call only on Fridays');

  // ── email: by person (IHC) ──
  const ihc = np.formatNightEmail({
    ...blank,
    services: {
      Onc: { attending: 'Straubhar', teamIds: ['a', 'b'], census: '3 in house', pagerId: 'a' },
      Benign: { teamIds: ['c'], census: '0 in house', pagerId: 'c' },
    },
    or: [
      { id: 'o3', label: 'Straubhar OR', room: '03', site: 'IMC', residentIds: ['a'], cases: [] },
      { id: 'o6', label: 'Dassel OR', room: '06', site: 'IMC', residentIds: ['c'], cases: [] },
      { id: 'l1', label: 'Diaz OR', site: 'LDS', residentIds: [], note: 'PA coverage', cases: [] },
    ],
    overnightId: 'b',
  }, IHC, WED, team, { onCall: [{ label: 'Gyn unassigned', byDay: { 3: 'Dassel' } }] }, sb.setUnavailable('d', WED, 'sick'));
  assert.match(ihc, /Rounding:\n {2}Onc \(Straubhar; Alpha, Bravo\): 3 in house\n {2}Benign \(Charlie\): 0 in house/);
  assert.match(ihc, /R4: Alpha - Onc rounding\/pager, OR 03 \(Straubhar\)/);
  assert.match(ihc, /R3: Bravo - Onc rounding, overnight onc PRN/);
  assert.match(ihc, /R2: Charlie - Benign rounding\/pager, OR 06 \(Dassel\)/);
  assert.match(ihc, /R1: Delta - out/);
  assert.match(ihc, /IMC OR:\n {2}OR 03 \(Straubhar\): Alpha\n {2}OR 06 \(Dassel\): Charlie\n\nLDS OR:\n {2}Diaz OR: Unassigned \(PA coverage\)/);
  assert.match(ihc, /Onc attending rounding: Straubhar\nGyn unassigned on call: Dassel\nOvernight onc PRN: Bravo/);

  // ── rotation defaults: nightly plan unless the slot grid was chosen ──
  assert.equal(sb.presetForRotation('IHC GYN Flex A').id, 'ihc');
  assert.equal(sb.presetForRotation('Beeper (Benign GYN)').id, 'uu-beeper');
  assert.equal(sb.presetForRotation('ONC rotation').id, 'uu-onc');
  const flex = sb.loadRotationConfig('IHC GYN Flex A');
  assert.equal(flex.style, 'onc-daily', 'an old slot-grid default opens as the nightly plan');
  assert.deepEqual(flex.services, ['Onc', 'Benign', 'LDS']);
  sb.saveRotationConfig({ ...flex, style: 'slots' });
  assert.equal(sb.loadRotationConfig('IHC GYN Flex A').style, 'slots', 'a deliberate slot-grid choice is kept');

  // ── tally from saved plans ──
  const week = sb.loadWeekSchedule('Onc', sb.mondayOf(TUE));
  sb.setDayPlan(week, TUE, withPager({ ...blank, or: [or(['a', 'd'])] }, 'Onc', 'c'));
  const tl = np.tallyRecent('Onc', WED, team, 5);
  assert.equal(tl.get('a')!.or, 1);
  assert.equal(tl.get('c')!.pager, 1);
  assert.equal(tl.get('a')!.days, 1);

  console.log('nightly-plan: all assertions passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
