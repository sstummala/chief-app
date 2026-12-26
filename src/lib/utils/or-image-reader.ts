/**
 * Finds the words on a pasted screenshot, in this browser. The reader and its
 * language file are served by the app itself (public/ocr, copied from
 * node_modules by scripts/copy-reader.mjs), so the picture never leaves the page:
 * no server call, nothing written to storage. Layout is or-image.ts.
 */
import type { ImageWord } from './or-image';

/** Letters are read best at about this height. */
const LETTER_HEIGHT = 28;
const MAX_PIXELS = 26_000_000;

export const isImage = (f: File | null | undefined): f is File => !!f && f.type.startsWith('image/');

/** A picture on the clipboard. Text wins when both are there (Excel copies both). */
export function pastedImage(data: DataTransfer | null): File | null {
  if (!data || data.getData('text/plain').trim()) return null;
  return [...data.files].find(isImage) ?? null;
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

export interface Reading { first: ImageWord[]; second: ImageWord[] }

/** Read the picture twice, at two sizes. Throws when it isn't a picture this browser can open. */
export async function readWords(image: ImageBitmap): Promise<Reading> {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr',
    workerBlobURL: false, cacheMethod: 'none', errorHandler: () => {},
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const read = async (wanted: number) => {
      const { canvas, scale } = prepare(image, wanted);
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
      canvas.width = canvas.height = 0;
      const words = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).map((w) => ({
        text: w.text, confidence: w.confidence, x0: w.bbox.x0 / scale, y0: w.bbox.y0 / scale, x1: w.bbox.x1 / scale, y1: w.bbox.y1 / scale,
      }));
      return { words, scale };
    };
    const probe = await read(2);
    const heights = probe.words.filter((w) => /[A-Z0-9]{2}/.test(w.text)).map((w) => w.y1 - w.y0).sort((a, b) => a - b);
    if (!heights.length) return { first: [], second: [] };
    const best = Math.min(4, Math.max(1, LETTER_HEIGHT / heights[Math.floor(heights.length / 2)]));
    const first = await read(best);
    // Two readings at the same size would always agree.
    const second = Math.abs(first.scale / probe.scale - 1) > 0.15 ? probe : await read(first.scale * 0.8);
    return { first: first.words, second: second.words };
  } finally {
    await worker.terminate();
  }
}
