import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Runs the Mac's own text reader (native/read-image.swift). Server only.
 *
 * macOS prepares its reading model the first time a newly built reader runs,
 * which took over a minute on her Mac; after that a picture takes under a
 * second. So the reader is run once on a made-up picture (native/warm-up.png)
 * when it is built and when the app starts, and a screenshot never waits for
 * it: until it is ready the browser reads alone.
 */
export const readerPath = () => path.join(process.cwd(), 'native', 'read-image');
const READ_MS = 15_000;
const WARM_MS = 300_000;

/** Picture in on stdin, words out as JSON. Null when it fails or takes too long. */
export function runReader(reader: string, picture: Buffer, timeout: number): Promise<string | null> {
  return new Promise((done) => {
    const child = spawn(/*turbopackIgnore: true*/ reader, [], { stdio: ['pipe', 'pipe', 'ignore'], timeout, killSignal: 'SIGKILL' });
    const out: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.on('error', () => done(null));
    child.on('close', (code) => done(code === 0 ? Buffer.concat(out).toString('utf8') : null));
    child.stdin.on('error', () => {});
    child.stdin.end(picture);
  });
}

// Shared by the start-up hook and the route, which Next bundles separately.
const shared = globalThis as { __readerWarming?: Promise<void> | null };

/** Get the reader ready, one run at a time. Never throws. */
export function warmReader(reader = readerPath(), sample = path.join(process.cwd(), 'native', 'warm-up.png')): Promise<void> {
  if (!existsSync(/*turbopackIgnore: true*/ reader)) return Promise.resolve();
  return shared.__readerWarming ??= readFile(/*turbopackIgnore: true*/ sample)
    .then((picture) => runReader(reader, picture, WARM_MS))
    .then(() => {}, () => {})
    .finally(() => { shared.__readerWarming = null; });
}

/** The words on a picture, or null when the reader failed or is still getting ready. */
export async function readPicture(picture: Buffer, reader = readerPath(), timeout = READ_MS): Promise<string | null> {
  if (shared.__readerWarming) return null;
  const started = Date.now();
  const words = await runReader(reader, picture, timeout);
  // Too slow: macOS is preparing the model again. Let that finish, off to the side.
  if (words === null && Date.now() - started >= timeout) void warmReader(reader);
  return words;
}
