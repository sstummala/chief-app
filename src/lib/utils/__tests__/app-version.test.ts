import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import manifest from '../../../app/manifest';
import { fetchVersion, isNewVersion } from '../app-version';

const answer = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

async function main() {
  assert.equal(isNewVersion('a', 'b'), true);
  assert.equal(isNewVersion('a', 'a'), false);
  assert.equal(isNewVersion(null, 'b'), false);
  assert.equal(isNewVersion('a', null), false);

  assert.equal(await fetchVersion(answer({ version: 'abc' })), 'abc');
  assert.equal(await fetchVersion(answer({ version: null })), null);
  assert.equal(await fetchVersion(answer({ version: 'abc' }, 500)), null);
  assert.equal(await fetchVersion((async () => { throw new Error('restarting'); }) as typeof fetch), null);

  // Changing these makes Chrome treat an installed copy as another app.
  const m = manifest();
  assert.equal(m.id, '/');
  assert.equal(m.start_url, '/');
  assert.equal(m.display, 'standalone');
  for (const icon of m.icons ?? []) assert.ok(existsSync(`public${icon.src}`), `missing ${icon.src}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
