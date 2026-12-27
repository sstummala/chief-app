/**
 * Finds the words on a pasted screenshot, on this computer only. Two readers:
 * the Mac's own (through this app's server on the same Mac, in memory) and
 * Tesseract in the browser, whose files the app serves itself (public/ocr, from
 * scripts/copy-reader.mjs). Nothing is written to storage and nothing leaves the
 * Mac. Layout is or-image.ts.
 */
import { cellsMissing, gridOf, rowBreaks, within, type CellBox, type NameEnd, type Grid, type ImageWord, type PictureEnd } from './or-image';
import { editDistance } from './master-schedule';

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

/** Takes out the lines between columns that run down a cell (white on a selected row): the reader takes them for letters. */
function wipeUprights(canvas: HTMLCanvasElement, box: { left: number; top: number; width: number; height: number }): void {
  if (box.width < 4 || box.height < 10) return;
  const ctx = canvas.getContext('2d')!;
  const px = ctx.getImageData(box.left, box.top, box.width, box.height);
  let wiped = false;
  for (let x = 0; x < box.width; x++) {
    let dark = 0;
    for (let y = 0; y < box.height; y++) if (px.data[(y * box.width + x) * 4] < 215) dark++;
    // No letter is as tall as its row.
    if (dark < box.height * 0.88) continue;
    wiped = true;
    for (let y = 0; y < box.height; y++) { const i = (y * box.width + x) * 4; px.data[i] = px.data[i + 1] = px.data[i + 2] = 255; }
  }
  if (wiped) ctx.putImageData(px, box.left, box.top);
}

/** The words of a cell by the ink alone: its lines, and in each line the stretches with a word's space between them. In the canvas's own pixels. */
function tokensIn(canvas: HTMLCanvasElement, box: { left: number; top: number; width: number; height: number }, letter: number): { left: number; top: number; width: number; height: number }[][] {
  if (box.width < 4 || box.height < 4) return [];
  const { data } = canvas.getContext('2d')!.getImageData(box.left, box.top, box.width, box.height);
  const dark = (x: number, y: number) => data[(y * box.width + x) * 4] < 150;
  const runs = (n: number, any: (i: number) => boolean, gap: number) => {
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) { if (!any(i)) continue; const last = out.at(-1); if (last && i - last[1] <= gap) last[1] = i; else out.push([i, i]); }
    return out;
  };
  const across = (y: number) => { for (let x = 0; x < box.width; x++) if (dark(x, y)) return true; return false; };
  return runs(box.height, across, 1).filter(([a, b]) => b - a > letter * 0.6).map(([y0, y1]) => {
    const down = (x: number) => { for (let y = y0; y <= y1; y++) if (dark(x, y)) return true; return false; };
    return runs(box.width, down, letter * 0.25).map(([x0, x1]) => ({ left: box.left + x0, top: box.top + y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }));
  });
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

/** Print below `top` that none of these words covers, in the picture's own pixels. `tall` is the height of its letters there. */
function missedInk(canvas: HTMLCanvasElement, scale: number, words: ImageWord[], top: number, tall: number): CellBox[] {
  const { width, height } = canvas;
  const from = Math.max(0, Math.round(top * scale));
  if (height - from < 10 || !tall) return [];
  const { data } = canvas.getContext('2d')!.getImageData(0, from, width, height - from);
  const rows = height - from;
  const ink = new Uint8Array(width * rows);
  for (let i = 0; i < ink.length; i++) if (data[i * 4] < 130) ink[i] = 1;
  const pad = tall * scale * 0.35;
  for (const w of words) {
    const [x0, x1] = [Math.max(0, Math.floor(w.x0 * scale - pad)), Math.min(width, Math.ceil(w.x1 * scale + pad))];
    for (let y = Math.max(0, Math.floor(w.y0 * scale - pad) - from); y < Math.min(rows, w.y1 * scale + pad - from); y++) ink.fill(0, y * width + x0, y * width + x1);
  }
  const out: CellBox[] = [];
  const least = tall * scale;
  for (const lane of lanes(canvas, from, least * 0.9)) {
    const right = lane.left + lane.width;
    let start = -1;
    for (let y = 0; y <= rows; y++) {
      let any = false;
      if (y < rows) for (let x = lane.left; x < right && !any; x++) any = ink[y * width + x] === 1;
      if (any && start < 0) start = y;
      if (any || start < 0) continue;
      if (y - start >= least * 0.6) {
        let [x0, x1, count] = [right, lane.left, 0];
        for (let yy = start; yy < y; yy++) for (let x = lane.left; x < right; x++) if (ink[yy * width + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); count++; }
        // A line down the side of the list, or a speck, is not print.
        if (x1 - x0 >= least * 0.5 && y - start < least * 8 && count > least * least * 0.12) out.push({ x0: x0 / scale, x1: x1 / scale, y0: (from + start) / scale, y1: (from + y) / scale });
      }
      start = -1;
    }
  }
  return out;
}

