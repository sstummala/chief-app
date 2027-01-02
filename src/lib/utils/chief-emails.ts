/**
 * The weekly email and the start-of-rotation email.
 *
 * Her rule for emails sent as her (2026-11-04): clean, professional but
 * conversational, direct; bullets are fine. So both are short sections of
 * bullets with a one-line greeting, built from the master schedule and the
 * conference calendar, then edited in the app before sending.
 *
 * Her chief year starts January 2027, so there were no past emails of hers to
 * copy (2026-12-05). The default rotation expectations for GynOnc are her own
 * lines from her "Gyn Onc Rotation Expectations" note, shortened.
 */

import { holidayCall, teamOn, weekIndexOf, weekendCallByDate, weekendCallFor, sameName, type MasterSchedule } from './master-schedule';
import { eventLine, eventsBetween, type ConferenceEvent } from './conferences';
import { STORAGE_KEYS } from './storage-keys';
import type { ChiefService } from './team-sync';
import { NO_TEAM_DATA, rowText, teamRows, type TeamData, type TeamRow } from './team-list';

function addDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const md = (iso: string) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

const longDay = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Monday of the week holding this date. */
export function mondayOfIso(dateIso: string): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(dateIso, -back);
}

const bullets = (lines: string[]) => lines.map((l) => `- ${l}`).join('\n');

/** Bullets, where a line ending in ":" starts a sub-heading (blank line before it). */
function sectioned(items: string[]): string {
  const parts: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length) parts.push(bullets(run)); run = []; };
  for (const x of items) {
    if (x.endsWith(':')) { flush(); parts.push(`\n${x.slice(0, -1)}`); } else run.push(x);
  }
  flush();
  return parts.join('\n').replace(/^\n/, '');
}

export interface ChiefEmailSettings {
  signOff: string;
  /** Extra lines for the weekly email, e.g. "Evals due Friday". One per line. */
  weeklyReminders: string;
  /** Service name → expectations, one per line. */
  expectations: Record<string, string>;
  /** Service name → logistics (rounds time and place, pager, clinic), one per line. */
  logistics: Record<string, string>;
  /** Service name → teaching topics, one per week in turn: "Topic | reading" (reading optional). */
  teaching: Record<string, string>;
}

/**
 * Starting topics for the weekly teaching line (2026-12-06). Topics only:
 * readings are hers to add after a "|", so the app never invents a citation.
 */
export const DEFAULT_TEACHING: Record<string, string> = {
  'UUMC GynOnc': [
    'Adnexal mass workup and referral', 'Endometrial cancer: staging and surgical management', 'Cervical cancer screening and management of abnormal results',
    'Ovarian cancer: primary vs interval debulking', 'Postoperative care and ERAS', 'VTE prophylaxis after cancer surgery',
    'Small bowel obstruction in gyn onc patients', 'Gestational trophoblastic disease',
  ].join('\n'),
  'UUMC Beeper (benign)': [
    'Ectopic pregnancy', 'Abnormal uterine bleeding (PALM-COEIN)', 'Adnexal torsion and acute pelvic pain', 'Early pregnancy loss',
    'PID and tubo-ovarian abscess', 'Postoperative complications after benign gyn surgery',
  ].join('\n'),
  'IHC / IMED Gyn': [
    'Adnexal mass workup and referral', 'Endometrial hyperplasia and cancer', 'Postoperative fever', 'Ureteral and bladder injury at hysterectomy',
    'Ectopic pregnancy', 'Hemorrhage and transfusion in gyn surgery',
  ].join('\n'),
};

