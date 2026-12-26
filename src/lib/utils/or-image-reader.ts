/**
 * Finds the words on a pasted screenshot, on this computer only. Two readers:
 * the Mac's own (through this app's server on the same Mac, in memory) and
 * Tesseract in the browser, whose files the app serves itself (public/ocr, from
 * scripts/copy-reader.mjs). Nothing is written to storage and nothing leaves the
 * Mac. Layout is or-image.ts.
 */
import { cellsMissing, type ImageWord } from './or-image';

/** Letters are read best at about this height. */
const LETTER_HEIGHT = 28;
const MAX_PIXELS = 26_000_000;

export const isImage = (f: File | null | undefined): f is File => !!f && f.type.startsWith('image/');

/** The pictures in a paste or a drop. In a paste, text wins when both are there (Excel copies both). */
export function imagesIn(data: DataTransfer | null, pasted: boolean): File[] {
  if (!data || (pasted && data.getData('text/plain').trim())) return [];
  return [...data.files].filter(isImage);
}

/** Gray, and dark on white everywhere: also in a dark theme, a title bar and a selected (blue) row, which is otherwise not seen at all. */
function prepare(image: ImageBitmap, wanted: number): { canvas: HTMLCanvasElement; scale: number } {
  const scale = Math.min(wanted, Math.sqrt(MAX_PIXELS / (image.width * image.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = px;
  for (let y = 0; y < height; y++) {
    const counts = new Uint32Array(256);
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) {
      const gray = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      data[i] = gray;
      counts[gray]++;
    }
    let mid = 0;
    for (let n = 0; (n += counts[mid]) < width / 2;) mid++;
    // The row's own background becomes white and whatever differs from it dark.
    const stretch = 255 / Math.max(mid, 255 - mid);
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) {
      const v = 255 - Math.abs(data[i] - mid) * stretch;
      data[i] = data[i + 1] = data[i + 2] = v;
    }
  }
  ctx.putImageData(px, 0, 0);
  return { canvas, scale };
}

/** The columns of the list below `top`: stretches of ink with a clear gap between them. In the canvas's own pixels. */
function lanes(canvas: HTMLCanvasElement, top: number, gap: number): { left: number; width: number }[] {
  const { width, height } = canvas;
  if (height - top < 10) return [];
  const { data } = canvas.getContext('2d')!.getImageData(0, top, width, height - top);
  const inked = new Uint8Array(width);
  for (let i = 0; i < data.length; i += 4) if (data[i] < 150) inked[(i / 4) % width] = 1;
  const out: { left: number; right: number }[] = [];
  for (let x = 0; x < width; x++) {
    if (!inked[x]) continue;
    const last = out.at(-1);
    if (last && x - last.right <= gap) last.right = x; else out.push({ left: x, right: x });
  }
  const pad = Math.floor(gap / 2);
  return out.filter((l) => l.right - l.left > gap / 2).map((l) => ({ left: Math.max(0, l.left - pad), width: Math.min(width, l.right + pad) - Math.max(0, l.left - pad) }));
}

export interface Reading { first: ImageWord[]; second: ImageWord[] }

/**
 * The Mac's own text reader (/api/read-image), or null when it isn't there. The
 * picture goes to the app's server on this same Mac and nowhere else. It reads
 * small letters poorly, so it gets the picture enlarged. It says it is sure of
 * everything, misread words too, so what it finds still needs the second
 * reading to agree.
 */
async function readOnMac(image: ImageBitmap): Promise<ImageWord[] | null> {
  const once = async (wanted: number) => {
    const scale = Math.min(wanted, Math.sqrt(MAX_PIXELS / (image.width * image.height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    canvas.width = canvas.height = 0;
    const res = png && await fetch('/api/read-image', { method: 'POST', body: png, cache: 'no-store' });
    if (!res || !res.ok) return null;
    const { words } = await res.json() as { words: Omit<ImageWord, 'confidence'>[] };
    // Its boxes stand a little above and below the letters.
    return words.map((w) => {
      const pad = (w.y1 - w.y0) * 0.1;
      return { text: w.text, confidence: 90, x0: w.x0 / scale, x1: w.x1 / scale, y0: (w.y0 + pad) / scale, y1: (w.y1 - pad) / scale };
    });
  };
  try {
    const words = await once(2);
    if (!words?.length) return null;
    const heights = words.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
    const best = LETTER_HEIGHT / heights[Math.floor(heights.length / 2)];
    return best > 2.4 ? await once(Math.min(4, best)) ?? words : words;
  } catch { return null; }
}

/** One picture at a time, however many were dropped. */
let line: Promise<unknown> = Promise.resolve();

/** Read the picture twice: with the Mac's reader and Tesseract, or with Tesseract at two sizes. `wanted` is asked when its turn comes. */
export function readWords(image: ImageBitmap, wanted: () => boolean = () => true): Promise<Reading | null> {
  const mine = line.then(() => (wanted() ? readNow(image) : null));
  line = mine.catch(() => {});
  return mine;
}

async function readNow(image: ImageBitmap): Promise<Reading> {
  const onMac = await readOnMac(image);
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr',
    workerBlobURL: false, cacheMethod: 'none', errorHandler: () => {},
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const read = async (wanted: number) => {
      const { canvas, scale } = prepare(image, wanted);
      const recognize = async (rectangle?: { left: number; top: number; width: number; height: number }) => {
        const { data } = await worker.recognize(canvas, rectangle ? { rectangle } : {}, { blocks: true, text: false });
        return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).map((w) => ({
          text: w.text, confidence: w.confidence, x0: w.bbox.x0 / scale, y0: w.bbox.y0 / scale, x1: w.bbox.x1 / scale, y1: w.bbox.y1 / scale,
        }));
      };
      let words = await recognize();
      const missing = cellsMissing(words);
      if (missing?.blanks) {
        // Column by column instead: within one column the lines don't run into each other.
        const top = Math.round((missing.top + 1) * scale);
        const heights = words.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
        const byColumn = words.filter((w) => w.y0 < missing.top);
        for (const l of lanes(canvas, top, heights[Math.floor(heights.length / 2)] * scale)) byColumn.push(...await recognize({ ...l, top, height: canvas.height - top }));
        if ((cellsMissing(byColumn)?.blanks ?? Infinity) < missing.blanks) words = byColumn;
      }
      canvas.width = canvas.height = 0;
      return { words, scale };
    };
    const probe = await read(2);
    const heights = probe.words.filter((w) => /[A-Z0-9]{2}/.test(w.text)).map((w) => w.y1 - w.y0).sort((a, b) => a - b);
    if (!heights.length) return { first: onMac ?? [], second: [] };
    const best = Math.min(4, Math.max(1, LETTER_HEIGHT / heights[Math.floor(heights.length / 2)]));
    if (onMac) return { first: onMac, second: Math.abs(best / probe.scale - 1) > 0.15 ? (await read(best)).words : probe.words };
    const first = await read(best);
    // Two readings at the same size would always agree.
    const second = Math.abs(first.scale / probe.scale - 1) > 0.15 ? probe : await read(first.scale * 0.8);
    return { first: first.words, second: second.words };
  } finally {
    await worker.terminate();
  }
}
