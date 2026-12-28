// What the second independent review found (2026-12-26). Made-up patients, MRNs and surgeons only.
import assert from 'node:assert/strict';
import { addCases, casesNotIn, savedRoom, initialsOf, readOrPaste, scrubKnown, scrubProcedure, savedName, tagCases, withSavedNames, withPhi } from '../or-paste';
import { endsMidWord, looksMisread, suggestNames as suggested } from '../case-names';
import { readableCase } from '../case-wording';
import { COMMON } from '../gyn-words';
import { basicCase, changedLines, checkDay, formatNightEmail, freePagers, removedLines, suggestDay, restPostCall, spreadResidents, whatChanged } from '../nightly-plan';
import { emptyDayPlan, type AssignmentBlock, type ScheduleResident } from '../schedule-builder';

/** Names are offered in normal wording; these checks are about which ones, so both sides are put in capitals. */
const caps = (name: string) => readableCase(name).toUpperCase();
const suggestNames = (...a: Parameters<typeof suggested>) => suggested(...a).map((n) => ({ ...n, name: n.name.toUpperCase() }));

// Initials: a dot inside a surname is not the comma.
assert.deepEqual(initialsOf('St. Claire, Mary'), { value: 'MS', sure: true });
assert.deepEqual(initialsOf('De La Cruz, Ana'), { value: 'AD', sure: true });
assert.deepEqual(initialsOf('Smith Jr., Kay'), { value: 'KS', sure: true });
assert.deepEqual(initialsOf('Doe. Jane'), { value: 'JD', sure: false });

// A copied table: nothing is skipped without a word.
const head = 'Time\tStatus\tPatient\tMRN\tProcedure\tProvider';
const row = (time: string, status: string, who: string, mrn: string, proc: string, by: string) => [time, status, who, mrn, proc, by].join('\t');
const r = readOrPaste([head,
  row('7:30 AM', 'Scheduled KFK OR 02', 'St. Claire, Mary', '11112222', 'DILATION AND EVACUATION', 'Van Houten, Carl, MD'),
  row('9:00 AM', 'Scheduled KFK OR 02', 'De La Cruz, Ana', '11112223', 'BARTHOLIN GLAND MARSUPIALIZATION', 'Quill, Anna, MD'),
  row('10:00 AM', 'Scheduled KFK OR 03', 'Roe, Mia', '11112224', 'PELVIC EXENTERATION', 'Quill, Anna, MD'),
  row('11:00 AM', 'Canceled KFK OR 03', 'Poe, Lily', '11112225', 'HYSTEROSCOPY', 'Quill, Anna, MD'),
  row('1:00 PM', 'Scheduled KFK OR 03', 'Moe, Kay', '11112226', '', 'Quill, Anna, MD'),
].join('\n'));
assert.deepEqual(r.cases.map((c) => [c.room, c.time, c.procedure, c.surgeon, c.initials, c.mrn]), [
  ['KFK OR 02', '7:30 AM', 'DILATION AND EVACUATION', 'Van Houten', 'MS', '11112222'],
  ['KFK OR 02', '9:00 AM', 'BARTHOLIN GLAND MARSUPIALIZATION', 'Quill', 'AD', '11112223'],
  ['KFK OR 03', '10:00 AM', 'PELVIC EXENTERATION', 'Quill', 'MR', '11112224'],
]);
assert.deepEqual(r.canceled.map((c) => c.procedure), ['HYSTEROSCOPY']);
assert.equal(r.unread.length, 1);
// No case line carries a patient.
for (const c of [...r.cases, ...r.canceled]) assert.ok(!/Claire|Cruz|Roe|Poe|Moe|Mary|Ana|\d{7}/.test(c.procedure), c.procedure);
// The same rows without the row of column names, and an operation no list knows.
const bare = readOrPaste(row('7:30 AM', 'Scheduled KFK OR 02', 'Doe, Jane', '11112227', 'WORD CATHETER', 'Quill, Anna, MD'));
assert.deepEqual([bare.cases[0]?.procedure, bare.unread.length], ['WORD CATHETER', 0]);

// Another operation at the same time in the same room is listed, and kept unless she takes it out.
const block = (cases: string[]): AssignmentBlock => ({ id: 'b1', label: 'Quill', room: 'KFK OR 02', residentIds: [], cases });
const now = [{ room: 'KFK OR 02', time: '7:30 AM', procedure: 'VULVECTOMY', surgeon: 'Quill' }];
assert.equal(casesNotIn([block(['7:30 AM HYSTEROSCOPY'])], now).length, 1);
const kept = addCases([block(['7:30 AM HYSTEROSCOPY'])], now)[0].cases!;
assert.ok(kept.some((l) => /hysteroscopy/i.test(l)) && kept.some((l) => /vulvectomy/i.test(l)), kept.join('|'));
assert.ok(!addCases([block(['7:30 AM HYSTEROSCOPY'])], now, true)[0].cases!.some((l) => /HYSTEROSCOPY/.test(l)));
// Shorthand from a weekly email is the same case.
const full = [{ room: 'KFK OR 02', time: '0730', procedure: 'TOTAL LAPAROSCOPIC HYSTERECTOMY', surgeon: 'Quill' }];
assert.equal(casesNotIn([block(['0730: TLH'])], full).length, 0);
assert.equal(addCases([block(['0730: TLH'])], full)[0].cases!.length, 1);

// Post-call people come out of rooms started from the last day; every benign room gets a resident first.
const person = (id: string, pgyLevel: number): ScheduleResident => ({ id, name: id, pgyLevel, role: 'resident' } as ScheduleResident);
const people = [person('r4', 4), person('r1', 1), person('r2', 2)];
const config = { services: ['Benign Gyn'] } as unknown as Parameters<typeof restPostCall>[1];
const room = (id: string, residentIds: string[]): AssignmentBlock => ({ id, label: 'Quill', room: `KFK OR 0${id}`, residentIds, cases: [] });
const day = { ...emptyDayPlan(), or: [room('1', ['r2']), room('2', ['r4', 'r1'])] };
const rested = restPostCall(day, config, people, ['r2']);
assert.deepEqual(rested.or.map((b) => b.residentIds), [[], ['r4', 'r1']]);
assert.deepEqual(spreadResidents(rested, config, people).or.map((b) => b.residentIds), [['r1'], ['r4']]);

// Real words both readers agree on are not questioned; a slip still is.
for (const p of ['LABIAL REDUCTION', 'TRIGGER POINT INJECTION', 'COLPOTOMY']) assert.equal(looksMisread(p, []), false, p);
assert.equal(looksMisread('HYSTERECTOWY', []), true);
assert.equal(looksMisread('TRACHELECTON VAGINAL', []), true, 'two letters off, and no operation ends that way');

