'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ChevronDown, ChevronRight, ImagePlus, LoaderCircle, Pencil, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  caseProblem, emptyCase, imageText, inkedStretches, letterHeight, readCases, toCases, type CaseDraft, type CaseField, type Stretch,
} from '@/lib/utils/or-image';
import { imagesIn, isImage, readWords } from '@/lib/utils/or-image-reader';
import type { PastedCase } from '@/lib/utils/or-paste';
import { dateIn, knownSurgeons, weeksToFill, workdaysFrom } from '@/lib/utils/paste-box';

const LABEL: Record<CaseField, string> = { room: 'Room', time: 'Time', surgeon: 'Surgeon', procedure: 'Procedure', initials: 'Initials', mrn: 'MRN' };
const WIDTH: Record<CaseField, string> = {
  room: 'w-32', time: 'w-24', surgeon: 'w-28', procedure: 'w-full', initials: 'w-28', mrn: 'w-28',
};

const OUTLINED = 'border-[var(--soon)] ring-1 ring-[var(--soon)]';

type Row = CaseDraft & { id: string; editing?: boolean };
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
export interface DayCases { date: string; cases: PastedCase[] }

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
function Strip({ picture, y0, y1, label, full, onScroll }: { picture: Picture; y0: number; y1: number; label: string; full?: boolean; onScroll?: (left: number) => void }) {
  const { url, width, height, zoom } = picture;
  const parts = full ? [{ x0: 0, x1: width }] : picture.stretches;
  return (
    <div {...(full ? {} : { 'data-strip': '' })} className="overflow-x-auto rounded-md border border-border bg-white" tabIndex={0} role="group" aria-label={label} onScroll={(e) => onScroll?.(e.currentTarget.scrollLeft)}>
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

const PATIENT_FIELDS: CaseField[] = ['room', 'time', 'surgeon', 'initials', 'mrn', 'procedure'];
const PLAN_FIELDS: CaseField[] = ['room', 'time', 'surgeon', 'procedure'];

/**
 * Epic screenshots, one per day, read on this Mac (or-image-reader.ts), as rows
 * she checks against the pictures before anything is saved. The pictures, the
 * names on them and the rows live in this component only and go when it closes.
 */
export function OrImagesReview({ files, today, openDay, controls, onFiles, onAdd, onCancel }: {
  files: File[];
  today: string;
  /** Nightly: the day that is open, for a single picture with no date on it. */
  openDay?: string;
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
  const [week, setWeek] = useState<string | null>(null);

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
        const { first, second } = reading;
        const url = URL.createObjectURL(file);
        urls.current.push(url);
        const tall = letterHeight(first);
        const stretches = stretchesOf(image, tall);
        // The whole width when its letters stay readable (7 pixels tall or more), else 9 pixels and the strip scrolls.
        const fit = ((box.current?.clientWidth ?? 600) - 52) / stretches.reduce((n, x) => n + x.x1 - x.x0, 0);
        const zoom = !tall ? Math.min(1, fit) : fit * tall >= 7 ? Math.min(fit, 10 / tall) : 9 / tall;
        change(key, {
          picture: { url, width: image.width, height: image.height, zoom, stretches },
          rows: readCases(first, second, knownSurgeons()).map((c) => ({ ...c, id: crypto.randomUUID() })),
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
  }, [files, today]);

  const patch = (key: string, fields: Partial<Shot>) => setShots((cur) => cur.map((s) => (s.key === key ? { ...s, ...fields } : s)));
  const setRows = (key: string, change: (rows: Row[]) => Row[]) => setShots((cur) => cur.map((s) => (s.key === key && s.rows ? { ...s, rows: change(s.rows) } : s)));
  const edit = (key: string, id: string, k: CaseField, value: string) =>
    setRows(key, (rows) => rows.map((r) => (r.id === id ? { ...r, [k]: value, cut: k === 'procedure' ? false : r.cut, editing: true, state: { ...r.state, [k]: 'ok' } } : r)));
  // Scrolling one strip moves them all, so the MRN column is found once.
  const scrollAll = (left: number) => box.current?.querySelectorAll<HTMLElement>('[data-strip]').forEach((el) => { if (Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left; });

  const fields = withPatients ? PATIENT_FIELDS : PLAN_FIELDS;
  const problem = (r: Row) => caseProblem(withPatients ? r : { ...r, initials: '', mrn: '' });
  const unsureIn = (rows: Row[]) => rows.reduce((n, r) => n + fields.filter((k) => r.state[k] !== 'ok').length, 0);
  const reading = shots.filter((s) => !s.rows && !s.failed).length;
  const read = shots.filter((s) => s.rows);
  const lone = openDay && shots.length === 1 ? openDay : null;
  const dayOf = (s: Shot) => s.picked ?? s.found ?? lone;
  const withCases = read.filter((s) => s.rows!.length);
  const undated = withCases.filter((s) => !dayOf(s));
  const total = withCases.reduce((n, s) => n + s.rows!.length, 0);
  const unsure = withCases.reduce((n, s) => n + unsureIn(s.rows!), 0);
  const blocked = withCases.reduce((n, s) => n + s.rows!.filter(problem).length, 0);
  const cut = withCases.reduce((n, s) => n + s.rows!.filter((r) => r.cut).length, 0);
  const weeks = weeksToFill(today);
  const monday = week ?? weeks[0];
  // Pictures without a date, in the order they were taken, on the days of that week no other picture has.
  const taken = new Set(withCases.map(dayOf));
  const inOrder = workdaysFrom(monday).filter((d) => d >= today && !taken.has(d));
  const days = [...new Set(withCases.map(dayOf).filter((d): d is string => !!d))].sort();
  const addTo = days.length === 1 ? day(days[0]) : many(days.length, 'day');

  function add() {
    onAdd(days.map((date) => {
      // Two pictures of one day can overlap: a case on both is added once.
      const seen = new Set<string>();
      const cases = toCases(withCases.filter((s) => dayOf(s) === date).flatMap((s) => s.rows!), withPatients).filter((c) => {
        const same = JSON.stringify(c);
        return c.time && seen.has(same) ? false : !!seen.add(same);
      });
      return { date, cases };
    }), withPatients);
  }

  return (
    <div ref={box} className="scroll-mt-20 space-y-3 text-[14px]">
      {controls}
      <div role="status" className="space-y-1">
        {reading > 0 && (
          <p className="flex items-center gap-2"><LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
            {shots.length === 1 ? 'Reading the screenshot on this Mac. It takes a few seconds.' : `Reading on this Mac: ${shots.length - reading} of ${shots.length} done.`}
          </p>
        )}
        {total > 0 && <p><span className="font-semibold">{many(total, 'case')} read. Not saved yet.</span> Compare each one with its picture, and count them against your screenshot.</p>}
        {unsure > 0 && <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{many(unsure, 'field')} to check: hard to read, or left blank because it could not be read.</p>}
        {cut > 0 && <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Epic cut off {many(cut, 'procedure')} with &ldquo;…&rdquo;, so the rest is not in the picture. Drag the Procedure column wider in Epic and take the screenshot again, or type it here.</p>}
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
              <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal bg-card text-left" onClick={() => undated.forEach((s, i) => patch(s.key, { picked: inOrder[i] }))}>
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
                {s.failed ? 'Not read' : !s.rows ? 'Reading, or waiting its turn' : [many(rows.length, 'case'), fixes ? `${fixes} to fix` : '', doubts ? `${doubts} to check` : ''].filter(Boolean).join(' · ')}
              </span>
              <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label={`Remove ${name}`} title="Remove this screenshot" onClick={() => { gone.current.add(s.key); const left = shots.filter((x) => x.key !== s.key); if (left.length) setShots(left); else onCancel(); }}><X className="h-4 w-4" /></Button>
            </div>
            {s.failed && <p role="alert" className="px-3 pb-3 font-semibold">{s.failed}</p>}
            {s.found && date && s.found !== date && <p className={cn(warn, 'px-3 pb-2')}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This screenshot says {day(s.found)}.</p>}
            {s.rows && s.picture && s.open && (
              <div className="space-y-2 px-2.5 pb-2.5">
                {!rows.length && <p><span className="font-semibold">I couldn&apos;t find any cases in this screenshot.</span> Include the row of column names (Time, Status, Patient, Procedure, Provider), or type the cases in below.</p>}
                <Whole picture={s.picture} start={!rows.length} />
                <ol className="space-y-2">
                  {rows.map((r, i) => {
                    const trouble = problem(r);
                    const shut = !r.editing && !trouble && !withPatients && fields.every((k) => r.state[k] === 'ok');
                    return (
                      <li key={r.id} className="space-y-1.5 rounded-lg border border-border bg-card p-2" aria-label={`Case ${i + 1}`}>
                        {r.band && <Strip picture={s.picture!} y0={Math.max(0, r.band.y0 - pad)} y1={Math.min(s.picture!.height, r.band.y1 + pad)} label={`Case ${i + 1} in your screenshot`} onScroll={scrollAll} />}
                        <div className="flex items-start gap-1">
                          {shut ? (
                            <p className="min-w-0 flex-1 py-1"><span className="font-semibold">{[r.time || 'No time', r.room, r.surgeon].filter(Boolean).join(' · ')}</span> · {r.procedure}</p>
                          ) : (
                            <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                              {fields.map((k) => <Field key={k} k={k} row={r} onChange={(v) => edit(s.key, r.id, k, v)} />)}
                            </div>
                          )}
                          {shut && <Button size="icon-sm" variant="ghost" onClick={() => setRows(s.key, (all) => all.map((x) => (x.id === r.id ? { ...x, editing: true } : x)))} aria-label={`Change case ${i + 1}`} title="Change"><Pencil className="h-3.5 w-3.5" /></Button>}
                          <Button size="icon-sm" variant="ghost" onClick={() => setRows(s.key, (all) => all.filter((x) => x.id !== r.id))} aria-label={`Remove case ${i + 1}`} title="Remove this case"><X className="h-4 w-4" /></Button>
                        </div>
                        {r.canceled && <p className={cn(warn, 'text-[13px]')}>Epic says this case is canceled. Remove it if it isn&apos;t happening.</p>}
                        {trouble && <p className="text-[13px] font-semibold text-[var(--late)]">{trouble}</p>}
                      </li>
                    );
                  })}
                </ol>
                <Button size="sm" variant="outline" onClick={() => setRows(s.key, (all) => [...all, { ...emptyCase(all.at(-1)?.room), id: crypto.randomUUID() }])}><Plus className="h-3.5 w-3.5" />{rows.length ? 'Add a case it missed' : 'Type in a case'}</Button>
              </div>
            )}
          </section>
        );
      })}

      <ChooseScreenshots onFiles={onFiles}><ImagePlus className="h-4 w-4" />Add another day&apos;s screenshot (or drop it anywhere)</ChooseScreenshots>

      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" checked={withPatients} onChange={(e) => setWithPatients(e.target.checked)} className="mt-0.5" />
        <span>Include initials and MRN in the email (for the encrypted team email). Check every digit. Kept in this browser only, never in a backup, and erased after that week.</span>
      </label>
      <p className="text-[13px] text-muted-foreground">Screenshots are read on this Mac only: no AI, nothing sent, and they are not kept. No patient name should be in the lines above.</p>
      {/* Always in reach: a full week is several screens long. */}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t border-border bg-card px-1 py-2.5">
        <Button size="sm" disabled={!total || blocked > 0 || undated.length > 0 || reading > 0} onClick={add}>Add {total && days.length ? `${many(total, 'case')} to ${addTo}` : 'cases'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <span className="text-[13px] text-muted-foreground">{[blocked && `${many(blocked, 'case')} to fix first`, reading === 0 && undated.length && `${many(undated.length, 'day')} to pick first`, unsure && `${many(unsure, 'field')} to check`].filter(Boolean).join(' · ')}</span>
      </div>
    </div>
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
        {LABEL[k]}{state !== 'ok' && <span className="font-semibold text-[var(--soon)]">{state === 'check' ? 'check' : 'not read'}</span>}
      </span>
      {k === 'procedure' ? (
        <Textarea
          value={row[k]} onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} rows={1} spellCheck={false}
          className={cn('field-sizing-content min-h-8 resize-none bg-card py-1 text-[14px]', state !== 'ok' && OUTLINED)}
        />
      ) : (
        <Input
          value={row[k]} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false}
          className={cn('h-8 bg-card text-[14px]', state !== 'ok' && OUTLINED)}
        />
      )}
    </label>
  );
}
