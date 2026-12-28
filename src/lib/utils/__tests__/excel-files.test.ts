// Run: npx tsx src/lib/utils/__tests__/excel-files.test.ts
// Real .xlsx bytes through the Excel reader: a new version of it must not move a
// date by a day or drop a row. Made-up names.
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { readMasterScheduleBytes } from '../master-schedule';
import { readStudentFile } from '../student-list';

const _ = null;
// Dates as Excel keeps them: a day number with a date format.
const day = (iso: string) => ({ t: 'n', v: Date.parse(`${iso}T00:00:00Z`) / 864e5 + 25569, z: 'm/d/yyyy' });
const bytes = (sheets: Record<string, unknown[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

async function main() {
  for (const zone of ['America/Denver', 'UTC', 'Asia/Tokyo']) {
    process.env.TZ = zone;
    const master = await readMasterScheduleBytes(bytes({
      'Rotations, Vacations': [
        [],
        [_, _, day('2026-12-28'), day('2026-01-04'), day('2026-01-11'), day('2026-01-18')],
        [_, _, _, 1, 2, 3],
        [_, 'Alder', 'Holiday', 'UU Gyn', 'OB Days', 'Clinics', 'Alder'],
        [_, _, _, 1, 2, 3],
        [_, 'Fir', 'Holiday', 'Float', 'Onc', _, 'Fir'],
        [_, _, _, 1, 2, 3],
        [_, 'Hazel', 'Holiday', 'Onc', 'UU Gyn', _, 'Hazel'],
        [_, _, 'Vacations', _, 'Alder', _],
      ],
      'R4 Call': [[], ['Friday Date', 'Friday/Sunday'], [day('2027-01-08'), 'Hazel']],
    }), 'made-up.xlsx');
    assert.deepEqual(master.weeks, ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18'], zone);
    assert.deepEqual(master.people.map((p) => `${p.name}:${p.pgy}`), ['Alder:1', 'Fir:3', 'Hazel:4'], zone);
    assert.deepEqual(master.vacations, { '2027-01-11': ['Alder'] }, zone);
    assert.equal(master.call[0]?.friday, '2027-01-08', zone);

    const file = { name: 'made-up.xlsx', arrayBuffer: async () => bytes({
      'Jan 4 - Jan 15': [['LIC Students', day('2026-01-04'), day('2026-01-11')], ['Rowan Quill - LIC', 'UU GYN', 'UU GYN ONC']],
    }) } as unknown as File;
    const list = await readStudentFile(file, '2026-12-28');
    assert.ok(!('problem' in list), zone);
    assert.deepEqual(list.stays.map((s) => s.start), ['2027-01-04', '2027-01-11'], zone);
  }
  console.log('excel-files tests passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
