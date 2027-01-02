// The week check: goes through the app the way Shilpa does on a Sunday. It drops
// a made-up week of Epic screenshots on This week, checks the cases, adds them,
// and reads the emails that come out, against what the screenshots really said.
// Then it scores the result out of 100 (score.mjs). Everything is made up; it
// never reads her browser, her data folder or a real screenshot.
//
//   npm run build && npm run week-check            every week, score out of 100
//   npm run week-check -- --only narrow-cut        one of them
//   npm run week-check -- --fresh 7                other weeks than the usual ones
//   npm run week-check -- --shots out/             also save pictures of the screens
//
// Needs Playwright (already there in Claude's cloud sessions; not one of the
// app's own packages). Exit code 1 below 95, or when a must-pass check fails.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { drawWeek } from './screen.mjs';
import { copiedMonday, makeWeek, NO_ROOM, savedData, SCENARIOS, updatedMonday } from './weeks.mjs';
import { civilian, military, pair, points, readEmail, RUBRIC, same, says, shouted, truthOf } from './score.mjs';

const PASS = 95;
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
const only = arg('only');
const fresh = Number(arg('fresh') ?? 0);
const shots = arg('shots');
const PORT = Number(arg('port') ?? 3098);
const URL_ = `http://localhost:${PORT}`;

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  try { ({ chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright')); } catch {
    console.error('The week check needs Playwright, which is not installed here. Run it in a Claude cloud session, or install it outside this folder.');
    process.exit(2);
  }
}

// It runs the built app: a build older than the code would score the code as it was.
const built = statSync('.next/BUILD_ID', { throwIfNoEntry: false })?.mtimeMs ?? 0;
if (readdirSync('src', { recursive: true, withFileTypes: true }).some((f) => f.isFile() && !f.parentPath.includes('__tests__') && statSync(`${f.parentPath}/${f.name}`).mtimeMs > built)) {
  console.error('The code changed after the last build. Run "npm run build" first.');
  process.exit(2);
}

const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* already gone */ } };
process.on('exit', stop);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
for (let i = 0; ; i++) {
  if (await fetch(URL_).then((r) => r.ok, () => false)) break;
  if (i > 60) { console.error('The app did not start. Run "npm run build" first.'); process.exit(2); }
  await new Promise((r) => setTimeout(r, 500));
}

/** An OR has one heading a day, and no case is there twice. */
const listedTwice = (ors, where) => {
  const heads = ors.map((o) => o.head.match(/^(.*?\bOR\s*\d+)/)?.[1] ?? o.head);
  if (new Set(heads).size < heads.length) mustPass.add(`An OR is listed twice (${where})`);
};
/** Whoever has the pager is not in an OR while someone who could hold it is free. */
const pagerFault = (text, ors, service, upLastNight) => {
  const holders = [...text.matchAll(/^\W*(?:Consult )?Pager[^:]*: *\w+ (\w+)/gm)].map((m) => m[1]);
  const holder = holders[0];
  const inOr = (n) => ors.some((o) => o.who.includes(n));
  return holder && inOr(holder) && ['Linden', 'Elm', 'Birch', ...(service === 'onc' ? [] : ['Cedar'])].some((n) => n !== upLastNight && !holders.includes(n) && !inOr(n)) ? `${holder} has the pager and is in an OR while someone is free` : null;
};

const FIELDS = ['room', 'time', 'surgeon', 'procedure'];
const total = {};
const add = (counts) => { for (const [k, v] of Object.entries(counts)) total[k] = (total[k] ?? 0) + v; };
const mustPass = new Set();
const report = [];
const browser = await chromium.launch();

/** ORs that were read right but marked: she has to say so before anything is added. */
async function confirmRooms(page) {
  const yes = page.getByRole('button', { name: /^Yes, / });
  let n = 0;
  while (await yes.count()) { await yes.first().click(); n++; }
  return n;
}

