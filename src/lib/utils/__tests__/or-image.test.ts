// Made-up patients, MRNs and surgeons only. Words are placed as a screenshot reader reports them.
import assert from 'node:assert/strict';
import { caseProblem, emptyCase, inkedStretches, readCases, toCases, UNREADABLE, type ImageWord } from '../or-image';
import { caseLine, scrubProcedure } from '../or-paste';

/** Text at x,y: 10 px a letter, letters 10 px tall. A trailing ~40 sets the confidence of a word. */
function put(x: number, y: number, text: string): ImageWord[] {
  let at = x;
  return text.split(' ').map((t) => {
    const [word, sure] = t.split('~');
    const w = { text: word, confidence: sure ? Number(sure) : 95, x0: at, y0: y, x1: at + word.length * 10, y1: y + 10 };
    at = w.x1 + 5;
    return w;
  });
}
const X = { room: 0, time: 150, patient: 250, mrn: 420, procedure: 550, surgeon: 1000 };
const row = (y: number, c: Partial<Record<keyof typeof X, string>>) => (Object.keys(c) as (keyof typeof X)[]).flatMap((k) => put(X[k], y, c[k]!));
const heading = row(0, { room: 'Room', time: 'Time', patient: 'Patient', mrn: 'MRN', procedure: 'Procedure', surgeon: 'Primary Surgeon' });
const doe = { room: 'KFK OR 02', time: '0730', patient: 'Doe, Jane A', mrn: '01234567', procedure: 'EXPLORATORY LAPAROTOMY, INTERVAL', surgeon: 'Quill, Anna, MD' };
const roe = { room: 'HCH OR 7', time: '1115', patient: 'Roe, Mary', mrn: '07654321', procedure: 'TVH, USLS', surgeon: 'Sage, Priya, DO' };

// Columns, a procedure over two lines, and nothing of the patient but initials and MRN.
const page = [...heading, ...row(30, doe), ...put(X.procedure, 44, 'DEBULKING'), ...row(74, roe)];
const two = readCases(page, page);
assert.deepEqual(two.map((c) => [c.room, c.time, c.surgeon, c.procedure, c.initials, c.mrn]), [
  ['KFK OR 02', '0730', 'Quill', 'EXPLORATORY LAPAROTOMY, INTERVAL DEBULKING', 'JD', '01234567'],
  ['HCH OR 7', '1115', 'Sage', 'TVH, USLS', 'MR', '07654321'],
]);
assert.ok(two.every((c) => Object.values(c.state).every((s) => s === 'ok')));
assert.ok(!/Doe|Jane|Roe|Mary/i.test(JSON.stringify(two)), 'a name never leaves the reader');

// Text in the middle of the row: procedure lines above and below the time.
const middle = [...heading, ...put(X.procedure, 20, 'ROBOTIC TLH,'), ...row(34, { ...doe, procedure: 'BSO,' }), ...put(X.procedure, 48, 'SLND'), ...row(90, roe)];
assert.deepEqual(readCases(middle, middle).map((c) => c.procedure), ['ROBOTIC TLH, BSO, SLND', 'TVH, USLS']);

// The two readings disagree on a digit: left blank, not guessed. An unsure word becomes [?].
const other = page.map((w) => (w.text === '01234567' ? { ...w, text: '01234667' } : w.text === '0730' ? { ...w, text: '0780' } : w.text === 'TVH,' ? { ...w, text: 'TYH,' } : w));
const differ = readCases(page.map((w) => (w.text === 'TVH,' ? { ...w, confidence: 30 } : w)), other);
assert.deepEqual([differ[0].mrn, differ[0].state.mrn, differ[0].time, differ[0].state.time], ['', 'unread', '', 'unread']);
assert.deepEqual([differ[1].procedure, differ[1].state.procedure], [`${UNREADABLE} USLS`, 'check']);
assert.match(caseProblem(differ[1])!, /Replace/);

// A letter read as a digit is put right but marked; a room unlike the others is marked.
const odd = [...heading, ...row(30, { ...doe, time: 'O730' }), ...row(60, { ...roe, room: 'KEK OR 05' }), ...row(90, { ...roe, room: 'KFK OR 05', time: '1300', mrn: '02345678' })];
const o = readCases(odd, odd);
assert.deepEqual([o[0].time, o[0].state.time, o[1].room, o[1].state.room], ['0730', 'check', 'KEK OR 05', 'check']);

