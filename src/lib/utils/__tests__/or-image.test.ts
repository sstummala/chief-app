// Made-up patients, MRNs and surgeons only. Words are placed as a screenshot reader reports them.
import assert from 'node:assert/strict';
import { caseProblem, emptyCase, gridOf, inkedStretches, readCases, rowBreaks, toCases, UNREADABLE, type ImageWord } from '../or-image';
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

// ── Fifth review ──
// A first name read alone, its surname missed, is never shown as sure, and takes the surname another row gives it.
const doctors = (...bys: string[]) => { const p = [...heading, ...bys.flatMap((surgeon, i) => row(30 + i * 40, { ...doe, time: `0${7 + i}30`, surgeon }))]; return readCases(p, p); };
const nina = doctors('Petrov, Nina, MD', 'Nina, MD', 'Petrov, Nina, MD', 'OR');
assert.deepEqual(nina.map((c) => [c.surgeon, c.state.surgeon]), [['Petrov', 'ok'], ['Petrov', 'check'], ['Petrov', 'ok'], ['OR', 'check']]);
assert.deepEqual(doctors('Nina, MD', 'Simon, MD').map((c) => c.state.surgeon), ['check', 'check']);
assert.deepEqual(doctors('Quill', 'Sage').map((c) => c.state.surgeon), ['ok', 'ok'], 'a list of surnames only is fine');
assert.deepEqual(doctors('Anna Quill, MD', 'Colin R Marsh, MD').map((c) => [c.surgeon, c.state.surgeon]), [['Quill', 'ok'], ['Marsh', 'ok']]);
// A surgeon's name that landed in a case name is marked.
const strayed = [...heading, ...row(30, { ...doe, procedure: 'HYSTERECTOMY, Quill, TOTAL' }), ...row(70, roe)];
assert.equal(readCases(strayed, strayed)[0].state.procedure, 'check');
// "In Room KFK OR 1" and "In OR KFK OR 1" are KFK OR 1.
for (const [status, want] of [['In Room KFK OR 1', 'KFK OR 1'], ['In OR KFK OR 1', 'KFK OR 1'], ['In Room IMC OR 11', 'IMC OR 11'], ['In Recovery HCH OR 07', 'HCH OR 07'], ['Scheduled Area E OR 4', 'Area E OR 4']]) {
  const S = { status: 0, time: 230, patient: 330, mrn: 500, procedure: 620, surgeon: 1000 };
  const line = (y: number, c: Record<string, string>) => Object.entries(c).flatMap(([k, t]) => put(S[k as keyof typeof S], y, t));
  const p = [...line(0, { status: 'Status', time: 'Time', patient: 'Patient', mrn: 'MRN', procedure: 'Procedure', surgeon: 'Provider' }),
    ...line(30, { status, time: '0730', patient: doe.patient, mrn: doe.mrn, procedure: 'LEEP', surgeon: doe.surgeon }), ...line(70, { status, time: '0930', patient: roe.patient, mrn: roe.mrn, procedure: 'LEEP', surgeon: doe.surgeon })];
  assert.deepEqual(readCases(p, p).map((c) => c.room), [want, want], status);
}
// Two hospitals one look-alike letter apart: neither is sure, unless her plans have it.
const kek = [...heading, ...['KEK OR 1', 'KEK OR 2', 'KFK OR 3'].flatMap((room, i) => row(30 + i * 40, { ...doe, room }))];
assert.deepEqual(readCases(kek, kek).map((c) => c.state.room), ['check', 'check', 'check']);
assert.deepEqual(readCases(kek, kek, [], ['KFK']).map((c) => c.state.room), ['check', 'check', 'ok']);
// Two patients in one row are said to be maybe two cases.
const merged = [...heading, ...row(30, doe), ...put(X.patient, 44, 'Poe, Lily'), ...row(90, roe)];
assert.deepEqual(readCases(merged, merged).map((c) => !!c.twoCases), [true, false]);

