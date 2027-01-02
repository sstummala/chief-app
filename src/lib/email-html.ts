const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The same text as a small formatted email (2026-12-31, her ask: pasting into
 * Outlook looked rough). The clipboard carries this beside the plain text:
 * one line per line in Outlook's own font, the first line, headings ("OR:")
 * and labels ("PM Clinic:") in bold, indented lines indented. Nothing is added
 * or left out.
 */
export function emailHtml(text: string): string {
  const lines = text.split('\n').map((line, i) => {
    if (!line.trim()) return '<div><br></div>';
    const indent = line.match(/^\s*/)?.[0].length ?? 0;
    const body = line.trim();
    const label = body.match(/^((?:- )?[A-Za-z][^:]{0,40}):(\s.*)?$/);
    const html = i === 0 || /^[A-Za-z][^:]{0,40}:$/.test(body)
      ? `<b>${escape(body)}</b>`
      : label
        ? `<b>${escape(label[1])}:</b>${escape(label[2] ?? '')}`
        : escape(body);
    return `<div${indent ? ` style="margin-left:${indent * 0.6}em"` : ''}>${html}</div>`;
  });
  return `<div style="font-family:Aptos,Calibri,Arial,sans-serif;font-size:11pt">${lines.join('')}</div>`;
}

const DAY_HEADING = /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),? \d{1,2}\/\d{1,2}$/;

/**
 * The week email as Outlook bullets (2027-01-01, her sample): Garamond 12pt, each
 * day's heading in bold, "- " lines as real bullets nested by their indent (the
 * top ones bold, the cases under a room plain), and the pager label in bold.
 * The GynOnc week ("Monday, 1/4") has labels on its bullets, so there only the
 * labels are bold (2027-01-02: all bold, nothing stood out). Nothing is added or left out.
 */
export function weekEmailHtml(text: string): string {
  const font = 'font-family:Garamond,serif;font-size:12pt;color:black';
  const labeled = /^[A-Z][a-z]+day, \d/m.test(text);
  const top = (raw: string) => {
    const m = labeled ? raw.match(/^([A-Za-z][^:]{0,40}:)(\s.*)$/) : null;
    if (m) return `<b>${escape(m[1])}</b>${escape(m[2])}`;
    return labeled && raw !== 'OR Coverage' ? escape(raw) : `<b>${escape(raw)}</b>`;
  };
  const out: string[] = [];
  let depth = 0;
  const closeTo = (level: number) => { while (depth > level) { out.push('</ul>'); depth--; } };
  for (const line of text.split('\n')) {
    const bullet = line.match(/^(\s*)- (.*)$/);
    if (bullet) {
      const level = Math.floor(bullet[1].length / 3) + 1;
      closeTo(level);
      while (depth < level) { out.push('<ul style="margin-top:0;margin-bottom:0">'); depth++; }
      const body = escape(bullet[2]);
      out.push(`<li style="${font}">${level === 1 ? top(bullet[2]) : body}</li>`);
      continue;
    }
    closeTo(0);
    const body = line.trim();
    const pager = body.match(/^([A-Za-z ]{0,30}Pager):(.*)$/);
    const html = !body ? '&nbsp;'
      : DAY_HEADING.test(body) || (labeled && /^(Team|Weekend team)$/.test(body)) ? `<b>${escape(body)}</b>`
        : pager ? `<b>${escape(pager[1])}:</b>${escape(pager[2])}`
          : escape(body);
    out.push(`<p style="margin:0;${font}">${html}</p>`);
  }
  closeTo(0);
  return `<div style="${font}">${out.join('')}</div>`;
}
