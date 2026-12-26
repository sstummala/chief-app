import { toast } from 'sonner';

/** Copies text and says so; when the browser refuses, says that instead of failing silently. */
export async function copyText(text: string, done = 'Copied. Paste it into Outlook.'): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
    return true;
  } catch {
    toast.error('Nothing was copied: the browser blocked it. Click in the page and try again.');
    return false;
  }
}
