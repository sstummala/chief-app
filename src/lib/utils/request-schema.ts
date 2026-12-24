/**
 * What the request box may send to Claude and what may come back (2026-12-24,
 * her OK for resident names and schedules). Shared by the page and the server
 * route so both check the same things.
 *
 * Claude only picks edits from `ReplySchema`; plan-request.ts applies them.
 * To let it change something new, add an edit here and a case there.
 */
import { z } from 'zod';
import { checkForPhi } from './phi-check';

const date = z.string().describe('One of the listed dates, YYYY-MM-DD');
const person = z.string().describe('A person id from the list, e.g. p1');

export const ChangeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('swap'), date, a: person, b: person }).describe('Two people trade everything they are on that day'),
  z.object({ type: z.literal('place'), date, person, place: z.string().describe('A place key listed for that date, e.g. place2'), on: z.boolean() })
    .describe('Put someone on a place (on: true) or take them off it (on: false). To move someone, send one of each.'),
  z.object({ type: z.literal('out'), date, person }).describe('Mark someone out that day; takes them off everything'),
  z.object({ type: z.literal('back'), date, person }).describe('Undo "out": the person is in that day'),
  z.object({ type: z.literal('text'), date, field: z.enum(['conference', 'roundsNote', 'floorConsults', 'extraNote']), value: z.string() })
    .describe('Replace a whole text line. extraNote prints at the end of the email. Empty value clears it.'),
  z.object({ type: z.literal('rounding'), date, service: z.string(), field: z.enum(['attending', 'time', 'location', 'census']), value: z.string() }),
  z.object({ type: z.literal('note'), date, person, value: z.string() }).describe("Replace a person's note for the day, e.g. AM only"),
  z.object({ type: z.literal('roomNote'), date, place: z.string().describe('The place key of an OR room or clinic'), value: z.string() })
    .describe("Replace an OR room's or clinic's note, e.g. AM only"),
]);
export type Change = z.infer<typeof ChangeSchema>;

export const ReplySchema = z.object({
  changes: z.array(ChangeSchema).describe('Empty when the request is unclear or cannot be done with these edits'),
  reply: z.string().describe('One or two short sentences. When changes is empty: what is unclear or not possible.'),
});
export type Reply = z.infer<typeof ReplySchema>;

const line = z.string().max(500);
export const PayloadSchema = z.object({
  service: line,
  today: line,
  people: z.array(z.object({ id: line, name: line, level: line })).max(60),
  days: z.array(z.object({
    date: line, day: line, planned: z.boolean(),
    out: z.array(line).max(60),
    places: z.array(z.object({ key: line, label: line, people: z.array(line).max(60), note: line.optional() })).max(60),
    rounding: z.array(z.object({ service: line, attending: line, time: line, location: line, census: line })).max(12),
    text: z.object({ conference: line, roundsNote: line, floorConsults: line, extraNote: line }),
  })).max(10),
});
export type Payload = z.infer<typeof PayloadSchema>;

export const RequestSchema = z.object({ text: z.string().trim().min(1).max(1000), payload: PayloadSchema });

/**
 * Why this text must not be sent or saved, or null when it is fine. It catches
 * numbers and formats (MRN, birth date, phone, address, "patient Jane Doe").
 * It cannot recognise a bare patient name.
 */
export function requestProblem(text: string): string | null {
  const found = checkForPhi(text).warnings
    // Attendings are written "Dr. Rose Zinnia".
    .filter((w) => w.type !== 'Name' || /\b(mrs?|ms|patient)\b/i.test(text))
    .map((w) => w.description.toLowerCase());
  if (!found.length && /\d{6,}/.test(text)) found.push('a long number that could be an MRN');
  return found.length ? `This looks like it has patient details (${found.join('; ')}). Take them out and try again.` : null;
}

/** Every string anywhere in a value. */
export function stringsIn(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (v && typeof v === 'object') return Object.values(v).flatMap(stringsIn);
  return [];
}
