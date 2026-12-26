/**
 * A calendar file (.ics) of everything on the This week list from today on,
 * plus the conferences themselves, to import into Google Calendar.
 * All-day events, each with a reminder at 7 AM on the day. Each item keeps the
 * same UID every time, so importing a newer file again updates rather than
 * duplicates (Google Calendar matches on UID).
 * Names of residents and tasks only; no patient information exists in the app.
 */

import type { ConferenceEvent } from './conferences';
import type { TodoItem } from './this-week';

const compact = (iso: string) => iso.replace(/-/g, '');

function nextDay(iso: string): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** RFC 5545 text escaping, and lines folded at 75 octets. */
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (bytes(rest) > 75) {
    let n = 75;
    while (bytes(rest.slice(0, n)) > 75) n--;
    out.push(rest.slice(0, n));
    rest = ' ' + rest.slice(n);
  }
  out.push(rest);
  return out.join('\r\n');
}

function uidPart(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.replace(/[^A-Za-z0-9-]+/g, '-').slice(0, 60)}-${h.toString(36)}`;
}

function event(uid: string, date: string, summary: string, stamp: string, description?: string): string[] {
  return [
    'BEGIN:VEVENT',
    `UID:${uidPart(uid)}@chief-app`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(date)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(date))}`,
    `SUMMARY:${esc(summary)}`,
    ...(description ? [`DESCRIPTION:${esc(description)}`] : []),
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(summary)}`,
    'TRIGGER;RELATED=START:PT7H',
    'END:VALARM',
    'END:VEVENT',
  ];
}

const LABEL: Record<TodoItem['source'], string> = { conference: 'Prep', eval: 'Eval', email: 'Email', todo: 'To-do' };

export function calendarFile(items: TodoItem[], conferences: ConferenceEvent[], today: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Chief app//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Chief'];
  for (const c of conferences) {
    if (c.date < today) continue;
    const who = [...c.people.map((p) => p.name + (p.onVacation ? ' (vacation)' : '')), ...(c.article ? [`article: ${c.article}`] : [])].join(', ');
    const summary = c.replacedBy ? `${c.kind}: replaced by ${c.replacedBy}` : `${c.kind}${c.title ? ` (${c.title})` : ''}${who ? `: ${who}` : ''}`;
    lines.push(...event(`conf-${c.id}`, c.date, summary, stamp));
  }
  for (const i of items) {
    lines.push(...event(`${i.source}-${i.key}`, i.due, `${LABEL[i.source]}: ${i.text}`, stamp, i.email ? `Subject: ${i.email.subject}` : undefined));
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
