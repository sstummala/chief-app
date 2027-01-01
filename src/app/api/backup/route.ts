import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { keepKey } from '@/lib/utils/backup';
import { backupName, oldBackups } from '@/lib/utils/auto-backup';

export const dynamic = 'force-dynamic';

/**
 * Writes the browser's daily backup into data/backups on her Mac (auto-backup.ts).
 * Only from the app itself on this Mac: a request from any other page or
 * address is turned away. Only the keys a backup may hold are written.
 */
const DIR = () => path.join(process.cwd(), 'data', 'backups');
const MAX_BYTES = 25 * 1024 * 1024;

function local(req: Request): boolean {
  const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '');
  const origin = req.headers.get('origin');
  const localName = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  if (!localName(host)) return false;
  if (!origin) return true;
  try { return localName(new URL(origin).hostname); } catch { return false; }
}

export async function POST(req: Request) {
  if (!local(req)) return Response.json({ error: 'Backups are saved only from the app on this Mac.' }, { status: 403 });
  if (!(req.headers.get('content-type') ?? '').includes('application/json')) return Response.json({ error: 'Not a backup.' }, { status: 415 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return Response.json({ error: 'The backup is too large to save.' }, { status: 413 });
  let body: { date?: unknown; backup?: { exportVersion?: unknown; data?: unknown } };
  try { body = JSON.parse(text); } catch { return Response.json({ error: 'Not a backup.' }, { status: 400 }); }
  const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  const data = body.backup?.data;
  if (!date || body.backup?.exportVersion !== 1 || !data || typeof data !== 'object') return Response.json({ error: 'Not a backup.' }, { status: 400 });
  const kept = Object.fromEntries(Object.entries(data as Record<string, unknown>).filter(([k, v]) => keepKey(k) && typeof v === 'string'));
  const file = backupName(date);
  await mkdir(DIR(), { recursive: true });
  await writeFile(path.join(DIR(), file), JSON.stringify({ ...body.backup, data: kept }, null, 2), 'utf8');
  for (const old of oldBackups(await readdir(DIR()))) await rm(path.join(DIR(), old), { force: true });
  return Response.json({ file });
}