// A row it could not see at all shows as an empty one, where the hole is.
const hole = [...heading, ...row(30, doe), ...row(55, roe), ...row(80, { ...roe, time: '1200' }), ...row(130, { ...roe, time: '1500' })];
const h = readCases(hole, hole);
assert.deepEqual(h.map((c) => c.time), ['0730', '1115', '1200', '', '1500']);
assert.equal(caseProblem(h[3]), 'Type the procedure, or remove this case.');

// "To follow" begins a case of its own.
const follow = [...heading, ...row(30, doe), ...put(X.time, 60, 'TF'), ...put(X.room, 60, 'KFK OR 02'), ...put(X.procedure, 60, 'LEEP')];
assert.deepEqual(readCases(follow, follow).map((c) => [c.time, c.procedure]), [['0730', 'EXPLORATORY LAPAROTOMY, INTERVAL'], ['', 'LEEP']]);

// No heading row, cases under a room line.
const list = [...put(0, 0, 'KFK OR 02'), ...put(20, 30, '0730 Doe, Jane (01234567) TLH, BSO - Quill, Anna, MD'), ...put(0, 60, 'HCH OR 7'), ...put(20, 90, '0745 Roe, Mary (07654321) VULVECTOMY - Sage, Priya, DO')];
assert.deepEqual(readCases(list, list).map((c) => [c.room, c.time, c.surgeon, c.procedure, c.initials, c.mrn]), [
  ['KFK OR 02', '0730', 'Quill', 'TLH, BSO', 'JD', '01234567'], ['HCH OR 7', '0745', 'Sage', 'VULVECTOMY', 'MR', '07654321'],
]);

// Her Epic columns (2026-12-26): room inside Status, right-aligned times beside it, age under the patient, department under the attending.
const H = { c1: 0, time: 75, status: 122, c2: 330, patient: 380, mrn: 620, notes: 720, procedure: 850, provider: 1250 };
const at = (y: number, c: Partial<Record<keyof typeof H, string>>) => (Object.keys(c) as (keyof typeof H)[]).flatMap((k) => put(H[k], y, c[k]!));
const hers = (rows: ImageWord[]) => [...at(0, { c1: 'C…', time: 'Time', status: 'Status', c2: 'C…', patient: 'Patient', mrn: 'MRN', notes: 'Notes', procedure: 'Procedure', provider: 'Provider/Dep…' }), ...rows];
const rows = [
  ...put(47, 30, '7:30 AM'), ...at(30, { status: 'Scheduled', patient: 'Doe, Jane A', mrn: '01234567', procedure: 'HYSTERECTOMY, TOTAL,', provider: 'Quill, Anna M, MD' }),
  ...at(44, { status: 'KFK OR 02', patient: '45 y.o. / F', procedure: 'LAPAROSCOPIC', provider: 'KFK MAIN OR' }),
  ...put(37, 80, '11:15 AM'), ...at(80, { status: 'Canceled', patient: 'Roe, Mary', mrn: '07654321', notes: 'NPO', procedure: 'LAPARO…', provider: 'Sage, Pri…' }), ...at(94, { status: 'HCH OR 7', patient: '62 y.o. / F' }),
];
const epic = readCases(hers(rows), hers(rows));
assert.deepEqual(epic.map((c) => [c.room, c.time, c.surgeon, c.procedure, c.initials, c.mrn, !!c.cut, !!c.canceled]), [
  ['KFK OR 02', '7:30 AM', 'Quill', 'HYSTERECTOMY, TOTAL, LAPAROSCOPIC', 'JD', '01234567', false, false],
  ['HCH OR 7', '11:15 AM', 'Sage', 'LAPARO…', 'MR', '07654321', true, true],
]);
assert.equal(epic[1].state.procedure, 'check', 'a cut-off procedure is never shown as complete');

