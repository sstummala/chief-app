// Run: npx tsx src/lib/utils/__tests__/paste-box.test.ts
// Made-up names, patients and numbers only.
import assert from 'node:assert/strict';

const store = new Map<string, string>();
const g = globalThis as unknown as { window: unknown; localStorage: unknown };
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
g.window = globalThis;

const coordinator = `Pre Op
Date
Faculty Members
Article
Lists
6-Jan
Zinnia, Yarrow
Birch
Alder, Cedar
M&M - Please note if you are on vacation
14-Jan
GYN
Alder, Birch`;

const weekly = `From: Dogwood Chief <Dogwood.Chief@example.edu>
To: Fern, Ada <ada.fern@example.edu>
Subject: UU Gyn week

Monday, 1/11
Round w/ Zinnia
Pager: Fern
OR Coverage
KFK OR 2 (Zinnia): Fern
0730: TLH, BS

Tuesday, 1/12
Round w/ Yarrow
Pager: Dogwood`;

const epic = [
  'Room\tTime\tPatient\tMRN\tProcedure\tSurgeon',
  'KFK OR 02\t07:30\tDoe, Jane\t1234567\tTLH, BS, cystoscopy\tQuill, Anna, MD',
  'KFK OR 02\t11:00\tRoe, Mary A\t7654321\tRobotic TLH, BSO\tQuill, Anna, MD',
  'HCH OR 7\t0920\tPoe, Lily\t2345678\tXL, interval debulk\tDr. Reed',
].join('\n');