// The line between two rows, thin or only a change of background, tells them apart when cells are centered and wrapped.
const paint = (shades: number[]) => { const d: number[] = []; for (const s of shades) for (let x = 0; x < 20; x++) d.push(...(x < 4 ? [0, 0, 0] : [s, s, s]), 255); return d; };
const shades = [...Array(10).fill(255), 227, ...Array(9).fill(255), ...Array(10).fill(248)];
assert.deepEqual(rowBreaks(paint(shades), 20, 30), [11, 20]);
assert.deepEqual(rowBreaks(paint(Array(30).fill(255)), 20, 30), []);
const tall = (y: number, c: typeof doe, name: string[]) => [...row(y, { time: c.time, mrn: c.mrn }), ...put(X.room, y, c.room), ...put(X.patient, y, c.patient), ...put(X.surgeon, y, c.surgeon), ...name.flatMap((n, i) => put(X.procedure, y - (name.length - 1) * 7 + i * 14, n))];
const long = ['EXPLORATORY LAPAROTOMY,', 'OMENTECTOMY,', 'DEBULKING,', 'POSSIBLE', 'BOWEL', 'RESECTION'];
const centered = [...heading, ...tall(65, doe, long), ...tall(145, roe, long.slice(0, 5)), ...tall(200, { ...doe, time: '1300' }, ['REPAIR, WOUND', 'DEHISCENCE'])];
assert.deepEqual(readCases(centered, centered, [], [], [20, 110, 183, 220]).map((c) => [c.time, c.procedure]), [['0730', long.join(' ')], ['1115', long.slice(0, 5).join(' ')], ['1300', 'REPAIR, WOUND DEHISCENCE']]);
// Lines that don't fit the rows (one under every line of text) are not used.
assert.equal(readCases(page, page, [], [], [12, 42, 58, 90]).length, 2);
// A long word that runs into the next column may have lost its end.
const clipped = [...heading, ...row(30, { ...doe, procedure: 'SACRAL' }), ...put(X.procedure, 44, 'NEUROMODULATIONNEUROMODULATIONNEUROMODULATIO'), ...row(74, roe)];
assert.deepEqual(readCases(clipped, clipped).map((c) => c.state.procedure), ['check', 'ok']);
// Print no word was read from: the name says a word is missing, and an OR cell with something unread is to check.
const gap1 = [...heading, ...row(30, { ...doe, procedure: 'INTERVAL' }), ...put(X.procedure, 58, 'WITH HIPEC'), ...row(90, roe)];
const lostWord = readCases(gap1, gap1, [], [], [], [{ x0: X.procedure, x1: 640, y0: 44, y1: 54 }, { x0: 100, x1: 110, y0: 90, y1: 100 }]);
assert.deepEqual(lostWord.map((c) => [c.procedure, c.state.procedure, c.state.room]), [['INTERVAL [?] WITH HIPEC', 'check', 'ok'], ['TVH, USLS', 'ok', 'check']]);

// ── Ninth review ──
// "OR 11" read as "ORM" is OR 11 to check, and an OR nobody could read stays blank: never the one of the row above.
{
  const rooms = (third: string) => { const p = [...heading, ...row(30, doe), ...row(74, roe), ...row(118, { ...doe, room: third, mrn: '01234568' })]; return readCases(p, p); };
  assert.deepEqual([rooms('KFK ORM')[2].room, rooms('KFK ORM')[2].state.room], ['KFK OR 11', 'check']);
  const blankRoom = [...heading, ...row(30, doe), ...row(74, roe), ...row(118, { ...doe, room: '', mrn: '01234568' })];
  assert.deepEqual(readCases(blankRoom, blankRoom).map((c) => [c.room, c.state.room]).at(2), ['', 'unread']);
  // A list that prints each OR once, on its first row, still carries it down, to check.
  const once = [...heading, ...row(30, doe), ...row(74, { ...roe, room: '' }), ...row(118, { ...doe, room: '', mrn: '01234568' })];
  assert.deepEqual(readCases(once, once).map((c) => c.room), ['KFK OR 02', 'KFK OR 02', 'KFK OR 02']);
}
// A name sliced off against the next column: the attending is cut from it.
{
  const glued = [...heading, ...row(30, doe), ...row(74, { ...roe, procedure: '', surgeon: '' }), ...put(X.procedure, 74, 'CYSTECTOMY, OVARIAN,'), { text: 'LAPARCMbeki,', confidence: 90, x0: 930, y0: 74, x1: 1050, y1: 84 }, ...put(1055, 74, 'Thandi, MD')];
  const [, c] = readCases(glued, glued);
  assert.deepEqual([c.procedure, c.surgeon, c.state.procedure], ['CYSTECTOMY, OVARIAN, LAPARC', 'Mbeki', 'check']);
}

