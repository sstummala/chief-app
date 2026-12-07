/**
 * The chief's side of conferences (2026-12-06, her words: "organize when
 * conferences are coming up and who does what and keeping on track with it
 * and giving reminders early").
 *
 * For every upcoming conference with people on it, two reminders for her to
 * send, each with the message ready to copy:
 *   • early: M&M 10 days before (time to pull cases), Pre-Op 7, journal club 14, other 7
 *   • final nudge: 2 days before
 * Weekend due dates move to the Friday before. Ticks live with the prep-step
 * ticks (chief-prep-done-v1), keyed `remind::<event id>::early|final`.
 *
 * The presenters' own timeline (the prep templates) goes inside the early
 * reminder so they know what is due when.
 */
import { sameName, weekIndexOf, type MasterSchedule } from './master-schedule';
import type { ConferenceEvent, ConferenceKind } from './conferences';
import { reminderEmail, workdayOnOrBefore, type PrepTemplates } from './conference-prep';

export const EARLY_DAYS: Record<ConferenceKind, number> = { 'M&M': 10, 'Pre-Op': 7, 'Journal club': 14, Other: 7 };
export const FINAL_DAYS = 2;

export interface Reminder {
  key: string;
  due: string;
  stage: 'early' | 'final';
  text: string;
  email: { subject: string; body: string };
  event: ConferenceEvent;
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const longDay = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Everyone with a job on this conference (not on vacation), article presenter included. */
export function whoToRemind(e: ConferenceEvent, myName = ''): string[] {
  const who = e.people.filter((p) => !p.onVacation).map((p) => p.name);
  if (e.article && !who.some((n) => sameName(n, e.article!))) who.push(e.article);
  return myName.trim() ? who.filter((n) => !sameName(n, myName)) : who;
}

export function conferenceName(e: ConferenceEvent): string {
  return e.title ? `${e.kind} (${e.title})` : e.kind;
}

/** Who does what, for display: [role, names]. */
export function roles(e: ConferenceEvent): { role: string; names: string[]; vacation?: string[] }[] {
  if (e.replacedBy) return [];
  const active = e.people.filter((p) => !p.onVacation).map((p) => p.name);
  const vacation = e.people.filter((p) => p.onVacation).map((p) => p.name);
  const out: { role: string; names: string[]; vacation?: string[] }[] = [];
  if (e.kind === 'Pre-Op') {
    if (e.people.length) out.push({ role: 'Lists', names: active, vacation });
    if (e.article) out.push({ role: 'Article', names: [e.article] });
    if (e.faculty?.length) out.push({ role: 'Faculty', names: e.faculty });
  } else if (e.people.length) {
    out.push({ role: e.kind === 'M&M' ? 'Presenting' : 'Presenters', names: active, vacation });
  }
  return out;
}

function finalNudge(e: ConferenceEvent, signOff: string, who: string[]): { subject: string; body: string } {
  const what = conferenceName(e);
  const ask = e.kind === 'M&M'
    ? 'Please make sure your list has gone to the moderator.'
    : e.kind === 'Pre-Op'
      ? 'Please make sure the list has gone to faculty and the article is out.'
      : 'Let me know if anything is missing.';
  return {
    subject: `Reminder: ${what} ${longDay(e.date)}`,
    body: [`Hi ${who.join(', ') || 'all'},`, `${what} is ${longDay(e.date)}. ${ask}`, signOff.trim()].filter(Boolean).join('\n\n'),
  };
}

/** The two reminders for one conference (none when it is replaced or nobody else is on it). Her own name is left out. */
export function remindersFor(e: ConferenceEvent, templates: PrepTemplates, signOff: string, myName = ''): Reminder[] {
  const who = whoToRemind(e, myName);
  if (e.replacedBy || who.length === 0) return [];
  const what = `${conferenceName(e)} ${longDay(e.date)}`;
  return [
    {
      key: `remind::${e.id}::early`, stage: 'early', event: e,
      due: workdayOnOrBefore(addDays(e.date, -EARLY_DAYS[e.kind])),
      text: `Remind ${who.join(', ')}: ${what}`,
      email: { ...reminderEmail(e, templates, signOff), body: reminderEmail(e, templates, signOff).body.replace(/^Hi [^\n]*,/, `Hi ${who.join(', ')},`) },
    },
    {
      key: `remind::${e.id}::final`, stage: 'final', event: e,
      due: workdayOnOrBefore(addDays(e.date, -FINAL_DAYS)),
      text: `Final nudge to ${who.join(', ')}: ${what}`,
      email: finalNudge(e, signOff, who),
    },
  ];
}

/** Timeline heading for a conference date: This week, Next week, then the month. On Sundays the week ahead counts as this week. */
export function groupLabel(date: string, today: string): string {
  const monday = (iso: string) => {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
  // On a Sunday, "this week" is the week starting tomorrow.
  const m = monday(new Date(today + 'T12:00:00Z').getUTCDay() === 0 ? addDays(today, 1) : today);
  if (date < addDays(m, 7)) return 'This week';
  if (date < addDays(m, 14)) return 'Next week';
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** "today", "tomorrow", "in 5 days", "in 3 weeks". */
export function countdown(date: string, today: string): string {
  const days = Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 864e5);
  if (days < 0) return days === -1 ? 'yesterday' : `${-days} days ago`;
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 14) return `in ${days} days`;
  return `in ${Math.round(days / 7)} weeks`;
}

/**
 * Her teammates on the master schedule in the week of `date`: everyone else
 * on the same rotation as her that week. Null when the week or her row is not
 * on the schedule.
 */
export function myTeamOn(master: MasterSchedule | null, myName: string, date: string): string[] | null {
  if (!master || !myName.trim()) return null;
  const me = master.people.find((p) => sameName(p.name, myName));
  const w = weekIndexOf(master, date);
  if (!me || w < 0) return null;
  const rot = (me.rotations[w] ?? '').trim();
  // Holiday weeks put the whole program on one "rotation"; that is not a team.
  if (!rot || /^(holiday|vacation|vacay|off)$/i.test(rot)) return [];
  const key = teamKey(rot);
  return master.people.filter((p) => p !== me && teamKey(p.rotations[w] ?? '') === key).map((p) => p.name);
}

/** The master schedule writes one team several ways: "ONC"/"Onc", "UU GYN"/"UU Gyn", "IHC Gyn A"/"IHC Gyn B", "OBD"/"OB Days". */
const TEAM_ALIASES: Record<string, string> = { obd: 'ob days', obn: 'ob nights', 'uu ob nights': 'ob nights', antepartum: 'ante' };
export function teamKey(rotation: string): string {
  const k = rotation.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ [ab]$/, '');
  return TEAM_ALIASES[k] ?? k;
}

