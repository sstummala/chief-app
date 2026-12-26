'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, LoaderCircle, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  caseProblem, emptyCase, imageText, letterHeight, readCases, toCases, type CaseDraft, type CaseField,
} from '@/lib/utils/or-image';
import { readWords } from '@/lib/utils/or-image-reader';
import type { PastedCase } from '@/lib/utils/or-paste';
import { dateIn } from '@/lib/utils/paste-box';

const LABEL: Record<CaseField, string> = { room: 'Room', time: 'Time', surgeon: 'Surgeon', procedure: 'Procedure', initials: 'Initials', mrn: 'MRN' };
const WIDTH: Record<CaseField, string> = {
  room: 'w-32', time: 'w-24', surgeon: 'w-28', procedure: 'w-full', initials: 'w-28', mrn: 'w-28',
};

const OUTLINED = 'border-[var(--soon)] ring-1 ring-[var(--soon)]';

type Row = CaseDraft & { id: string };
interface Picture { url: string; width: number; height: number; zoom: number }

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The part of the screenshot between two heights, at a size she can read. */
function Strip({ picture, y0, y1, label, onScroll }: { picture: Picture; y0: number; y1: number; label: string; onScroll?: (left: number) => void }) {
  const { url, width, height, zoom } = picture;
  return (
    <div data-strip className="overflow-x-auto rounded-md border border-border bg-white" tabIndex={0} role="group" aria-label={label} onScroll={(e) => onScroll?.(e.currentTarget.scrollLeft)}>
      <div style={{
        width: width * zoom, height: (y1 - y0) * zoom, backgroundImage: `url(${url})`, backgroundRepeat: 'no-repeat',
        backgroundSize: `${width * zoom}px ${height * zoom}px`, backgroundPosition: `0 ${-y0 * zoom}px`,
      }} />
    </div>
  );
}

/**
 * A pasted Epic screenshot, read in this browser (or-image-reader.ts), as rows
 * she checks against the picture before anything is saved. The picture, the
 * names on it and the rows live in this component only and go when it closes.
 */
