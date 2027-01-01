// Automatic backups and "What you used" (2027-01-01). Made-up names.
import assert from 'node:assert/strict';
import { backupDue, backupName, oldBackups } from '../auto-backup';
import { usageLabel, usageRows, usageSummary, type UsageLog } from '../usage';

// Backups: once a day, one file per day, the newest 30 kept.
assert.equal(backupDue(null, '2027-01-02'), true);
assert.equal(backupDue({ date: '2027-01-02', at: '', file: '' }, '2027-01-02'), false);
assert.equal(backupDue({ date: '2027-01-01', at: '', file: '' }, '2027-01-02'), true);
assert.equal(backupName('2027-01-02'), 'chief-backup-2027-01-02.json');
const names = Array.from({ length: 33 }, (_, i) => backupName(`2027-01-${String(i + 1).padStart(2, '0')}`).replace('2027-01-32', '2027-02-01').replace('2027-01-33', '2027-02-02'));
assert.deepEqual(oldBackups([...names, 'notes.txt', 'master-schedule.xlsx']), names.slice(0, 3), 'oldest three go, other files stay');
assert.deepEqual(oldBackups(names.slice(0, 5)), []);

// Usage: wording only, never anything that could be someone's details.
const roster = ['Alder', 'Rowan', 'Birch'];
assert.equal(usageLabel('  Copy  ', roster), 'Copy');
assert.equal(usageLabel('Open in Outlook', roster), 'Open in Outlook');
assert.equal(usageLabel('Suggest the day', roster), 'Suggest the day');
assert.equal(usageLabel('AM pager', roster), 'AM pager');
assert.equal(usageLabel('Alder (R3)', roster), null, 'digits');
assert.equal(usageLabel('Email Birch', roster), null, 'a name');
assert.equal(usageLabel('JD TLH', roster), null, 'initials');
assert.equal(usageLabel('Mon 1/4', roster), null);
assert.equal(usageLabel('x'.repeat(60), roster), null, 'too long');
assert.equal(usageLabel('someone@x.edu', roster), null);

const log: UsageLog = { since: '2027-01-01', counts: {
  'Nightly email': { n: 5, last: '2027-01-03' },
  'Nightly email · Copy': { n: 4, last: '2027-01-03' },
  'This week · What you used': { n: 1, last: '2027-01-02' },
  'Nightly email · Open OR': { n: 9, last: '2027-01-03' },
} };
const rows = usageRows(log);
assert.equal(rows[0].page, 'Nightly email');
assert.deepEqual(rows[0].items.map((i) => i.what), ['Open OR', '(opened the page)', 'Copy']);
const sum = usageSummary(log, '2027-01-08');
assert.ok(sum.startsWith('Chief app use, 2027-01-01 to 2027-01-08:\n\nNightly email\n- Open OR: 9'), sum);

console.log('backups and usage ok');
