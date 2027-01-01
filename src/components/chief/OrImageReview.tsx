'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ArrowDown, Check, ChevronDown, ChevronRight, ImagePlus, LoaderCircle, Pencil, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  UNREADABLE, caseProblem, emptyCase, imageText, inkedStretches, letterHeight, readCases, toCases, type CaseDraft, type CaseField, type Stretch,
} from '@/lib/utils/or-image';
import { imagesIn, isImage, readWords } from '@/lib/utils/or-image-reader';
import { CUT, loadUsedNames, looksMisread, suggestNames, usedBefore, withThisWeek, type NameSuggestion, type UsedName } from '@/lib/utils/case-names';
import { militaryTime, readableCase } from '@/lib/utils/case-wording';
import { NO_ROOM, caseLine, type OrPaste, type PastedCase } from '@/lib/utils/or-paste';
import { dateIn, dayProblem, knownPlaces, knownSurgeons, weeksToFill, workdaysFrom } from '@/lib/utils/paste-box';

const ALL_FIELDS: CaseField[] = ['room', 'time', 'surgeon', 'initials', 'mrn', 'procedure'];
const LABEL: Record<CaseField, string> = { room: 'Room', time: 'Time', surgeon: 'Surgeon', procedure: 'Procedure', initials: 'Initials', mrn: 'MRN' };
const WIDTH: Record<CaseField, string> = {
  room: 'w-32', time: 'w-24', surgeon: 'w-28', procedure: 'w-full', initials: 'w-28', mrn: 'w-28',
};

const OUTLINED = 'border-[var(--soon)] ring-1 ring-[var(--soon)]';

type Row = CaseDraft & {
  id: string;
  /** Every field open, after a tap on the pencil. */
  editing?: boolean;
  /** Fields shown open: what was unsure, and what she has changed. */
  shown: CaseField[];
  /** The OR heading it sits under. Follows the room once she leaves the row, so nothing jumps while she types. */
  or: string;
  /** She is in the middle of the procedure. */
  typing?: boolean;
  /** Canceled in Epic: not added unless she puts it back. */
  out?: boolean;
};
const newRow = (c: CaseDraft, used: UsedName[]): Row => {
  // Letters read alike by both readers can still be no word: "HYSTEROSCOP\".
  const doubt = c.procedure && c.state.procedure === 'ok' && !c.cut && looksMisread(c.procedure, used);
  const state = doubt ? { ...c.state, procedure: 'check' as const } : c.state;
  const shown = ALL_FIELDS.filter((k) => state[k] !== 'ok' || (k === 'procedure' && (c.cut || !c.procedure.trim())) || (k === 'room' && !c.room.trim()));
  return { ...c, time: militaryTime(c.time), state, shown, or: c.room.trim(), id: crypto.randomUUID(), ...(c.canceled ? { out: true } : {}) };
};
const sameRoom = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/0+(?=\d)/g, '');
/** The rows under one heading per OR, rooms in order, each row with its place on the screenshot. */
function byRoom(rows: Row[]) {
  const out = new Map<string, { room: string; rows: { row: Row; n: number }[] }>();
  rows.forEach((row, i) => {
    const key = sameRoom(row.or);
    if (!out.has(key)) out.set(key, { room: row.or, rows: [] });
    out.get(key)!.rows.push({ row, n: i + 1 });
  });
  return [...out.values()].sort((a, b) => (!a.room ? -1 : !b.room ? 1 : a.room.localeCompare(b.room, undefined, { numeric: true })));
}
interface Picture { url: string; width: number; height: number; zoom: number; stretches: Stretch[] }

interface Shot {
  key: string;
  picture: Picture | null;
  rows: Row[] | null;
  failed: string | null;
  /** The date on the picture, if it shows one. */
  found: string | null;
  /** The day she chose. */
  picked: string | null;
  open: boolean;
}
/** The cases for one day, ready to save. */
export interface DayCases { date: string; cases: PastedCase[]; /** Cases already on the day that this list does not have go. */ replace?: boolean }
export interface LeftOver { room: string; line: string }

const day = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const selectClass = 'h-9 rounded-lg border border-border bg-card px-2 text-[14px]';
const keyOf = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
const warn = 'flex items-start gap-1.5 font-semibold text-[var(--soon)]';

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The picture without its blank stretches, so a whole row fits at a readable size. */
function stretchesOf(image: ImageBitmap, letters: number): Stretch[] {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [{ x0: 0, x1: image.width }];
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  canvas.width = canvas.height = 0;
  return inkedStretches(data, image.width, image.height, Math.max(4, Math.round(letters)));
}

/** The part of the screenshot between two heights, at a size she can read. `full` keeps the blank stretches. */
function Strip({ picture, y0, y1, label, full, from, until, onScroll }: { picture: Picture; y0: number; y1: number; label: string; full?: boolean; /** Start scrolled so that this stretch of the row shows, its beginning first. */ from?: number; until?: number; onScroll?: (left: number) => void }) {
  const { url, width, height, zoom } = picture;
  const parts = full ? [{ x0: 0, x1: width }] : picture.stretches;
  const shownAt = (x: number) => parts.reduce((n, p) => n + Math.max(0, Math.min(p.x1, x) - p.x0), 0) * zoom;
  const end = until === undefined ? 0 : shownAt(until);
  const begin = from === undefined ? undefined : shownAt(from);
  // On a narrow screen the case name is off to the right, and it is what she checks most.
  const strip = useRef<HTMLDivElement>(null);
  // Its own first position is not her scrolling: only that moves the other strips along.
  const placed = useRef<number | null>(null);
  useEffect(() => { const el = strip.current; if (el && end > el.clientWidth) placed.current = el.scrollLeft = Math.min(begin === undefined ? Infinity : begin - 8, end - el.clientWidth + 24); }, [end, begin]);
  return (
    <div ref={strip} {...(full ? {} : { 'data-strip': '' })} className="overflow-x-auto rounded-md border border-border bg-white" tabIndex={0} role="group" aria-label={label} onScroll={(e) => {
      const left = e.currentTarget.scrollLeft;
      const own = placed.current !== null && (Math.abs(left - placed.current) < 2 || left >= e.currentTarget.scrollWidth - e.currentTarget.clientWidth - 1);
      placed.current = null;
      if (!own) onScroll?.(left);
    }}>
      <div className="flex w-max">
        {parts.map((p) => (
          <div key={p.x0} className="shrink-0" style={{
            width: (p.x1 - p.x0) * zoom, height: (y1 - y0) * zoom, backgroundImage: `url(${url})`, backgroundRepeat: 'no-repeat',
            backgroundSize: `${width * zoom}px ${height * zoom}px`, backgroundPosition: `${-p.x0 * zoom}px ${-y0 * zoom}px`,
          }} />
        ))}
      </div>
    </div>
  );
}

