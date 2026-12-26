import { existsSync } from 'node:fs';
import { readPicture, readerPath } from '@/lib/mac-reader';

export const dynamic = 'force-dynamic';

/**
 * Finds the words on a screenshot with the Mac's own text reader
 * (native/read-image.swift, Apple Vision, on the device). The picture can hold
 * patient names and MRNs: it goes from the browser to this server on the same
 * Mac, through the reader's stdin, and is gone. Nothing is written to disk,
 * logged or sent anywhere, and an error never repeats what was read.
 * 404 when the reader isn't there (not a Mac), 500 when it failed or is still
 * getting ready (mac-reader.ts): the browser then reads alone.
 */
const MAX_BYTES = 40_000_000;

const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(req: Request) {
  if (req.headers.get('sec-fetch-site') !== 'same-origin') return fail('Only this app can use this.', 403);
  if (!existsSync(readerPath())) return fail('No reader on this computer.', 404);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return fail('That picture is too large.', 413);
  const picture = Buffer.from(await req.arrayBuffer());
  if (!picture.length || picture.length > MAX_BYTES) return fail('That picture is empty or too large.', 413);
  const words = await readPicture(picture);
  return words ? new Response(words, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) : fail('The picture could not be read.', 500);
}
