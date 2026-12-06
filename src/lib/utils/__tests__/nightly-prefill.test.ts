// Run: npx tsx src/lib/utils/__tests__/nightly-prefill.test.ts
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
  const pf = await import('../nightly-prefill');
  type R = import('../schedule-builder').ScheduleResident;

  // Made-up people.
  const people: R[] = [
    { id: 'a', name: 'Alpha', pgyLevel: 4 },
    { id: 'b', name: 'Bravo', pgyLevel: 3 },
    { id: 'c', name: 'Charlie', pgyLevel: 1 },
    { id: 's', name: 'Sierra', pgyLevel: 1, role: 'student' },
  ];
  const byId = new Map(people.map((p) => [p.id, p]));

  const prev = {
    ...sb.emptyDayPlan(),
    services: { Onc: { attending: 'Zulu', time: '0700', location: 'Pre-op', teamIds: ['a', 'b', 's'], pagerId: 'b', pagerBackupId: 'a', census: '4 in house' } },
    conference: 'Grand rounds',
    overnightId: 'a',
    or: [{ id: 'o', label: 'Zulu OR', residentIds: ['a', 'c'], room: 'OR 2', cases: ['TLH, BS'] }],
    clinic: [{ id: 'k', label: 'Clinic', residentIds: ['c'] }],
  };

  // ── carry over from yesterday ──
  const one = pf.prefillDay({ prev, services: ['Onc'], defaults: {}, teamIds: [], outIds: new Set() });
  const onc = one.plan.services!.Onc;
  assert.equal(onc.attending, 'Zulu');
  assert.equal(onc.pagerId, 'b', 'pager carries over');
  assert.equal(onc.pagerBackupId, 'a');
  assert.equal(onc.census, undefined, 'census is daily');
  assert.equal(one.plan.conference, undefined, 'conference is daily');
  assert.equal(one.plan.overnightId, undefined, 'overnight alternates, not carried');
  assert.deepEqual(one.plan.or[0].cases, [], 'cases start empty');
  assert.ok(one.filled.length > 0);

  // ── someone out today drops off everything ──
  const out = pf.prefillDay({ prev, services: ['Onc'], defaults: {}, teamIds: [], outIds: new Set(['b', 'c']) });
  assert.deepEqual(out.plan.services!.Onc.teamIds, ['a', 's']);
  assert.equal(out.plan.services!.Onc.pagerId, null, 'pager holder out → blank');
  assert.deepEqual(out.plan.or[0].residentIds, ['a']);
  assert.deepEqual(out.plan.clinic[0].residentIds, []);

  // ── new week: people who rotated off drop, the new team joins ──
  const newWeek = pf.prefillDay({
    prev, services: ['Onc'], defaults: {}, teamIds: ['b', 'c'], outIds: new Set(), allowedIds: new Set(['b', 'c', 's']),
  });
  assert.deepEqual(newWeek.plan.services!.Onc.teamIds, ['b', 's', 'c']);
  assert.equal(newWeek.plan.services!.Onc.pagerBackupId, null, 'Alpha rotated off');

  // ── nothing to start from: team from the master schedule, usual time and place, weekday attending ──
  const fresh = pf.prefillDay({
    prev: null, services: ['Onc'], defaults: { Onc: { time: '0630', location: 'GME room' } },
    weekdayAttending: 'Yankee', teamIds: ['a', 'c'], outIds: new Set(['c']),
  });
  assert.deepEqual(fresh.plan.services!.Onc, { teamIds: ['a'], time: '0630', location: 'GME room', attending: 'Yankee' });

  // Several services: the team is not split for her.
  const multi = pf.prefillDay({ prev: null, services: ['Onc', 'Benign'], defaults: {}, teamIds: ['a'], outIds: new Set() });
  assert.deepEqual(multi.filled, [], 'nothing to fill → empty');

  // Weekday attending wins over yesterday's.
  const wk = pf.prefillDay({ prev, services: ['Onc'], defaults: {}, weekdayAttending: 'Yankee', teamIds: [], outIds: new Set() });
  assert.equal(wk.plan.services!.Onc.attending, 'Yankee');

  // ── remembered defaults ──
  let d = pf.learnDefault({}, 'UUMC GynOnc', 'Onc', { time: ' 0700 ' });
  d = pf.learnDefault(d, 'UUMC GynOnc', 'Onc', { location: 'HCH pre-op' });
  assert.deepEqual(d['UUMC GynOnc'].Onc, { time: '0700', location: 'HCH pre-op' });
  assert.equal(pf.learnDefault(d, 'UUMC GynOnc', 'Onc', { time: '' }), d, 'blank keeps the default');
  pf.saveServiceDefaults(d);
  assert.deepEqual(pf.loadServiceDefaults(), d);

  // ── week settings ──
  const h = pf.prefillHeader({}, { signOff: 'Thanks,\nS', onCall: [{ label: 'Gyn Onc', byDay: { 1: 'Zulu' } }] }, ['Charlie'], 'Sat: Alpha');
  assert.equal(h.changed, true);
  assert.equal(h.header.signOff, 'Thanks,\nS');
  assert.deepEqual(h.header.onCall, [{ label: 'Gyn Onc', byDay: {} }]);
  assert.equal(h.header.vacation, 'Charlie on vacation');
  assert.equal(h.header.weekendCall, 'Sat: Alpha');
  const cleared = pf.prefillHeader({ vacation: '', weekendCall: '' }, null, ['Charlie'], 'Sat: Alpha');
  assert.equal(cleared.changed, false, 'a field she cleared stays clear');

  // ── summaries ──
  assert.equal(pf.serviceSummary(prev.services.Onc, byId), 'Zulu · 0700 Pre-op · Alpha, Bravo, Sierra · 4 in house · pager Bravo (backup Alpha)');
  assert.equal(pf.serviceSummary({}, byId, 'Yankee'), 'Yankee');

  console.log('nightly-prefill: all passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
