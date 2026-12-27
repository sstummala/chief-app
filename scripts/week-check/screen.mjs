// Draws a made-up day the way Shilpa's Epic list looks: her real column headings
// (2026-12-26), the OR inside Status, the age beside the patient, the department
// under the attending. `narrow` is her own column widths, measured from the
// heading row she sent; `wide` is the same list with Procedure and Provider pulled wider.
const LAYOUT = {
  narrow: { width: 963, c1: 21, time: 70, status: 127, c2: 290, patient: 325, mrn: 540, notes: 625, procedure: 728, provider: 831, c3: 934 },
  wide: { width: 1420, c1: 21, time: 70, status: 127, c2: 290, patient: 325, mrn: 540, notes: 625, procedure: 700, provider: 1160, c3: 1390 },
};
const HEADINGS = [['c1', 'C…'], ['time', 'Time'], ['status', 'Status'], ['c2', 'C…'], ['patient', 'Patient'], ['mrn', 'MRN'], ['notes', 'Notes'], ['procedure', 'Procedure'], ['provider', 'Provider/Dep…'], ['c3', 'C…']];

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const givenName = { Quill: 'Anna M', Sage: 'Priya', Marsh: 'Colin R', 'Van Houten': 'Eve', Larkspur: 'Dana', Finch: 'Omar', Dunmore: 'Tess K', Yarrow: 'Ines', Bramble: 'Hugh', Heron: 'Lucia', Osgood: 'Neil B', 'De Winter': 'Rosa' };

const STATUSES = ['In Room', 'Confirmed', 'Phase II', 'Pre-op', 'Scheduled', 'In Recovery', 'Phase I', 'Closing'];

function html(day, week) {
  const L = LAYOUT[week.layout];
  const keys = HEADINGS.map(([k]) => k);
  const right = (k) => (keys.indexOf(k) + 1 < keys.length ? L[keys[keys.indexOf(k) + 1]] : L.width);
  const cell = (k, body, extra = '') => `<div class="cell ${extra}" data-k="${k}" style="left:${L[k]}px;width:${right(k) - L[k] - 7}px">${body}</div>`;
  const rows = day.cases.map((c, i) => `
    <div class="row${week.selected && i === 1 ? ' sel' : ''}">
      ${cell('time', esc(c.time), 'time')}
      ${cell('status', `<div>${c.canceled ? 'Canceled' : week.statuses ? STATUSES[i % STATUSES.length] : 'Scheduled'}</div><div>${esc(c.room)}</div>`)}
      ${cell('patient', `<div>${esc(`${c.last}, ${c.first}`)}</div><div>${c.age} y.o. / F</div>`)}
      ${cell('mrn', c.mrn)}
      ${cell('procedure', `<div class="proc ${week.cut ? 'cut' : ''}">${esc(c.procedure)}</div>`)}
      ${cell('provider', `<div class="cut">${esc(`${c.surgeon}, ${givenName[c.surgeon]}, MD`)}</div><div class="cut">${esc(day.dept)}</div>`)}
    </div>`).join('');
  const title = week.dated ? `<div class="title">OR Schedule &nbsp; ${new Date(day.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</div>` : '';
  return `<!doctype html><style>
    body{margin:0;background:#fff;font:12px Arial,"Liberation Sans",sans-serif;color:#222}
    #list{width:${L.width}px;position:relative;padding-bottom:${week.unruled ? 0 : 4}px}
    .title{font-weight:bold;font-size:14px;padding:8px 21px}
    .head{position:relative;height:32px;border-top:1px solid #ccc;border-bottom:1px solid #ccc;color:#555}
    .head div{position:absolute;top:9px;white-space:nowrap}
    .row{display:grid;position:relative;${week.unruled ? '' : 'border-bottom:1px solid #e3e3e3;'}padding:6px 0}
    .row:nth-child(even){background:${week.plain ? '#fff' : week.unruled ? '#eef3f9' : '#f7f9fc'}}.sel{background:#2f6db5!important;color:#fff}
    .cell{grid-area:1/1;position:relative;line-height:15px;overflow:hidden${week.centered ? ';align-self:center' : ''}}.time{text-align:right;margin-left:-20px;padding-right:0}
    .cut{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  </style><div id="list">${title}<div class="head">${HEADINGS.map(([k, t]) => `<div style="left:${k === 'time' ? 91 : L[k]}px">${t}</div>`).join('')}</div>${rows}</div>`;
}

/** Screenshots of the week, and which names the column cut off (added to each case as `cut`). */
export async function drawWeek(browser, week) {
  const page = await browser.newPage({ deviceScaleFactor: week.scale, viewport: { width: LAYOUT[week.layout].width, height: 900 } });
  const files = [];
  for (const [i, day] of week.days.entries()) {
    await page.setContent(html(day, week));
    const cut = await page.$$eval('.proc', (els) => els.map((e) => e.scrollWidth > e.clientWidth));
    cut.forEach((c, n) => { day.cases[n].cut = week.cut && c; });
    files.push({ name: `day-${i + 1}.png`, buffer: await page.locator('#list').screenshot() });
  }
  await page.close();
  return files;
}