// ── Tenth review ── "Phase II" above or beside the OR stays out of it.
{
  const Y = { ...X, status: 0 };
  const h = [...put(0, 0, 'Status'), ...row(0, { time: 'Time', patient: 'Patient', mrn: 'MRN', procedure: 'Procedure', surgeon: 'Provider' })];
  const under = (y: number, status: string) => [...put(Y.status, y, status), ...put(Y.status, y + 13, 'HCH OR 09'), ...row(y, { ...roe, room: '' })];
  for (const status of ['Phase II', 'Phase Il', 'Phase l', 'Phasell', 'Closing', 'In Room']) {
    const p = [...h, ...under(30, status), ...under(80, 'Scheduled')];
    assert.deepEqual(readCases(p, p).map((c) => [c.room, c.state.room]), [['HCH OR 09', 'ok'], ['HCH OR 09', 'ok']], status);
  }
}

// ── Eleventh review ── Rows told apart by shading, cells centered: the last one keeps its first lines.
{
  const tall = (y: number, c: typeof doe, lines: string[]) => [...row(y, { ...c, procedure: '' }).filter((w) => w.text), ...lines.flatMap((t, i) => put(X.procedure, y - 21 + i * 14, t))];
  const p = [...heading, ...tall(50, doe, ['EXAM UNDER', 'ANESTHESIA,', 'CYSTOSCOPY,', 'PROCTOSCOPY']), ...tall(120, roe, ['HYSTEROSCOPY,', 'D&C']), ...tall(190, { ...doe, mrn: '01234568' }, ['EXCISION,', 'ENDOMETRIOSIS,', 'LAPAROSCOPIC,', 'WITH LYSIS'])];
  const got = readCases(p, p, [], [], [20, 90, 160]);
  assert.deepEqual(got.map((c) => c.procedure), ['EXAM UNDER ANESTHESIA, CYSTOSCOPY, PROCTOSCOPY', 'HYSTEROSCOPY, D&C', 'EXCISION, ENDOMETRIOSIS, LAPAROSCOPIC, WITH LYSIS']);
  assert.ok(got[2].row!.y0 <= 169 && got[2].row!.y0 >= got[1].band!.y1, 'the strip shows the whole row');
  // The last row's time and record number half a line apart are still one case.
  const uneven = p.map((w) => (w.text === '01234568' ? { ...w, y0: w.y0 + 7, y1: w.y1 + 7 } : w));
  assert.deepEqual(readCases(uneven, uneven, [], [], [20, 90, 160]).map((c) => c.procedure), got.map((c) => c.procedure));
  // With no breaks seen at all, a line that found no case marks the one beside it.
  const loose = [...heading, ...tall(50, doe, ['EXAM UNDER', 'ANESTHESIA,']), ...tall(190, roe, ['EXCISION,', 'ENDOMETRIOSIS'])];
  for (const c of readCases(loose, loose)) assert.ok(c.state.procedure === 'check' || /^(EXAM UNDER|EXCISION)/.test(c.procedure));
  // "OR 02" where the others name the hospital: put back when one room fits, and always to check.
  const bare = [...heading, ...row(30, doe), ...row(74, roe), ...row(118, { ...doe, room: 'OR 02', mrn: '01234568' })];
  assert.deepEqual(readCases(bare, bare).map((c) => [c.room, c.state.room]).at(2), ['KFK OR 02', 'check']);
}

