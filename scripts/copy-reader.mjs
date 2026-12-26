// Puts the on-device text reader (Tesseract) where the app can serve it, so a
// pasted Epic screenshot is read in the browser and never needs the internet.
// Runs before `npm run dev` and `npm run build`; public/ocr is not committed.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = (name) => dirname(require.resolve(`${name}/package.json`));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ocr');
mkdirSync(out, { recursive: true });

copyFileSync(join(root('tesseract.js'), 'dist', 'worker.min.js'), join(out, 'worker.min.js'));
copyFileSync(join(root('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'), join(out, 'eng.traineddata.gz'));
const core = root('tesseract.js-core');
for (const f of readdirSync(core).filter((f) => /-lstm\.wasm\.js$/.test(f))) copyFileSync(join(core, f), join(out, f));

// On a Mac with Apple's compiler, also build the Mac's own text reader
// (native/read-image.swift), which reads small letters better. Without it the
// app reads with Tesseract alone.
if (process.platform === 'darwin') {
  const source = join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'read-image.swift');
  const built = join(dirname(source), 'read-image');
  const fresh = existsSync(built) && statSync(built).mtimeMs > statSync(source).mtimeMs;
  if (!fresh) {
    try {
      execFileSync('swiftc', ['-O', source, '-o', built], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 180_000 });
      // The first run of a new reader makes macOS prepare its model, which can
      // take a minute or two. Do it now, on a made-up picture (mac-reader.ts).
      console.log("Getting the Mac's text reader ready. This can take a minute or two, once.");
      try { execFileSync(built, [], { input: readFileSync(join(dirname(source), 'warm-up.png')), stdio: ['pipe', 'ignore', 'ignore'], timeout: 300_000 }); }
      catch { console.warn("The Mac's text reader isn't ready yet. The app tries again when it starts."); }
    } catch { console.warn("Could not build the Mac's text reader. Screenshots will be read with Tesseract alone."); }
  }
}