/** How tall the letters are in ink, in the canvas's own pixels: the reader's boxes can be as tall as the whole line. */
function inkHeight(canvas: HTMLCanvasElement, scale: number, words: ImageWord[]): number {
  const ctx = canvas.getContext('2d')!;
  const tops = words.filter((w) => /^[A-Za-z0-9]{3,}$/.test(w.text) && w.confidence > 60).slice(0, 60).map((w) => {
    const [x, y, width, height] = [w.x0, w.y0, w.x1 - w.x0, w.y1 - w.y0].map((n) => Math.round(n * scale));
    if (width < 4 || height < 4) return 0;
    const { data } = ctx.getImageData(x, y, width, height);
    let [first, last] = [-1, -1];
    for (let i = 0; i < data.length; i += 4) if (data[i] < 130) { last = Math.floor(i / 4 / width); if (first < 0) first = last; }
    return first < 0 ? 0 : last - first + 1;
  }).filter(Boolean).sort((a, b) => a - b);
  return tops[Math.floor(tops.length / 2)] ?? 0;
}

/**
 * Print that the edge of the picture slices, top or bottom, in the picture's own
 * pixels: the screenshot ends in the middle of a row. Half a line of letters
 * reads as other letters, so it is wiped; a line that is nearly whole stays.
 */
function slicedPrint(canvas: HTMLCanvasElement, scale: number, tall: number): CellBox[] {
  const rows = Math.min(canvas.height, Math.round(tall * 4));
  const { width } = canvas;
  if (!tall || rows < tall * 2) return [];
  const ctx = canvas.getContext('2d')!;
  const out: CellBox[] = [];
  for (const side of ['top', 'bottom'] as const) {
    const top = side === 'top' ? 0 : canvas.height - rows;
    const { data } = ctx.getImageData(0, top, width, rows);
    /** Ink at x, `n` lines of pixels in from the edge. */
    const ink = (x: number, n: number) => data[((side === 'top' ? n : rows - 1 - n) * width + x) * 4] < 150;
    // A line down the side of a cell is there all the way.
    const upright = (x: number) => { let n = 0; while (n < rows && ink(x, n)) n++; return n > tall * 1.8; };
    const at: number[] = [];
    for (let x = 0; x < width; x++) if ((ink(x, 0) || ink(x, 1)) && !upright(x)) at.push(x);
    const parts: [number, number][] = [];
    for (const x of at) { const last = parts.at(-1); if (last && x - last[1] <= tall * 1.6) last[1] = x; else parts.push([x, x]); }
    for (const [from, to] of parts) {
      const [x0, x1] = [Math.max(0, Math.round(from - tall)), Math.min(width, Math.round(to + tall))];
      let deep = 1;
      const any = (n: number) => { for (let x = from; x <= to; x++) if (ink(x, n) && !upright(x)) return true; return false; };
      while (deep < rows && any(deep)) deep++;
      // The frame around a picture, or a bar.
      if (deep < tall * 0.12 || deep > tall * 1.6) continue;
      const y0 = side === 'top' ? 0 : canvas.height - deep;
      out.push({ x0: x0 / scale, x1: x1 / scale, y0: y0 / scale, y1: (y0 + deep) / scale });
      if (deep < tall * 0.9) { ctx.fillStyle = '#fff'; ctx.fillRect(x0, y0, x1 - x0, deep); }
    }
  }
  return out;
}

/**
 * The cells of the list that have print in them, in the picture's own pixels, and
 * the print that runs right up to the next column (`atEdge`): sliced off there.
 * Two columns are parted where there is no print, near where the heading of the
 * second one begins: a time ends under its heading and begins well left of it.
 */