// The colon of "7:15" read as a 1: there is only one time it can be, and it is still marked.
{
  const p = [...heading, ...row(30, { ...doe, time: '7115 AM' }), ...row(74, { ...roe, time: '11:15 AM' })];
  assert.deepEqual(readCases(p, p).map((c) => [c.time, c.state.time]), [['7:15 AM', 'check'], ['11:15 AM', 'ok']]);
  // Only the M is under the next column: not worth a mark. Another digit is.
  const cut = (t: string) => [...heading, ...row(30, { ...doe, time: t }), ...row(74, roe)];
  assert.deepEqual([['10:35 AN', '10:35 Al'], ['10:35 AN', '10:38 Al'], ['12:05 Ph', '12:05 PN']].map(([a, b]) => { const c = readCases(cut(a), cut(b))[0]; return [c.time, c.state.time]; }), [['10:35 AM', 'ok'], ['', 'unread'], ['12:05 PM', 'ok']]);
  const q = [...heading, ...row(30, { ...doe, time: '7:15 AM' }), ...row(74, { ...roe, time: '11:15 AM' })];
  assert.deepEqual(readCases(q, p).map((c) => [c.time, c.state.time]), [['7:15 AM', 'check'], ['11:15 AM', 'ok']]);
}

// "Iqbal" as the reader sees it: Iqbal when her plans know them, else hers to check. A name cut short takes the one person it fits.
{
  const p = [...heading, ...row(30, { ...doe, surgeon: 'Igbal, Sana, MD' }), ...row(74, { ...roe, surgeon: 'lqbal, Sana, MD' })];
  assert.deepEqual(readCases(p, p, ['Iqbal']).map((c) => [c.surgeon, c.state.surgeon]), [['Iqbal', 'ok'], ['Iqbal', 'ok']]);
  assert.ok(readCases(p, p).every((c) => c.state.surgeon === 'check'));
  const cut = [...heading, ...row(30, { ...doe, surgeon: 'Fairban…' }), ...put(X.surgeon, 44, 'IMC OP…'), ...row(80, { ...roe, surgeon: 'Fairban…' }), ...put(X.surgeon, 94, 'IMC OP…')];
  assert.deepEqual(readCases(cut, cut, ['Fairbanks', 'Ng']).map((c) => [c.surgeon, c.state.surgeon]), [['Fairbanks', 'check'], ['Fairbanks', 'check']]);
  const shrunk = [...row(0, { room: 'Room', time: 'Time', patient: 'Patient', mrn: 'MRN', procedure: 'Procedure', surgeon: 'Provi…' }), ...row(30, doe), ...row(74, roe)];
  assert.deepEqual(readCases(shrunk, shrunk).map((c) => c.surgeon), ['Quill', 'Sage']);
}

