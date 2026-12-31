'use client';

import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Plus, X, Wand2 } from 'lucide-react';
import { clinicHalfOf, personTag, type AssignmentBlock, type ScheduleResident } from '@/lib/utils/schedule-builder';

/** Chips for the people in a list, plus a native picker to add one more. */
export function PeoplePicker({
  ids, residents, onChange, placeholder = '+ add', exclude = [],
}: {
  ids: string[];
  residents: ScheduleResident[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  exclude?: string[];
}) {
  const addable = residents.filter((r) => !ids.includes(r.id) && !exclude.includes(r.id));
  return (
    <div className="flex flex-wrap items-center gap-1">
      {ids.map((id) => {
        const r = residents.find((x) => x.id === id);
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(ids.filter((x) => x !== id))}
            title="Remove"
            className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-1 text-xs text-primary hover:bg-primary/15"
          >
            {r ? `${r.name} (${personTag(r)})` : 'Unknown'}
            <X className="h-3 w-3" />
          </button>
        );
      })}
      {addable.length > 0 && (
        <select
          aria-label="Add a person"
          value=""
          onChange={(e) => e.target.value && onChange([...ids, e.target.value])}
          className="h-7 rounded-md border border-dashed border-input bg-transparent px-1 text-xs text-muted-foreground"
        >
          <option value="">{placeholder}</option>
          {addable.map((r) => <option key={r.id} value={r.id}>{r.name} ({personTag(r)})</option>)}
        </select>
      )}
    </div>
  );
}

/**
 * Repeatable attending/site-named blocks — Clinic or OR. OR blocks also carry
 * the room and one line per case, and can ask for a suggested team.
 */
export function ScheduleBlockList({
  kind, blocks, residents, onChange, onSuggestTeam, services = [], showSite = false,
}: {
  kind: 'Clinic' | 'OR';
  blocks: AssignmentBlock[];
  residents: ScheduleResident[];
  onChange: (blocks: AssignmentBlock[]) => void;
  onSuggestTeam?: (blockId: string) => void;
  /** OR blocks: the rotation's services, offered when there is more than one. */
  services?: string[];
  /** OR blocks: ask which hospital the room is at (IHC email groups ORs by hospital). */
  showSite?: boolean;
}) {
  const isOr = kind === 'OR';
  const update = (id: string, patch: Partial<AssignmentBlock>) =>
    onChange(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  return (
    <div className="space-y-2">
      {blocks.map((b) => (
        <div key={b.id} className="space-y-2 rounded-lg border border-border bg-card p-2.5">
          <div className="flex items-center gap-1.5">
            {isOr && (
              <Input
                value={b.room ?? ''}
                onChange={(e) => update(b.id, { room: e.target.value || undefined })}
                placeholder="Room, e.g. OR 03"
                aria-label="Room"
                className="h-9 w-32 bg-primary/10 text-[15px] font-bold sm:w-40"
              />
            )}
            <Input
              value={b.label}
              onChange={(e) => update(b.id, { label: e.target.value })}
              placeholder={isOr ? 'Attending OR, e.g. Zinnia OR' : 'Site (optional), e.g. Zinnia SoJo'}
              aria-label={isOr ? 'Attending' : 'Clinic'}
              className="h-9 min-w-0 flex-1 text-sm font-medium"
            />
            <button
              type="button"
              onClick={() => onChange(blocks.filter((x) => x.id !== b.id))}
              title={`Remove this ${kind.toLowerCase()} block`}
              className="shrink-0 p-1 text-muted-foreground hover:text-destructive"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {isOr && (services.length > 1 || showSite) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {services.length > 1 && (
                <select
                  aria-label="Service"
                  value={b.service ?? services[0]}
                  onChange={(e) => update(b.id, { service: e.target.value })}
                  className="h-7 rounded-md border border-input bg-card px-1.5 text-xs"
                >
                  {services.map((svc) => <option key={svc} value={svc}>{svc}</option>)}
                </select>
              )}
              {showSite && (
                <Input
                  value={b.site ?? ''}
                  onChange={(e) => update(b.id, { site: e.target.value || undefined })}
                  placeholder="Hospital, e.g. IMC or LDS"
                  className="h-7 w-44 text-xs"
                />
              )}
            </div>
          )}
          {!isOr && (
            <div className="flex items-center gap-1 text-xs" role="group" aria-label="Half day">
              {(['AM', 'PM', undefined] as const).map((h) => {
                const on = clinicHalfOf(b) === h;
                return (
                  <button
                    key={h ?? 'all'}
                    type="button"
                    aria-pressed={on}
                    onClick={() => update(b.id, { half: h, ...(h ? {} : { note: b.note?.replace(/\b(AM|PM)\b( only)?/gi, '').trim() || undefined }) })}
                    className={'rounded-full border px-2.5 py-0.5 ' + (on ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground')}
                  >
                    {h ?? 'All day'}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <PeoplePicker ids={b.residentIds} residents={residents} onChange={(residentIds) => update(b.id, { residentIds })} />
            {isOr && onSuggestTeam && (
              <button
                type="button"
                onClick={() => onSuggestTeam(b.id)}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <Wand2 className="h-3 w-3" />Suggest team
              </button>
            )}
          </div>
          {isOr && (
            <Textarea
              value={(b.cases ?? []).join('\n')}
              onChange={(e) => update(b.id, { cases: e.target.value.split('\n') })}
              placeholder={'One case per line, procedures only (no patient names), e.g.\n2.1 EUA, vulvar biopsies\n2.2 TLH, BS > Elm'}
              rows={Math.max(2, (b.cases?.length ?? 0) + 1)}
              className="min-h-0 resize-none text-xs"
            />
          )}
          <Input
            value={b.note ?? ''}
            onChange={(e) => update(b.id, { note: e.target.value || undefined })}
            placeholder={isOr ? 'Note, e.g. Elm 3.1–3.2, Birch 3.3–3.4' : 'Note, e.g. first patient at 0800'}
            className="h-7 text-xs"
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...blocks, { id: crypto.randomUUID(), label: '', residentIds: [], ...(isOr ? { cases: [] } : {}) }])}
        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
      >
        <Plus className="h-3.5 w-3.5" />Add {isOr ? 'an OR' : 'a clinic'}
      </button>
    </div>
  );
}