/**
 * Screenshots held while they are checked: pasted or dropped anywhere on the
 * page, as many as she likes. Memory only.
 */
export function useScreenshots(onNew?: () => void) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(onNew);
  useEffect(() => { latest.current = onNew; });
  const add = (found: File[]) => {
    if (!found.length) return;
    latest.current?.();
    // In the order they were taken, which is most often Monday first.
    const sorted = [...found].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, undefined, { numeric: true }));
    setFiles((cur) => {
      const have = new Set(cur.map(keyOf));
      return [...cur, ...sorted.filter((f) => !have.has(keyOf(f)))];
    });
  };
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const onPaste = (e: ClipboardEvent) => {
      const found = imagesIn(e.clipboardData, true);
      if (!found.length) return;
      e.preventDefault();
      add(found);
    };
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      // Always: otherwise the browser leaves the page to show the file.
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const found = imagesIn(e.dataTransfer, false);
      if (found.length) add(found); else toast('Only pictures can be dropped here: screenshots of the Epic schedule.');
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragleave', leave);
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
    };
  }, []);
  return { files, add, dragging, clear: () => setFiles([]) };
}

/** Over the whole page while she drags pictures in. */
export function DropHint({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-6">
      <div className="flex flex-col items-center gap-2 rounded-[22px] border-2 border-dashed border-primary bg-card px-10 py-8 text-center shadow-[var(--shadow-card)]">
        <ImagePlus className="h-8 w-8 text-primary" aria-hidden />
        <p className="text-[17px] font-bold">Drop your Epic screenshots</p>
        <p className="text-[14px] text-muted-foreground">One per day, the whole week at once if you like.</p>
      </div>
    </div>
  );
}

/** "Choose screenshots", for when dragging isn't handy. */
export function ChooseScreenshots({ onFiles, children, className }: { onFiles: (files: File[]) => void; children: ReactNode; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const f = [...(e.target.files ?? [])].filter(isImage); e.target.value = ''; onFiles(f); }} />
      <button type="button" onClick={() => input.current?.click()} className={cn('inline-flex min-h-7 items-center gap-1 text-[13px] font-medium text-primary hover:underline', className)}>{children}</button>
    </>
  );
}

const PLAN_FIELDS: CaseField[] = ['room', 'time', 'surgeon', 'procedure'];

/**
 * Epic screenshots, one per day, read on this Mac (or-image-reader.ts), as rows
 * she checks against the pictures before anything is saved. The pictures, the
 * names on them and the rows live in this component only and go when it closes.
 */
