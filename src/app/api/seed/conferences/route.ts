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
export async function GET() {
  try {
    const text = await readFile(path.join(process.cwd(), 'data', 'conference-assignments.txt'), 'utf8');
    return Response.json({ text });
  } catch {
    return Response.json({ text: null }, { status: 404 });
  }
}
