'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { fetchVersion, isNewVersion } from '@/lib/utils/app-version';

/**
 * The installed app's window can stay open for days, so it would keep showing
 * the old version after an update. On coming back to it, offer a reload. She
 * presses the button: it never reloads by itself while she is typing.
 */
export function UpdateNotice() {
  useEffect(() => {
    let opened: string | null = null;
    const check = async () => {
      const running = await fetchVersion();
      if (isNewVersion(opened, running)) {
        toast('The app was updated.', {
          id: 'app-updated',
          duration: Infinity,
          action: { label: 'Reload', onClick: () => window.location.reload() },
        });
      }
      opened ??= running;
    };
    void check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);
  return null;
}
