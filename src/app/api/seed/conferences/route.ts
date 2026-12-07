import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const dynamic = 'force-dynamic';

/**
 * The coordinator's Pre-Op and M&M assignment email, kept on her Mac in
 * data/conference-assignments.txt (git-ignored: residents' and faculty names
 * stay out of the repository). The Conferences page and This week load it
 * once, when the browser has no conferences yet, so the calendar is never
 * empty. Names only; the email holds no patient information.
 */
async function read(name: string): Promise<string | null> {
  try { return await readFile(path.join(process.cwd(), 'data', name), 'utf8'); } catch { return null; }
}

/** Also data/extra-conferences.json: conferences she named that are not in the coordinator's email (e.g. her journal club). */
export async function GET() {
  const text = await read('conference-assignments.txt');
  let extras: unknown[] = [];
  try { extras = JSON.parse((await read('extra-conferences.json')) ?? '[]'); } catch { extras = []; }
  return Response.json({ text, extras: Array.isArray(extras) ? extras : [] });
}
