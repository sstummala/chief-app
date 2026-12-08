import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const dynamic = 'force-dynamic';

/**
 * The program's master schedule export, kept on her Mac in data/ (git-ignored:
 * residents' names stay out of the repository). Any .xlsx there whose name has
 * "Master-Schedule" in it; the newest name wins (they start with a date). This
 * week and the nightly plan read it in when the browser has none, so the
 * roster, vacations and weekend call are there without loading a file. Names
 * and rotations only; no patient information.
 */
async function seedFile(): Promise<string | null> {
  try {
    const dir = path.join(process.cwd(), 'data');
    const names = (await readdir(dir)).filter((n) => /master.?schedule/i.test(n) && /\.xlsx$/i.test(n)).sort();
    return names.length ? path.join(dir, names[names.length - 1]) : null;
  } catch {
    return null;
  }
}

function headers(file: string): HeadersInit {
  return {
    'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'x-file-name': encodeURIComponent(path.basename(file)),
  };
}

export async function HEAD() {
  const file = await seedFile();
  return file ? new Response(null, { headers: headers(file) }) : new Response(null, { status: 404 });
}

export async function GET() {
  const file = await seedFile();
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await readFile(file)), { headers: headers(file) });
}