export const DEFAULT_EXPECTATIONS: Record<string, string> = {
  'UUMC GynOnc': [
    'Know your patients: age; cancer type, grade and stage; treatment history and most recent treatment (chemo as "cycle # day # on date"); PMH, PSH, meds',
    'Update the one-liner every day and come with a proposed plan',
    'Round morning and evening (or at least touch base with the floor RN). Concerning page: go see the patient',
    'Notes done before rounds, with only active problems; proofread daily',
    'Before rolling: negative UPT, T&S, CBC with diff, BMP/CMP',
    'Read about the case: why we are operating, steps, anatomy, likely complications. No more than 3 learners in the OR',
    'No "zero coverage" days without approval from the rounding attending and program director',
    'Clinic: come if you are not in the OR or seeing an inpatient or consult; notes done by the end of clinic; orient students',
    'PA: Thursday afternoon coverage, robot assist, clinic and floor. Junior resident owns consults',
    'Presenting:',
    'One-liner: age, cancer type and stage, POD and surgery, and whether it was complicated',
    '24-hour events (read the new notes: PT, wound care, consult recommendations), then subjective: concerns, pain, diet, nausea, voiding or Foley, flatus/BM, ambulation (know the MAR doses; present them only if a symptom is uncontrolled or asked)',
    'Vitals as ranges and most recent; exam including drains and the urine in the bag; I/O with urine output; new labs and imaging; assessment and plan by problem',
    'In the OR:',
    'Primary resident: know the steps. Intern or student: know the overview (what is coming out and why)',
    'Introduce yourself to the patient in pre-op and to the circulator and scrub tech; name on the board; offer to pull your gown and gloves',
    'All learners: be ready to tie two-handed knots, close port sites (box stitch, interrupted) and run a subcuticular stitch',
  ].join('\n'),
  // Modelled on the two IHC Gyn Onc expectation emails she sent (2026-12-07),
  // reworded and shortened: no names, numbers, smartphrases or drug doses.
  // A line ending in ":" starts a sub-heading; "R4: ..." lines go next to
  // that level's names in the Team section.
  'IHC / IMED Gyn': [
    'R4: lead the service, send rounding assignments to the onc attendings, and know every inpatient at both hospitals (chart review even if you are not rounding). Usually in the onc ORs',
    'R3: round as the chief assigns. If OR coverage will differ from the plan, tell the attending the night before and why',
    'R2: may round on your own, but update the chief before staffing with the attending. Join cases as the day allows',
    'R1: round with an upper level who also sees the patient. Come to the OR when you can; the R3/R4 is primary on onc cases, and any part of a case for you is agreed with the senior and attending the day before',
    'Rounding:',
    'SOAP presentation with a one-liner, pertinent subjective, 24-hour vitals summarized (last fever; whether abnormal values are back to normal), exam, I/O, labs, imaging, and an A/P covering acute issues and relevant chronic ones',
    'Notes updated daily, concise (no subjective/objective repeated in the A/P, no lab trends), done and sent to the rounding attending by rounds. Use the current onc progress-note template',
    'Contact the rounding attending the night before with the census and agree on a rounding time',
    'Keep the Epic attending of the day and resident of the day current',
    'After rounds, update the nurse and case manager (charge nurse at IMED) and make sure nurses have the right resident contact',
    'OR:',
    'Come prepared: the steps of the planned surgery, the patient, the anatomy and the indication',
    'Your part in a case depends on its complexity and your level. Retracting, assisting and watching are learning too; a case can be taken back for safety or when skills are not there yet',
    'Intern OR goals: positioning, prepping and draping; uterine manipulation and robotic bedside assist; port placement; cystoscopy; portions of laser. Review the steps and predict the next one while you assist',
    'Tumor board (TPC): come when you can. The HCH R4 writes the TPC notes for the onc faculty within 24 hours',
    'APPs:',
    'Post-op checks, consults and daytime patient checks go to the resident or intern first; APPs step in only when several urgent things happen at once. Consults are learning opportunities',
    'Perioperative care and reading:',
    'Follow the ERAS handout (diet, VTE prophylaxis, multimodal analgesia, fluids, voiding trial, labs); ask the primary attending about anything else, including discharge opioids and extended VTE prophylaxis',
    'Read the weekly article in the reading syllabus for the disease site, and the guideline (ostomy care, laparoscopic entry, bowel or bladder injury) whenever your patient has one of these',
    'Attached: the ERAS handout, the reading syllabus and the guidelines (add them in Outlook before sending)',
  ].join('\n'),
};