// ── Third review ──
// The name filter leaves operations alone.
for (const p of ['CYSTOSCOPY, WITH INJECTION, BULKING AGENT, URETHRA', 'TUBAL LIGATION, FILSHIE CLIP', 'CHEMOTHERAPY, INTRAPERITONEAL, HYPERTHERMIC', 'DESTRUCTION, LESION, VULVA', 'CLOSURE, WOUND, ABDOMEN',
  'VAPORIZATION, LASER, CERVIX', 'LIGATION, TUBE, POSTPARTUM', 'ASPIRATION, UTERUS', 'COMPLETE VAGINECTOMY']) assert.equal(scrubProcedure(p), p);
for (const p of ['HOOD, JANE HYSTEROSCOPY', 'Hood, Jane HYSTEROSCOPY', 'DOE, JANE A HYSTEROSCOPY']) assert.equal(scrubProcedure(p), 'HYSTEROSCOPY', p);
assert.deepEqual(scrubKnown('LIGATION, HULKA', 'Doe, Jane'), { value: 'LIGATION, HULKA', odd: true });
assert.deepEqual(scrubKnown('TLH Doe, Jane', 'Doe, Jane A'), { value: 'TLH', odd: false });
assert.deepEqual(scrubKnown('TLH, BS - Jane Doe', 'Doe, Jane'), { value: 'TLH, BS', odd: false });

// Copied text: a missing OR is not guessed, a date is not a time, and a note is not the operation.
const t = readOrPaste([head,
  row('7:30 AM', 'Scheduled L&D OR 1', 'Roe, Mia', '11112224', 'CERCLAGE', 'Quill, Anna, MD'),
  row('8:30 AM', 'Scheduled', 'Poe, Lily', '11112225', 'DILATION AND EVACUATION', 'Nguyen, Bao'),
  row('9:30 AM', 'Scheduled Huntsman OR 12B', 'Moe, Kay', '11112226', 'COMPLETE VAGINECTOMY', 'Quill, Anna, MD')].join('\n'));
assert.deepEqual(t.cases.map((c) => [c.room, c.surgeon, c.procedure, c.unsure]), [
  ['L&D OR 1', 'Quill', 'CERCLAGE', undefined], ['OR', 'Nguyen', 'DILATION AND EVACUATION', ['no OR listed']], ['Huntsman OR 12B', 'Quill', 'COMPLETE VAGINECTOMY', undefined]]);
assert.deepEqual(addCases([], t.cases).map((b) => [b.room, b.label]), [['Huntsman OR 12B', 'Quill OR'], ['L&D OR 1', 'Quill OR'], ['OR', 'Nguyen OR']]);
const dated = readOrPaste('1/11/2027\t7:30 AM\tKFK OR 03\tDoe, Jane\t11112222\tTLH, BS\tQuill, Anna, MD').cases[0];
assert.deepEqual([dated.time, dated.room, dated.procedure], ['7:30 AM', 'KFK OR 03', 'TLH, BS']);
const noted = readOrPaste(['7:30 AM\tKFK OR 03\tDoe, Jane\t11112222\tJane asks for IUD removal at same time, Spanish interpreter\tTLH, BS\tQuill, Anna, MD',
  '9:30 AM\tKFK OR 03\tRoe, Mia\t11112223\t\tHYSTEROSCOPY\tQuill, Anna, MD'].join('\n'));
assert.deepEqual(noted.cases.map((c) => c.procedure), ['TLH, BS', 'HYSTEROSCOPY']);

// The usual endings of a cut name come first.
const offered = (s: string) => suggestNames(s, 'Quill', [], true).map((x) => x.name);
assert.ok(offered('LAPAROSCOPIC SUPRACERVICAL HYSTERECTOMY, BILATERAL SALP…')[0].endsWith('SALPINGECTOMY'));
assert.ok(offered('LAPAROSCOPIC SUPRACERVICAL HYSTERECTOMY, BILATERAL SAL…').some((n) => n.endsWith('SALPINGO-OOPHORECTOMY')));
assert.ok(offered('LAPAROSCOPIC OVARIAN CYST…').some((n) => n.endsWith('CYSTECTOMY')));
assert.ok(offered('ROBOTIC ASSISTED LAPAROSCOPIC MYO…').some((n) => n.endsWith('MYOMECTOMY')));
assert.ok(offered('TLH WITH BSO, CYSTO…')[0].endsWith('CYSTOSCOPY'));
assert.ok(offered('TLH, BILATERAL SALPINGO-OOPH…')[0].endsWith('SALPINGO-OOPHORECTOMY'));

// An R1 is not suggested for a bigger case while someone older is free.
assert.deepEqual(['HYSTEROSCOPY, D&C', 'LAPAROSCOPY, DIAGNOSTIC', 'TLH, BS', 'ROBOTIC SACROCOLPOPEXY', 'SLING, MIDURETHRAL'].map(basicCase), [true, true, false, false, false]);
const two = { ...emptyDayPlan(), or: [{ ...room('1', []), cases: ['7:30 AM HYSTEROSCOPY'] }, { ...room('2', []), cases: ['7:30 AM SLING, MIDURETHRAL'] }] };
const put = suggestDay(two, { ...config, pagers: [] }, '2027-01-12', [person('r1', 1), person('r2', 2)], {}, new Map());
assert.deepEqual(put.plan.or.map((b) => b.residentIds), [['r1'], ['r2']]);
assert.equal(scrubProcedure('REPAIR, WOUND DEHISCENCE, ABDOMEN'), 'REPAIR, WOUND DEHISCENCE, ABDOMEN');

// ── Fourth review ──
// An OR is listed once a day, whoever had it on the day it was started from.
const hsu: AssignmentBlock = { id: 'h', label: 'Hsu OR', room: 'KFK OR 04', residentIds: ['r2'], cases: [] };
const shared = [{ room: 'KFK OR 04', time: '7:30 AM', procedure: 'HYSTERECTOMY, VAGINAL', surgeon: 'Ortega' }, { room: 'KFK OR 04', time: '12:30 PM', procedure: 'LEEP', surgeon: 'Hsu' }];
const once = addCases([hsu], shared);
assert.deepEqual(once.map((b) => [b.label, b.cases, b.residentIds]), [['Ortega / Hsu OR', ['7:30 AM Vaginal hysterectomy (Ortega)', '12:30 PM LEEP (Hsu)'], ['r2']]]);
assert.deepEqual(addCases(once, shared), once, 'the same list again changes nothing');
// A day saved with the room split before comes back together.
const halves: AssignmentBlock[] = [{ ...hsu, cases: ['12:30 PM LEEP'] }, { id: 'o', label: 'Ortega OR', room: 'KFK OR 4', residentIds: ['r4'], cases: ['7:30 AM HYSTERECTOMY, VAGINAL'] }];
assert.deepEqual(addCases(halves, shared).map((b) => [b.residentIds, b.cases]), [[['r2', 'r4'], ['7:30 AM Vaginal hysterectomy (Ortega)', '12:30 PM LEEP (Hsu)']]]);
// The attending who moves here brings the team; the block of whoever is elsewhere today goes there.
const moved = addCases([hsu, { id: 'o', label: 'Ortega OR', room: 'KFK OR 01', residentIds: ['r4'], cases: [] }], [shared[0], { ...shared[1], room: 'KFK OR 07' }]);
assert.deepEqual(moved.map((b) => [b.room, b.label, b.residentIds]), [['KFK OR 04', 'Ortega OR', ['r4']], ['KFK OR 07', 'Hsu OR', ['r2']]]);