// ── Twelfth review ── The hospital on the line above its OR, in a narrow Status column.
{
  const wrapped = (y: number, status: string, place: string, or: string) => [...put(47, y + 13, '7:30 AM'), ...at(y, { status }), ...at(y + 13, { status: place, patient: 'Doe, Jane A', mrn: '01234567', procedure: 'HYSTERECTOMY, TOTAL', provider: 'Quill, Anna M, MD' }), ...at(y + 26, { status: or })];
  for (const [status, place] of [['Scheduled', 'KFK'], ['Phase II', 'HCH'], ['Closing', 'Area E']]) {
    const p = hers([...wrapped(30, status, place, 'OR 03'), ...wrapped(110, status, place, 'OR 12')]);
    assert.deepEqual(readCases(p, p).map((c) => [c.room, c.state.room]), [[`${place} OR 03`, 'ok'], [`${place} OR 12`, 'ok']], place);
  }
  // A record number that runs up to the next column can have lost a digit there.
  const edge = hers([...put(47, 30, '7:30 AM'), ...at(30, { status: 'KFK OR 02', patient: 'Doe, Jane A', procedure: 'LEEP, CERVIX', provider: 'Quill, Anna M, MD' }), ...put(H.notes - 83, 30, '01234567')]);
  assert.equal(readCases(edge, edge)[0].state.mrn, 'check');
  // No hospital on any row, and her plans name one: to check, never as if it were whole.
  const bare = [...heading, ...row(30, { ...doe, room: 'OR 03' }), ...row(74, { ...roe, room: 'OR 05' })];
  assert.deepEqual(readCases(bare, bare, [], ['KFK']).map((c) => [c.room, c.state.room]), [['OR 03', 'check'], ['OR 05', 'check']]);
  // Half of the day under the next column: filled in, and hers to check.
  const half = [...heading, ...row(30, { ...doe, time: '12:40' }), ...row(74, { ...roe, time: '11:15 AM' }), ...row(118, { ...doe, time: '11:45' })];
  assert.deepEqual(readCases(half, half).map((c) => [c.time, c.state.time]), [['12:40 PM', 'check'], ['11:15 AM', 'ok'], ['11:45 AM', 'check']]);
}

// ── Thirteenth review ── The rows and columns of a ruled list, and a row whose time and number were not read is still a case.
{
  const p = [...heading, ...row(30, doe), ...row(74, { ...roe, time: '', mrn: '' }), ...row(118, { ...doe, time: '', mrn: '' })];
  const lines = [20, 60, 104, 140];
  assert.deepEqual(gridOf(p, lines, 142)?.rows, [{ y0: 20, y1: 60 }, { y0: 60, y1: 104 }, { y0: 104, y1: 140 }]);
  assert.equal(gridOf(p, [], 142), null);
  const got = readCases(p, p, [], [], lines);
  assert.deepEqual(got.map((c) => [c.surgeon, c.time, c.state.time]), [['Quill', '0730', 'ok'], ['Sage', '', 'unread'], ['Quill', '', 'unread']]);
}
{
  const p = [...heading, ...row(30, { ...doe, procedure: '1&d vulvar abscess' })];
  assert.equal(readCases(p, p)[0].procedure, 'I&d vulvar abscess');
}

// ── Fourteenth review ── A screenshot that ends in the middle of its last row: what is left of the name is not shown as the whole of it.
{
  const p = [...heading, ...row(30, { ...doe, procedure: 'CYSTOSCOPY' }), ...row(74, { ...roe, procedure: 'ROBOTIC EXCISION,' }), ...put(X.procedure, 88, 'LEFT')];
  const lines = [20, 60];
  const whole = readCases(p, p, [], [], lines, [], { bottom: 130, sliced: [] }).at(-1)!;
  assert.deepEqual([whole.procedure, whole.state.procedure, whole.endsPicture], ['ROBOTIC EXCISION, LEFT', 'ok', undefined]);
  // Half a line of letters at the edge, in the Procedure column and under the attending.
  const sliced = [X.procedure, X.surgeon].map((x) => ({ x0: x - 10, x1: x + 70, y0: 102, y1: 107 }));
  const part = readCases(p, p, [], [], lines, [], { bottom: 107, sliced }).at(-1)!;
  assert.deepEqual([part.state.procedure, part.maybeCut, part.endsPicture, part.state.surgeon], ['check', true, true, 'ok']);
  // The edge falls right between two lines of the name: nothing is sliced, and it can still go on.
  const between = readCases(p, p, [], [], lines, [], { bottom: 100, sliced: [] });
  assert.deepEqual(between.map((c) => c.state.procedure), ['ok', 'check']);
  // A line closes the row there: it is whole.
  assert.equal(readCases(p, p, [], [], [...lines, 100], [], { bottom: 101, sliced: [] }).at(-1)!.state.procedure, 'ok');
}
{
  // Both readers saw "dé&c": put right. Letters no case name has are hers to check, also when both agree.
  const named = (procedure: string) => { const p = [...heading, ...row(30, { ...doe, procedure })]; const c = readCases(p, p)[0]; return [c.procedure, c.state.procedure]; };
  assert.deepEqual(named('Hysteroscopy, dé&c, polypectomy'), ['Hysteroscopy, d&c, polypectomy', 'ok']);
  assert.deepEqual(named('HYSTEROSCOPY, O&C'), ['HYSTEROSCOPY, O&C', 'check']);
  assert.deepEqual(named('BIOPSY, VÚLVA'), ['BIOPSY, VÚLVA', 'check']);
}

