import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanLink } from '@/lib/utils/calendar-link';

export const dynamic = 'force-dynamic';

/**
 * Reads the program's call and coverage calendars through her own Google Apps
 * Script link (calendar-link.ts). The link is kept on her Mac in
 * data/calendar-link.txt (git-ignored): whoever has it can read those
 * calendars, so it never goes to the browser, a backup or the repository.
 * Reading only: names and dates, no patient information.
 */
const file = () => path.join(process.cwd(), 'data', 'calendar-link.txt');

const savedLink = async () => {
  try { return cleanLink(await readFile(file(), 'utf8')); } catch { return null; }
};

/**
 * A copy of the same calendars someone read for her, in
 * data/calendar-copy.json ({ fetchedAt, calendars }, git-ignored). Used until
 * she links them, so call and vacation are right as of that day.
 */
const savedCopy = async () => {
  try {
    const c = JSON.parse(await readFile(path.join(process.cwd(), 'data', 'calendar-copy.json'), 'utf8')) as { fetchedAt?: unknown; calendars?: unknown };
    return typeof c.fetchedAt === 'string' && Array.isArray(c.calendars) ? { fetchedAt: c.fetchedAt, calendars: c.calendars } : null;
  } catch { return null; }
};

const fail = (error: string, status: number) => Response.json({ error }, { status });

async function read(link: string): Promise<{ calendars: unknown[] } | { error: string }> {
  try {
    const res = await fetch(link, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    try {
      const json = JSON.parse(text) as { calendars?: unknown };
      if (Array.isArray(json.calendars)) return { calendars: json.calendars };
    } catch { /* a web page, not the script's answer */ }
    return { error: 'Google answered with a page instead of the calendars. In the script, open Deploy, Manage deployments, and check "Execute as: Me" and "Who has access: Anyone".' };
  } catch {
    return { error: 'Google could not be reached. Check the internet connection.' };
  }
}

export async function GET() {
  const link = await savedLink();
  if (!link) return Response.json({ linked: false, copy: await savedCopy() });
  const result = await read(link);
  return 'error' in result ? fail(result.error, 502) : Response.json({ linked: true, ...result });
}

/** Saves the link after trying it once; an empty link unlinks. */
export async function POST(req: Request) {
  // Only this app's own pages, not another site open in the browser.
  if (req.headers.get('sec-fetch-site') !== 'same-origin') return fail('Not allowed.', 403);
  const body = await req.json().catch(() => null) as { link?: unknown } | null;
  if (typeof body?.link !== 'string') return fail('Paste the link first.', 400);
  if (!body.link.trim()) {
    await writeFile(file(), '').catch(() => undefined);
    return Response.json({ linked: false });
  }
  const link = cleanLink(body.link);
  if (!link) return fail('That is not the web app link. It starts with https://script.google.com/ and ends with /exec.', 400);
  const result = await read(link);
  if ('error' in result) return fail(result.error, 502);
  await mkdir(path.dirname(file()), { recursive: true });
  await writeFile(file(), link + '\n', { mode: 0o600 });
  return Response.json({ linked: true, ...result });
}
