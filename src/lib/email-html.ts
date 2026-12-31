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