function cellsWithPrint(canvas: HTMLCanvasElement, scale: number, { columns, rows, height }: Grid, letter: number): { cells: (CellBox & { column: string })[]; atEdge: CellBox[]; nameEnds: NameEnd[] } {
  const ctx = canvas.getContext('2d')!;
  const out: (CellBox & { column: string })[] = [];
  const atEdge: CellBox[] = [];
  const wholeNumbers = new Map<CellBox, number>();
  const names: { box: CellBox; space: number }[] = [];
  /** How close to the next column the times come: they are right-aligned, so that is where a cell ends. */
  let end = Infinity;
  const tall = height * scale;
  for (const r of rows) {
    const [y0, y1] = [Math.ceil(r.y0 * scale + tall * 0.12), Math.min(canvas.height, Math.floor(r.y1 * scale - tall * 0.12))];
    // The last row can be all but cut off by the edge of the picture.
    if (y1 - y0 < tall * (r === rows.at(-1) ? 0.4 : 1)) continue;
    const { data } = ctx.getImageData(0, y0, canvas.width, y1 - y0);
    const ink = new Uint16Array(canvas.width);
    /** Also the faint edge of a letter that the column sliced off. */
    const trace = new Uint16Array(canvas.width);
    for (let i = 0; i < data.length; i += 4) if (data[i] < 215) trace[(i / 4) % canvas.width]++;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 140) ink[(i / 4) % canvas.width]++;
    // A line down the side of a cell is there from top to bottom.
    for (let x = 0; x < ink.length; x++) if (ink[x] > (y1 - y0) * 0.92) ink[x] = 0;
    const edges = columns.map((c, i) => {
      const from = Math.max(0, Math.round(c.column === 'time' ? Math.max(c.x0 * scale - tall * 5, (columns[i - 1]?.x0 ?? 0) * scale) : c.x0 * scale - tall));
      const to = Math.min(canvas.width, Math.round(c.x0 * scale + tall * 0.25));
      let [best, at] = [0, c.x0 * scale - tall * 0.2];
      for (let x = from, start = from; x <= to; x++) {
        if (x < to && !ink[x]) continue;
        if (x - start > best) { best = x - start; at = start + best / 2; }
        start = x + 1;
      }
      return at;
    });
    for (const [i, c] of columns.entries()) {
      if (c.column === 'other') continue;
      const [x0, x1] = [Math.round(edges[i]), Math.round(edges[i + 1] ?? canvas.width)];
      let count = 0;
      for (let x = x0; x < x1; x++) count += ink[x];
      if (count <= tall) continue;
      out.push({ x0: x0 / scale, x1: x1 / scale, y0: y0 / scale, y1: y1 / scale, column: c.column });
      // Judged from the ink: a digit sliced in half is often not read at all, and then the words end well before the edge.
      const next = columns[i + 1]?.x0;
      if (next === undefined || !letter) continue;
      let right = x1 - 1;
      while (right > x0 && !ink[right]) right--;
      if (c.column === 'time') end = Math.min(end, next * scale - right);
      if (c.column === 'procedure') {
        let last = Math.min(x1, Math.round(next * scale)) - 1;
        while (last > right && (trace[last] < 2 || trace[last] > (y1 - y0) * 0.88)) last--;
        names.push({ box: out.at(-1)!, space: next * scale - Math.max(right, last) });
      }
      /** The last digit is as wide as the others, so the column didn't cut into it. */
      const wholeDigit = () => {
        const runs: number[] = [];
        for (let x = x0, n = 0; x <= x1; x++) { if (x < x1 && ink[x]) n++; else if (n) { runs.push(n); n = 0; } }
        const last = runs.pop() ?? 0;
        const usual = runs.sort((a, b) => a - b)[Math.floor(runs.length / 2)] ?? 0;
        return runs.length >= 5 && last >= usual * 0.88 && last <= usual * 1.15;
      };
      const whole = c.column === 'mrn' && wholeDigit();
      const limit = Math.max(x0, Math.round(next * scale - letter * 1.3));
      let start = -1;
      for (let y = 0; y <= y1 - y0; y++) {
        let any = false;
        if (y < y1 - y0) for (let x = limit; x < x1 && !any; x++) any = ink[x] > 0 && data[(y * canvas.width + x) * 4] < 140;
        if (any && start < 0) start = y;
        if (any || start < 0) continue;
        // The top of a "0" that lost its right half is a thin stroke.
        if (y - start >= Math.max(2, letter * 0.06)) {
          const box = { x0: limit / scale, x1: x1 / scale, y0: (y0 + start) / scale, y1: (y0 + y) / scale };
          atEdge.push(box);
          if (whole) wholeNumbers.set(box, next * scale - right);
        }
        start = -1;
      }
    }
  }
  // A whole last digit with space left before the end of the cell: nothing was cut off.
  return { cells: out, atEdge: atEdge.filter((b) => !((wholeNumbers.get(b) ?? 0) > end + letter * 0.18)),
    // Where the times end is where a cell ends: what is left after the name, in letters.
    nameEnds: Number.isFinite(end) ? names.map((n) => ({ ...n.box, left: (n.space - Math.max(0, end)) / letter })) : [] };
}