// ── Fifteenth review ── Print that runs right up to the next column can be sliced there: the number, the OR and the attending are hers to check.
{
  const p = [...heading, ...row(30, doe), ...row(74, { ...roe, surgeon: 'Sage' })];
  const lines = [20, 60];
  const states = (atEdge: { x0: number; x1: number; y0: number; y1: number }[]) => readCases(p, p, [], [], lines, [], { bottom: 130, sliced: [], atEdge }).map((c) => [c.state.mrn, c.state.room, c.state.procedure]);
  assert.deepEqual(states([]), [['ok', 'ok', 'ok'], ['ok', 'ok', 'ok']]);
  assert.deepEqual(states([{ x0: X.procedure - 12, x1: X.procedure - 4, y0: 30, y1: 40 }]), [['check', 'ok', 'ok'], ['ok', 'ok', 'ok']]);
  assert.deepEqual(states([{ x0: X.time - 12, x1: X.time - 4, y0: 74, y1: 84 }]), [['ok', 'ok', 'ok'], ['ok', 'check', 'ok']]);
}
{
  const by = (...surgeons: [string, string][]) => { const p = [...heading, ...surgeons.flatMap(([name, under], i) => [...row(30 + i * 44, { ...doe, time: `0${7 + i}30`, surgeon: name }), ...put(X.surgeon, 44 + i * 44, under)])]; return readCases(p, p, [], [], [20, ...surgeons.map((_, i) => 60 + i * 44)]).map((c) => [c.surgeon, c.state.surgeon]); };
  // The comma is there: the surname is whole.
  assert.deepEqual(by(['Lindgren, …', 'UH MAIN …'], ['D\'Angelo, …', 'UH MAIN …']), [['Lindgren', 'ok'], ["D'Angelo", 'ok']]);
  // Sliced before the comma: never whole, and the department under it is nobody.
  const sliced = by(['Strombe', 'HCH OP'], ['Fenwick', 'HCH OR']);
  assert.ok(sliced.every(([name, state]) => state === 'check' && !/^o[pfr]\b/i.test(name)), JSON.stringify(sliced));
}

// ── Sixteenth review ── An OR read alike twice with no confidence is right when the list has it elsewhere, read well.
{
  const faintly = (p: ImageWord[], y: number) => p.map((w) => (w.y0 === y && w.x0 < X.time && !/\d/.test(w.text) ? { ...w, confidence: 0 } : w));
  const p = [...heading, ...row(30, doe), ...row(74, { ...roe, room: 'KFK OR 02' }), ...row(118, { ...roe, time: '1300', room: 'LDS OR 5' })];
  const f = faintly(faintly(p, 74), 118);
  assert.deepEqual(readCases(f, f).map((c) => c.state.room), ['ok', 'ok', 'check']);
}