export function OrImagesReview({ files, today, openDay, leftOver, savedFor, controls, onFiles, onAdd, onCancel }: {
  files: File[];
  today: string;
  /** Nightly: the day that is open, for a single picture with no date on it. */
  openDay?: string;
  /** Cases already on a day that these don't include. */
  leftOver: (date: string, cases: PastedCase[]) => LeftOver[];
  /** The full name already on that day for a case Epic cut off (`savedName`). */
  savedFor: (date: string, c: PastedCase) => string | null;
  /** A service picker, where the page has one. */
  controls?: ReactNode;
  onFiles: (files: File[]) => void;
  onAdd: (days: DayCases[], withPatients: boolean) => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const started = useRef(new Set<string>());
  const gone = useRef(new Set<string>());
  const urls = useRef<string[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [withPatients, setWithPatients] = useState(false);
  /** The case "Next to check" went to last, or the one she was in. */
  const last = useRef<string | null>(null);
  const [week, setWeek] = useState<string | null>(null);
  /** For a day that already has other cases: do they go? */
  const [replace, setReplace] = useState<Record<string, boolean>>({});
  // The case names in her saved plans, for the suggestions.
  const [saved] = useState(loadUsedNames);

  useEffect(() => {
    mounted.current = true;
    // Dropped anywhere on the page: bring what came of it into view.
    box.current?.scrollIntoView({ block: 'start' });
    const made = urls.current;
    return () => {
      mounted.current = false;
      // Not on a remount, which happens straight away in development.
      setTimeout(() => { if (!mounted.current) made.forEach((u) => URL.revokeObjectURL(u)); });
    };
  }, []);

  useEffect(() => {
    const change = (key: string, fields: Partial<Shot>) => { if (mounted.current) setShots((cur) => cur.map((s) => (s.key === key ? { ...s, ...fields } : s))); };
    const wanted = (key: string) => mounted.current && !gone.current.has(key);
    async function read(file: File, key: string) {
      let image: ImageBitmap;
      try { image = await createImageBitmap(file); } catch {
        change(key, { failed: 'This browser can\'t open that picture. Use a screenshot saved as PNG or JPEG.' });
        return;
      }
      try {
        const reading = await readWords(image, () => wanted(key));
        if (!reading) return;
        const { first, second, breaks, missed, end } = reading;
        const url = URL.createObjectURL(file);
        urls.current.push(url);
        const tall = letterHeight(first);
        const stretches = stretchesOf(image, tall);
        // The whole width when its letters stay readable (7 pixels tall or more), else 9 pixels and the strip scrolls.
        const fit = ((box.current?.clientWidth ?? 600) - 52) / stretches.reduce((n, x) => n + x.x1 - x.x0, 0);
        const zoom = !tall ? Math.min(1, fit) : fit * tall >= 7 ? Math.min(fit, 10 / tall) : 9 / tall;
        change(key, {
          picture: { url, width: image.width, height: image.height, zoom, stretches },
          rows: readCases(first, second, knownSurgeons(), knownPlaces(), breaks, missed, end).map((c) => newRow(c, saved)),
          found: dateIn(imageText(first), today),
        });
      } catch {
        change(key, { failed: 'The screenshot reader did not start. Reload the page and try again, or copy the schedule as text.' });
      } finally { image.close(); }
    }
    const fresh = files.filter((f) => !started.current.has(keyOf(f)));
    if (!fresh.length) return;
    for (const f of fresh) started.current.add(keyOf(f));
    setShots((cur) => [...cur, ...fresh.map((f) => ({ key: keyOf(f), picture: null, rows: null, failed: null, found: null, picked: null, open: true }))]);
    for (const f of fresh) void read(f, keyOf(f));
  }, [files, today, saved]);

  const patch = (key: string, fields: Partial<Shot>) => setShots((cur) => cur.map((s) => (s.key === key ? { ...s, ...fields } : s)));
  const setRows = (key: string, change: (rows: Row[]) => Row[]) => setShots((cur) => cur.map((s) => (s.key === key && s.rows ? { ...s, rows: change(s.rows) } : s)));
  const change = (key: string, id: string, how: (r: Row) => Row) => setRows(key, (rows) => rows.map((r) => (r.id === id ? how(r) : r)));
  const edit = (key: string, id: string, k: CaseField, value: string) =>
    change(key, id, (r) => ({
      ...r, [k]: value, state: { ...r.state, [k]: 'ok' }, shown: r.shown.includes(k) ? r.shown : [...r.shown, k],
      ...(k === 'procedure' ? { cut: CUT.test(value), maybeCut: false, typing: true } : {}),
    }));
  // A name she picked is hers: the row closes again.
  const pick = (key: string, id: string, name: string) => {
    change(key, id, (r) => ({ ...r, procedure: name, cut: false, maybeCut: false, typing: false, state: { ...r.state, procedure: 'ok' }, shown: r.shown.filter((k) => k !== 'procedure') }));
    focusRow(id);
  };
  const looksRight = (key: string, id: string) => {
    change(key, id, (r) => ({ ...r, editing: false, typing: false, state: Object.fromEntries(ALL_FIELDS.map((k) => [k, fields.includes(k) && !(k === 'procedure' && r.cut) ? 'ok' : r.state[k]])) as Row['state'], shown: r.shown.filter((k) => !fields.includes(k) || (k === 'procedure' && r.cut)) }));
    focusRow(id);
  };
  // The button she pressed is gone, so the row itself takes over for the keyboard.
  const focusRow = (id: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-row="${id}"]`)?.focus({ preventScroll: true }));
  const settle = (key: string, id: string) => change(key, id, (r) => (r.typing || r.or !== r.room.trim() || r.time !== militaryTime(r.time) ? { ...r, typing: false, or: r.room.trim(), time: militaryTime(r.time) } : r));
  // Closing the row moves what is under it. While she is pressing a button there, wait, or her click lands on nothing.
  const pressing = useRef(false);
  useEffect(() => {
    const down = () => { pressing.current = true; };
    const up = () => { pressing.current = false; };
    window.addEventListener('pointerdown', down, true);
    for (const e of ['pointerup', 'pointercancel']) window.addEventListener(e, up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      for (const e of ['pointerup', 'pointercancel']) window.removeEventListener(e, up, true);
    };
  }, []);
  const afterPress = (then: () => void) => {
    if (!pressing.current) { then(); return; }
    const once = () => { for (const e of ['pointerup', 'pointercancel']) window.removeEventListener(e, once); setTimeout(then, 50); };
    for (const e of ['pointerup', 'pointercancel']) window.addEventListener(e, once);
  };
  // Scrolling one strip moves them all, so the MRN column is found once.
  const scrollAll = (left: number) => box.current?.querySelectorAll<HTMLElement>('[data-strip]').forEach((el) => { if (Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left; });

  const lone = openDay && shots.length === 1 ? openDay : null;
  const dayOf = (s: Shot) => s.picked ?? s.found ?? lone;
  // Two pictures of one day often overlap. The case with its whole name counts, the other is folded away.
  const repeats = repeated(shots.map((s) => ({ date: dayOf(s), rows: s.rows ?? [] })));
  const fields = withPatients ? ALL_FIELDS : PLAN_FIELDS;
  const problem = (r: Row) => (r.out || repeats.has(r.id) ? null : caseProblem(withPatients ? r : { ...r, initials: '', mrn: '' }));
  // A cut-off name is counted on its own.
  const unsureOf = (r: Row) => fields.filter((k) => r.state[k] !== 'ok' && !(k === 'procedure' && r.cut));
  /** The part of the picture to show first on a narrow screen: the first short field to check, else the case name. */
  const lookAt = (r: Row) => { const k = fields.find((f) => r.shown.includes(f) && r.at?.[f]); return k && r.at![k]; };
  /** ORs read with doubt: nothing is added until she has looked at them, because the email sends people there. */
  const roomsToCheck = (rows: Row[]) => rows.filter((r) => !r.out && !repeats.has(r.id) && r.room.trim() && r.state.room !== 'ok');
  const going = (rows: Row[]) => rows.filter((r) => !r.out && !repeats.has(r.id));
  /** From where she is, the next case with something to check, whichever screenshot it is on; then round again from the top. */
  const nextToCheck = () => {
    setShots((cur) => cur.map((x) => (!x.open && going(x.rows ?? []).some((r) => unsureOf(r).length || r.cut) ? { ...x, open: true } : x)));
    requestAnimationFrame(() => {
      const todo = [...(box.current?.querySelectorAll<HTMLElement>('[data-todo]') ?? [])];
      const from = last.current && box.current?.querySelector(`[data-row="${last.current}"]`);
      const next = todo.find((el) => from && from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ?? todo[0];
      // Nothing left to check: on to Add.
      if (!next) { box.current?.querySelector<HTMLElement>('[data-add]')?.focus(); return; }
      last.current = next.dataset.row!;
      next.scrollIntoView({ block: 'center' });
      (next.querySelector<HTMLElement>('[data-check]') ?? next).focus({ preventScroll: true });
    });
  };
  // The button comes after every case, so from the keyboard it is one press from anywhere.
  const jump = useRef(nextToCheck);
  useEffect(() => { jump.current = nextToCheck; });
  useEffect(() => {
    const press = (e: KeyboardEvent) => { if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN') { e.preventDefault(); jump.current(); } };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  const roomRight = (key: string, ids: string[]) => {
    setRows(key, (rows) => rows.map((r) => (ids.includes(r.id) ? { ...r, state: { ...r.state, room: 'ok' }, shown: r.shown.filter((k) => k !== 'room') } : r)));
    focusRow(ids[0]);
  };
  const unsureIn = (rows: Row[]) => rows.reduce((n, r) => n + (r.out || repeats.has(r.id) ? 0 : unsureOf(r).length), 0);
  const reading = shots.filter((s) => !s.rows && !s.failed).length;
  const read = shots.filter((s) => s.rows);
  const withCases = read.filter((s) => going(s.rows!).length);
  const undated = withCases.filter((s) => !dayOf(s));
  const total = withCases.filter(dayOf).reduce((n, s) => n + going(s.rows!).length, 0);
  const unsure = withCases.reduce((n, s) => n + unsureIn(s.rows!), 0);
  const roomsLeft = withCases.reduce((n, s) => n + roomsToCheck(s.rows!).length, 0);
  const blocked = withCases.reduce((n, s) => n + s.rows!.filter(problem).length, 0);
  /** Epic cut this name off, and the day already has it in full: adding keeps the full one. */
  const already = (s: Shot, r: Row) => { const d = r.cut && dayOf(s); return d ? savedFor(d, toCases([r], false)[0]) : null; };
  const cut = withCases.reduce((n, s) => n + going(s.rows!).filter((r) => r.cut && !already(s, r)).length, 0);
  // Names already right in these screenshots can complete the others.
  const settled = JSON.stringify(withCases.flatMap((s) => going(s.rows!)).filter((r) => !r.cut && !r.typing && r.state.procedure === 'ok' && !r.procedure.includes(UNREADABLE)).map((r) => ({ procedure: r.procedure, surgeon: r.surgeon })));
  const weeks = weeksToFill(today);
  const monday = week ?? weeks[0];
  // Pictures without a date, in the order they were taken, on the days of that week no other picture has.
  const taken = new Set(withCases.map(dayOf));
  const inOrder = workdaysFrom(monday).filter((d) => d >= today && !taken.has(d));
  const days = [...new Set(withCases.map(dayOf).filter((d): d is string => !!d))].sort();
  const addTo = days.length === 1 ? day(days[0]) : many(days.length, 'day');

  const casesOn = (date: string) => toCases(withCases.filter((s) => dayOf(s) === date).flatMap((s) => going(s.rows!)), withPatients);
  // Days that already have cases these screenshots don't: an updated list, or the rest of a long one.
  const others = days.map((date) => ({ date, cases: leftOver(date, casesOn(date)) })).filter((d) => d.cases.length);
  const unanswered = others.filter((d) => replace[d.date] === undefined).length;

  function add() {
    onAdd(days.map((date) => ({ date, cases: casesOn(date), ...(replace[date] && others.some((o) => o.date === date) ? { replace: true } : {}) })), withPatients);
  }

  return (
    <div data-usage-skip ref={box} className="[&_button]:scroll-mb-20 [&_input]:scroll-mb-20 [&_textarea]:scroll-mb-20 scroll-mt-20 space-y-3 text-[14px]">
      {controls}
      <div role="status" className="space-y-1">
        {reading > 0 && (
          <p className="flex items-center gap-2"><LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
            {shots.length === 1 ? 'Reading the screenshot on this Mac. It takes a few seconds.' : `Reading on this Mac: ${shots.length - reading} of ${shots.length} done.`}
          </p>
        )}
        {total > 0 && <p><span className="font-semibold">{many(total, 'case')} read. Not saved yet.</span> Compare each one with its picture, and count them against your screenshot.</p>}
        {unsure > 0 && <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{many(unsure, 'field')} to check: hard to read, or left blank because it could not be read.</p>}
        {cut > 0 && <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{many(cut, 'case name')} cut off by Epic. Pick the full name under each one, or type it. Dragging the Procedure column wider in Epic before the screenshot avoids this.</p>}
      </div>

      {undated.length > 0 && reading === 0 && (
        <div className="space-y-2 rounded-xl border border-[var(--soon)]/50 bg-[var(--soon)]/10 p-3">
          <p className="font-semibold">{undated.length === 1 ? 'One screenshot doesn\'t show its date. Which day is it?' : `${undated.length} screenshots don't show their date. Which days are they?`}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">Week of
              <select className={selectClass} value={monday} onChange={(e) => setWeek(e.target.value)}>
                {weeks.map((w) => <option key={w} value={w}>{day(w).split(', ').pop()}</option>)}
              </select>
            </label>
            {undated.length > 1 && inOrder.length >= undated.length && (
              <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal bg-card text-left" onClick={() => {
                undated.forEach((s, i) => patch(s.key, { picked: inOrder[i] }));
                // This button goes away: on to the first screenshot, not back to the top of the page.
                requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('section[aria-label^="Screenshot"] select')?.focus());
              }}>
                They are in order: {undated.map((_, i) => day(inOrder[i]).slice(0, 3)).join(', ')}
              </Button>
            )}
            <span className="text-[13px] text-muted-foreground">Or pick the day on each one below.</span>
          </div>
        </div>
      )}

      {shots.map((s, n) => {
        const rows = s.rows ?? [];
        const date = dayOf(s);
        const name = `Screenshot ${n + 1}`;
        const fixes = rows.filter(problem).length;
        const doubts = unsureIn(rows);
        const pad = s.picture ? 6 / s.picture.zoom : 0;
        const choices = [...new Set([...workdaysFrom(monday), ...(date ? workdaysFrom(date) : []), ...(openDay ? workdaysFrom(openDay) : [])])].filter((d) => d >= today || d === openDay || d === date).sort();
        return (
          <section key={s.key} aria-label={date ? `${name}, ${day(date)}` : name} className="rounded-xl border border-border bg-muted/30">
            <div className="flex flex-wrap items-center gap-2 p-2.5">
              <button type="button" aria-expanded={s.open} onClick={() => patch(s.key, { open: !s.open })} disabled={!s.rows} className="flex min-h-8 items-center gap-1.5 font-semibold" aria-label={`${s.open ? 'Hide' : 'Show'} ${name}`}>
                {s.open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{shots.length > 1 ? n + 1 : 'Day'}
              </button>
              {s.rows && (
                <select aria-label={`Day of ${name}`} className={cn(selectClass, 'font-semibold', !date && OUTLINED)} value={date ?? ''} onChange={(e) => patch(s.key, { picked: e.target.value || null })}>
                  {!date && <option value="">Pick the day</option>}
                  {choices.map((d) => <option key={d} value={d}>{day(d)}</option>)}
                </select>
              )}
              <span className="order-last basis-full text-[13px] text-muted-foreground sm:order-none sm:min-w-0 sm:flex-1 sm:basis-0">
                {s.failed ? 'Not read' : !s.rows ? 'Reading, or waiting its turn' : [many(going(rows).length, 'case'), rows.some((r) => r.out) ? `${many(rows.filter((r) => r.out).length, 'canceled case')} left out` : '', rows.some((r) => repeats.has(r.id)) ? `${rows.filter((r) => repeats.has(r.id)).length} already counted` : '', fixes ? `${fixes} to fix` : '', doubts ? `${doubts} to check` : '', going(rows).some((r) => r.cut && !already(s, r)) ? `${going(rows).filter((r) => r.cut && !already(s, r)).length} cut off` : ''].filter(Boolean).join(' · ')}
              </span>
              <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label={`Remove ${name}`} title="Remove this screenshot" onClick={() => { gone.current.add(s.key); const left = shots.filter((x) => x.key !== s.key); if (left.length) setShots(left); else onCancel(); }}><X className="h-4 w-4" /></Button>
            </div>
            {s.failed && <p role="alert" className="px-3 pb-3 font-semibold">{s.failed}</p>}
            {s.found && date && s.found !== date && <p className={cn(warn, 'px-3 pb-2')}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This screenshot says {day(s.found)}.</p>}
            {s.rows && s.picture && s.open && (
              <div className="space-y-2 px-2.5 pb-2.5">
                {!rows.length && <p><span className="font-semibold">I couldn&apos;t find any cases in this screenshot.</span> Include the row of column names (Time, Status, Patient, Procedure, Provider), or type the cases in below.</p>}
                <Whole picture={s.picture} start={!rows.length} />
                {byRoom(rows).map((g) => {
                  const live = g.rows.filter(({ row }) => !row.out && !repeats.has(row.id));
                  const who = [...new Set(live.map(({ row }) => row.surgeon.trim()).filter(Boolean))];
                  return (
                    <div key={sameRoom(g.room)} data-or={g.room} className="space-y-1.5 pt-1">
                      <h3 className="font-sans flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className={cn('rounded-md px-2.5 py-1 text-[16px] font-bold leading-tight', g.room ? 'bg-primary text-primary-foreground' : 'border border-[var(--soon)] text-[var(--soon)]')}>{g.room || 'Which OR?'}</span>
                        <span className="text-[15px] font-semibold">{who.join(' / ')}</span>
                        <span className="text-[13px] text-muted-foreground">{live.length ? many(live.length, 'case') : g.rows.some(({ row }) => repeats.has(row.id)) ? 'already counted' : 'nothing going ahead'}</span>
                        {roomsToCheck(live.map(({ row }) => row)).length > 0 && (
                          <Button size="sm" variant="outline" className="font-sans" onClick={() => roomRight(s.key, roomsToCheck(live.map(({ row }) => row)).map((r) => r.id))}>
                            <Check className="h-3.5 w-3.5" />{roomsToCheck(live.map(({ row }) => row)).length === 1 ? `Yes, ${g.room}` : `Yes, ${roomsToCheck(live.map(({ row }) => row)).length === 2 ? 'both' : `all ${roomsToCheck(live.map(({ row }) => row)).length}`} are ${g.room}`}
                          </Button>
                        )}
                      </h3>
                      <ol className="space-y-1.5">
                        {g.rows.map(({ row: r, n: i }) => {
                          const trouble = problem(r);
                          const open = r.editing ? fields : fields.filter((k) => r.shown.includes(k));
                          /** Only the name is open: it goes beside the time, so more cases fit on the screen. */
                          const nameOnly = open.length === 1 && open[0] === 'procedure';
                          const drop = <Button size="icon-sm" variant="ghost" onClick={(e) => { nextRow(e.currentTarget)?.focus({ preventScroll: true }); setRows(s.key, (all) => all.filter((x) => x.id !== r.id)); }} aria-label={`Remove case ${i}`} title="Remove this case"><X className="h-4 w-4" /></Button>;
                          if (repeats.has(r.id)) {
                            return (
                              <li key={r.id} data-repeat="true" data-row={r.id} tabIndex={-1} aria-label={`Case ${i}`} className="rounded-lg border border-dashed border-border px-2 py-1.5 text-[13px] text-muted-foreground">
                                <span className="font-semibold">Also on another screenshot of this day, counted once:</span> {[r.time, r.surgeon, readableCase(r.procedure)].filter(Boolean).join(' · ')}
                              </li>
                            );
                          }
                          if (r.out) {
                            return (
                              <li key={r.id} data-left-out="true" data-row={r.id} tabIndex={-1} aria-label={`Case ${i}`} className="flex flex-wrap items-center gap-x-2 rounded-lg border border-dashed border-border px-2 py-1 text-[13px] text-muted-foreground">
                                <span className="min-w-0 flex-1"><span className="font-semibold">Canceled in Epic, left out:</span> {[r.time, r.surgeon, readableCase(r.procedure)].filter(Boolean).join(' · ')}</span>
                                <Button size="sm" variant="ghost" onClick={() => { change(s.key, r.id, (x) => ({ ...x, out: false })); focusRow(r.id); }}>Put it back</Button>
                              </li>
                            );
                          }
                          return (
                            <li
                              key={r.id} data-row={r.id} tabIndex={-1} aria-label={`Case ${i}`} className="space-y-1.5 rounded-lg border border-border bg-card p-2"
                              {...(unsureOf(r).length || (r.cut && !already(s, r)) ? { 'data-todo': '' } : {})}
                              onFocus={() => { last.current = r.id; }}
                              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) afterPress(() => settle(s.key, r.id)); }}
                            >
                              {r.band && <Strip picture={s.picture!} y0={Math.max(0, Math.min(r.row?.y0 ?? Infinity, r.band.y0 - pad))} y1={Math.min(s.picture!.height, Math.max(r.row?.y1 ?? 0, r.band.y1 + pad))} label={`Case ${i} in your screenshot`} from={lookAt(r)?.x0 ?? r.procedureStart} until={lookAt(r)?.x1 ?? r.procedureEnd} onScroll={scrollAll} />}
                              <div className="flex items-start gap-1">
                                <div className={cn('min-w-0 flex-1', nameOnly && 'sm:flex sm:items-end sm:gap-3')}>
                                  {open.length < fields.length ? (
                                    <p className="py-1">
                                      {fields.filter((k) => !open.includes(k) && r[k].trim() && k !== 'room').map((k, at) => (
                                        <span key={k}>{at > 0 && ' · '}<span className={k === 'procedure' ? undefined : 'font-semibold'}>{k === 'mrn' ? `MRN ${r[k]}` : k === 'procedure' ? readableCase(r[k]) : r[k]}</span></span>
                                      ))}
                                      {!open.includes('time') && !r.time.trim() && <span className="text-muted-foreground"> · no time</span>}
                                    </p>
                                  ) : <p className="py-1 font-semibold">Case {i}</p>}
                                  {nameOnly && <div className="flex min-w-0 flex-1"><Field k="procedure" row={r} onChange={(v) => edit(s.key, r.id, 'procedure', v)} /></div>}
                                </div>
                                {!r.editing && open.length < fields.length && <Button size="icon-sm" variant="ghost" onClick={() => { change(s.key, r.id, (x) => ({ ...x, editing: true })); requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-row="${r.id}"] input`)?.focus()); }} aria-label={`Change case ${i}`} title="Change"><Pencil className="h-3.5 w-3.5" /></Button>}
                                {drop}
                              </div>
                              {open.length > 0 && !nameOnly && <div className="flex flex-wrap gap-2">{open.map((k) => <Field key={k} k={k} row={r} onChange={(v) => edit(s.key, r.id, k, v)} />)}</div>}
                              {already(s, r) && <p className="text-[13px]"><span className="font-semibold">Already on this day in full, and it stays:</span> {already(s, r)}</p>}
                              {!already(s, r) && (r.cut || r.typing || r.state.procedure !== 'ok' || r.procedure.includes(UNREADABLE)) && <NameIdeas row={r} saved={saved} settled={settled} onPick={(name) => pick(s.key, r.id, name)} />}
                              {r.canceled && <p className={cn(warn, 'text-[13px]')}>Epic says this case is canceled. Remove it if it isn&apos;t happening.</p>}
                              {r.twoCases && unsureOf(r).length > 0 && <p className={cn(warn, 'text-[13px]')}>This may be two cases: two patients were read in this row. Keep the first one here and add the other with “Add a case it missed”.</p>}
                              {trouble && <p className="text-[13px] font-semibold text-[var(--late)]">{trouble}</p>}
                              {!trouble && unsureOf(r).length > 0 && unsureOf(r).every((k) => r[k].trim()) && (
                                <Button size="sm" variant="outline" onClick={() => looksRight(s.key, r.id)} aria-label={`Case ${i} looks right`}><Check className="h-3.5 w-3.5" />Looks right</Button>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  );
                })}
                <Button size="sm" variant="outline" onClick={() => setRows(s.key, (all) => [...all, { ...newRow(emptyCase(all.at(-1)?.room), saved), editing: true }])}><Plus className="h-3.5 w-3.5" />{rows.length ? 'Add a case it missed' : 'Type in a case'}</Button>
              </div>
            )}
          </section>
        );
      })}

      <ChooseScreenshots onFiles={onFiles}><ImagePlus className="h-4 w-4" />Add another day&apos;s screenshot (or drop it anywhere)</ChooseScreenshots>

      {reading === 0 && others.map((o) => <AlreadyThere key={o.date} date={o.date} cases={o.cases} value={replace[o.date]} onChange={(v) => setReplace((cur) => ({ ...cur, [o.date]: v }))} />)}

      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" checked={withPatients} onChange={(e) => setWithPatients(e.target.checked)} className="mt-0.5 size-[18px] shrink-0" />
        <span>Include initials and MRN in the email (for the encrypted team email). Check every digit. Kept in this browser only, never in a backup, and erased after that week.</span>
      </label>
      <p className="text-[13px] text-muted-foreground">Screenshots are read on this Mac only: no AI, nothing sent, and they are not kept. No patient name should be in the lines above.</p>
      {/* Always in reach: a full week is several screens long. */}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t border-border bg-card px-1 py-2.5">
        <Button size="sm" data-add disabled={!total || blocked > 0 || roomsLeft > 0 || unanswered > 0 || undated.length > 0 || reading > 0} onClick={add}>Add {total && days.length ? `${many(total, 'case')} to ${addTo}` : 'cases'}</Button>
        {unsure + cut > 0 && <Button size="sm" variant="outline" onClick={nextToCheck} aria-keyshortcuts="Alt+N" title="Option+N"><ArrowDown className="h-3.5 w-3.5" />Next to check<kbd aria-hidden className="ml-1 hidden font-sans text-[11px] text-muted-foreground sm:inline">⌥N</kbd></Button>}
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <span className="text-[13px] text-muted-foreground">{[blocked && `${many(blocked, 'case')} to fix first`, roomsLeft && `${many(roomsLeft, 'OR')} to check first`, unanswered && 'answer the question above first', reading === 0 && undated.length && `${many(undated.length, 'day')} to pick first`, unsure && `${many(unsure, 'field')} to check`, cut && `${many(cut, 'name')} cut off`].filter(Boolean).join(' · ')}</span>
      </div>
    </div>
  );
}

/** Full names to pick from, each with where it comes from. A pick is hers: nothing is filled in without one. */
function NameIdeas({ row, saved, settled, onPick }: { row: Row; saved: UsedName[]; settled: string; onPick: (name: string) => void }) {
  const { procedure, surgeon } = row;
  const part = !!(row.cut || row.maybeCut || row.typing);
  const ideas = useMemo(() => suggestNames(procedure, surgeon, withThisWeek(saved, JSON.parse(settled) as { procedure: string; surgeon: string }[]), part), [procedure, surgeon, saved, settled, part]);
  if (row.startsHidden || (row.endsPicture && !procedure.trim())) return <><p className="text-[13px] text-muted-foreground">{!procedure.trim() ? `Only a sliver of this case shows at the ${row.startsHidden ? 'top' : 'end'} of the screenshot. Fill it in from Epic, or remove it if another screenshot has it.` : 'The top of this row is hidden under the heading, so the name may begin earlier. If it is whole, press “Looks right”.'}</p><NamePicks ideas={procedure.trim() ? ideas : []} onPick={onPick} /></>;
  if (row.endsPicture && part) return <><p className="text-[13px] text-muted-foreground">The screenshot ends in this row, so the name may go on.{ideas.length ? '' : ' No name you have used, and no common one, goes on from here.'} If it is whole, press “Looks right”.</p><NamePicks ideas={ideas} onPick={onPick} /></>;
  if (row.maybeCut) return <><p className="text-[13px] text-muted-foreground">{usedBefore(procedure, saved) ? 'You have used exactly this name before, but it runs right up to the next column, so Epic may have cut more off.' : `This runs right up to the next column, so Epic may have cut it.${ideas.length ? '' : ' No name you have used, and no common one, goes on from here.'}`} If it is whole, press “Looks right”.</p><NamePicks ideas={ideas} onPick={onPick} /></>;
  if (!ideas.length) {
    return row.cut ? <p className="text-[13px] text-muted-foreground">No name you have used, and no common one, starts this way. Type the rest from Epic.</p> : null;
  }
  return <NamePicks ideas={ideas} onPick={onPick} />;
}

function NamePicks({ ideas, onPick }: { ideas: NameSuggestion[]; onPick: (name: string) => void }) {
  if (!ideas.length) return null;
  return (
    <div role="group" aria-label="Suggested names" className="space-y-1">
      <p className="text-[12px] text-muted-foreground">Is it one of these? If not, type the rest of the name.</p>
      <div className="flex flex-wrap gap-1.5">
        {ideas.map((x) => (
          <button
            key={x.name} type="button" data-suggestion={x.name} onClick={() => onPick(x.name)}
            className="min-h-8 rounded-lg border border-dashed border-primary/60 bg-card px-2.5 py-1 text-left text-[13px] leading-snug hover:border-solid hover:bg-primary/10"
          >
            <span className="font-medium">{x.name}</span>{x.label && <span className="font-semibold text-primary"> = {x.label}</span>} <span className="text-[12px] text-muted-foreground">{x.why}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The case after this one, else the one before: where the keyboard goes when this one is taken out. */
function nextRow(from: HTMLElement): HTMLElement | undefined {
  const rows = [...(from.closest('section')?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
  const at = rows.findIndex((r) => r.contains(from));
  return rows[at + 1] ?? rows[at - 1];
}

const minutes = (time: string) => {
  const m = time.match(/^(\d{1,2}):?(\d{2})\s*([AP])?/i);
  return m ? (m[3] ? (Number(m[1]) % 12) + (/p/i.test(m[3]) ? 12 : 0) : Number(m[1])) * 60 + Number(m[2]) : null;
};

/** Rows of one day that are the same case on two pictures: same room, time and attending, record numbers that don't differ, and names that don't either. */
function repeated(shots: { date: string | null; rows: Row[] }[]): Set<string> {
  const out = new Set<string>();
  const whole = (r: Row) => Number(!r.cut && !r.procedure.includes(UNREADABLE)) * 2 + Number(!r.typing && r.state.procedure === 'ok');
  const start = (r: Row) => r.procedure.replace(CUT, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const all = shots.flatMap((s, shot) => (s.date ? s.rows.filter((r) => !r.out && minutes(r.time) !== null).map((row) => ({ row, shot, date: s.date })) : []));
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) {
      if (a.shot === b.shot || a.date !== b.date || out.has(a.row.id) || out.has(b.row.id)) continue;
      const [x, y] = [a.row, b.row];
      if (sameRoom(x.room) !== sameRoom(y.room) || minutes(x.time) !== minutes(y.time)) continue;
      if (x.surgeon && y.surgeon && x.surgeon.toLowerCase() !== y.surgeon.toLowerCase()) continue;
      if (x.mrn && y.mrn && x.mrn !== y.mrn) continue;
      const known = !!x.mrn && x.mrn === y.mrn;
      if (!known && !start(x).startsWith(start(y)) && !start(y).startsWith(start(x))) continue;
      out.add(whole(y) > whole(x) ? x.id : y.id);
    }
  }
  return out;
}

/** What she fixed on a copied case before adding it. */
type PastedFix = Partial<Pick<PastedCase, 'procedure' | 'room' | 'time' | 'surgeon'>>;

/** Copied cases with the names she picked for the ones that were cut off or misspelled. */
export function usePickedNames(cases: PastedCase[]): [PastedCase[], (c: PastedCase, fix: PastedFix) => void] {
  const [fixed, setFixed] = useState<Record<string, PastedFix>>({});
  const key = (c: PastedCase) => [c.room, c.time, c.surgeon, c.procedure].join('|');
  const picked = useMemo(() => cases.map((c) => {
    const f = fixed[key(c)];
    if (!f) return c;
    // What she typed over needs no check anymore.
    const settled = [f.room && /\bOR\b/, f.time && /\btime\b/, f.surgeon && /attending/, f.procedure && /name|procedure/i].filter((x): x is RegExp => !!x);
    const unsure = c.unsure?.filter((u) => !settled.some((x) => x.test(u)));
    return { ...c, ...f, unsure: unsure?.length ? unsure : undefined };
  }), [cases, fixed]);
  return [picked, (c, fix) => setFixed((cur) => { const k = key(cases[picked.indexOf(c)] ?? c); return { ...cur, [k]: { ...cur[k], ...fix } }; })];
}

/** One field of a copied case, taken over on Enter or when she leaves it: the case can move to another heading, so not while she types. */
function FixLine({ label, value, placeholder, onDone }: { label: string; value: string; placeholder?: string; onDone: (value: string) => void }) {
  const done = (v: string) => { if (v.trim() && v.trim() !== value) onDone(v.trim()); };
  return (
    <label className="mt-1 flex max-w-xl items-center gap-2 text-[12px] text-muted-foreground">
      <span className="shrink-0">{label}</span>
      <Input
        key={value} defaultValue={value} placeholder={placeholder} className="h-8 min-w-0 flex-1 text-[13px] text-foreground"
        onBlur={(e) => done(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(e.currentTarget.value); } }}
      />
    </label>
  );
}

/** Copied text: the cases under their ORs, with what to check beside each. */
export function PastedCases({ cases, withPatients, onFix }: { cases: PastedCase[]; withPatients: boolean; onFix: (c: PastedCase, fix: PastedFix) => void }) {
  const [saved] = useState(loadUsedNames);
  /** The cases she opened to change, by their place in the list. */
  const [open, setOpen] = useState<number[]>([]);
  const rooms = [...new Set(cases.map((c) => c.room))];
  return (
    <div data-usage-skip className="space-y-2.5">
      {rooms.map((room) => {
        const here = cases.filter((c) => c.room === room);
        const named = /\d/.test(room);
        return (
          <section key={room} data-or={room}>
            <h3 className="font-sans flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={cn('rounded-md px-2 py-0.5 text-[15px] font-bold leading-tight', named ? 'bg-primary text-primary-foreground' : 'border border-[var(--soon)] text-[var(--soon)]')}>{named ? room : 'Which OR?'}</span>
              <span className="text-[14px] font-semibold">{[...new Set(here.map((c) => c.surgeon).filter(Boolean))].join(' / ')}</span>
            </h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {here.map((c) => {
                const at = cases.indexOf(c);
                const misread = CUT.test(c.procedure) || looksMisread(c.procedure, saved);
                const editing = open.includes(at) || !!c.unsure?.some((u) => u !== NO_ROOM);
                return (
                <li key={at}>
                  {[caseLine(c), rooms.length < cases.length && new Set(here.map((x) => x.surgeon)).size > 1 && c.surgeon, withPatients && ([c.initials, c.mrn].filter(Boolean).join(' ') || 'no initials or MRN found')].filter(Boolean).join(' · ')}
                  {!!c.unsure?.length && <span className={cn(warn, 'text-[13px]')}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{c.unsure.join('; ')}.</span>}
                  {named && !editing && <Button size="sm" variant="ghost" className="ml-1 h-6 px-1.5 text-[12px] text-muted-foreground" aria-label={`Change ${caseLine(c)}`} onClick={() => setOpen((all) => [...all, at])}><Pencil className="h-3 w-3" />Change</Button>}
                  {editing && (
                    <div className="mb-1 grid gap-x-3 sm:grid-cols-2">
                      {named && <FixLine label="OR" value={c.room} onDone={(room) => onFix(c, { room })} />}
                      <FixLine label="Time" value={militaryTime(c.time ?? '')} placeholder="0730" onDone={(time) => onFix(c, { time: militaryTime(time) })} />
                      <FixLine label="Attending" value={c.surgeon ?? ''} onDone={(surgeon) => onFix(c, { surgeon })} />
                      {!misread && <FixLine label="Case name" value={c.procedure} onDone={(procedure) => onFix(c, { procedure })} />}
                    </div>
                  )}
                  {!named && <FixLine label="OR for this case" value="" placeholder="KFK OR 04" onDone={(room) => onFix(c, { room })} />}
                  {misread && (
                    <div className="mt-1 space-y-1">
                      <p className={cn(warn, 'text-[13px]')}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This name looks cut off or misspelled.</p>
                      <NamePicks ideas={suggestNames(c.procedure, c.surgeon ?? '', saved, CUT.test(c.procedure))} onPick={(procedure) => onFix(c, { procedure })} />
                      <FixLine label="Case name" value={c.procedure} onDone={(procedure) => onFix(c, { procedure })} />
                    </div>
                  )}
                </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Copied text: what is not being added, and why. Never skip a line without saying so. */
export function PasteLeftOut({ paste }: { paste: Pick<OrPaste, 'canceled' | 'unread'> }) {
  if (!paste.canceled.length && !paste.unread.length) return null;
  return (
    <div role="status" className="space-y-1 text-[13px]">
      {paste.canceled.length > 0 && <p><span className="font-semibold">Canceled in Epic, left out:</span> {paste.canceled.map((c) => `${c.room}, ${caseLine(c)}`).join('; ')}</p>}
      {paste.unread.length > 0 && (
        <>
          <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{many(paste.unread.length, 'line')} not read. Add {paste.unread.length === 1 ? 'it' : 'them'} by hand after this:</p>
          <ul className="list-disc space-y-0.5 pl-5">{paste.unread.map((l, i) => <li key={i} className="break-words">{l.replace(/\t+/g, ' · ')}</li>)}</ul>
        </>
      )}
    </div>
  );
}

/** The pasted text names two days, or another day than the one it is going to. Two days need her yes: all the cases land on one. */
export function PasteDays({ days, date, value, onChange }: { days: string[]; date: string; value: boolean; onChange: (ok: boolean) => void }) {
  const problem = dayProblem(days, date);
  if (!problem) return null;
  if (problem === 'other') return <p role="status" className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This list says {day(days[0])}, not {day(date)}.</p>;
  return (
    <div role="status" className="space-y-1 text-[13px]">
      <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This list has more than one day in it ({days.map(day).join(', ')}). Paste one day at a time, or every case goes on {day(date)}.</p>
      <label className="flex min-h-7 items-center gap-2"><input type="checkbox" className="size-[18px] shrink-0" checked={value} onChange={(e) => onChange(e.target.checked)} />They are all on {day(date)}</label>
    </div>
  );
}

/** The day already has cases that are not in this list. Epic's newest list usually replaces them, but it is her call. */
export function AlreadyThere({ date, cases, value, onChange }: { date: string; cases: LeftOver[]; value: boolean | undefined; onChange: (replace: boolean) => void }) {
  return (
    <fieldset className="space-y-2 rounded-xl border border-[var(--soon)]/50 bg-[var(--soon)]/10 p-3 text-[14px]">
      <legend className="sr-only">Cases already on {day(date)}</legend>
      <p className="font-semibold">{day(date)} already has {many(cases.length, 'case')} that {cases.length === 1 ? 'is' : 'are'} not in this list. Canceled or moved?</p>
      <ul className="list-disc space-y-0.5 pl-5">{cases.map((c, i) => <li key={i}>{c.room}: {c.line}</li>)}</ul>
      {([[true, cases.length === 1 ? 'Take it out: this is the whole day' : 'Take them out: this is the whole day'], [false, cases.length === 1 ? 'Keep it too' : 'Keep them too']] as const).map(([v, label]) => (
        <label key={label} className="flex min-h-7 items-center gap-2"><input type="radio" name={`already-${date}`} checked={value === v} onChange={() => onChange(v)} />{label}</label>
      ))}
    </fieldset>
  );
}

function Whole({ picture, start }: { picture: Picture; start: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-7 text-[13px] font-medium text-primary hover:underline">{open ? 'Hide the whole screenshot' : 'Show the whole screenshot'}</button>
      {open && <div className="max-h-72 overflow-y-auto"><Strip picture={picture} y0={0} y1={picture.height} label="Your screenshot" full /></div>}
    </>
  );
}

function Field({ k, row, onChange }: { k: CaseField; row: Row; onChange: (value: string) => void }) {
  const state = row.state[k];
  return (
    <label className={cn('block', WIDTH[k])}>
      <span className="mb-0.5 flex gap-1 whitespace-nowrap text-[12px] text-muted-foreground">
        {LABEL[k]}{state !== 'ok' && <span className="font-semibold text-[var(--soon)]">{k === 'procedure' && row.cut ? 'cut off' : k === 'procedure' && row.maybeCut ? 'check, may be cut off' : state === 'check' ? 'check' : 'not read'}</span>}
      </span>
      {k === 'procedure' ? (
        <Textarea
          value={row[k]} onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} rows={1} spellCheck={false} {...(state !== 'ok' || row.cut ? { 'data-check': '' } : {})}
          className={cn('field-sizing-content min-h-8 resize-none bg-card py-1 text-[14px]', state !== 'ok' && OUTLINED)}
        />
      ) : (
        <Input
          value={row[k]} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} {...(state !== 'ok' ? { 'data-check': '' } : {})}
          className={cn('h-8 bg-card text-[14px]', state !== 'ok' && OUTLINED)}
        />
      )}
    </label>
  );
}
