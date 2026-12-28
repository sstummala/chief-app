// Made-up patients, MRNs and surgeons only.
import assert from 'node:assert/strict';
import { addCases, caseLine, eraseOldPhiOnReturn, parseOrPaste, purgeOldPhi, scrubProcedure, withPhi } from '../or-paste';
import { keepKey } from '../backup';
import { STORAGE_KEYS } from '../storage-keys';

// Tab-separated rows, as a grid copies.
const grid = [
  'Room\tTime\tPatient\tMRN\tProcedure\tSurgeon',
  'KFK OR 02\t07:30\tDoe, Jane\t1234567\tTLH, BS, cystoscopy\tQuill, Anna, MD',
  'KFK OR 02\t11:00\tRoe, Mary A\t7654321\tRobotic TLH, BSO, SLND\tQuill, Anna, MD',
  'HCH OR 7\t0920\tPoe, Lily\t2345678\tXL, interval debulk\tDr. Reed',
].join('\n');
const g = parseOrPaste(grid);
assert.equal(g.length, 3);
assert.deepEqual(g[0], { room: 'KFK OR 02', surgeon: 'Quill', time: '07:30', procedure: 'TLH, BS, cystoscopy', initials: 'JD', mrn: '1234567' });
assert.equal(g[1].initials, 'MR');
assert.deepEqual([g[2].room, g[2].surgeon, g[2].time], ['HCH OR 7', 'Reed', '0920']);

// Plain lines under a room heading.
const lines = parseOrPaste('Area E OR 5\n0730 Doe, Jane 1234567 Hysteroscopy, D&C Dr. Sage\n0900 Lsc BS Dr. Sage');
assert.deepEqual(lines.map((c) => [c.room, c.time, c.procedure, c.initials, c.mrn, c.surgeon]), [
  ['Area E OR 5', '0730', 'Hysteroscopy, D&C', 'JD', '1234567', 'Sage'],
  ['Area E OR 5', '0900', 'Lsc BS', undefined, undefined, 'Sage'],
]);

// What is saved never carries the patient.
for (const c of [...g, ...lines]) {
  const saved = caseLine(c);
  assert.ok(!/\d{7}/.test(saved) && !/Doe|Roe|Poe|Jane|Mary|Lily/.test(saved), saved);
}
assert.equal(scrubProcedure('Doe, Jane 45 yo F MRN 1234567 01/02/1980 TLH'), 'TLH');

// Initials + MRN go into the email only when that day is switched on.
const store = { tags: { '2027-01-05': { 'kfk or 2|07:30 TLH, BS, cystoscopy': 'JD 1234567' } }, include: { '2027-01-05': true } };
const email = 'OR:\n  KFK OR 02 (Quill): Chief\n    07:30 TLH, BS, cystoscopy';
assert.ok(withPhi(email, '2027-01-05', store).endsWith('07:30 TLH, BS, cystoscopy — JD 1234567'));
assert.equal(withPhi(email, '2027-01-05', { ...store, include: {} }), email);
// Cleared once the week is over; never in a backup.
assert.deepEqual(purgeOldPhi(store, '2027-01-12'), { tags: {}, include: {} });
assert.deepEqual(purgeOldPhi(store, '2027-01-08').tags, store.tags);
assert.equal(keepKey(STORAGE_KEYS.OR_PHI), false);
assert.equal(keepKey('chief-or-phi-v2'), false);
assert.equal(keepKey('chief-todos-v1'), true);
// Names in capitals, as Epic often prints them; procedures in capitals are kept.
assert.equal(scrubProcedure('DOE,JANE A TLH, BSO'), 'TLH, BSO');
for (const keep of ['TLH, BSO, SLND, PALND', 'HYSTERECTOMY, TOTAL LAPAROSCOPIC', 'BS, LOA, HIPEC', 'SLND, OMENTECTOMY']) assert.equal(scrubProcedure(keep), keep);
assert.equal(parseOrPaste('KFK OR 2\n0730 DOE,JANE 1234567 TLH, BS')[0].initials, 'JD');

// The same room written two ways, and the same case written two ways, are one.
const merged = addCases(
  [{ id: 'z', label: 'Zinnia OR', room: 'KFK OR 2', residentIds: ['f'], cases: ['0730: TLH, BS'] }],
  [{ room: 'KFK OR 02', time: '07:30', procedure: 'TLH, BS, cystoscopy' }, { room: 'KFK OR 02', time: '11:00', procedure: 'Dx lsc' }],
);
assert.deepEqual(merged.map((b) => [b.room, b.residentIds, b.cases]), [['KFK OR 2', ['f'], ['07:30 TLH, BS, cystoscopy', '11:00 Dx lsc']]]);
console.log('or-paste ok');

// Opening the app on any page erases last week's initials and MRNs, not only Nightly email (2026-12-27).
{
  const kept = new Map<string, string>([[STORAGE_KEYS.OR_PHI, JSON.stringify(store)]]);
  const page = new EventTarget();
  Object.assign(globalThis, {
    window: page,
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  });
  let today = '2027-01-08';
  const stop = eraseOldPhiOnReturn(() => today);
  assert.ok(kept.has(STORAGE_KEYS.OR_PHI), 'kept for its own week');
  today = '2027-01-11';
  page.dispatchEvent(new Event('focus'));
  assert.equal(kept.has(STORAGE_KEYS.OR_PHI), false, 'gone the next Monday, on coming back to a page left open');
  stop();
}
