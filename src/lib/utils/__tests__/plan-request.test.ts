// Run: npx tsx src/lib/utils/__tests__/plan-request.test.ts
// Made-up names only. No call to Claude: the replies here are written by hand.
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
  const pr = await import('../plan-request');
  const { chiefServices } = await import('../team-sync');
  const { loadTodoDone, saveTodoDone } = await import('../this-week');
  type Master = import('../master-schedule').MasterSchedule;
  type Change = import('../plan-request').Change;

  const onc = chiefServices([]).find((s) => s.name === 'UUMC GynOnc')!;
  const TUE = '2027-01-05', THU = '2027-01-07';
  const master = {
    weeks: ['2027-01-04', '2027-01-11'], lastDay: '2027-01-17',
    people: [
      { name: 'Alder', pgy: 4, rotations: ['Onc', 'Onc'] },
      { name: 'Birch', pgy: 3, rotations: ['Onc', 'Onc'] },
      { name: 'Cedar', pgy: 1, rotations: ['Onc', 'Onc'] },
    ],
    vacations: {}, call: [],
  } as unknown as Master;
  for (const p of master.people) sb.addResident(p.name, p.pgy);
  const id = (n: string) => sb.loadResidents().find((r) => r.name === n)!.id;
  const [A, B, C] = ['Alder', 'Birch', 'Cedar'].map(id);

  sb.setDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), TUE, {
    services: { Onc: { attending: 'Zinnia', time: '0700', teamIds: [A, B, C], pagerId: B, pagerNote: 'AM > Birch PM' } },
    clinic: [{ id: 'c1', label: 'Yarrow clinic', residentIds: [B] }],
    or: [{ id: '12345678-0000-4000-8000-123456789012', label: 'Zinnia OR', room: 'Area E 4', residentIds: [A, C], cases: ['SECRETCASE TLH, BS'] }],
    preRounding: '5501 - BK', personNotes: { [C]: 'SECRETNOTE' }, floorConsults: 'Birch AM',
  });
  sb.setUnavailable(C, THU, 'SECRETREASON');
  store.set('local-or-phi-v1', JSON.stringify({ tags: { [TUE]: { 'TLH, BS': 'QQ 7654321' } }, include: { [TUE]: true } }));

  const days = pr.requestDays(onc, TUE, master, []);
  assert.equal(days[0].dateIso, TUE);
  assert.ok(days.every((d) => ![0, 6].includes(new Date(d.dateIso + 'T12:00:00').getDay())), 'workdays only');
  assert.ok(days.length <= 10 && days.some((d) => d.dateIso === THU));
  assert.equal(pr.requestDays(onc, '2027-01-09', master, [])[0].dateIso, '2027-01-11', 'from a Saturday: Monday');

  // ── what leaves the Mac ──
  const payload = pr.requestPayload(onc, TUE, days);
  const sent = JSON.stringify(payload);
  for (const no of ['SECRET', '7654321', '5501', A, B, C]) assert.ok(!sent.toUpperCase().includes(no.toUpperCase()), `never sent: ${no}`);
  for (const yes of ['Alder', 'Birch', 'Area E 4 (Zinnia)', 'Yarrow clinic']) assert.ok(sent.includes(yes), yes);
  const ref = (n: string) => payload.people.find((p) => p.name === n)!.id;
  const [a, b, c] = ['Alder', 'Birch', 'Cedar'].map(ref);
  assert.ok(payload.days.find((d) => d.date === THU)!.out.includes(c), 'out is sent without the reason');

  const { stringsIn } = await import('../request-schema');
  for (const s of stringsIn(payload)) assert.equal(pr.requestProblem(s), null, `the server would stop: ${s}`);

  // ── text that looks like patient details is stopped ──
  assert.equal(pr.requestProblem('Swap Alder and Birch Thursday 1/7 at 0700'), null);
  assert.equal(pr.requestProblem('Put Dr. Rose Zinnia on rounding'), null, 'attendings are fine');
  for (const bad of ['add 12345678 to the OR', 'MRN 1234', 'patient Jane Doe goes first', 'DOB: 1/2/1980', 'call 801-555-0100']) {
    assert.ok(pr.requestProblem(bad), bad);
  }
  const wk0 = sb.loadWeekSchedule(onc.name, '2027-01-04');
  const planned = sb.loadDayPlan(wk0, TUE);
  sb.setDayPlan(wk0, TUE, { ...planned, conference: 'see 12345678' });
  assert.ok(!JSON.stringify(pr.requestPayload(onc, TUE, pr.requestDays(onc, TUE, master, []))).includes('12345678'), 'such a line in the plan is left out');
  sb.setDayPlan(wk0, TUE, planned);

  const preview = (changes: Change[], ds = days) => pr.previewRequest(onc, ds, changes, master, []);
  const ok = (changes: Change[], ds = days) => { const r = preview(changes, ds); if ('problem' in r) throw new Error(r.problem); return r.preview; };
  const refused = (changes: Change[]) => { const r = preview(changes); if ('problem' in r) return r.problem; throw new Error('should be refused'); };

  // ── swap, previewed without saving ──
  const before = JSON.stringify([...store]);
  const p1 = ok([{ type: 'swap', date: TUE, a, b }]);
  assert.equal(JSON.stringify([...store]), before, 'a preview saves nothing');
  const d1 = p1.days[0];
  assert.deepEqual(d1.after.plan.or[0].residentIds, [B, C]);
  assert.deepEqual(d1.after.plan.clinic[0].residentIds, [A]);
  assert.equal(d1.after.plan.services!.Onc.pagerId, A);
  assert.deepEqual(d1.after.plan.or[0].cases, ['Secretcase TLH, BS'], 'cases untouched');
  assert.ok(d1.now.some((l) => /\(Zinnia\).*Birch, Cedar/.test(l)), d1.now.join('|'));
  assert.ok(!d1.now.some((l) => /^Rounds/.test(l)), 'both rounding: that line stays as it was');
  assert.ok(d1.was.some((l) => /\(Zinnia\).*Alder, Cedar/.test(l)));
  assert.ok(p1.did.some((x) => /Alder/.test(x) && /Birch/.test(x) && /Tuesday 1\/5/.test(x)), p1.did.join('|'));
  assert.ok(d1.check.some((x) => /Birch/.test(x) && /floor/i.test(x)), 'typed text still naming someone is pointed out');

  // The PM pager moves with the swap too (2027-01-02).
  const split = days.map((d) => (d.dateIso === TUE ? { ...d, draft: { ...d.draft, plan: { ...d.draft.plan, services: { Onc: { ...d.draft.plan.services!.Onc, pagerId: C, pagerPmId: B } } } } } : d));
  assert.equal(ok([{ type: 'swap', date: TUE, a, b }], split).days[0].after.plan.services!.Onc.pagerPmId, A);

  // ── out: off everything that day, and marked out ──
  const p2 = ok([{ type: 'out', date: TUE, person: b }]);
  assert.ok(!JSON.stringify(p2.days[0].after.plan.services).includes(B));
  assert.deepEqual(p2.days[0].after.plan.clinic[0].residentIds, []);
  assert.ok(p2.days[0].check.some((x) => /pager/i.test(x)), 'the empty pager is flagged');

  // ── move: off one place, on another; a pager has one holder ──
  const places = payload.days[0].places;
  const orKey = places.find((p) => /\(Zinnia\)/.test(p.label))!.key;
  const pagerKey = places.find((p) => /Pager/.test(p.label))!.key;
  const p3 = ok([{ type: 'place', date: TUE, person: c, place: orKey, on: false }, { type: 'place', date: TUE, person: c, place: pagerKey, on: true }]);
  assert.deepEqual(p3.days[0].after.plan.or[0].residentIds, [A]);
  assert.equal(p3.days[0].after.plan.services!.Onc.pagerId, C);
  const same = preview([{ type: 'place', date: TUE, person: a, place: orKey, on: true }]);
  assert.ok('problem' in same && /already/i.test(same.problem), 'nothing to change is said, not saved');

  // ── text, rounding, notes ──
  const p4 = ok([
    { type: 'text', date: TUE, field: 'conference', value: 'Journal club 0700' },
    { type: 'rounding', date: TUE, service: 'Onc', field: 'time', value: '0630' },
    { type: 'note', date: TUE, person: a, value: 'AM only' },
    { type: 'roomNote', date: TUE, place: orKey, value: 'PM only' },
  ]);
  const body4 = p4.days[0].after.body;
  for (const t of ['Journal club 0700', '0630', 'Alder: AM only', '(PM only)']) assert.ok(body4.includes(t), t);

  // ── one bad edit refuses the lot ──
  assert.match(refused([{ type: 'swap', date: TUE, a, b }, { type: 'out', date: '2027-03-01', person: a }]), /day/i);
  refused([{ type: 'swap', date: TUE, a, b: 'p99' }]);
  refused([{ type: 'swap', date: TUE, a, b: a }]);
  refused([{ type: 'place', date: TUE, person: a, place: 'place99', on: true }]);
  refused([{ type: 'rounding', date: TUE, service: 'Nope', field: 'time', value: '0600' }]);
  refused([{ type: 'text', date: TUE, field: 'extraNote', value: 'MRN 1234567' }]);
  refused([{ type: 'roomNote', date: TUE, place: pagerKey, value: 'x' }]);
  refused([]);

  // ── approve saves; the email she had ticked goes back on the list ──
  saveTodoDone({ [`email-night::${onc.name}::${TUE}`]: true, other: true });
  assert.equal(pr.approveRequest(p1), true);
  const saved = sb.loadDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), TUE);
  assert.deepEqual(saved.or[0].residentIds, [B, C]);
  assert.deepEqual(saved.personNotes, { [C]: 'SECRETNOTE' });
  assert.deepEqual(loadTodoDone(), { other: true });
  assert.equal(pr.requestDays(onc, TUE, master, [])[0].draft.body, d1.after.body, 'the card shows the email she approved');

  // ── stale: the plan changed since the preview ──
  const snap = JSON.stringify([...store]);
  assert.equal(pr.approveRequest(p2), false);
  assert.equal(JSON.stringify([...store]), snap, 'a stale approval saves nothing');

  // ── out on two days, one not planned yet: that day is saved as its plan ──
  const days2 = pr.requestDays(onc, TUE, master, []);
  const p5 = ok([{ type: 'out', date: TUE, person: a }, { type: 'out', date: THU, person: a }], days2);
  assert.deepEqual(p5.days.map((d) => d.newPlan), [false, true]);
  assert.equal(pr.approveRequest(p5), true);
  assert.ok(sb.isUnavailable(sb.loadUnavailability(), A, THU));
  assert.equal(sb.loadUnavailability()[`${C}__${THU}`], 'SECRETREASON', 'others marked out stay so');
  assert.ok(!pr.requestDays(onc, TUE, master, []).find((d) => d.dateIso === THU)!.draft.body.includes('Alder'));

  console.log('plan-request ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
