// The score, out of 100. The points are fixed here so runs can be compared:
// change them only when what Shilpa asked for changes.
export const RUBRIC = [
  ['reading', 25, 'Cases read right from the screenshots'],
  ['rooms', 15, 'The OR is easy to see: a heading when checking, and first on its line in every email'],
  ['names', 15, 'Cut-off or misread case names: the right name is offered when she has used it before (12), and one she never used is marked, not guessed (3)'],
  ['email', 25, "Every case is in the week's email once, on the right day, in the right OR, with its attending"],
  ['staffing', 10, 'Rooms are staffed by people who are there, by her rules'],
  ['editing', 10, 'Little left to edit'],
];

const minutes = (t) => {
  const m = String(t).match(/(\d{1,2}):?(\d{2})(?:\s*([AP])M\b)?/i); // the whole AM or PM: "0915 Pelvic" is the morning
  if (!m) return null;
  return (Number(m[1]) % 12) * 60 + Number(m[2]) + (/p/i.test(m[3] ?? '') || (!m[3] && Number(m[1]) >= 12) ? 720 : 0);
};
/** "1:15 PM" → "1315", the way every email writes it (2026-12-28). Its own code, not the app's. */
export const military = (t) => { const m = minutes(t); return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`; };
/** A case time still written with AM or PM. */
export const civilian = (line) => /\d{1,2}:\d{2}\s*[AP]M\b/i.test(line);
const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim();
const room = (s) => plain(s).replace(/\b0+(?=\d)/g, '');

// The app writes Epic's "HYSTERECTOMY, TOTAL" as "Total hysterectomy" (2026-12-27). Right means every word
// Epic had and no other: only the order, the capitals, "of"/"and" and vulva/vulvar may differ. Written here on
// its own, not taken from the app, so a word the app loses or adds is a fault. The order itself is in case-wording.test.ts.
const SITE = { vulvar: 'vulva', vaginal: 'vagina', cervical: 'cervix', uterine: 'uterus', abdominal: 'abdomen', urethral: 'urethra', perineal: 'perineum', ovarian: 'ovary' };
const bag = (s) => plain(s).split(' ').filter((w) => w && !['of', 'and', '&'].includes(w)).map((w) => SITE[w] ?? w).sort().join(' ');
/** The operation on a line of an email: without its time, its attending and its initials and MRN. */
export const caseOn = (line) => line.replace(/ \(was [^()]*\)$/, '').replace(/ — .*$/, '').replace(/^.*?(?:\b\d{4}\b|\d{1,2}:\d{2}\s*[AP]M)\s*/i, '');
export const says = (line, c) => [caseOn(line), caseOn(line).replace(/ \([^()]*\)$/, '')].some((l) => bag(l) === bag(c.procedure));
/** Still the way Epic shouts it. */
export const shouted = (line) => /\b[A-Z]{6,}\b/.test(caseOn(line).replace(/\([^()]*\)$/, '')) || /ectomy, (total|laparoscopic|vaginal|abdominal|radical)(,|$| with| \()/i.test(caseOn(line));

export const same = {
  room: (a, b) => room(a) === room(b),
  time: (a, b) => minutes(a) !== null && minutes(a) === minutes(b),
  surgeon: (a, b) => plain(a) === plain(b),
  procedure: (a, b) => bag(a) === bag(b),
  initials: (a, b) => plain(a) === plain(b),
  mrn: (a, b) => String(a) === String(b),
};
export const truthOf = (c) => ({ room: c.room, time: c.time, surgeon: c.surgeon, procedure: c.procedure, initials: `${c.first[0]}${c.last[0]}`, mrn: c.mrn });

/** Pairs each row on the screen with the case it is, most alike first. */
export function pair(rows, cases) {
  const like = (r, t) => (same.time(r.time, t.time) ? 3 : 0) + (same.room(r.room, t.room) ? 3 : 0) + (same.surgeon(r.surgeon, t.surgeon) ? 2 : 0)
    + (same.procedure(r.procedure, t.procedure) ? 3 : 0) + (plain(t.procedure).startsWith(plain(r.procedure).slice(0, 8)) && r.procedure ? 2 : 0);
  const all = rows.flatMap((r, i) => cases.map((c, j) => ({ i, j, n: like(r, truthOf(c)) }))).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n);
  const ofRow = new Map(); const taken = new Set();
  for (const { i, j } of all) if (!ofRow.has(i) && !taken.has(j)) { ofRow.set(i, j); taken.add(j); }
  return ofRow;
}

/** The lines of one OR in one day of an email, with what each case line says. */
/** The Beeper week (2027-01-01): "- KFK OR 5 (Finch)" has no colon, and the team ends each case, "(Elm/Fern)". */
const TEAM_END = /\s*\(([^()]*\b(?:Linden|Elm|Birch|Cedar|Aspen|Fern|Moss)\b[^()]*)\)\s*$/;
function orsIn(lines) {
  const out = [];
  for (const l of lines) {
    const bare = l.match(/^- (.*?\bOR\s*\d+(?:\s*\([^()]*\))?)$/);
    if (bare) { out.push({ head: bare[1].replace(/\((.*)\)/, (_, a) => `(${a.split(/\s*\/\s*/).join(' / ')})`), who: '', cases: [], bare: true }); continue; }
    if (out.at(-1)?.bare && /^\s{2,}/.test(l)) {
      const o = out.at(-1);
      o.who ||= l.match(TEAM_END)?.[1].replaceAll('/', ', ') ?? '';
      o.cases.push(l.replace(/^[\s\-•*]+/, '').replace(TEAM_END, ''));
      continue;
    }
    const m = l.match(/^[\s\-•*]*(.*?\bOR\s*\d+.*?):\s*(.*)$/);
    if (m && !/^\s*(?:\d{1,2}:\d\d|\d{4}\b)/.test(l.replace(/^[\s\-•*]+/, ''))) out.push({ head: m[1], who: m[2], cases: [] });
    else if (/^[\s\-•*]*OR \(.*?\):/.test(l)) out.push({ head: '', who: '', cases: [], end: true }); // a case with no OR yet
    else if (out.length && /^\s{2,}/.test(l) && l.trim()) out.at(-1).cases.push(l.replace(/^[\s\-•*]+/, '')); 
    else if (l.trim() && !/^\s/.test(l) && out.length) out.push({ head: '', who: '', cases: [], end: true });
  }
  return out.filter((o) => !o.end);
}

/** "HCH OR 1 (Quill)" → "hch or 1": OR 1 is not OR 10. */
const roomOf = (head) => room(head.match(/^(.*?\bOR\s*\d+)/)?.[1] ?? head);

/** Which of the day's cases the email has right, and what it has that it should not. */
export function readEmail(lines, cases, roomFirst) {
  const ors = orsIn(lines);
  const want = cases.filter((c) => !c.canceled);
  const faults = [];
  let right = 0;
  let used = 0;
  for (const c of want) {
    const hits = ors.flatMap((o) => o.cases.filter((l) => minutes(l) === c.minutes && says(l, c) && roomOf(o.head) === room(c.room)).map((l) => ({ o, l })));
    if (hits.length !== 1) { faults.push(`${c.time} ${c.room} ${c.procedure}: ${hits.length ? 'twice' : 'missing or wrong'}`); continue; }
    used++;
    // With two attendings in one room, the line itself has to say whose case it is.
    const inRoom = new Set(want.filter((x) => x.room === c.room).map((x) => x.surgeon));
    const names = inRoom.size > 1 ? hits[0].l : `${hits[0].o.head} ${hits[0].l}`;
    if (plain(names).includes(plain(c.surgeon))) right++; else faults.push(`${c.time} ${c.room}: attending ${c.surgeon} not named`);
  }
  for (const l of ors.flatMap((o) => o.cases)) {
    if (shouted(l)) faults.push(`not in normal wording: ${l}`);
    if (civilian(l)) faults.push(`not in military time: ${l}`);
  }
  const extra = ors.reduce((n, o) => n + o.cases.length, 0) - used;
  if (extra > 0) faults.push(`${extra} line(s) that should not be there or are wrong`);
  const rooms = [...new Set(want.map((c) => c.room))];
  const clear = rooms.filter((r) => ors.some((o) => (roomFirst ? roomOf(o.head) === room(r) : room(o.head).includes(room(r))))).length;
  return { right, want: want.length, extra: Math.max(0, extra), clear, rooms: rooms.length, ors, faults };
}

const share = (n, of) => (of ? Math.max(0, n) / of : 1);

/** Points from the counts of every week. */
export function points(t) {
  return {
    reading: 25 * share(t.fields - t.marked - 10 * t.silent - 6 * (t.missed + t.extraRows), t.fields),
    rooms: 5 * share(t.headed, t.rows) + 5 * share(t.weekRooms, t.weekRoomsOf) + 5 * share(t.nightRooms, t.nightRoomsOf),
    names: 12 * share(t.seenOffered, t.seen) + 3 * share(t.newHandled, t.unseen),
    email: 25 * share(t.emailRight - t.emailExtra, t.emailOf),
    staffing: 10 * share(t.staffed - t.staffFaults, t.staffable),
    // One small change for every ten cases is free; ten changes for ten cases is nothing left to give.
    editing: 10 * Math.min(1, Math.max(0, 1 - (t.edits / t.cases - 0.1) / 0.9)),
  };
}