/** Logistics lines per service that start the Logistics section until she edits them. */
export const DEFAULT_LOGISTICS: Record<string, string> = {
  // Modelled on the UU / HCI Gyn Onc team emails she sent (2026-12-07), reworded:
  // no names, numbers or smartphrases.
  'UUMC GynOnc': [
    'Rounds:',
    'Each night you get the rounding time, where we meet and who pre-rounds on whom; a tentative schedule for the next week comes by Thursday or Friday and can change',
    'Formal rounds are usually 0645 or 0700. Notes done before rounds (students and interns about 0630, signed by the R3/R4 by 0645). Leave time: about 30 minutes a patient',
    'Most patients are at HCI, some at KFK. Present like general surgery, with a little more detail',
    'Clinic:',
    'Onc clinic is at KFK, Sugarhouse and Farmington. If you are at Sugarhouse or Farmington you will not round that morning',
    'Prep every new patient before clinic and skim the rest in case you are moved',
    'OR:',
    'OR time is split as evenly as possible. The night before, prep your cases (blue sticky note, pre-op orders); you own the H&P and consent before, and the op note, post-op orders and discharge after',
    'Pager and consults:',
    'The daily plan names the pager holder, who forwards everyone\'s pagers. Call back right away to get the big picture, even when scrubbed (hand the pager to the circulator); call the chief if unsure how urgent',
    'List and sign-out:',
    'Keep the list current through the day; by evening it is accurate for the patients you rounded on and operated on',
    'Draft sign-out for your patients in the afternoon; we text the night person by 5 PM',
  ].join('\n'),
  'IHC / IMED Gyn': [
    'IMED day (6a–6p): an upper level covers the inpatient service and consults, within 20 minutes of the hospital if not in house',
    'IMC night (6p–6a): the in-house IMC night resident covers; the home-call R3/R4 can be called in (within 30 minutes)',
    'Called in overnight: the chief decides whether you work the next day, and the attending hears the replacement plan',
    'PAs round as the attendings decide and cover Thursday afternoons',
  ].join('\n'),
};

export function defaultSettings(): ChiefEmailSettings {
  return { signOff: 'Thanks,\nShilpa', weeklyReminders: '', expectations: { ...DEFAULT_EXPECTATIONS }, logistics: { ...DEFAULT_LOGISTICS }, teaching: { ...DEFAULT_TEACHING } };
}

export function loadEmailSettings(): ChiefEmailSettings {
  if (typeof window === 'undefined') return defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.EMAIL_SETTINGS);
    if (!raw) return defaultSettings();
    const saved = JSON.parse(raw) as Partial<ChiefEmailSettings>;
    const d = defaultSettings();
    return { ...d, ...saved, expectations: { ...d.expectations, ...saved.expectations }, logistics: { ...d.logistics, ...saved.logistics }, teaching: { ...d.teaching, ...saved.teaching } };
  } catch {
    return defaultSettings();
  }
}

export function saveEmailSettings(s: ChiefEmailSettings): void {
  localStorage.setItem(STORAGE_KEYS.EMAIL_SETTINGS, JSON.stringify(s));
}

