import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

/**
 * Finds the words on a screenshot with the Mac's own text reader
 * (native/read-image.swift, Apple Vision, on the device). The picture can hold
 * patient names and MRNs: it goes from the browser to this server on the same
 * Mac, through the reader's stdin, and is gone. Nothing is written to disk,
 * logged or sent anywhere, and an error never repeats what was read.
 * 404 when the reader isn't there (not a Mac): the browser then reads alone.
 */
const reader = () => path.join(process.cwd(), 'native', 'read-image');
const MAX_BYTES = 40_000_000;

const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

function run(picture: Buffer): Promise<string | null> {
  return new Promise((done) => {
    const child = spawn(reader(), [], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 30_000 });
    const out: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.on('error', () => done(null));
    child.on('close', (code) => done(code === 0 ? Buffer.concat(out).toString('utf8') : null));
    child.stdin.on('error', () => {});
    child.stdin.end(picture);
  });
}

export async function POST(req: Request) {
  if (req.headers.get('sec-fetch-site') !== 'same-origin') return fail('Only this app can use this.', 403);
  if (!existsSync(reader())) return fail('No reader on this computer.', 404);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return fail('That picture is too large.', 413);
  const picture = Buffer.from(await req.arrayBuffer());
  if (!picture.length || picture.length > MAX_BYTES) return fail('That picture is empty or too large.', 413);
  const words = await run(picture);
  return words ? new Response(words, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) : fail('The picture could not be read.', 500);
}