// What changed says its own OR, and each patient stays with their own.
const mail = (or: AssignmentBlock[]) => formatNightEmail({ ...emptyDayPlan(), or }, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-11', people);
const wasMail = mail([{ ...hsu, cases: ['7:30 AM LEEP'] }, { id: 'q', label: 'Quill OR', room: 'KFK OR 06', residentIds: ['r4'], cases: ['7:30 AM LEEP'] }]);
const nowMail = mail([{ ...hsu, cases: ['7:30 AM D&C'] }, { id: 'q', label: 'Quill OR', room: 'KFK OR 06', residentIds: ['r4'], cases: ['7:30 AM D&C'] }]);
assert.deepEqual(changedLines(wasMail, nowMail), ['KFK OR 04: 7:30 AM D&C', 'KFK OR 06: 7:30 AM D&C']);
assert.deepEqual(removedLines(wasMail, nowMail), ['Removed from KFK OR 04: 7:30 AM LEEP', 'Removed from KFK OR 06: 7:30 AM LEEP']);
// A whole room that goes still names each case that went with it.
assert.deepEqual(removedLines(wasMail, mail([])), ['Removed: KFK OR 04 (Hsu)', 'Removed: KFK OR 06 (Quill)', 'Removed from KFK OR 04: 7:30 AM LEEP', 'Removed from KFK OR 06: 7:30 AM LEEP']);
const tagged = tagCases({ tags: {}, include: {} }, '2027-01-11', [{ room: 'KFK OR 04', time: '7:30 AM', procedure: 'D&C', mrn: '11111111' }, { room: 'KFK OR 06', time: '7:30 AM', procedure: 'D&C', mrn: '22222222' }]);
const told = withPhi(`Changes:\n- ${changedLines(wasMail, nowMail).join('\n- ')}\n- ${removedLines(nowMail, wasMail).join('\n- ')}\n\n${nowMail}`, '2027-01-11', tagged);
for (const l of told.split('\n')) if (/^- KFK/.test(l)) assert.ok(l.endsWith(/OR 04/.test(l) ? '— 11111111' : '— 22222222'), l);
assert.ok(told.split('\n').filter((l) => /Removed/.test(l)).every((l) => !/\d{8}/.test(l)));
assert.equal(told.match(/11111111/g)?.length, 2);

// Copied cells on two lines, bare, quoted as Excel does, and one field on each line.
const two1 = '7:30 AM\tScheduled\nKFK OR 03\t\tRoe, Mia\n42 y.o. / F\t11112224\t\tLEEP\tQuill, Anna, MD\nKFK MAIN OR\t';
const two2 = '9:30 AM\tScheduled\nKFK OR 04\t\tPoe, Lily\n50 y.o. / F\t11112225\t\tTLH, BS\tVan Houten, Bo, MD\nKFK MAIN OR\t';
const quoted = '7:30 AM\t"Scheduled\nKFK OR 03"\t\t"Roe, Mia\n42 y.o. / F"\t11112224\t\tLEEP\t"Quill, Anna, MD\nKFK MAIN OR"\t';
const read = (s: string) => readOrPaste(s).cases.map((c) => [c.room, c.time, c.procedure, c.surgeon, c.initials, c.mrn]);
const mia = ['KFK OR 03', '7:30 AM', 'LEEP', 'Quill', 'MR', '11112224'];
const lily = ['KFK OR 04', '9:30 AM', 'TLH, BS', 'Van Houten', 'LP', '11112225'];
assert.deepEqual(read([head, two1, two2].join('\n')), [mia, lily]);
assert.deepEqual(read([two1, two2].join('\n')), [mia, lily]);
assert.deepEqual(read([head, '\t' + two1].join('\n'))[0].slice(0, 3), mia.slice(0, 3), 'one column off: still not the patient');
assert.deepEqual(read([head, quoted].join('\r\n')), [mia]);
assert.deepEqual(read([two1, two2].join('\n').replace(/\t+/g, '\n')), [mia, lily]);

// Whoever has the pager is free when someone can be, and the biggest GynOnc case gets the senior there is.
const gyn = { services: ['Benign Gyn'], pagers: ['Benign Gyn'] };
const busy = { ...emptyDayPlan(), or: [{ ...hsu, cases: ['7:30 AM LEEP'] }], services: { 'Benign Gyn': { pagerId: 'r2' } } } as never;
assert.equal(freePagers(busy, gyn, '2027-01-12', people, {}, new Map()).plan.services!['Benign Gyn'].pagerId === 'r2', false);
assert.ok(checkDay(busy, gyn, '2027-01-12', people, {}).some((c) => /has the Benign Gyn pager and is in the OR/.test(c.text)));
assert.equal(freePagers(busy, gyn, '2027-01-12', [person('r2', 2)], {}, new Map()).filled.length, 0, 'no one else: it stays');
const onc = { services: ['Onc'] } as never;
const oncRooms = { ...emptyDayPlan(), or: [{ ...room('1', ['r3', 'r1']), cases: ['7:30 AM LEEP'] }, { ...room('2', []), cases: ['7:30 AM EXPLORATORY LAPAROTOMY, INTERVAL DEBULKING'] }] };
assert.deepEqual(spreadResidents(oncRooms, onc, [person('r3', 3), person('r1', 1)]).or.map((b) => b.residentIds), [[], ['r3', 'r1']]);
assert.ok(checkDay({ ...emptyDayPlan(), or: halves }, gyn, '2027-01-12', people, {}).some((c) => /listed twice/.test(c.text)));

// A cut end is matched letter for letter.
assert.ok(!offered('HYSTEROSCOPY, WITH D…').some((n) => /MYOMECTOMY|POLYPECTOMY/.test(n)));
assert.ok(offered('VULVECTOMY, MODIFIED RAD…').includes(caps('VULVECTOMY, MODIFIED RADICAL')));
assert.ok(offered('LYSIS OF ADH…')[0].startsWith('LYSIS OF ADHESIONS'));

// ── Fifth review ──
assert.ok(offered('HYSTEROSCOPY, D&…').includes(caps('HYSTEROSCOPY, D&C, POLYPECTOMY')));
assert.ok(offered('LAPAROSCOPIC BIL…').some((n) => n === 'LAPAROSCOPIC BILATERAL SALPINGECTOMY'));
assert.equal(offered('DIAGNOSTIC LAPAR…')[0], 'DIAGNOSTIC LAPAROSCOPY');
// The same case with another attending is that case: it changes hands, and the email says so.
const pair: AssignmentBlock = { id: 'q', label: 'Quill OR', room: 'KFK OR 04', residentIds: ['r4'], cases: ['7:30 AM LEEP', '9:30 AM D&C'] };
const handed = [{ room: 'KFK OR 04', time: '7:30 AM', procedure: 'LEEP', surgeon: 'Quill' }, { room: 'KFK OR 04', time: '9:30 AM', procedure: 'D&C', surgeon: 'Okafor' }];
assert.equal(casesNotIn([pair], handed).length, 0);
const after = addCases([pair], handed);
assert.deepEqual(after.map((b) => [b.label, b.cases]), [['Quill / Okafor OR', ['7:30 AM LEEP (Quill)', '9:30 AM D&C (Okafor)']]]);
assert.ok(changedLines(mail([pair]), mail(after)).includes('KFK OR 04: 9:30 AM D&C (now Okafor)'));
assert.ok(!changedLines(mail([pair]), mail(after)).some((l) => /LEEP/.test(l)));
assert.deepEqual(removedLines(mail([pair]), mail(after)), []);
assert.deepEqual(addCases([{ ...pair, cases: ['9:30 AM D&C'] }], [handed[1]]).map((b) => [b.label, b.cases]), [['Okafor OR', ['9:30 AM D&C']]]);
// A pager carried to someone post-call or away moves on, to someone operating if there is no one else.
const carried = { ...emptyDayPlan(), or: [{ ...pair, residentIds: ['r4'] }], services: { 'Benign Gyn': { pagerId: 'r2' } } } as never;
assert.equal(freePagers(carried, gyn, '2027-01-12', [person('r4', 4), person('r2', 2)], {}, new Map(), ['r2']).plan.services!['Benign Gyn'].pagerId, 'r4');
// A case whose OR isn't known yet waits until the real rooms have someone.
const nowhereYet = { ...emptyDayPlan(), or: [{ ...pair, id: 'x', room: 'OR', residentIds: [], cases: ['7:30 AM HYSTERECTOMY, RADICAL'] }, { ...pair, residentIds: [] }] };
assert.deepEqual(suggestDay(nowhereYet, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-12', [person('r2', 2)], {}, new Map()).plan.or.map((b) => b.residentIds), [[], ['r2']]);

// ── Sixth review ──
assert.deepEqual(read(`7:30 AM\tIn Room\nIMC OR 11\t\tRoe, Mia\n42 y.o. / F\t11112224\t\tLEEP\tQuill, Anna, MD\nIMC SURGERY\t`).map((c) => c[0]), ['IMC OR 11']);
assert.deepEqual(readOrPaste([head, row('7:30 AM', 'In Recovery HCH OR 07', 'Roe, Mia', '11112224', 'LEEP', 'Quill, Anna, MD')].join('\n')).cases.map((c) => c.room), ['HCH OR 07']);
// A room started from a shared day only names who operates there today.
const stale: AssignmentBlock = { id: 's', label: 'Quill / Okafor / Hsu OR', room: 'KFK OR 04', residentIds: ['r4'], cases: [] };
assert.deepEqual(addCases([stale], [handed[0]]).map((b) => [b.label, b.cases]), [['Quill OR', ['7:30 AM LEEP']]]);
assert.deepEqual(addCases([stale], handed).map((b) => b.label), ['Quill / Okafor OR']);
assert.ok(checkDay({ ...emptyDayPlan(), or: [{ ...stale, cases: ['7:30 AM LEEP (Quill)'] }] }, gyn, '2027-01-12', people, {}).some((c) => /Hsu has no case there/.test(c.text)));
// At IHC a room nobody placed is not known to be GynOnc.
const two2services = { services: ['IMED Onc', 'IMED Benign'], pagers: [] } as never;
assert.ok(!checkDay({ ...emptyDayPlan(), or: [{ ...pair, room: 'IMC OR 11', residentIds: ['r2'] }] }, two2services, '2027-01-12', people, {}).some((c) => /no R3 or R4|only one person/.test(c.text)));

// ── Seventh review ──
// A room added to a planned day goes to someone free before the pager holder; a pager holder with clinic hands it on.
const paged = { ...emptyDayPlan(), or: [{ ...pair, residentIds: [] }], services: { 'Benign Gyn': { pagerId: 'r2' } } };
const duo = [person('r2', 2), person('r3', 3)];
assert.deepEqual(suggestDay(paged, gyn, '2027-01-12', duo, {}, new Map([['r3', { or: 9, clinic: 0, pager: 0, night: 0, days: 9 }]]), [], true).plan.or[0].residentIds, ['r3']);
assert.deepEqual(suggestDay(paged, gyn, '2027-01-12', [duo[0]], {}, new Map(), [], true).plan.or[0].residentIds, ['r2'], 'no one else');
const tuesday = { ...person('r2', 2), continuity: { weekday: 2 as const, half: 'PM' as const } };
const idle = { ...paged, or: [] };
assert.ok(checkDay(idle, gyn, '2027-01-12', [tuesday, duo[1]], {}).some((c) => /has the Benign Gyn pager and has PM continuity clinic/.test(c.text)));
assert.equal(freePagers(idle, gyn, '2027-01-12', [tuesday, duo[1]], {}, new Map()).plan.services!['Benign Gyn'].pagerId, 'r3');
assert.ok(!checkDay(idle, gyn, '2027-01-13', [tuesday, duo[1]], {}).some((c) => /continuity/.test(c.text)));
// The Onc pager isn't given to an R1, but she is told one is free.
const oncDay = { ...emptyDayPlan(), or: [{ ...pair, residentIds: ['r4'] }], services: { GynOnc: { pagerId: 'r4' } } };
assert.ok(checkDay(oncDay, { services: ['GynOnc'], pagers: ['GynOnc'] } as never, '2027-01-12', [person('r4', 4), person('r1', 1)], {}).some((c) => c.level === 'warn' && /\(R1\) has no OR or clinic/.test(c.text)));
// Unfinished names get no label, and unlikely ends are not offered.
assert.ok(suggestNames('PORT PLACEMENT, INTRA…', '', [], true).every((s) => !/INTRAUTERINE/.test(s.name)));
assert.ok(suggestNames('VAGINAL HYSTERECTOMY WITH UTEROS…', '', [], true).every((s) => !s.why.startsWith('word completed') || !s.label));
assert.ok(offered('VAGINAL HYSTERECTOMY WITH UTEROS…').some((n) => /SUSPENSION$/.test(n)));

// ── Eighth review ──
// An updated list that cuts a name off keeps the full one already on the day, and never guesses between two.
const fullDay: AssignmentBlock = { id: 'p', label: 'Quill OR', room: 'KFK OR 04', residentIds: ['r4'], cases: ['7:30 AM PORT PLACEMENT, INTRAPERITONEAL', '9:30 AM D&C'] };
const cutOne = { room: 'KFK OR 4', time: '07:30', procedure: 'PORT PLA…', surgeon: 'Quill' };
assert.equal(savedName([fullDay], cutOne), 'Port placement, intraperitoneal');
assert.equal(savedName([fullDay], { ...cutOne, surgeon: 'Okafor' }), null);
assert.equal(savedName([fullDay], { ...cutOne, time: '9:30 AM' }), null);
assert.equal(savedName([fullDay], { ...cutOne, procedure: 'PORT PLACEMENT' }), null, 'only a name that is cut off');
assert.deepEqual(addCases([fullDay], withSavedNames([fullDay], [cutOne, { ...cutOne, time: '9:30 AM', procedure: 'D&C' }])).map((b) => b.cases), [['07:30 Port placement, intraperitoneal', '9:30 AM D&C']]);
// One case, its time written two ways, has not changed.
assert.deepEqual([changedLines, removedLines].map((f) => f(mail([fullDay]), mail([{ ...fullDay, cases: ['07:30 PORT PLACEMENT, INTRAPERITONEAL', '0930 D&C'] }]))), [[], []]);
// The radical hysterectomy before the vulvectomy, when one senior is there.
const rad = { ...emptyDayPlan(), or: [{ ...pair, id: 'v', room: 'HCH OR 1', residentIds: [], cases: ['7:30 AM VULVECTOMY, RADICAL'] }, { ...pair, id: 'h', room: 'HCH OR 2', residentIds: [], cases: ['7:30 AM HYSTERECTOMY, RADICAL, WITH NODES'] }] };
assert.deepEqual(suggestDay(rad, { services: ['GynOnc'], pagers: [] } as never, '2027-01-12', [person('r4', 4)], {}, new Map()).plan.or.map((b) => b.residentIds.length), [0, 1]);
assert.equal(offered('SACROCOLPOPEXY ROBOTIC WITH MIDURETHRAL…')[0], caps('SACROCOLPOPEXY, ROBOTIC, WITH MIDURETHRAL SLING'));
assert.ok(offered('LAPAROSCOPY, SUR…').includes(caps('LAPAROSCOPY, SURGICAL')));
assert.ok(!offered('MYOMECTOMY ABDO…').some((n) => /ABDOMEN/.test(n)));

// ── Ninth review ──
// A new time or another OR is one change, not a case added and another taken out.
const one = (room: string, cases: string[], label = 'Quill OR'): AssignmentBlock => ({ id: room, label, room, residentIds: ['r4'], cases });
const early = mail([one('KFK OR 11', ['7:15 AM LEEP', '9:00 AM D&C'])]);
assert.deepEqual(whatChanged(early, mail([one('KFK OR 11', ['8:00 AM LEEP', '9:00 AM D&C'])])), ['KFK OR 11: 8:00 AM LEEP (was 7:15 AM)']);
assert.ok(whatChanged(early, mail([one('KFK OR 11', ['9:00 AM D&C']), one('KFK OR 12', ['7:15 AM LEEP'])])).includes('KFK OR 12: 7:15 AM LEEP (was in KFK OR 11)'));
// Two could be the one that moved, or it has another attending: say what is gone and what is new.
assert.deepEqual(whatChanged(mail([one('KFK OR 11', ['7:15 AM LEEP', '8:00 AM LEEP'])]), mail([one('KFK OR 11', ['1:00 PM LEEP'])])), ['KFK OR 11: 1:00 PM LEEP', 'Removed from KFK OR 11: 7:15 AM LEEP', 'Removed from KFK OR 11: 8:00 AM LEEP']);
assert.ok(whatChanged(early, mail([one('KFK OR 11', ['9:00 AM D&C']), one('KFK OR 12', ['8:00 AM LEEP'], 'Hsu OR')])).includes('Removed from KFK OR 11: 7:15 AM LEEP'));
// Its patient still joins on that line.
const late = { room: 'KFK OR 11', time: '8:00 AM', procedure: 'LEEP', initials: 'AB', mrn: '1234567' };
const lateTags = { ...tagCases({ include: {}, tags: {} } as never, '2027-01-11', [late]) };
assert.match(withPhi('- KFK OR 11: 8:00 AM LEEP (was 7:15 AM)', '2027-01-11', lateTags), /\(was 7:15 AM\) — .*1234567/);
// The biggest room gets the senior: a hysterectomy with nodes before a port and a tandem.
const nodes = { ...emptyDayPlan(), or: [{ ...pair, id: 'p', room: 'HCH OR 8', residentIds: ['r4', 'r1'], cases: ['7:15 AM PORT PLACEMENT, INTRAPERITONEAL', '9:30 AM INSERTION, TANDEM AND OVOIDS'] }, { ...pair, id: 'n', room: 'HCH OR 3', residentIds: [], cases: ['7:30 AM HYSTERECTOMY, TOTAL ABDOMINAL, PELVIC AND PARA-AORTIC LYMPHADENECTOMY'] }] };
assert.deepEqual(spreadResidents(nodes, { services: ['GynOnc'] }, [person('r4', 4), person('r1', 1)]).or.map((b) => b.residentIds), [[], ['r4', 'r1']]);
// An R2 takes the hysterectomy, the R1 the ablation.
const benignDay = { ...emptyDayPlan(), or: [{ ...pair, id: 'a', room: 'KFK OR 1', residentIds: ['r1'], cases: ['7:30 AM TLH, BS'] }, { ...pair, id: 'b', room: 'KFK OR 2', residentIds: ['r2'], cases: ['7:30 AM ENDOMETRIAL ABLATION'] }] };
assert.deepEqual(spreadResidents(benignDay, { services: ['Benign Gyn'] }, [person('r1', 1), person('r2', 2)]).or.map((b) => b.residentIds), [['r2'], ['r1']]);
// Sliced through a letter, with no "…": the last letter counts for little. With "…" it still counts.
const his = [{ name: 'LAPAROSCOPY, EXCISION OF ENDOMETRIOSIS, POSSIBLE URETEROLYSIS', by: { mbeki: 1 }, count: 1 }];
assert.equal(suggestNames('LAPAROSCOPY, EXCISION OF ENDOMETRIOSIS, PC', 'Mbeki', his, true)[0]?.name, caps(his[0].name));
assert.ok(suggestNames('MYOMECTOMY, ROBOTIC ASSISTED, LAPAROSCOF', '', [], true).some((s) => s.name === caps('MYOMECTOMY, ROBOTIC ASSISTED, LAPAROSCOPIC')));
// A copied row whose time is still "TBD" keeps its OR and its operation.
const tbd = readOrPaste(['Time\tStatus\tPatient\tMRN\tProcedure\tProvider', '7:30 AM\tScheduled\nKFK OR 01\tDoe, Ann\n40 y.o. / F\t1234567\tLEEP, CERVIX\tQuill, Ana, MD', 'TBD\tScheduled\nKFK OR 11\tRoe, Bea\n51 y.o. / F\t7654321\tCONE BIOPSY, CERVIX\tHsu, Lee, MD'].join('\n'));
assert.deepEqual(tbd.cases.map((c) => [c.room, c.procedure, c.time]), [['KFK OR 01', 'LEEP, CERVIX', '7:30 AM'], ['KFK OR 11', 'CONE BIOPSY, CERVIX', undefined]]);

// ── Tenth review ──
// "Phase II" is recovery, not a part of the OR's name, and a longer name for a listed OR is asked about.
const phase = (status: string) => readOrPaste(['Time\tStatus\tPatient\tMRN\tProcedure\tProvider', `7:30 AM\t${status} HCH OR 09\tDoe, Ann\t1234567\tLEEP, CERVIX\tQuill, Ana, MD`, '9:30 AM\tScheduled HCH OR 09\tRoe, Bea\t7654321\tD&C\tQuill, Ana, MD'].join('\n')).cases;
for (const status of ['Phase II', 'Phase I', 'Phase Il', 'Phase 2', 'PACU', 'Room Ready']) assert.deepEqual(phase(status).map((c) => [c.room, c.unsure]), [['HCH OR 09', undefined], ['HCH OR 09', undefined]], status);
assert.deepEqual(phase('Zz').map((c) => [c.room, c.unsure]), [['Zz HCH OR 09', ['check the OR']], ['HCH OR 09', undefined]]);
assert.ok(checkDay({ ...emptyDayPlan(), or: [one('II HCH OR 09', ['7:30 AM LEEP']), one('HCH OR 09', ['9:30 AM D&C'])] }, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-12', people, {}).some((c) => /may be the same OR/.test(c.text)));
// No part of a first name stays in the case, however it is written, and nothing of the case goes.
for (const who of ['Garza-Lopez, Sun-Hee', 'Doe, Anne-Marie', 'Doe, Jean-Luc', 'Doe, Mary Kate L', 'Doe, Mary Ann Beth Lou', 'De La Cruz, Ana-Sofia R.', 'DOE-ROE, SUN-HEE', 'Van Buren, Zora']) {
  for (const about of ['40 y.o. F  44001100', '44001100', '44001100  40 yo F', '51 y.o. / F  44001100']) {
    const c = readOrPaste(`7:30 AM  KFK OR 01  ${who}  ${about}  LABIAPLASTY  Quill, Ana, MD`).cases[0];
    assert.deepEqual([c?.procedure, c?.surgeon, c?.room], ['LABIAPLASTY', 'Quill', 'KFK OR 01'], `${who} ${about}`);
  }
}
assert.equal(scrubProcedure('Garza-Lopez, Sun-Hee LEEP'), 'LEEP');
// Names: I and l look alike, two letters after "OF", and no filler.
assert.equal(suggestNames('LAPAROSCOPIC Bl…', 'Hsu', [{ name: 'LAPAROSCOPIC BILATERAL SALPINGECTOMY', by: {}, count: 1 }], true)[0]?.name, 'LAPAROSCOPIC BILATERAL SALPINGECTOMY');
assert.ok(offered('COLD KNIFE CONIZATION OF CE').includes(caps('COLD KNIFE CONIZATION OF CERVIX')));
assert.ok(offered('ROBOTIC SACROCOLPOPEXY, SUPRACERVICAL HY').includes(caps('ROBOTIC SACROCOLPOPEXY, SUPRACERVICAL HYSTERECTOMY')));
assert.ok(offered('OPERATIVE HYSTEROSCOPY WITH PC').includes(caps('OPERATIVE HYSTEROSCOPY WITH POLYPECTOMY')));
for (const [text, not] of [['TOTAL LAPARO…', /LAPAROSCOPY|LAPAROTOMY/], ['RADICAL HYSTERECTOMY WITH PELVIC LYM…', /LYMPH$/], ['WIDE LOCAL EXC…', /EXCISIONAL/]] as const) assert.ok(offered(text).length && !offered(text).some((n) => not.test(n)), `${text} ${offered(text).join(' | ')}`);
// An R1 alone on a robotic case: said plainly.
assert.ok(checkDay({ ...emptyDayPlan(), or: [{ ...one('KFK OR 1', ['7:30 AM ROBOTIC SACROCOLPOPEXY, SUPRACERVICAL HYSTERECTOMY']), residentIds: ['r1'] }] }, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-12', [person('r1', 1)], {}).some((c) => c.level === 'warn' && /only as bedside assist/.test(c.text)));

// ── Eleventh review ──
assert.equal(suggestNames('EXCISION, ENDOMETFE', 'Hsu', [{ name: 'EXCISION, ENDOMETRIOSIS, LAPAROSCOPIC', by: { hsu: 1 }, count: 1 }], true)[0]?.name, caps('EXCISION, ENDOMETRIOSIS, LAPAROSCOPIC'));
// Pasted again without its OR: the case she already placed, not a new one.
const placed = [one('KFK OR 11', ['5:20 PM CERCLAGE'])];
const again = { room: 'OR', time: '5:20 PM', procedure: 'CERCLAGE', surgeon: 'Quill' };
assert.equal(savedRoom(placed, again), 'KFK OR 11');
assert.equal(savedRoom(placed, { ...again, surgeon: 'Hsu' }), null);
assert.deepEqual(addCases(placed, withSavedNames(placed, [again])).map((b) => [b.room, b.cases]), [['KFK OR 11', ['5:20 PM Cerclage']]]);
// The R2 takes the prolapse repair, the R1 the Bartholin and IUD room.
const prolapse = { ...emptyDayPlan(), or: [{ ...pair, id: 'a', room: 'KFK OR 1', residentIds: ['r1'], cases: ['7:30 AM COLPORRHAPHY, ANTERIOR AND POSTERIOR'] }, { ...pair, id: 'b', room: 'KFK OR 2', residentIds: ['r2'], cases: ['7:30 AM LABIAPLASTY', '9:00 AM IUD REMOVAL', '10:00 AM MARSUPIALIZATION, BARTHOLIN CYST'] }] };
assert.deepEqual(spreadResidents(prolapse, { services: ['Benign Gyn'] }, [person('r1', 1), person('r2', 2)]).or.map((b) => b.residentIds), [['r2'], ['r1']]);

// ── Twelfth review ── Copied rows without tabs: every status word and the department stay out of the name.
for (const [status, name] of [['In Room', 'LE FORT COLPOCLEISIS WITH PERINEORRHAPHY'], ['Phase II', 'D&C, SUCTION'], ['In Recovery', 'COLD KNIFE CONIZATION'], ['Closing', 'COLD KNIFE CONIZATION'], ['Pre-op', 'LABIAPLASTY, BILATERAL']]) {
  const got = readOrPaste(`10:05 AM ${status} KFK OR 14 Doe, Jane L 67 y.o. / F 33445566 ${name} Quill, Anna, MD KFK MAIN OR`).cases[0];
  assert.deepEqual([got.room, got.time, got.procedure, got.surgeon, got.unsure], ['KFK OR 14', '10:05 AM', name, 'Quill', undefined], status);
}
assert.ok(readOrPaste('10:05 AM Anesthesia Start KFK OR 14 Doe, Jane L 67 y.o. / F 33445566 COLD KNIFE CONIZATION Quill, Anna, MD').cases[0].unsure?.length, 'an unknown status word is asked about');
assert.equal(looksMisread('EXCISION, VULVAWITH ADVANCEMENT FLAP', []), true);
assert.equal(looksMisread('EXCISION, VULVA WITH ADVANCEMENT FLAP', []), false);
assert.ok(!suggestNames('EXCISION, VU…', 'Hsu', [{ name: 'EXCISION, VULVAWITH ADVANCEMENT FLAP', by: { hsu: 1 }, count: 1 }], true).some((n) => /VULVAWITH/.test(n.name)));
assert.ok(suggestNames('MARSUPIALIZATION O…', '', [], true).length);

// ── Thirteenth review ── A note in front of the operation, in a copied row without tabs: asked about.
const inFront = readOrPaste('10:05 AM Not Yet Arrived KFK OR 14 Doe, Jane L 67 y.o. / F 33445566 latex allergy COLPOCLEISIS, LE FORT Quill, Anna, MD\n11:05 AM Not Yet Arrived KFK OR 14 Roe, Mary 57 y.o. / F 33445577 COLPOCLEISIS, LE FORT Quill, Anna, MD').cases;
assert.deepEqual(inFront.map((c) => [c.procedure, !!c.unsure?.length]), [['latex allergy COLPOCLEISIS, LE FORT', true], ['COLPOCLEISIS, LE FORT', false]]);
assert.equal(looksMisread('REPAIR, FISTULA, VAGINALAPPROACH', []), true);
assert.ok(suggestNames('LAPAROSCORP…', '', [{ name: 'LAPAROSCOPY, WITH OVARIAN CYSTECTOMY', by: {}, count: 1 }], true).some((n) => n.name === caps('LAPAROSCOPY, WITH OVARIAN CYSTECTOMY')));

// ── Fourteenth review ── A status in front of the OR is no part of it, however Epic writes it.
for (const status of ['Pre-Op', 'PRE-OP', 'In OR', 'Setup', 'Case Finish', 'Post-Op']) {
  assert.deepEqual(readOrPaste(`7:30 AM\t${status} HCH OR 03\tDoe, Jane\t61234567\tLEEP\tQuill, Anna, MD`).cases.map((c) => [c.room, c.unsure]), [['HCH OR 03', undefined]], status);
}
assert.deepEqual(readOrPaste('7:30 AM\tBumped HCH OR 03\tDoe, Jane\t61234567\tLEEP\tQuill, Anna, MD').cases.map((c) => c.unsure), [['check the OR']]);
assert.deepEqual(readOrPaste('7:30 AM\tScheduled Area E OR 4\tDoe, Jane\t61234567\tLEEP\tQuill, Anna, MD').cases.map((c) => [c.room, c.unsure]), [['Area E OR 4', undefined]]);
// One cell per line: a note shifts the columns, and it is never the operation.
{
  const cells = (note: string[]) => ['7:30 AM', 'Scheduled', 'HCH OR 03', 'Doe, Jane', '40 y.o. / F', '61234567', ...note, 'LEEP', 'Oduya, Ben, MD'].join('\n');
  const got = readOrPaste([cells([]), cells(['Latex allergy']), cells([])].join('\n')).cases;
  assert.deepEqual(got.map((c) => [c.procedure, !!c.unsure]), [['LEEP', false], ['LEEP', false], ['LEEP', false]]);
}
// What usually comes next, when the name was cut after its first operation.
{
  const names = (t: string) => suggestNames(t, '', [], true).map((n) => n.name);
  assert.ok(names('HYSTEROSCOPY, DIL…').includes(caps('HYSTEROSCOPY, DILATION AND CURETTAGE')));
  assert.ok(names('EXAM UNDER ANESTHESIA, IUD R…').includes(caps('EXAM UNDER ANESTHESIA, IUD REMOVAL')));
  assert.ok(names('Diagnostic laparoscopy, …').includes(caps('DIAGNOSTIC LAPAROSCOPY, OVARIAN CYSTECTOMY')));
  assert.ok(!names('TOTAL VAGINAL HYS…').some((n) => /HYSTEROSCOPY/.test(n)));
  assert.ok(!names('RIGHT OVARIAN CYST…').some((n) => /CYSTOSCOPY/.test(n)));
}

// ── Fifteenth review ── More of the common names, and only what fits after a drainage or an excision.
{
  const names = (t: string) => suggestNames(t, '', [], true).map((n) => n.name);
  assert.ok(names('LASER ABLATION OF V…').some((n) => /VULVA/.test(n)));
  assert.ok(names('WIDE LOCAL EXC…').length);
  assert.ok(!names('INCISION AND DRAINAGE, …').some((n) => /HYSTERECTOMY|SALPING/.test(n)));
}
for (const status of ['Delayed', 'On Hold', 'In Transport']) {
  const got = readOrPaste(`10:05 AM ${status} KFK OR 14 Doe, Jane L 67 y.o. / F 33445566 COLD KNIFE CONIZATION Quill, Anna, MD KFK MAIN OR`).cases[0];
  assert.deepEqual([got.room, got.procedure, got.surgeon], ['KFK OR 14', 'COLD KNIFE CONIZATION', 'Quill'], status);
}

// ── Sixteenth review ── A copied row without tabs keeps the whole operation, or says that something was taken out.
for (const name of ['EXAM UNDER ANESTHESIA, PEDIATRIC', 'EXAM UNDER ANESTHESIA, SUTURE REMOVAL', 'REPAIR, 4TH DEGREE LACERATION, DELAYED', 'SACRAL NERVE STIMULATOR, BATTERY CHANGE', 'EXAM UNDER ANESTHESIA, ZEBRAFISH']) {
  const c = readOrPaste(`7:45 AM Scheduled KFK OR 04 Doe, Jane 35 y.o. / F 10443455 ${name} Quill, Anna, MD KFK MAIN OR`).cases[0];
  assert.equal(c.procedure, name);
  assert.equal(!!c.unsure?.length, /ZEBRA/.test(name), name);
}
{
  const c = readOrPaste('7:45 AM Scheduled KFK OR 04 Doe, Jane 35 y.o. / F 10443455 GARMENT, TROUSER LEEP Quill, Anna, MD KFK MAIN OR').cases[0];
  assert.ok(c.unsure?.length, 'something was taken out of the name: she is told');
}
// A sliced name with no "…" is still asked about once it is in the plan; whole names are not.
for (const n of ['BARTHOLIN GLAND MARSUPIALIZATIC', 'IUD REMC', 'COLPOCLEISIS, PERINEORRHAPHY, C']) assert.equal(endsMidWord(n), true, n);
for (const n of [...COMMON, 'TLH, BS', 'EUA, VAC CHANGE', 'LAPAROSCOPY, OPEN', 'PESSARY FITTING']) assert.equal(endsMidWord(n), false, n);
assert.ok(checkDay({ ...emptyDayPlan(), or: [one('KFK OR 1', ['7:30 AM IUD REMC (Quill)'])] }, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-12', [], {}).some((c) => /may be cut off/.test(c.text)));
// Basic for an R1 alone: only when every word of the name is.
for (const n of ['HYSTEROSCOPY, RESECTION OF UTERINE SEPTUM', 'TUBAL REANASTOMOSIS, LAPAROSCOPIC', 'CERCLAGE, ABDOMINAL, LAPAROSCOPIC', 'LAPAROSCOPIC APPENDECTOMY', 'LAPAROSCOPIC EXCISION OF RECTOVAGINAL NODULE']) assert.equal(basicCase(n), false, n);
for (const n of ['7:30 AM HYSTEROSCOPY, D&C, POLYPECTOMY (Quill)', '0730 LAPAROSCOPIC BILATERAL SALPINGECTOMY', 'EXAM UNDER ANESTHESIA, IUD REMOVAL', 'HYSTEROSCOPY, DIL…', 'TF D&C']) assert.equal(basicCase(n), true, n);
// Cut right after a comma.
assert.ok(suggestNames('ROBOTIC SACROCOLPOPEXY, MIDURETHRAL SLING,…', '', [], true).some((n) => n.name.endsWith('CYSTOSCOPY')));

// ── Seventeenth review ──
// Two rooms and one R1: they have the basic one, and the bigger one is left to ask about.
const loneR1 = { ...emptyDayPlan(), or: [{ ...pair, id: 'a', room: 'KFK OR 1', residentIds: ['r1'], cases: ['7:30 AM TLH, BS'] }, { ...pair, id: 'b', room: 'KFK OR 2', residentIds: [], cases: ['7:30 AM HYSTEROSCOPY, D&C'] }] };
assert.deepEqual(spreadResidents(loneR1, { services: ['Benign Gyn'] }, [person('r1', 1)]).or.map((b) => b.residentIds), [[], ['r1']]);
assert.ok(checkDay({ ...emptyDayPlan(), or: [one('KFK OR 1', ['7:30 AM LEEP'], 'Whit… OR')] }, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-12', [], {}).some((c) => /attending's name is cut off/.test(c.text)));
assert.ok(suggestNames('LAPAROSCOPIC BILATERAL &', '', [], true).some((n) => /^LAPAROSCOPIC BILATERAL SALPINGECTOMY/.test(n.name)));
assert.ok(suggestNames('DILATION AND E', '', [], true).some((n) => n.name === 'DILATION AND EVACUATION'));

// ── Eighteenth review ── No column names: the operation is the cell before the attending, and a note is never it without a mark.
for (const note of ['Robot 2', 'Frozen section', 'Latex allergy', 'Block time release', 'Needs interpreter', 'Pt deaf', '+ Uro co-surgeon', 'Possible hysterectomy if bleeding']) {
  const copied = (proc: string) => readOrPaste(`\t8:05 AM\tScheduled HCH OR 09\t\tDoe, Jane\t40308346\t${note}\t${proc}\tQuill, Anna, MD`).cases[0];
  assert.deepEqual([copied('PORT PLACEMENT').procedure, copied('PORT PLACEMENT').surgeon, !!copied('PORT PLACEMENT').unsure], ['PORT PLACEMENT', 'Quill', /hyst/.test(note)], note);
  if (copied('')) assert.ok(copied('').unsure?.length, `${note}: alone it is asked about`);
}
for (const note of ['+ Uro co-surgeon', 'Co-surgeon Dr. Wells', 'GU cosurgeon']) {
  const c = readOrPaste(`7:30 AM Scheduled HCH OR 09 Doe, Jane 40 y.o. / F 40308346 ${note} CERVICAL CERCLAGE, MCDONALD Quill, Anna, MD HCH GYN ONCOLOGY`).cases[0];
  assert.deepEqual([c.procedure, c.surgeon, !!c.unsure], ['CERVICAL CERCLAGE, MCDONALD', 'Quill', true], note);
}
for (const [text, name] of [['ROBOTIC SACROCOLPOPEXY, SUPRA…', 'ROBOTIC SACROCOLPOPEXY, SUPRACERVICAL HYSTERECTOMY'], ['LYMPHADENECTOMY, PELVIC ANL', 'LYMPHADENECTOMY, PELVIC AND PARA-AORTIC'], ['VAGINAL HYSTERECTOMY, UTER', 'VAGINAL HYSTERECTOMY, UTEROSACRAL LIGAMENT SUSPENSION'], ['DIAGNOSTIC LAPAROSCOPY, POSS…', 'DIAGNOSTIC LAPAROSCOPY, POSSIBLE LAPAROTOMY']]) assert.equal(suggestNames(text, '', [], true)[0]?.name, caps(name));

// ── Nineteenth review ──
for (const [text, name] of [['INSERTION, TAN…', 'INSERTION, TANDEM AND OVOID'], ['VULVECTOMY, P…', 'VULVECTOMY, PARTIAL'], ['LASER ABLATIO…', 'LASER ABLATION, VULVA'], ['WOUND EXPLO…', 'WOUND EXPLORATION']]) assert.ok(suggestNames(text, '', [], true).some((n) => n.name === caps(name)), text);
assert.ok(!suggestNames('WOUND EXPLO…', '', [], true).some((n) => /EXPLORATORY$/.test(n.name)));
const cysto = { ...emptyDayPlan(), or: [one('KFK OR 1', ['7:30 AM TVH, BS, USLS, CYSTO'], 'Quill OR')] };
assert.ok(!checkDay(cysto, { services: ['Benign Gyn'], pagers: [] } as never, '2027-01-12', [], {}).some((c) => /cut off/.test(c.text)));

// A line that starts with a time but names no operation the app knows is shown, not dropped (2026-12-27).
{
  const t = readOrPaste('KFK OR 02\n0730 TLH, BS Dr. Quill\n0900 Zorbing Dr. Quill\n11:15 Zorbing Dr. Quill');
  assert.deepEqual([t.cases.length, t.unread], [1, ['0900 Zorbing Dr. Quill', '11:15 Zorbing Dr. Quill']]);
}
