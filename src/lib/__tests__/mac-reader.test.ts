import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readPicture, runReader, warmReader } from '../mac-reader';

// Stand-ins for the Mac's reader, which only exists on a Mac.
const dir = mkdtempSync(path.join(tmpdir(), 'reader-'));
const script = (name: string, body: string) => {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
};
const picture = Buffer.from('made up');

async function main() {
  const good = script('good', 'cat');
  assert.equal(await runReader(good, picture, 5000), 'made up', 'the picture goes in on stdin and the answer comes back');
  assert.equal(await runReader(script('bad', 'exit 1'), picture, 5000), null);
  assert.equal(await runReader(path.join(dir, 'missing'), picture, 5000), null);

  // While it is getting ready a screenshot does not wait for it.
  const sample = path.join(dir, 'sample');
  writeFileSync(sample, 'x');
  const warming = warmReader(script('slow', 'exec sleep 0.5'), sample);
  const asked = Date.now();
  assert.equal(await readPicture(picture, good), null);
  assert.ok(Date.now() - asked < 300, 'answers straight away');
  await warming;
  assert.equal(await readPicture(picture, good), 'made up', 'ready afterwards');

  // Too slow: give up on this picture, and get it ready again with the long limit.
  const mark = path.join(dir, 'warmed');
  const cold = script('cold', `if [ -f "${mark}.1" ]; then touch "${mark}"; else touch "${mark}.1"; exec sleep 5; fi`);
  assert.equal(await readPicture(picture, cold, 1000), null);
  await warmReader(cold);
  assert.ok(existsSync(mark), 'it was run again after the slow one');

  // No reader (not a Mac), or no sample: nothing happens and nothing breaks.
  await warmReader(path.join(dir, 'missing'));
  await warmReader(good, path.join(dir, 'no-sample'));
  assert.equal(await readPicture(picture, good), 'made up');
}

main().then(() => { rmSync(dir, { recursive: true, force: true }); console.log('mac-reader: ok'); }, (e) => { console.error(e); process.exit(1); });