// ── Seventeenth review ── A case of which only a sliver shows is an empty row to fill in or take out, never left out.
{
  const p = [...heading, ...row(30, doe), ...row(74, roe), ...row(118, { ...doe, time: '1300', mrn: '02345678' })];
  const sliver = [X.time, X.patient, X.surgeon].map((x) => ({ x0: x - 10, x1: x + 60, y0: 162, y1: 166 }));
  const upTo = (breaks: number[], sliced: typeof sliver) => readCases(p, p, [], [], breaks, [], { bottom: 166, sliced });
  for (const breaks of [[20, 64, 108, 152], []]) {
    const got = upTo(breaks, sliver);
    assert.deepEqual([got.length, got[3]?.procedure, got[3]?.time, got[3]?.endsPicture], [4, '', '', true], breaks.length ? 'with lines' : 'without lines');
    assert.ok(caseProblem(got[3]), 'it cannot be added empty');
    assert.equal(got[2].procedure, 'EXPLORATORY LAPAROTOMY, INTERVAL');
    if (breaks.length) assert.ok(Object.values(got[2].state).every((s) => s === 'ok'), 'the case above is whole');
    // A page number in one place is no case.
    assert.equal(upTo(breaks, sliver.slice(0, 1)).length, 3);
  }
}
{
  // Scrolled half under the heading: the first case can begin above what shows.
  const lines = [15, 59, 103, 147];
  const at = (y: number, first = doe as Partial<typeof doe>) => { const p = [...heading, ...row(y, first), ...row(74, roe), ...row(118, { ...doe, time: '1300', mrn: '02345678' })]; return readCases(p, p, [], [], lines); };
  assert.deepEqual([at(30)[0].startsHidden, at(30)[0].state.procedure], [undefined, 'ok']);
  assert.deepEqual([at(17)[0].startsHidden, at(17)[0].state.procedure, at(17)[0].state.initials], [true, 'check', 'check']);
  assert.equal(at(30, { room: 'KFK OR 02', procedure: 'DEBULKING', surgeon: 'Quill, Anna, MD' })[0].startsHidden, true);
  // Nothing of it could be read.
  const none = at(74, roe).filter((c) => c.startsHidden);
  assert.deepEqual(none.map((c) => c.procedure), ['']);
}
{
  // A sliver of the column before stands in front of the attending.
  const p = [...heading, ...row(30, { ...doe, surgeon: '( Quill, Anna, MD' })];
  assert.equal(readCases(p, p)[0].surgeon, 'Quill');
}

// ── Eighteenth review ── "Iud" and "lud" look the same in Epic's font, and a gap can be read into a word.
for (const [seen, name] of [['lud removal, hysteroscopic', 'Iud removal, hysteroscopic'], ['HY STEROSCOPIC MYOMECTOMY', 'HYSTEROSCOPIC MYOMECTOMY'], ['labiaplasty', 'labiaplasty'], ['LYSIS OF ADHESIONS', 'LYSIS OF ADHESIONS']]) {
  const p = [...heading, ...row(30, { ...doe, procedure: seen })];
  assert.equal(readCases(p, p)[0].procedure, name);
}
{
  // One size reads a letter too many into the OR, the other reads it well.
  const seen = (rooms: string[], sure = 95) => [...heading, ...rooms.flatMap((r, i) => row(30 + i * 44, { ...doe, mrn: `0123456${i}`, room: r }).map((w) => (w.x0 < X.time ? { ...w, confidence: sure } : w)))];
  const got = readCases(seen(['LDSORG6', 'LDS OR 6']), seen(['LDS OR 6', 'LDS OR 6']));
  assert.deepEqual(got.map((c) => [c.room, c.state.room]), [['LDS OR 6', 'ok'], ['LDS OR 6', 'ok']]);
  // Another number is another OR: never put right.
  assert.notEqual(readCases(seen(['LDS OR 16', 'LDS OR 6']), seen(['LDS OR 6', 'LDS OR 6']))[0].state.room, 'ok');
  // Read alike by both, and well by one of them.
  assert.equal(readCases(seen(['LDS OR 6', 'KFK OR 1'], 5), seen(['LDS OR 6', 'KFK OR 1']))[0].state.room, 'ok');
}
{
  // The space after the name, measured from the print, says whether the column could have cut it.
  const p = [...heading, ...row(30, { ...doe, procedure: 'ANTERIOR AND POSTERIOR', surgeon: 'Quill, Anna, MD' }), ...row(74, roe)];
  const with_ = (left: number) => readCases(p, p, [], [], [15, 59, 103], [], { bottom: 200, sliced: [], nameEnds: [{ x0: 540, x1: 990, y0: 20, y1: 55, left }] })[0];
  assert.deepEqual([with_(0.1).maybeCut, with_(0.1).state.procedure], [true, 'check'], 'half a letter after it that no reader saw');
  assert.deepEqual([with_(1.2).maybeCut, with_(1.2).state.procedure], [undefined, 'ok']);
}