/**
 * Her ask (2026-12-06): only remind people on her own team — the service she
 * is chief on now, or will be by the conference. A reminder stays when anyone
 * it goes to shares her rotation in the week either reminder is due or the
 * week of the conference; both reminders of a conference go together. When her row is not on the master schedule at all, nothing is
 * filtered (the app cannot tell who her team is).
 */
export function forMyTeam(reminders: Reminder[], master: MasterSchedule | null, myName: string): Reminder[] {
  if (!master || !master.people.some((p) => sameName(p.name, myName))) return reminders;
  // Decided per conference, so the early reminder and the final nudge stay together.
  const keep = new Map<string, boolean>();
  for (const r of reminders) {
    if (keep.get(r.event.id)) continue;
    // Her own conference (e.g. her journal club): she reminds her co-presenter.
    if (r.event.people.some((p) => sameName(p.name, myName))) { keep.set(r.event.id, true); continue; }
    const people = whoToRemind(r.event, myName);
    const dates = [...reminders.filter((x) => x.event.id === r.event.id).map((x) => x.due), r.event.date];
    keep.set(r.event.id, dates.some((d) => (myTeamOn(master, myName, d) ?? []).some((t) => people.some((n) => sameName(n, t)))));
  }
  return reminders.filter((r) => keep.get(r.event.id));
}