export function OrImageReview({ file, today, expected, controls, addTo, onDate, onAdd, onCancel }: {
  file: File;
  today: string;
  /** The day the cases go to: a different date on the picture is pointed out. */
  expected?: string;
  /** Service and day pickers, where the page has them. */
  controls?: ReactNode;
  /** "Monday": where Add puts them. */
  addTo: string;
  onDate?: (dateIso: string | null) => void;
  onAdd: (cases: PastedCase[], withPatients: boolean) => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const [withPatients, setWithPatients] = useState(false);

  useEffect(() => {
    let live = true;
    const url = URL.createObjectURL(file);
    (async () => {
      let image: ImageBitmap;
      try { image = await createImageBitmap(file); } catch {
        if (live) setFailed('This browser can\'t open that picture. Take a screenshot (PNG or JPEG) and paste it again.');
        return;
      }
      if (live) setPicture({ url, width: image.width, height: image.height, zoom: Math.min(1, 660 / image.width) });
      try {
        const { first, second } = await readWords(image);
        if (!live) return;
        const tall = letterHeight(first);
        // The whole width when its letters stay readable, else letters about 9 pixels tall and the strip scrolls.
        const fit = ((box.current?.clientWidth ?? 600) - 26) / image.width;
        if (tall) setPicture({ url, width: image.width, height: image.height, zoom: fit * tall >= 6.5 ? Math.min(fit, 10 / tall) : 9 / tall });
        const found = readCases(first, second).map((c) => ({ ...c, id: crypto.randomUUID() }));
        const day = dateIn(imageText(first), today);
        setRows(found);
        setWhole(!found.length);
        setDate(day);
        onDate?.(day);
      } catch {
        if (live) setFailed('The screenshot reader did not start. Reload the page and try again, or copy the schedule as text.');
      } finally { image.close(); }
    })();
    return () => { live = false; URL.revokeObjectURL(url); };
    // One reading per picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const edit = (id: string, k: CaseField, value: string) =>
    setRows((cur) => cur?.map((r) => (r.id === id ? { ...r, [k]: value, state: { ...r.state, [k]: 'ok' } } : r)) ?? null);

  // Scrolling one strip moves them all, so the MRN column is found once.
  const scrollAll = (left: number) => box.current?.querySelectorAll<HTMLElement>('[data-strip]').forEach((el) => { if (Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left; });

  if (failed) {
    return (
      <div role="alert" className="space-y-3 text-[14px]">
        <p className="font-semibold">{failed}</p>
        <Button size="sm" variant="outline" onClick={onCancel}>Close</Button>
      </div>
    );
  }
  if (!rows || !picture) {
    return (
      <div ref={box} className="flex items-center gap-3 text-[14px]">
        <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
        <p role="status" className="min-w-0 flex-1">Reading the screenshot on this Mac. It takes a few seconds.</p>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    );
  }

  const fields: CaseField[] = withPatients ? ['room', 'time', 'surgeon', 'initials', 'mrn', 'procedure'] : ['room', 'time', 'surgeon', 'procedure'];
  const problem = (r: Row) => caseProblem(withPatients ? r : { ...r, initials: '', mrn: '' });
  const blocked = rows.filter(problem).length;
  const unsure = rows.reduce((n, r) => n + fields.filter((k) => r.state[k] !== 'ok').length, 0);
  const pad = 6 / picture.zoom;
  const warn = 'flex items-start gap-1.5 font-semibold text-[var(--soon)]';

  return (
    <div ref={box} className="space-y-3 text-[14px]">
      {controls}
      <div role="status" className="space-y-1">
        {rows.length > 0 ? (
          <p><span className="font-semibold">{many(rows.length, 'case')} read. Not saved yet.</span> Compare each one with its picture, and count them against your screenshot.</p>
        ) : (
          <p><span className="font-semibold">I couldn&apos;t find any cases in this screenshot.</span> A list view with room, time and procedure columns reads best. You can also type them in below.</p>
        )}
        {unsure > 0 && <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{unsure === 1 ? '1 field is outlined: it was hard to read, or could not be read and is blank.' : `${unsure} fields are outlined: they were hard to read, or could not be read and are blank.`}</p>}
      </div>
      {expected && date && date !== expected && (
        <p className={warn}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />The screenshot says {new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'numeric', day: 'numeric', timeZone: 'UTC' })}, but these would go to {addTo}.</p>
      )}

      <button type="button" aria-expanded={whole} onClick={() => setWhole((v) => !v)} className="min-h-7 text-[13px] font-medium text-primary hover:underline">
        {whole ? 'Hide the whole screenshot' : 'Show the whole screenshot'}
      </button>
      {whole && <div className="max-h-72 overflow-y-auto"><Strip picture={picture} y0={0} y1={picture.height} label="Your screenshot" /></div>}

      <ol className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-border bg-card p-2.5" aria-label={`Case ${i + 1}`}>
            {r.band && <Strip picture={picture} y0={Math.max(0, r.band.y0 - pad)} y1={Math.min(picture.height, r.band.y1 + pad)} label={`Case ${i + 1} in your screenshot`} onScroll={scrollAll} />}
            <div className="flex items-start gap-1">
              <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                {fields.map((k) => {
                  const state = r.state[k];
                  return (
                    <label key={k} className={cn('block', WIDTH[k])}>
                      <span className="mb-0.5 flex gap-1 whitespace-nowrap text-[12px] text-muted-foreground">
                        {LABEL[k]}{state !== 'ok' && <span className="font-semibold text-[var(--soon)]">{state === 'check' ? 'check' : 'not read'}</span>}
                      </span>
                      {k === 'procedure' ? (
                        <Textarea
                          value={r[k]} onChange={(e) => edit(r.id, k, e.target.value.replace(/\n/g, ' '))} rows={1} spellCheck={false}
                          className={cn('field-sizing-content min-h-8 resize-none bg-card py-1 text-[14px]', state !== 'ok' && OUTLINED)}
                        />
                      ) : (
                        <Input
                          value={r[k]} onChange={(e) => edit(r.id, k, e.target.value)} autoComplete="off" spellCheck={false}
                          className={cn('h-8 bg-card text-[14px]', state !== 'ok' && OUTLINED)}
                        />
                      )}
                    </label>
                  );
                })}
              </div>
              <Button size="icon-sm" variant="ghost" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} aria-label={`Remove case ${i + 1}`} title="Remove this case"><X className="h-4 w-4" /></Button>
            </div>
            {problem(r) && <p className="text-[13px] font-semibold text-[var(--late)]">{problem(r)}</p>}
          </li>
        ))}
      </ol>
      <Button size="sm" variant="outline" onClick={() => setRows([...rows, { ...emptyCase(rows.at(-1)?.room), id: crypto.randomUUID() }])}><Plus className="h-3.5 w-3.5" />{rows.length ? 'Add a case it missed' : 'Type in a case'}</Button>

      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" checked={withPatients} onChange={(e) => setWithPatients(e.target.checked)} className="mt-0.5" />
        <span>Include initials and MRN in this day&apos;s email (for the encrypted team email). Check every digit. Kept in this browser only, never in a backup, and erased after that week.</span>
      </label>
      <p className="text-[13px] text-muted-foreground">The screenshot is read on this Mac only: no AI, nothing sent, and it is not kept. No patient name should be in the lines above.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!rows.length || blocked > 0} onClick={() => onAdd(toCases(rows, withPatients), withPatients)}>Add {rows.length ? many(rows.length, 'case') : ''} to {addTo}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {blocked > 0 && <span className="text-[13px] text-muted-foreground">{many(blocked, 'case')} to fix first</span>}
      </div>
    </div>
  );
}