const lines = (s: string | undefined) => (s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

// ── Teaching topic of the week ────────────────────────────────────────────────

/** Weeks counted from a fixed Monday, so each service steps through its list one topic a week. */
const TEACHING_EPOCH = '2026-01-05';

/** This week's topic for a service, e.g. "Ectopic pregnancy (reading: ACOG PB 193)". Null with no list. */
export function teachingTopic(settings: Pick<ChiefEmailSettings, 'teaching'>, serviceName: string, anyDayInWeek: string): string | null {
  const list = lines(settings.teaching?.[serviceName]);
  if (!list.length) return null;
  const weeks = Math.round((Date.parse(mondayOfIso(anyDayInWeek) + 'T12:00:00Z') - Date.parse(TEACHING_EPOCH + 'T12:00:00Z')) / (7 * 86400000));
  const [topic, reading] = list[((weeks % list.length) + list.length) % list.length].split('|').map((x) => x.trim());
  return reading ? `${topic} (reading: ${reading})` : topic;
}

// ── Weekly email ──────────────────────────────────────────────────────────────

export interface WeeklyEmail { subject: string; body: string }

/** One line per level: "R3: Alder (555-123-4567), Birch", then students and PAs. */
function levelLines(rows: TeamRow[], roleOf: (tag: string) => string | undefined = () => undefined): string[] {
  return [...new Set(rows.map((r) => r.tag))].map((tag) => {
    const on = rows.filter((r) => r.tag === tag);
    const label = tag === 'MS' ? (on.length > 1 ? 'Students' : 'Student') : tag;
    const role = roleOf(tag);
    return `${label}: ${on.map((r) => rowText(r)).join(', ')}${role ? `. ${role[0].toUpperCase()}${role.slice(1)}` : ''}`;
  });
}

export function weeklyEmail(
  anyDayInWeek: string,
  master: MasterSchedule | null,
  services: ChiefService[],
  conferences: ConferenceEvent[],
  settings: ChiefEmailSettings,
  data: TeamData = NO_TEAM_DATA,
): WeeklyEmail {
  const monday = mondayOfIso(anyDayInWeek);
  const friday = addDays(monday, 4);
  const sections: string[] = [`Hi all,\n\nHere's the week of ${longDay(monday)}.`];

  const confs = eventsBetween(conferences, monday, addDays(monday, 6)).map(eventLine);
  // No didactics on a holiday: the call team covers.
  if (!holidayCall(master, addDays(monday, 3)).length) confs.push('Thu: didactics from 1230, forward pagers');
  if (confs.length) sections.push(`Conferences\n${bullets(confs)}`);

  for (let i = 0; i < 4; i++) {
    const day = addDays(monday, i);
    const cover = holidayCall(master, day);
    if (cover.length) sections.push(`Holiday ${['Mon', 'Tue', 'Wed', 'Thu'][i]} ${md(day)}: the call team covers\n${bullets(cover)}`);
  }

  if (master && weekIndexOf(master, monday) >= 0) {
    // Someone on vacation stays on the list, noted as away.
    const teams = services.map((s) => ({ name: s.name, rows: teamRows(s, monday, addDays(monday, 6), master, data) })).filter((t) => t.rows.length);
    if (teams.length === 1) sections.push(`${teams[0].name} team\n${bullets(levelLines(teams[0].rows))}`);
    else if (teams.length) {
      // Several services in one email: names only, no cell numbers.
      sections.push(`Teams\n${bullets(teams.map((t) => `${t.name}: ${t.rows.map((r) => {
        const text = rowText(r, false);
        return text === r.name ? `${r.name} (${r.tag})` : text.replace(' (', ` (${r.tag}; `);
      }).join(', ')}`))}`);
    }

    const noted = teams.flatMap((t) => t.rows.filter((r) => r.away.length).map((r) => r.name));
    const vac = (master.vacations[master.weeks[weekIndexOf(master, monday)]] ?? []).filter((v) => !noted.some((n) => sameName(n, v)));
    if (vac.length) sections.push(`${noted.length ? 'Also on vacation' : 'Vacation this week'}\n${bullets([vac.join(', ')])}`);

    const call = weekendCallFor(master, friday);
    if (call) sections.push(`Weekend call\n${weekendCallByDate(call.friday, call.lines, call.fromCalendar).join('\n')}`);
  }

  const teach = services.map((s) => {
    const t = teachingTopic(settings, s.name, monday);
    return t ? `${s.name}: ${t}` : null;
  }).filter((x): x is string => !!x);
  if (teach.length) sections.push(`Teaching topic this week\n${bullets(teach)}`);

  const reminders = lines(settings.weeklyReminders);
  if (reminders.length) sections.push(`Reminders\n${bullets(reminders)}`);

  sections.push(settings.signOff.trim());
  return { subject: `Week of ${longDay(monday)}`, body: sections.join('\n\n') };
}

// ── Start of rotation ─────────────────────────────────────────────────────────

export interface RotationBlock {
  start: string;
  /** Last day (a Sunday). */
  end: string;
  team: { name: string; pgy: number }[];
}

/** Everyone on the service that week, away or not. */
export function rotationMates(master: MasterSchedule | null, service: ChiefService, dateIso: string): string[] {
  const t = master ? teamOn(master, dateIso, service.masterRotations) : null;
  return t ? [...t.team.map((p) => p.name), ...t.onVacation] : [];
}

/**
 * The services whose emails are hers that week: the one she is on, none on a
 * rotation without these emails. All of them when she is not on the schedule,
 * because the app cannot tell.
 */
export function myServices(master: MasterSchedule | null, services: ChiefService[], myName: string, dateIso: string): ChiefService[] {
  if (!master?.people.some((p) => sameName(p.name, myName))) return services;
  return services.filter((s) => rotationMates(master, s, dateIso).some((n) => sameName(n, myName)));
}

/**
 * A service's blocks: runs of weeks with the same team. A new block starts
 * the week the team changes (residents rotate on different weeks, so a
 * service can have several short blocks).
 */
export function blocksFor(master: MasterSchedule, service: ChiefService): RotationBlock[] {
  const out: RotationBlock[] = [];
  let key = '';
  master.weeks.forEach((week, i) => {
    const t = teamOn(master, addDays(week, 1), service.masterRotations);
    // Vacation does not take someone off the team for the welcome email.
    const team = master.people
      .filter((p) => (p.rotations[i] ?? '') && t && [...t.team.map((x) => x.name), ...t.onVacation].includes(p.name))
      .map((p) => ({ name: p.name, pgy: p.pgy }))
      .sort((a, b) => b.pgy - a.pgy || a.name.localeCompare(b.name));
    const k = team.map((p) => p.name).join('|');
    const end = addDays(week, 6);
    if (k && k === key) out[out.length - 1].end = end;
    else if (k) out.push({ start: week, end, team });
    key = k;
  });
  return out;
}

export function startOfRotationEmail(
  block: RotationBlock,
  service: ChiefService,
  master: MasterSchedule | null,
  conferences: ConferenceEvent[],
  settings: ChiefEmailSettings,
  /** Left out of the greeting: it is her email. */
  myName = '',
  data: TeamData = NO_TEAM_DATA,
): WeeklyEmail {
  const rows: TeamRow[] = master
    ? teamRows(service, block.start, block.end, master, data)
    : block.team.map((p) => ({ name: p.name, tag: `R${p.pgy}`, away: [] }));
  const firstNames = rows.map((p) => p.name).filter((n) => !sameName(n, myName)).join(', ');
  const start = block.start;
  const sections: string[] = [
    `Hi ${firstNames || 'team'},\n\nWelcome to ${service.name}! Here's what to know for ${longDay(start)} to ${longDay(block.end)}.`,
  ];

  const allExp = lines(settings.expectations[service.name]);
  const byLevel = levelLines(rows, (tag) => allExp.find((x) => /^R\d$/.test(tag) && x.startsWith(`${tag}:`))?.slice(3).trim());
  if (byLevel.length) sections.push(`Team\n${bullets(byLevel)}`);

  const logistics = lines(settings.logistics[service.name]);
  // Only where that service's own lines say a PA covers Thursday afternoons.
  const paCovers = [...logistics, ...allExp].some((x) => /\bPAs?\b/.test(x) && /thursday/i.test(x));
  const general = [`Thursday didactics from 1230: forward pagers${paCovers ? ' (PA can cover)' : ''}`, 'Nightly assignments come by email the night before'];
  sections.push(`Logistics\n${sectioned(logistics.some((x) => x.endsWith(':')) ? [...general, ...logistics] : [...logistics, ...general])}`);

  const exp = allExp.filter((x) => !/^R[1-4]:/.test(x));
  if (exp.length) sections.push(`Expectations\n${sectioned(exp)}`);

  const mine = eventsBetween(conferences, start, block.end).filter((e) =>
    e.people.some((p) => block.team.some((t) => sameName(t.name, p.name))));
  if (mine.length) sections.push(`Your conferences this block\n${bullets(mine.map(eventLine))}`);

  sections.push(`Reach out with any questions.\n\n${settings.signOff.trim()}`);
  return { subject: `${service.name}: welcome, ${longDay(start)}–${longDay(block.end)}`, body: sections.join('\n\n') };
}