/**
 * The lines between the rows of a list that has none drawn: between two times
 * in the Time column, the widest stretch without any print across the list. Only
 * when it is clearly wider than the space between two lines of one cell.
 */
function rowsByTime(canvas: HTMLCanvasElement, scale: number, words: ImageWord[], bottom: number, letter: number): number[] {
  // Only its columns: the rows themselves may have been read as nothing.
  const grid = gridOf(words, [], bottom, 0);
  const time = grid?.columns.findIndex((c) => c.column === 'time') ?? -1;
  if (!grid || time < 0) return [];
  // Words misread all over the list have boxes of any size: go by the letters themselves.
  const tall = letter;
  const top = Math.ceil(grid.top * scale + tall * 0.2);
  const { width } = canvas;
  const { data } = canvas.getContext('2d')!.getImageData(0, top, width, canvas.height - top);
  const next = grid.columns[time + 1]?.x0 ?? grid.columns[time].x0 + grid.height * 8;
  const [from, to] = [Math.max(0, grid.columns[time].x0 * scale - tall * 2), next * scale - tall * 0.5];
  const any: boolean[] = [];
  const timed: boolean[] = [];
  for (let y = 0; y < canvas.height - top; y++) {
    any[y] = timed[y] = false;
    for (let x = 0; x < width; x++) if (data[(y * width + x) * 4] < 140) { any[y] = true; if (x > from && x < to) { timed[y] = true; break; } }
  }
  const times: [number, number][] = [];
  // "10:45" over "AM" is one time.
  timed.forEach((t, y) => { if (!t) return; const last = times.at(-1); if (last && y - last[1] < tall * 1.1) last[1] = y; else times.push([y, y]); });
  const out: number[] = [];
  const spaces: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const runs: [number, number][] = [];
    for (let y = times[i - 1][1] + 1; y < times[i][0]; y++) if (!any[y]) { const last = runs.at(-1); if (last && last[0] + last[1] === y) last[1]++; else runs.push([y, 1]); }
    runs.sort((a, b) => b[1] - a[1]);
    if (!runs.length || (runs[1] && runs[1][1] * 1.3 > runs[0][1])) return [];
    spaces.push(runs[0][1]);
    out.push((top + runs[0][0] + runs[0][1] / 2) / scale);
  }
  const least = Math.min(...spaces);
  if (!spaces.length || least < tall * 0.35) return [];
  // Scrolled under the heading, the rest of a case can stand above the first time: a space as wide as between two rows parts it from the next.
  const heading = (y: number) => { let n = 0; for (let x = 0; x < width; x++) if (data[(y * width + x) * 4] < 200) n++; return n > width * 0.6; };
  let print = 0;
  for (let y = 0, blank = 0; y < times[0][0]; y++) {
    if (!any[y]) { blank++; continue; }
    if (print > tall * 0.2 && blank >= least * 0.85) { out.unshift((top + y - blank / 2) / scale); break; }
    blank = 0;
    if (!heading(y)) print++;
  }
  return out;
}

export interface Reading { first: ImageWord[]; second: ImageWord[]; /** Where the picture has a line between two rows. */ breaks: number[]; /** Print that `first` has no word for. */ missed: CellBox[]; /** Where the picture ends, and the print that its edges slice. */ end: PictureEnd }

