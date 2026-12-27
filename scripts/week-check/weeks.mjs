// Made-up weeks for the week check: people, patients, rooms and record numbers
// are all invented. The same seed always gives the same week.
import { readFileSync } from 'node:fs';

const POOL = JSON.parse(readFileSync(new URL('./procedures.json', import.meta.url), 'utf8'));

function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const LAST = ['Doe', 'Roe', 'Poe', 'Moe', 'Loe', 'Hartley', 'Quimby', 'Vandermeer', 'De La Cruz', "O'Hara", 'Sandoval', 'Whitlock', 'Nakamura', 'Pemberton', 'Lindqvist', 'Abernathy', 'Castellanos', 'Figg', 'St. Claire', 'St. John', 'Smith Jr.', 'Van Dyke'];
const FIRST = ['Jane', 'Mary Ann', 'Alma', 'Beatriz', 'Constance', 'Dolores', 'Edith', 'Fiona', 'Greta', 'Hazel', 'Iris', 'Judith', 'Kira'];
const DAYS = ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'];

/** Each service: her tab name, the schedule's rotation, attendings, rooms. */
const SERVICES = {
  onc: { name: 'UUMC GynOnc', rotation: 'Onc', pool: 'onc', attendings: ['Quill', 'Sage', 'Marsh', 'Van Houten'], rooms: ['HCH OR 07', 'HCH OR 11', 'KFK OR 02'], dept: 'HCH MAIN OR' },
  beeper: { name: 'UUMC Beeper (benign)', rotation: 'UU Gyn', pool: 'benign', attendings: ['Larkspur', 'Finch', 'Dunmore', 'Yarrow'], rooms: ['KFK OR 02', 'KFK OR 05', 'Area E OR 4'], dept: 'KFK MAIN OR' },
  ihc: { name: 'IHC / IMED Gyn', rotation: 'IHC Gyn', pool: 'benign', attendings: ['Bramble', 'Heron', 'Osgood', 'De Winter'], rooms: ['IMC OR 05', 'IMC OR 12', 'LDS OR 3'], dept: 'IMC SURGERY' },
};

/** What the check covers: her own column widths first, since those cut names off. */
export const SCENARIOS = [
  { id: 'narrow-cut', what: "Her column widths: long names cut off with …", service: 'onc', seed: 11, layout: 'narrow', cut: true, scale: 2 },
  { id: 'narrow-wrap', what: 'Her column widths: long names wrapped, then Monday copied from Epic as text', service: 'beeper', seed: 22, layout: 'narrow', cut: false, scale: 2, dated: true, text: true },
  { id: 'wide', what: 'Procedure column pulled wide, two attendings sharing a room, then an updated list for Monday', service: 'onc', seed: 33, layout: 'wide', cut: false, scale: 2, shared: true, canceled: true, update: true },
  { id: 'patients', what: 'IHC rooms, "In Room" and other statuses, initials and MRN switched on, a selected row, then an updated list for Monday', service: 'ihc', seed: 44, layout: 'wide', cut: true, scale: 2, statuses: true, patients: true, selected: true, canceled: true, update: true },
  { id: 'small', what: 'A low-resolution screenshot, then Monday copied from Epic as text', service: 'beeper', seed: 55, layout: 'wide', cut: false, scale: 1.5, dated: true, text: true },
  { id: 'centered', what: 'Cells centered in their row, long names wrapped, "In Room" and other statuses, and nothing in her plans yet', service: 'onc', seed: 66, layout: 'narrow', cut: false, scale: 2, centered: true, statuses: true, newHere: true },
  { id: 'shaded', what: 'No lines between the rows, only shading, cells centered, names wrapped over four lines or more, the picture ending at the last row', service: 'ihc', seed: 77, layout: 'narrow', cut: false, scale: 2, centered: true, unruled: true, statuses: true },
  { id: 'sentence', what: 'Centered cells between ruled lines, sentence-case names that wrap onto a second line, a smaller picture', service: 'ihc', seed: 88, layout: 'narrow', cut: false, scale: 1.25, centered: true, statuses: true, sentence: true },
];

const clock = (min) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')} ${min < 720 ? 'AM' : 'PM'}`;

/** `shift` moves every seed, for a run on weeks the app has never been tuned on. */
export function makeWeek(scenario, shift = 0) {
  const r = random(scenario.seed + shift * 1000);
  const int = (n) => Math.floor(r() * n);
  const service = SERVICES[scenario.service];
  const pool = POOL.filter((p) => p.service === service.pool).flatMap((p) => Array(p.weight).fill(p.name));
  const pick = (list) => list[int(list.length)];
  /** Some lists write "Dilation and curettage, suction". */
  const written = (name) => (scenario.sentence ? name[0] + name.slice(1).toLowerCase() : name);

  // Half of what each attending does is already in her saved plans, as after a few weeks of use.
  const history = {};
  for (const a of service.attendings) history[a] = Array.from({ length: 6 }, () => pick(pool));

  const days = DAYS.map((date, d) => {
    const rooms = service.rooms.slice(0, 2 + ((d + scenario.seed) % 2));
    const cases = [];
    rooms.forEach((room, k) => {
      const surgeon = service.attendings[(d + k) % service.attendings.length];
      let at = 450;
      const n = 2 + int(3);
      for (let i = 0; i < n; i++) {
        const whose = scenario.shared && k === 0 && i === n - 1 ? service.attendings[(d + k + 2) % service.attendings.length] : surgeon;
        cases.push({
          room, surgeon: whose, time: clock(at), minutes: at,
          procedure: written(r() < 0.5 ? pick(history[whose]) : pick(pool)),
          last: pick(LAST), first: pick(FIRST), age: 24 + int(60), mrn: String(10_000_000 + int(89_999_999)),
          canceled: !!scenario.canceled && d === 1 && k === 0 && i === 0,
        });
        at += 45 + 15 * int(8);
      }
    });
    // Epic sorts by time, so rooms are mixed together.
    return { date, dept: service.dept, cases: cases.sort((a, b) => a.minutes - b.minutes || a.room.localeCompare(b.room)) };
  });
  return { ...scenario, service, history: scenario.newHere ? {} : history, days };
}