// ── Nineteenth review ── Where cells are centered, a name higher or lower than the time has a line that doesn't show.
{
  // The time and the number in the middle, status and patient on two lines, the name on the lines given.
  const centered = (y: number, time: string, mrn: string, names: [number, string][]) => [
    ...put(X.time, y, time), ...put(X.room, y - 9, 'Scheduled'), ...put(X.room, y + 9, 'KFK OR 01'), ...put(X.patient, y - 9, 'Doe, Jane'), ...put(X.patient, y + 9, '40 y.o. / F'), ...put(X.mrn, y, mrn),
    ...names.flatMap(([dy, text]) => put(X.procedure, y + dy, text)), ...put(X.surgeon, y - 9, 'Quill, Anna, MD'), ...put(X.surgeon, y + 9, 'KFK MAIN OR')];
  const one: [number, string][] = [[0, 'HYSTEROSCOPY, DIAGNOSTIC']];
  const two: [number, string][] = [[-9, 'HYSTEROSCOPY, DIAGNOSTIC'], [9, 'POLYPECTOMY']];
  const got = (first: typeof one, last: typeof one) => {
    const p = [...put(X.room, 0, 'Status'), ...heading.slice(1), ...centered(40, '730', '01234567', first), ...centered(100, '900', '01234568', two), ...centered(160, '1030', '01234569', one), ...centered(220, '1200', '01234560', last)];
    return readCases(p, p, [], [], [15, 70, 130, 190], [], { bottom: 300, sliced: [] });
  };
  const whole = got(one, two);
  assert.deepEqual(whole.map((c) => [c.state.procedure, !!c.startsHidden, !!c.endsPicture]), whole.map(() => ['ok', false, false]));
  // Its second line is past the end of the picture; its first is under the heading.
  const cut = got([[9, 'DILATION AND CURETTAGE']], [[-9, 'HYSTEROSCOPY, DIAGNOSTIC']]);
  assert.deepEqual([cut[0].startsHidden, cut[0].state.procedure], [true, 'check']);
  assert.deepEqual([cut[3].endsPicture, cut[3].maybeCut, cut[3].state.procedure], [true, true, 'check']);
  assert.deepEqual([cut[1].state.procedure, cut[2].state.procedure], ['ok', 'ok']);
}
{
  const first = (over: Partial<typeof doe>, known: string[] = []) => { const p = [...heading, ...row(30, { ...doe, ...over })]; return readCases(p, p, known)[0]; };
  // What is left of a name whose first line doesn't show, and a speck before the first letter.
  assert.equal(first({ procedure: 'WITH POLYPECTOMY' }).state.procedure, 'check');
  assert.equal(first({ procedure: "'ROBOTIC MYOMECTOMY" }).procedure, 'ROBOTIC MYOMECTOMY');
  // A two-letter surname with a letter too many: the one in her plans, to check.
  const wu = first({ surgeon: 'Wau, Kevin, MD' }, ['Wu', 'Quill']);
  assert.deepEqual([wu.surgeon, wu.state.surgeon], ['Wu', 'check']);
}
{
  const rooms = (names: string[], places: string[] = []) => { const p = [...heading, ...names.flatMap((r, i) => row(30 + i * 44, { ...doe, mrn: `0123456${i}`, room: r }))]; return readCases(p, p, [], places).map((c) => c.state.room); };
  assert.deepEqual(rooms(['MC OR 12', 'IMC OR 12', 'IMC OR 5']), ['check', 'ok', 'ok'], 'the thin first letter was lost');
  assert.deepEqual(rooms(['MC OR 12', 'MC OR 5'], ['IMC']), ['check', 'check']);
}
