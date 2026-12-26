// What the second independent review found (2026-12-26). Made-up patients, MRNs and surgeons only.
import assert from 'node:assert/strict';
import { addCases, casesNotIn, initialsOf, readOrPaste } from '../or-paste';
import { looksMisread } from '../case-names';
import { restPostCall, spreadResidents } from '../nightly-plan';
import { emptyDayPlan, type AssignmentBlock, type ScheduleResident } from '../schedule-builder';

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
assert.ok(kept.some((l) => /HYSTEROSCOPY/.test(l)) && kept.some((l) => /VULVECTOMY/.test(l)), kept.join('|'));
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
