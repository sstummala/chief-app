import { toast } from 'sonner';
import { emailHtml } from './email-html';

/** Copies text and says so; when the browser refuses, says that instead of failing silently. Mail apps also get the formatted copy (emailHtml). */
export async function copyText(text: string, done = 'Copied. Paste it into Outlook.', html: (text: string) => string = emailHtml): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html(text)], { type: 'text/html' }),
      })]);
    } else {
      await navigator.clipboard.writeText(text);
    }
    toast.success(done);
    return true;
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
      return true;
    } catch {
      toast.error('Nothing was copied: the browser blocked it. Click in the page and try again.');
      return false;
    }
  }
}