/**
 * Monday's list as Epic has it the next day: one case gone, one later, one in
 * another room, and a new patient with the same operation at the same time in
 * that room. As two screenshots that overlap, the way a long list is taken.
 */
export function updatedMonday(week) {
  const day = week.days[0];
  const live = day.cases.filter((c) => !c.canceled);
  const [gone, later, moved, twin] = live;
  const spare = 'OR 19';
  const room = `${week.service.rooms[0].replace(/\s*OR.*$/, '')} ${spare}`;
  const cases = [
    ...live.filter((c) => c !== gone && c !== later && c !== moved),
    { ...later, minutes: 915, time: clock(915) },
    { ...moved, room },
    { ...twin, room, surgeon: moved.surgeon, minutes: twin.minutes === moved.minutes ? 975 : twin.minutes, time: clock(twin.minutes === moved.minutes ? 975 : twin.minutes), last: 'Zeller', first: 'Nora', mrn: '90909090' },
  ].sort((a, b) => a.minutes - b.minutes || a.room.localeCompare(b.room));
  const half = Math.ceil(cases.length / 2);
  return { date: day.date, dept: day.dept, cases, pictures: [cases.slice(0, half + 1), cases.slice(half - 1)] };
}

/** A case that has no OR yet: the app has to say so, not give it the room above. */
export const NO_ROOM = 'DILATION AND EVACUATION';

/** That updated Monday copied from Epic as text instead, with a canceled case and one that has no procedure yet. */
export function copiedMonday(week) {
  const { cases } = updatedMonday(week);
  // The other low-resolution week comes from a view with a Date column.
  // In the other week, a cell with two lines copies as two lines.
  const [br, age, dept] = week.id === 'small' ? [' ', '', ''] : ['\n', '\n44 y.o. / F', '\nMAIN OR'];
  const row = (c, status = 'Scheduled') => [week.id === 'small' ? '1/11/2027' : '', c.time, c.room ? `${status}${br}${c.room}` : status, '', `${c.last}, ${c.first}${age}`, c.mrn, '', c.procedure, `${c.surgeon}, Ana, MD${dept}`, ''].join('\t');
  const other = { ...cases[0], last: 'Yates', first: 'Cleo', mrn: '80808080' };
  return {
    cases,
    text: ['Monday, January 11, 2027', ['C', 'Time', 'Status', 'C', 'Patient', 'MRN', 'Notes', 'Procedure', 'Provider/Dep', 'C'].join('\t'),
      ...cases.map((c) => row(c)), row({ ...other, time: '4:45 PM', procedure: 'CYSTOSCOPY' }, 'Canceled'), row({ ...other, time: '5:30 PM', procedure: '' }), row({ ...other, room: '', time: '6:15 PM', procedure: NO_ROOM })].join('\n'),
  };
}

/** What the browser holds before the check: a made-up schedule, roster and two past weeks. */
export function savedData(week) {
  const people = [
    ['Avery Linden', 4], ['Rowan Elm', 3], ['Sasha Birch', 2], ['Noor Cedar', 1], ['Quinn Aspen', 3],
  ];
  const weeks = Array.from({ length: 10 }, (_, i) => new Date(Date.parse('2026-12-14T12:00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10));
  const ids = Object.fromEntries(people.map(([n]) => [n, `p-${n.split(' ')[1].toLowerCase()}`]));
  const roster = [
    ...people.map(([name, pgyLevel]) => ({ id: ids[name], name, pgyLevel })),
    { id: 'p-fern', name: 'Jo Fern', pgyLevel: 1, role: 'student' }, { id: 'p-moss', name: 'Lee Moss', pgyLevel: 1, role: 'student' },
  ];
  const name = week.service.name;
  const past = (monday, half) => ({
    rotationName: name, weekMonday: monday, assignments: {}, header: { signOff: 'Thanks,\nAvery' },
    dayPlans: Object.fromEntries(week.service.attendings.map((a, i) => [
      new Date(Date.parse(monday + 'T12:00:00Z') + i * 86_400_000).toISOString().slice(0, 10),
      { clinic: [], services: {}, or: [{ id: `${monday}-${i}`, label: `${a} OR`, room: week.service.rooms[0], residentIds: [ids['Rowan Elm']], cases: week.history[a].slice(half * 3, half * 3 + 3).map((p, n) => `${clock(450 + n * 120)} ${p}`) }] },
    ])),
  });
  const env = (data) => JSON.stringify({ schemaVersion: 1, data });
  return {
    'chief-master-schedule-v1': JSON.stringify({
      fileName: 'made-up.xlsx', importedAt: '2027-01-01', parserVersion: 99, weeks, call: [],
      people: people.map(([n, pgy]) => ({ name: n, pgy, rotations: weeks.map(() => week.service.rotation) })),
      vacations: { '2027-01-11': ['Quinn Aspen'] },
    }),
    'obgyn-schedule-residents-v1': env(roster),
    'obgyn-schedule-weeks-v1': env(week.newHere ? {} : { [`${name}__2026-12-28`]: past('2026-12-28', 0), [`${name}__2027-01-04`]: past('2027-01-04', 1) }),
    'chief-selected-service-v1': name,
    'chief-my-name-v1': 'Linden',
    'chief-setup-dismissed-v1': '1',
  };
}