async function main() {
  const { addressesFor, addressesIn } = await import('../outlook');
  const pb = await import('../paste-box');
  const sb = await import('../schedule-builder');
  const nd = await import('../nightly-draft');
  const { STORAGE_KEYS } = await import('../storage-keys');
  const { chiefServices } = await import('../team-sync');
  const services = chiefServices([]);
  const onc = services.find((s) => s.name === 'UUMC GynOnc')!;
  const beeper = services.find((s) => /Beeper/.test(s.name))!;
  const master = {
    weeks: ['2027-01-04', '2027-01-11'], lastDay: '2027-01-17',
    people: [
      { name: 'Alder', pgy: 4, rotations: ['Onc', 'Onc'] },
      { name: 'Birch', pgy: 3, rotations: ['Onc', 'Onc'] },
      { name: 'Cedar', pgy: 1, rotations: ['Onc', 'Onc'] },
      { name: 'Dogwood', pgy: 4, rotations: ['UU Gyn', 'UU Gyn'] },
      { name: 'Fern', pgy: 2, rotations: ['IHC Gyn', 'UU Gyn'] },
    ],
    vacations: {}, call: [],
  } as unknown as import('../master-schedule').MasterSchedule;
  const ctx = { today: '2027-01-05', roster: [], master, services, service: onc };
  const kinds = (t: string) => pb.readPaste(t, ctx).map((p) => p.kind);

  // ── when a paste is more than a to-do ──
  assert.equal(pb.looksPasted('Call the coordinator fri\n'), false);
  assert.equal(pb.looksPasted('one\ntwo'), true);
  assert.equal(pb.looksPasted('Ada Fern <ada.fern@example.edu>'), true);
  assert.equal(pb.looksPasted('OR 2\tTLH'), true);

  // ── what it is ──
  assert.equal(kinds(coordinator)[0], 'conferences');
  assert.equal(kinds(weekly)[0], 'service');
  assert.deepEqual(kinds(epic), ['or']);
  assert.deepEqual(kinds('Ada Fern <ada.fern@example.edu>; Birch, Bo <bo.birch@example.edu>'), ['addresses']);
  assert.deepEqual(kinds('Buy milk\nand eggs'), [], 'nothing fits: say so');

  // ── an Epic list under a day heading is never read as a weekly email ──
  assert.deepEqual(kinds('Monday, 1/11\n' + epic), ['or']);
  assert.deepEqual(kinds('Monday, 1/11\nKFK OR 2\n0730 Doe, Jane 45 yo TLH, BS Dr. Quill'), ['or']);
  assert.deepEqual(kinds('Monday, 1/11\nKFK OR 2\n0730 DOE,JANE TLH, BS\n0900 ROE,MARY A Lsc BS'), ['or']);
  // …and one that could be either is offered both ways.
  assert.deepEqual([...kinds('Monday, 1/11\nKFK OR 2 (Zinnia): Fern\n0730: TLH, BS')].sort(), ['or', 'service']);

  // ── Outlook's "Last, First" ──
  assert.deepEqual(addressesFor(['Fern'], addressesIn('To: Fern, Ada <ada.fern@example.edu>; Birch, Bo K. <bo@example.edu>')), ['ada.fern@example.edu']);
  assert.equal(addressesIn('Fern, Ada <ada.fern@example.edu>; Birch, Bo K. <bo@example.edu>').Birch, 'bo@example.edu');

  // ── the week's email: which service, names not on the roster yet ──
  const w = pb.readPaste(weekly, ctx)[0];
  assert.ok(w.kind === 'service');
  assert.equal(w.service.name, beeper.name, 'the subject names the service');
  assert.deepEqual(w.week.unmatched, []);
  // (Looking a service up writes its default settings; nothing from the paste is saved.)
  assert.deepEqual([...store.keys()], [STORAGE_KEYS.SCHEDULE_ROTATION_CONFIGS], 'reading saves nothing');
  assert.deepEqual(pb.daysReplaced(w), []);
  pb.applyServiceWeek(w.service.name, w.week);
  const fern = sb.loadResidents().find((r) => r.name === 'Fern')!;
  assert.equal(fern.pgyLevel, 2, 'joined the roster with the class from the schedule');
  const mon = sb.loadDayPlan(sb.loadWeekSchedule(beeper.name, '2027-01-11'), '2027-01-11');
  assert.equal(mon.services?.Beeper.pagerId, fern.id);
  assert.deepEqual(mon.or[0].residentIds, [fern.id]);
  assert.deepEqual(addressesFor(['Fern', 'Chief'], JSON.parse(store.get(STORAGE_KEYS.ADDRESSES)!)), ['ada.fern@example.edu', 'Dogwood.Chief@example.edu']);
  assert.deepEqual(pb.daysReplaced(w), ['2027-01-11', '2027-01-12'], 'a second time would replace planned days');
  // She can say it is another service's.
  const asOnc = pb.readPaste(weekly, { ...ctx, service: onc }, onc)[0];
  assert.ok(asOnc.kind === 'service' && asOnc.service.name === onc.name);

  // ── Epic cases on a day with no plan yet ──
  for (const p of master.people) if (!sb.loadResidents().some((r) => r.name === p.name)) sb.addResident(p.name, p.pgy);
  const id = (n: string) => sb.loadResidents().find((r) => r.name === n)!.id;
  // Yesterday: a room that is not on today's list, and Quill's.
  sb.setDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), '2027-01-05', {
    clinic: [], services: { Onc: { attending: 'Zinnia', teamIds: [id('Alder')] } },
    or: [{ id: 'old', label: 'Sorrel OR', room: 'IMC OR 9', residentIds: [id('Alder')] }, { id: 'q', label: 'Quill OR', residentIds: [id('Birch'), id('Cedar')] }],
  });
  const or = pb.readPaste(epic, ctx)[0];
  assert.ok(or.kind === 'or');
  assert.equal(pb.dateIn(epic, '2027-01-05'), null);
  assert.equal(pb.dateIn('Schedule for Friday, January 8, 2027', '2027-01-05'), '2027-01-08');
  assert.equal(pb.dateIn('Jan 5 - Jan 8, 2027', '2027-01-04'), null, 'a range names no one day');
  assert.deepEqual(pb.weeksToFill('2026-12-26')[0], '2026-12-28', 'on a weekend, the coming week');
  assert.deepEqual(pb.weeksToFill('2026-12-30')[0], '2026-12-28');
  assert.deepEqual(pb.workdaysFrom('2027-01-06'), ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
  assert.equal(pb.dateIn('Schedule for 1/8/2027\nDoe, Jane 01/02/1980', '2027-01-05'), '2027-01-08', 'the schedule date, not a birth date');
  // A list with two days in it: both are named, so the page can stop before they land on one.
  const twoDays = pb.readPaste(`Wed 1/6/2027\n${epic}\nThu 1/7/2027\n${epic}`, ctx)[0];
  assert.ok(twoDays.kind === 'or');
  assert.deepEqual([twoDays.date, twoDays.days], [null, ['2027-01-06', '2027-01-07']]);
  assert.deepEqual(or.days, [], 'no date in the text');
  const oneDay = pb.readPaste(`Wed 1/6/2027\n${epic}`, ctx)[0];
  assert.ok(oneDay.kind === 'or');
  assert.deepEqual([oneDay.date, oneDay.days], ['2027-01-06', ['2027-01-06']]);
  // What the page has to ask or say before Add.
  assert.equal(pb.dayProblem([], '2027-01-06'), null);
  assert.equal(pb.dayProblem(['2027-01-06'], '2027-01-06'), null);
  assert.equal(pb.dayProblem(['2027-01-07'], '2027-01-06'), 'other');
  assert.equal(pb.dayProblem(['2027-01-06', '2027-01-07'], '2027-01-06'), 'several');
  const opts = { master, teams: [], today: '2027-01-05', withPatients: false };
  pb.applyOrCases(onc, '2027-01-06', or.cases, opts);
  const day = () => sb.loadDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), '2027-01-06');
  assert.deepEqual(day().or.map((b) => [b.label, b.room, b.cases?.length]), [['Reed OR', 'HCH OR 7', 1], ['Quill OR', 'KFK OR 02', 2]], "yesterday's room with no case today is gone");
  assert.deepEqual(day().or[1].residentIds, [id('Birch'), id('Cedar')], 'who was with Quill stays');
  assert.ok(day().or[0].residentIds.length > 0, 'the new room is staffed');
  assert.equal(day().services?.Onc.attending, 'Zinnia', 'the rest of the draft is saved too');
  assert.ok(!/Doe|Roe|Poe|Jane|1234567|7654321/.test(JSON.stringify([...store])), 'no patient anywhere in storage');
  assert.equal(store.get(STORAGE_KEYS.OR_PHI), undefined);

  // Twice is the same as once, and what she set by hand stays.
  sb.setDayPlan(sb.loadWeekSchedule(onc.name, '2027-01-04'), '2027-01-06', { ...day(), or: day().or.map((b, i) => (i ? { ...b, residentIds: [] } : b)) });
  const before = JSON.stringify(day());
  pb.applyOrCases(onc, '2027-01-06', or.cases, opts);
  assert.equal(JSON.stringify(day()), before);

  // Initials and MRN only when ticked, only in their own key, and then in the email.
  pb.applyOrCases(onc, '2027-01-06', or.cases, { ...opts, withPatients: true });
  assert.ok(store.get(STORAGE_KEYS.OR_PHI)!.includes('JD 1234567'));
  assert.ok(![...store].some(([k, v]) => k !== STORAGE_KEYS.OR_PHI && v.includes('1234567')));

  // A day nothing is known about still takes the cases.
  pb.applyOrCases(onc, '2027-06-01', or.cases, { ...opts, master: null });
  assert.equal(sb.loadDayPlan(sb.loadWeekSchedule(onc.name, '2027-05-31'), '2027-06-01').or.length, 2);
  assert.ok(nd.draftNight(onc, '2027-06-01', null, [])?.planned);

  console.log('paste-box ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