// A short time ends well left of the "Time" heading, and its PM too; "l&D" is I&D.
const short = [...put(18, 120, '1:15 PM').map((w) => ({ ...w })), ...at(120, { status: 'Scheduled', patient: 'Poe, Ann', mrn: '02345678', procedure: '1&D VULVAR ABSCESS', provider: 'Quill, Anna M, MD' }), ...at(134, { status: 'KFK OR 02', patient: '30 y.o. / F' })];
const early = readCases(hers([...rows, ...short]), hers([...rows, ...short]))[2];
assert.deepEqual([early.time, early.procedure], ['1:15 PM', 'I&D VULVAR ABSCESS']);

// A surgeon one letter off is put right from her plans, to check; two who fit are left as read.
const quil = hers(rows).map((w) => (w.text === 'Quill,' ? { ...w, text: 'Quil,' } : w));
assert.deepEqual([readCases(quil, quil, ['Quill', 'Sage'])[0]].map((c) => [c.surgeon, c.state.surgeon]), [['Quill', 'check']]);
assert.equal(readCases(quil, quil, ['Quill', 'Quilt'])[0].surgeon, 'Quil');

// A time that lost its AM or PM is marked.
const lost = hers(rows).filter((w) => !(w.text === 'AM' && w.y0 === 80));
assert.deepEqual(readCases(lost, lost).map((c) => c.state.time), ['ok', 'check']);

// The same list without its heading row: columns from what is in them.
const bare = readCases(rows, rows);
assert.deepEqual(bare.map((c) => [c.room, c.time, c.surgeon, c.initials]), [['KFK OR 02', '7:30 AM', 'Quill', 'JD'], ['HCH OR 7', '11:15 AM', 'Sage', 'MR']]);

assert.deepEqual(readCases([], []), []);
assert.deepEqual(readCases(put(0, 0, 'Printed 12/28/2026 at noon'), []), []);

// What she adds: patient tags only when asked, and a name typed into a procedure is taken out.
const typed = { ...emptyCase('KFK OR 1'), procedure: 'DOE,JANE TLH', initials: 'jd', mrn: '1234567' };
assert.deepEqual(toCases([typed], false).map((c) => ({ line: caseLine(c), mrn: c.mrn, initials: c.initials })), [{ line: 'TLH', mrn: undefined, initials: undefined }]);
assert.equal(toCases([typed], true)[0].initials, 'JD');
assert.match(caseProblem(typed)!, /DOE,JANE.*person's name/, 'she is told, not silently corrected');
assert.equal(caseProblem({ ...typed, procedure: 'TLH' }), null);
assert.match(caseProblem({ ...typed, mrn: '12345' })!, /MRN/);
assert.match(caseProblem({ ...typed, time: '9999' })!, /time/);

// These used to lose words in a text paste too: taken for a patient's name.
for (const keep of ['EXPLORATORY LAPAROTOMY, INTERVAL DEBULKING', 'VULVECTOMY, SKINNING', 'COLPOCLEISIS, PERINEORRHAPHY']) assert.equal(scrubProcedure(keep), keep);

// Only stretches with nothing drawn in them are folded away, whatever was read.
{
  const width = 300, height = 10;
  const picture = (ink: number[], grey = 0) => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let x = 0; x < width; x++) data.fill(200, (5 * width + x) * 4, (5 * width + x) * 4 + 3); // a line between rows
    for (const x of ink) data.fill(grey, (2 * width + x) * 4, (2 * width + x) * 4 + 3);
    return data;
  };
  const shown = (ink: number[], grey?: number) => inkedStretches(picture(ink, grey), width, height, 5);
  assert.deepEqual(shown([]), [{ x0: 0, x1: 300 }], 'a blank picture stays whole');
  assert.deepEqual(shown([50, 60, 200]), [{ x0: 45, x1: 66 }, { x0: 195, x1: 206 }]);
  for (const ink of [[0], [299], [3, 150, 297], [40, 52, 64]]) {
    const parts = shown(ink);
    for (const x of ink) assert.ok(parts.some((p) => x >= p.x0 && x < p.x1), `ink at ${x} is shown`);
    parts.forEach((p, i) => assert.ok(p.x0 >= 0 && p.x1 <= width && p.x0 < p.x1 && (i === 0 || p.x0 >= parts[i - 1].x1), 'in order, no overlap'));
  }
  assert.ok(shown([150], 240).some((p) => p.x0 > 100 && p.x1 < 200), 'pale grey counts');
}
console.log('or-image ok');
