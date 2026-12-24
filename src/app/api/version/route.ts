import { readFileSync } from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

/**
 * The build this server is running, read once when it starts: during an update
 * the file on disk is already the new build while the old server still answers.
 */
const version = (() => {
  try { return readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim(); } catch { return null; }
})();

export function GET() {
  return Response.json({ version }, { headers: { 'Cache-Control': 'no-store' } });
}