async function check(scenario) {
  const week = makeWeek(scenario, fresh);
  const files = await drawWeek(browser, week);
  const log = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, timezoneId: 'America/Denver', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('request', (r) => { if (!/^(data:|blob:)/.test(r.url()) && new URL(r.url()).origin !== URL_) mustPass.add(`Something was sent outside this computer: ${new URL(r.url()).host}`); });
  page.on('pageerror', (e) => mustPass.add(`The page broke: ${e.message}`));
  // Her own schedule and calendars, when this runs on her Mac, stay out of it.
  await page.route(/\/api\/(seed|calendar|request)/, (r) => r.fulfill({ status: 404, body: '' }));
  await page.clock.setFixedTime(new Date('2027-01-10T18:00:00-07:00'));
  await page.goto(URL_);
  await page.evaluate((data) => { localStorage.clear(); for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v); }, savedData(week));
  await page.reload();
  await page.getByRole('button', { name: /choose/i }).first().waitFor();

  // Drop the whole week at once.
  const started = Date.now();
  const dropAll = (pics) => page.evaluate((list) => {
    const dt = new DataTransfer();
    list.forEach((f, i) => dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: 'image/png', lastModified: 1_800_000_000_000 + i })));
    for (const type of ['dragenter', 'dragover', 'drop']) document.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pics.map((f) => ({ name: f.name, data: f.buffer.toString('base64') })));
  await dropAll(files);
  await page.waitForFunction((n) => document.querySelectorAll('section[aria-label^="Screenshot"] select').length === n, files.length, { timeout: 240_000 }).catch(async (err) => {
    if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${week.id}-stuck.png`, fullPage: true }); }
    throw new Error(`${week.id}: not every screenshot was read in four minutes`, { cause: err });
  });
  const seconds = (Date.now() - started) / 1000;

  let edits = 0;
  const order = page.getByRole('button', { name: /They are in order/ });
  if (await order.count()) { await order.click(); edits += 0.25; }
  if (scenario.patients) await page.getByRole('checkbox', { name: /Include initials and MRN/ }).check();
  if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${week.id}-check.png`, fullPage: true }); }

  const fields = scenario.patients ? [...FIELDS, 'initials', 'mrn'] : FIELDS;
  const n = { cases: 0, fields: 0, marked: 0, silent: 0, missed: 0, extraRows: 0, rows: 0, headed: 0, needName: 0, offered: 0, newHandled: 0 };
  const names = { seen: [0, 0], unseen: [0, 0] };
  const usedBefore = new Set(Object.values(week.history).flat());

  for (const [d, day] of week.days.entries()) {
    const section = page.locator('section[aria-label^="Screenshot"]').nth(d);
    // What each row says, what is marked, and which names are suggested. Canceled cases she would leave out are set apart.
    const pencils = section.getByRole('button', { name: /^Change case/ });
    while (await pencils.count()) await pencils.first().evaluate((b) => b.click());
    const rows = await section.locator('li[aria-label^="Case "]').evaluateAll((els) => els.map((li) => {
      const value = (label) => {
        const l = [...li.querySelectorAll('label')].find((x) => x.firstElementChild?.textContent.trim().startsWith(label));
        return l ? { value: l.querySelector('input,textarea').value, marked: /check|not read|cut off/.test(l.firstElementChild.textContent) } : { value: '', marked: false };
      };
      const f = Object.fromEntries([['room', 'Room'], ['time', 'Time'], ['surgeon', 'Surgeon'], ['procedure', 'Procedure'], ['initials', 'Initials'], ['mrn', 'MRN']].map(([k, l]) => [k, value(l)]));
      if (li.dataset.leftOut === 'true') {
        // A canceled case, left out: one line of text.
        const [time, surgeon, ...rest] = li.querySelector('span').lastChild.textContent.trim().split(' · ');
        for (const [k, v] of Object.entries({ room: li.closest('[data-or]').dataset.or, time, surgeon, procedure: rest.join(' · ') })) f[k] = { value: v ?? '', marked: false };
      }
      return {
        label: li.getAttribute('aria-label'), out: li.dataset.leftOut === 'true',
        heading: li.closest('[data-or]')?.querySelector('h3,h4')?.textContent ?? '',
        fields: f,
        ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value])),
      };
    }));
    const live = day.cases.filter((c) => !c.canceled);
    n.cases += live.length;
    const ofRow = pair(rows, day.cases);
    // Suggestions are read when she gets to the row: a name completed higher up can complete this one.
    const offers = (li) => li.locator('button[data-suggestion]').evaluateAll((bs) => bs.map((b) => b.dataset.suggestion));
    const drop = []; // taken out last, from the bottom up, because removing a row renumbers the ones under it
    n.missed += day.cases.length - ofRow.size;
    edits += 3 * (day.cases.length - ofRow.size);
    for (const c of day.cases.filter((_, j) => ![...ofRow.values()].includes(j))) log.push(`day ${d + 1}: missed ${c.time} ${c.room} ${c.procedure}`);

    for (const [i, row] of rows.entries()) {
      const li = section.locator(`li[aria-label="${row.label}"]`);
      const j = ofRow.get(i);
      if (j === undefined) {
        n.extraRows++; edits++;
        log.push(`day ${d + 1}: a row that is no case (${row.time} ${row.procedure})`);
        drop.push(row.label);
        continue;
      }
      const c = day.cases[j];
      const truth = truthOf(c);
      n.rows++;
      if (same.room(row.heading.match(/.*?\bOR\s*\d+/)?.[0] ?? '', c.room)) n.headed++;
      if (c.canceled) {
        if (!row.out) { edits++; drop.push(row.label); }
        continue;
      }
      for (const k of fields) {
        n.fields++;
        const { value, marked } = row.fields[k];
        if (same[k](value, truth[k])) { if (marked) edits += 0.1; continue; } // right, but she had to look
        const isCut = k === 'procedure' && c.cut;
        if (k === 'procedure' && (isCut || marked)) {
          n.needName++;
          const suggestions = await offers(li);
          const at = suggestions.findIndex((s) => same.procedure(s, truth.procedure));
          const kind = usedBefore.has(c.procedure) ? names.seen : names.unseen;
          kind[1]++;
          if (at >= 0) { n.offered++; kind[0]++; edits += 0.25; } else { edits++; log.push(`day ${d + 1}: no right name offered for "${value}" (${truth.procedure})${suggestions.length ? `; offered ${suggestions.length}` : ''}`); }
          if (kind === names.unseen && (at >= 0 || marked || isCut)) n.newHandled++;
          if (!isCut) n.marked++;
          if (isCut && !marked) mustPass.add('A cut-off case name was not marked');
          if (at >= 0) await li.locator('button[data-suggestion]').nth(at).click();
          else await li.locator('textarea').fill(truth.procedure);
          continue;
        }
        if (!marked) {
          n.silent++;
          if (k === 'procedure') (usedBefore.has(c.procedure) ? names.seen : names.unseen)[1]++;
          log.push(`day ${d + 1}: ${k} read as "${value}", is "${truth[k]}", NOT marked`);
          mustPass.add(`A wrong ${k} was shown as right`);
          continue; // she trusts what is not marked
        }
        n.marked++; edits++;
        log.push(`day ${d + 1}: ${k} read as "${value}", is "${truth[k]}", marked`);
        const label = { room: 'Room', time: 'Time', surgeon: 'Surgeon', initials: 'Initials', mrn: 'MRN' }[k];
        await li.locator('label', { hasText: label }).locator('input').first().fill(truth[k]);
      }
    }
    for (const label of drop.sort((a, b) => Number(b.slice(5)) - Number(a.slice(5)))) await section.locator(`li[aria-label="${label}"]`).getByRole('button', { name: /^Remove case/ }).click();
    for (const c of day.cases.filter((x, k) => !x.canceled && ![...ofRow.values()].includes(k))) {
      await section.getByRole('button', { name: /Add a case|Type in a case/ }).click();
      const li = section.locator(`li[aria-label="Case ${await section.locator('li[aria-label^="Case "]').count()}"]`);
      for (const [l, v] of [['Room', c.room], ['Time', c.time], ['Surgeon', c.surgeon]]) await li.locator('label', { hasText: l }).locator('input').first().fill(v);
      await li.locator('textarea').fill(c.procedure);
    }
  }
  add({ ...n, seenOffered: names.seen[0], seen: names.seen[1], newHandled: n.newHandled, unseen: names.unseen[1] });

  edits += 0.25 * await confirmRooms(page);
  await page.getByRole('button', { name: /^Add \d+ cases? to/ }).click();
  await page.waitForURL(/nightly/);
  const preview = page.getByLabel('Email preview');
  await preview.waitFor();
  await page.waitForFunction(() => /tentative (?:schedule|plan)/.test(document.querySelector('[aria-label="Email preview"]')?.textContent ?? ''));
  const email = await preview.textContent();
  if (shots) { await page.screenshot({ path: `${shots}/${week.id}-email.png`, fullPage: true }); writeFileSync(`${shots}/${week.id}-email.txt`, email); }

  /** Each room's heading names the attendings who operate there that day, and nobody else. */
  const headings = (ors, cases, where) => {
    for (const o of ors) {
      const there = new Set(cases.filter((c) => !c.canceled && same.room(o.head.match(/^(.*?\bOR\s*\d+)/)?.[1], c.room)).map((c) => c.surgeon));
      const named = o.head.match(/\(([^()]*)\)/)?.[1].split(' / ') ?? [];
      if (there.size && (named.length !== there.size || named.some((n) => !there.has(n)))) { mustPass.add("A room's heading names an attending who has no case there, or leaves one out"); log.push(`${where}: "${o.head}" is ${[...there].join(' / ')}`); }
    }
  };
  const e = { emailRight: 0, emailOf: 0, emailExtra: 0, weekRooms: 0, weekRoomsOf: 0, nightRooms: 0, nightRoomsOf: 0, staffed: 0, staffable: 0, staffFaults: 0 };
  const blocks = email.split(/\n(?=(?:Monday|Tuesday|Wednesday|Thursday|Friday),? \d)/).slice(1);
  for (const [d, day] of week.days.entries()) {
    const [, m, dd] = day.date.split('-').map(Number);
    const block = blocks.find((b) => b.split('\n')[0].match(/\d+\/\d+$/)?.[0] === `${m}/${dd}`) ?? '';
    const r = readEmail(block.split('\n'), day.cases, true);
    e.emailRight += r.right; e.emailOf += r.want; e.emailExtra += r.extra; e.weekRooms += r.clear; e.weekRoomsOf += r.rooms;
    for (const f of r.faults) log.push(`week email, day ${d + 1}: ${f}`);
    listedTwice(r.ors, `day ${d + 1}`);
    headings(r.ors, day.cases, `day ${d + 1}`);
    const pager = pagerFault(block, r.ors, scenario.service, blocks[blocks.indexOf(block) - 1]?.match(/Overnight onc PRN: \w+ (\w+)/)?.[1]);
    if (pager) { e.staffFaults++; log.push(`day ${d + 1}: ${pager}`); }
    // Two of three residents who may lead a room are here (one is on vacation), so two rooms can be led on GynOnc.
    // Her rule: a GynOnc room needs an R3 or R4. A benign one needs a resident, not only a student.
    const lead = scenario.service === 'onc' ? /Linden|Elm/ : /Linden|Elm|Birch|Cedar/;
    // An R1 without an older resident: only for basic cases, unless nobody older is left.
    const free = ['Linden', 'Elm', 'Birch'].some((n) => !r.ors.some((o) => o.who.includes(n)));
    const led = r.ors.filter((o) => lead.test(o.who) && !(free && !/Linden|Elm|Birch/.test(o.who) && o.cases.some((c) => /HYSTERECTOMY|TLH|TVH|SACRO|SLING|FISTULA|MYOMECTOMY, (LAP|ABD)|COLPO/.test(c)))).length;
    e.staffable += Math.min(r.rooms, scenario.service === 'beeper' || scenario.service === 'ihc' ? 4 : 2);
    e.staffed += Math.min(led, scenario.service === 'beeper' || scenario.service === 'ihc' ? 4 : 2);
    const everyone = r.ors.flatMap((o) => o.who.split(/,\s*/)).filter((w) => w && w !== 'Unassigned');
    if (everyone.some((w) => /Aspen/.test(w))) { e.staffFaults++; log.push(`day ${d + 1}: someone on vacation is in a room`); }
    if (new Set(everyone).size < everyone.length) { e.staffFaults++; log.push(`day ${d + 1}: someone is in two rooms`); }
    // The same day as its own nightly email.
    await page.locator('th button', { hasText: `${m}/${dd}` }).click();
    await page.getByRole('group', { name: 'Which email' }).getByRole('button').first().click();
    await page.waitForFunction((t) => document.querySelector('[aria-label="Email preview"]').textContent.includes(t), ` ${m}/${dd}`);
    const night = readEmail((await preview.textContent()).split('\n'), day.cases, true);
    e.nightRooms += night.clear; e.nightRoomsOf += night.rooms;
    if (shots && d === 0) { await page.screenshot({ path: `${shots}/${week.id}-night.png`, fullPage: true }); writeFileSync(`${shots}/${week.id}-night.txt`, await preview.textContent()); }
    if (night.right < night.want) log.push(`nightly email, day ${d + 1}: ${night.faults[0]}`);
  }
  if (scenario.update) {
    // The next day: Monday's list has changed, on two pictures that overlap.
    const next = updatedMonday(week);
    // She sent the week's email before that, so Monday's email starts with what changed.
    await page.getByRole('group', { name: 'Which email' }).getByRole('button').last().click();
    await page.getByRole('button', { name: /^Copy/ }).first().click();
    const pictures = await drawWeek(browser, { ...week, dated: true, days: next.pictures.map((cases) => ({ date: next.date, dept: next.dept, cases })) });
    await page.goto(URL_);
    await page.getByRole('button', { name: /choose/i }).first().waitFor();
    await dropAll(pictures);
    await page.waitForFunction(() => document.querySelectorAll('section[aria-label^="Screenshot"] select').length === 2, null, { timeout: 240_000 });
    if (scenario.patients) await page.getByRole('checkbox', { name: /Include initials and MRN/ }).check();
    if (shots) await page.screenshot({ path: `${shots}/${week.id}-update.png`, fullPage: true });
    for (const [p, cases] of next.pictures.entries()) {
      const section = page.locator('section[aria-label^="Screenshot"]').nth(p);
      const pencils = section.getByRole('button', { name: /^Change case/ });
      while (await pencils.count()) await pencils.first().evaluate((b) => b.click());
      const rows = section.locator('li[aria-label^="Case "]:not([data-repeat])');
      for (const label of await rows.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))) {
        const li = section.locator(`li[aria-label="${label}"]`);
        const field = (l) => li.locator('label', { hasText: l }).locator('input,textarea').first();
        const row = { room: await field('Room').inputValue(), time: await field('Time').inputValue(), surgeon: await field('Surgeon').inputValue(), procedure: await field('Procedure').inputValue() };
        const c = cases[pair([row], cases).get(0)];
        if (!c) { log.push(`updated list: a row that is no case (${row.time} ${row.procedure})`); continue; }
        const truth = truthOf(c);
        for (const [k, l] of [['room', 'Room'], ['time', 'Time'], ['surgeon', 'Surgeon'], ['procedure', 'Procedure'], ...(scenario.patients ? [['initials', 'Initials'], ['mrn', 'MRN']] : [])]) {
          if (!same[k](await field(l).inputValue(), truth[k])) await field(l).fill(truth[k]);
        }
      }
    }
    const out = page.getByRole('radio', { name: /^Take (it|them) out/ });
    if (await out.count()) await out.check(); else log.push('updated list: it did not say that cases on Monday are gone or moved');
    await confirmRooms(page);
    await page.getByRole('button', { name: /^Add \d+ cases? to/ }).click();
    await page.waitForURL(/nightly/);
    await preview.waitFor();
    await page.waitForFunction(() => / 1\/11/.test(document.querySelector('[aria-label="Email preview"]')?.textContent ?? ''));
    const text = await preview.textContent();
    if (shots) { await page.screenshot({ path: `${shots}/${week.id}-updated.png`, fullPage: true }); writeFileSync(`${shots}/${week.id}-updated.txt`, text); }
    const [changes, ...rest] = text.split('\n\n');
    if (civilian(text)) mustPass.add('A case time in an email is not in military time');
    if (!/^Changes from the weekly plan:/.test(changes)) mustPass.add('The email does not say what changed since the weekly one');
    for (const c of next.cases.filter((x) => !week.days[0].cases.some((o) => !o.canceled && o.room === x.room && o.minutes === x.minutes && o.procedure === x.procedure))) {
      const line = changes.split('\n').find((l) => l.startsWith(`- ${c.room}: `) && l.includes(military(c.time)) && says(l, c));
      if (!line) log.push(`changes since the weekly email: ${c.time} ${c.room} ${c.procedure} is not there with its OR`);
    }
    for (const l of changes.split('\n')) {
      const mrn = l.match(/\b\d{8}\b/)?.[0];
      const c = mrn && next.cases.find((x) => x.mrn === mrn);
      if (mrn && !(c && l.includes(c.room) && l.includes(military(c.time)) && says(l, c))) mustPass.add("A patient's MRN was put on another case in the list of changes");
    }
    const r = readEmail(rest.join('\n\n').split('\n'), next.cases, true);
    listedTwice(r.ors, 'updated Monday');
    headings(r.ors, next.cases, 'updated Monday');
    e.emailRight += r.right; e.emailOf += r.want; e.emailExtra += r.extra;
    for (const f of r.faults) log.push(`updated Monday: ${f}`);
    if (scenario.patients) {
      for (const o of r.ors) for (const l of o.cases) {
        const mrn = l.match(/\b\d{8}\b/)?.[0];
        const c = next.cases.find((x) => x.mrn === mrn);
        const right = c && same.room(o.head.match(/^(.*?\bOR\s*\d+)/)?.[1], c.room) && l.startsWith(military(c.time));
        if (mrn && !right) mustPass.add("A patient's MRN was put on another case in the email");
        if (!mrn) log.push(`updated Monday: no initials and MRN beside ${l}`);
      }
    }
  }
  if (scenario.text) {
    // Monday again, this time copied from Epic as text, and she keeps what was already there.
    const copied = copiedMonday(week);
    await page.goto(URL_);
    const box = page.getByLabel(/^Type a to-do, or paste/);
    await box.waitFor();
    await box.evaluate((el, text) => { const dt = new DataTransfer(); dt.setData('text/plain', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, copied.text);
    const keep = page.getByRole('radio', { name: /^Keep (it|them) too/ });
    await keep.waitFor();
    if (!(await page.getByText(/Canceled in Epic, left out/).count())) mustPass.add('A canceled case in copied text was not mentioned');
    if (!(await page.getByText(/1 line not read/).count())) mustPass.add('A line of copied text was skipped without saying so');
    if (!(await page.getByText(/no OR listed/).count())) mustPass.add('A copied case without an OR was not marked');
    await keep.check();
    if (shots) await page.screenshot({ path: `${shots}/${week.id}-text.png`, fullPage: true });
    await page.getByRole('button', { name: 'Add', exact: true }).last().click();
    await page.goto(`${URL_}/nightly`);
    await preview.waitFor();
    await page.waitForFunction(() => / 1\/11/.test(document.querySelector('[aria-label="Email preview"]')?.textContent ?? ''));
    const before = week.days[0].cases.filter((c) => !c.canceled);
    const all = [...before, ...copied.cases.filter((c) => !before.some((b) => b.room === c.room && b.minutes === c.minutes && b.procedure === c.procedure))];
    const text = await preview.textContent();
    if (shots) writeFileSync(`${shots}/${week.id}-text.txt`, text);
    const without = text.split('\n').filter((l) => !(says(l, { procedure: NO_ROOM }) && l.includes('1815')));
    if (without.length !== text.split('\n').length - 1) mustPass.add('A copied case without an OR is not in the email once');
    const inRoom = readEmail(text.split('\n'), [], true).ors.find((o) => o.cases.some((l) => l.includes('1815')));
    if (inRoom) mustPass.add(`A copied case without an OR was put in ${inRoom.head}`);
    const r = readEmail(without, all, true);
    e.emailRight += r.right; e.emailOf += r.want; e.emailExtra += r.extra;
    for (const f of r.faults) log.push(`copied Monday: ${f}`);
    listedTwice(r.ors, 'copied Monday');
    // The same list pasted once more changes nothing.
    await page.goto(URL_);
    await box.waitFor();
    await box.evaluate((el, again) => { const dt = new DataTransfer(); dt.setData('text/plain', again); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, copied.text);
    if (await keep.waitFor({ timeout: 2000 }).then(() => true, () => false)) await keep.check();
    await page.getByRole('button', { name: 'Add', exact: true }).last().click();
    await page.goto(`${URL_}/nightly`);
    await preview.waitFor();
    await page.waitForFunction(() => / 1\/11/.test(document.querySelector('[aria-label="Email preview"]')?.textContent ?? ''));
    if (await preview.textContent() !== text) mustPass.add('Pasting the same list again changed the email');
    const saved = await page.evaluate(() => Object.values(localStorage).join('\n'));
    if (/Yates|Zeller|80808080|90909090/.test(saved)) mustPass.add("A patient's name was kept");
  }
  add(e);
  add({ edits });

  // Patients: nothing in what is saved or written, except initials and MRN when she asked for them.
  if (email.split('\n').some((l) => /\d{1,2}:\d{2} [AP]M/.test(l) && shouted(l))) mustPass.add("A case in the email is still in Epic's capitals or word order");
  const kept = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => !k.includes('phi')).map(([, v]) => v).join('\n'));
  for (const c of week.days.flatMap((d) => d.cases)) {
    const name = new RegExp(`\\b${c.last},? |\\b${c.last}\\b.{0,3}\\b${c.first}`, 'i');
    if (name.test(kept) || name.test(email)) mustPass.add("A patient's name was kept");
    if (kept.includes(c.mrn) || (!scenario.patients && email.includes(c.mrn))) mustPass.add('An MRN was kept where it should not be');
    if (scenario.patients && !c.canceled && !new RegExp(`${c.first[0]}${c.last[0]} ${c.mrn}`, 'i').test(email)) log.push(`no initials and MRN beside ${c.time} ${c.procedure}`);
  }
  report.push({ id: week.id, what: week.what, seconds: Math.round(seconds), edits, cases: n.cases, names, log });
  await context.close();
}
await Promise.all(SCENARIOS.filter((s) => !only || s.id === only).map(check));
await browser.close();

const earned = points(total);
const sum = RUBRIC.reduce((s, [k]) => s + earned[k], 0);
const score = Math.floor(10 * (mustPass.size ? Math.min(80, sum) : sum)) / 10;
for (const r of report) {
  console.log(`\n${r.id}: ${r.what}\n  ${r.cases} cases, read in ${r.seconds} s, ${r.edits} changes needed. Names offered: ${r.names.seen.join(' of ')} she has used before, ${r.names.unseen.join(' of ')} new ones.`);
  for (const l of r.log) console.log(`  - ${l}`);
}
console.log(`\nScore: ${score} of 100${fresh ? ` (fresh weeks ${fresh})` : ''}`);
for (const [k, of, what] of RUBRIC) console.log(`  ${earned[k].toFixed(1).padStart(4)} / ${of}  ${what}`);
for (const m of mustPass) console.log(`  MUST FIX: ${m}`);
console.log('Made-up screenshots only. Her real Epic list is not part of this score.');
if (shots) writeFileSync(`${shots}/score.json`, JSON.stringify({ score, earned, total, mustPass: [...mustPass], report }, null, 2));
process.exit(score >= PASS && !mustPass.size ? 0 : 1);