/** The lines between the rows, from the picture at its own size. */
function breaksIn(image: ImageBitmap): number[] {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, image.width, image.height);
  ctx.drawImage(image, 0, 0);
  const found = rowBreaks(ctx.getImageData(0, 0, image.width, image.height).data, image.width, image.height);
  canvas.width = canvas.height = 0;
  return found;
}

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
  let breaks = breaksIn(image);
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr',
    workerBlobURL: false, cacheMethod: 'none', errorHandler: () => {},
  });
  /** Without what was read from half a line of letters. */
  const whole = (ws: ImageWord[], sliced: CellBox[]) => ws.filter((w) => !sliced.some((c) => within(w, c)));
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const read = async (wanted: number, known?: Grid | null, before: ImageWord[] = []) => {
      const { canvas, scale } = prepare(image, wanted);
      const recognize = async (part = { left: 0, top: 0, width: canvas.width, height: canvas.height }) => {
        // A part goes to the reader as a small picture of its own, with a white edge: much faster than the whole picture each time.
        const edge = 12;
        const piece = document.createElement('canvas');
        [piece.width, piece.height] = [part.width + edge * 2, part.height + edge * 2];
        const ctx = piece.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, piece.width, piece.height);
        ctx.drawImage(canvas, part.left, part.top, part.width, part.height, edge, edge, part.width, part.height);
        const { data } = await worker.recognize(piece, {}, { blocks: true, text: false });
        piece.width = piece.height = 0;
        const [dx, dy] = [part.left - edge, part.top - edge];
        return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).map((w) => ({
          text: w.text, confidence: w.confidence, x0: (w.bbox.x0 + dx) / scale, y0: (w.bbox.y0 + dy) / scale, x1: (w.bbox.x1 + dx) / scale, y1: (w.bbox.y1 + dy) / scale,
        }));
      };
      const boxOf = (c: CellBox) => {
        const [left, top] = [Math.max(0, Math.floor(c.x0 * scale)), Math.max(0, Math.floor(c.y0 * scale))];
        return { left, top, width: Math.min(canvas.width - left, Math.ceil((c.x1 - c.x0) * scale)), height: Math.min(canvas.height - top, Math.ceil((c.y1 - c.y0) * scale)) };
      };
      const tallOf = (ws: ImageWord[]) => ws.map((w) => w.y1 - w.y0).sort((a, b) => a - b)[Math.floor(ws.length / 2)] ?? 0;
      const missedIn = (ws: ImageWord[]) => { const start = cellsMissing(ws, breaks)?.top; return start === undefined ? [] : missedInk(canvas, scale, ws, start + 1, tallOf(ws)); };
      // With lines between the rows, every cell is read on its own: a reader that goes line by line mixes up cells that are centered in their row.
      let words = known ? await recognize({ left: 0, top: 0, width: canvas.width, height: Math.ceil((known.top + known.height * 0.3) * scale) }) : await recognize();
      // One heading missed at this size ("Procedure") and no column would be known: the ones the first look found stay.
      if (known) words.push(...before.filter((w) => w.y1 < known.top + known.height * 0.3 && !words.some((x) => Math.min(x.x1, w.x1) > Math.max(x.x0, w.x0) && Math.min(x.y1, w.y1) > Math.max(x.y0, w.y0))));
      const letter = inkHeight(canvas, scale, words);
      const sliced = slicedPrint(canvas, scale, letter);
      let atEdge: CellBox[] = [];
      let nameEnds: NameEnd[] = [];
      words = whole(words, sliced);
      let grid = known ?? gridOf(words, breaks, image.height);
      if (!grid) {
        const spaces = rowsByTime(canvas, scale, words, image.height, letter);
        grid = spaces.length ? gridOf(words, spaces, image.height, 0) : null;
        if (grid) { breaks = spaces; grid.height = letter / scale; }
      }
      if (grid) {
        const print = cellsWithPrint(canvas, scale, grid, letter);
        const { cells } = print;
        ({ atEdge, nameEnds } = print);
        // A heading can have a box that reaches into the first row: it stays.
        const under = grid.top;
        words = words.filter((w) => (w.y0 + w.y1) / 2 < under || !cells.some((c) => Math.min(w.x1, c.x1) - Math.max(w.x0, c.x0) > 0 && Math.min(w.y1, c.y1) - Math.max(w.y0, c.y0) > 0));
        for (const c of cells) {
          wipeUprights(canvas, boxOf(c));
          let found = await recognize(boxOf(c));
          // A line down the side of the cell (white on a selected row) can keep the reader from seeing the print beside it.
          const inset = letter / scale * 0.15;
          const sure = (ws: ImageWord[]) => Math.max(-1, ...ws.filter((w) => /[A-Za-z0-9]/.test(w.text)).map((w) => w.confidence));
          if (sure(found) < 60) { const again = await recognize(boxOf({ x0: c.x0 + inset, x1: c.x1 - inset, y0: c.y0 + inset, y1: c.y1 - inset })); if (sure(again) > sure(found)) found = again; }
          // "LDS OR 5" comes back as "LDSORS5": short words that make no sentence run into each other, so one word at a time.
          if ((c.column === 'status' || c.column === 'room' || c.column === 'surgeon') && found.some((w) => /[A-Za-z0-9]/.test(w.text) && w.confidence < 75)) {
            for (const tokens of tokensIn(canvas, boxOf(c), letter)) {
              const at = (w: ImageWord) => (w.y0 + w.y1) / 2 * scale > tokens[0].top - letter * 0.3 && (w.y0 + w.y1) / 2 * scale < tokens[0].top + tokens[0].height + letter * 0.3;
              const had = found.filter(at);
              if (tokens.length > 6 || !had.length || Math.min(...had.map((w) => w.confidence)) >= 75) continue;
              await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_WORD });
              const apart: ImageWord[] = [];
              for (const t of tokens) {
                const got = (await recognize(t))[0];
                if (got) apart.push({ ...got, x0: t.left / scale, x1: (t.left + t.width) / scale, y0: t.top / scale, y1: (t.top + t.height) / scale });
              }
              await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
              // Only when it took nothing away but a letter read into the join ("LDSORS5"): alone, a thin "I" can be lost.
              const [was, now] = [had, apart].map((ws) => ws.map((w) => w.text).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/S/g, '5').replace(/[IL]/g, '1').replace(/O/g, '0'));
              if (apart.length === tokens.length && was[0] === now[0] && was.at(-1) === now.at(-1) && editDistance(was, now) <= 1 && Math.min(...apart.map((w) => w.confidence)) > Math.min(...had.map((w) => w.confidence))) found = [...found.filter((w) => !had.includes(w)), ...apart];
            }
          }
          words.push(...found);
        }
      }
      const missing = cellsMissing(words, breaks);
      if (missing?.blanks && !grid) {
        // Column by column instead: within one column the lines don't run into each other.
        const top = Math.round((missing.top + 1) * scale);
        const heights = words.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
        const byColumn = words.filter((w) => w.y0 < missing.top);
        for (const l of lanes(canvas, top, heights[Math.floor(heights.length / 2)] * scale)) byColumn.push(...await recognize({ ...l, top, height: canvas.height - top }));
        if ((cellsMissing(byColumn, breaks)?.blanks ?? Infinity) < missing.blanks) words = byColumn;
      }
      // Whatever is still blank or barely legible, one cell at a time.
      for (const c of (grid ? [] : cellsMissing(words, breaks, missedIn(words))?.cells ?? [])) {
        const box = boxOf(c);
        if (box.width < 10 || box.height < 10) continue;
        const found = await recognize(box);
        const least = (ws: ImageWord[]) => (ws.length ? Math.min(...ws.map((w) => w.confidence)) : -1);
        const had = words.filter((w) => within(w, c));
        if (least(found) > least(had) || (found.length > had.length && least(found) >= 60)) words = [...words.filter((w) => !within(w, c)), ...found];
      }
      const missed = missedIn(onMac ? whole(onMac, sliced) : words);
      canvas.width = canvas.height = 0;
      return { words, scale, missed, grid, sliced, atEdge, nameEnds };
    };
    const probe = await read(2);
    const heights = probe.words.filter((w) => /[A-Z0-9]{2}/.test(w.text)).map((w) => w.y1 - w.y0).sort((a, b) => a - b);
    if (!heights.length) return { first: onMac ?? [], second: [], breaks, missed: [], end: { bottom: image.height, sliced: [], atEdge: [] } };
    const best = Math.min(4, Math.max(1, LETTER_HEIGHT / heights[Math.floor(heights.length / 2)]));
    const end = { bottom: image.height, sliced: probe.sliced, atEdge: probe.atEdge, nameEnds: probe.nameEnds };
    if (onMac) return { first: whole(onMac, probe.sliced), second: Math.abs(best / probe.scale - 1) > 0.15 ? (await read(best, probe.grid, probe.words)).words : probe.words, breaks, missed: probe.missed, end };
    const first = await read(best, probe.grid, probe.words);
    // Two readings at the same size would always agree.
    const second = Math.abs(first.scale / probe.scale - 1) > 0.15 ? probe : await read(first.scale * 0.8, probe.grid, probe.words);
    return { first: first.words, second: second.words, breaks, missed: first.missed, end };
  } finally {
    await worker.terminate();
  }
}
