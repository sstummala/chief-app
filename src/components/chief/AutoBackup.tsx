'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { autoBackup } from '@/lib/utils/auto-backup';
import { localToday } from '@/lib/utils/schedule-builder';

/** Saves the day's backup to the Mac once a day: when the app opens, when she comes back to it, and hourly while it stays open. */
export function AutoBackup() {
  useEffect(() => {
    let warned = false;
    const run = async () => {
      const out = await autoBackup(localToday());
      if (out.error && !warned) {
        warned = true;
        toast.error(out.error, { description: 'Use Download backup in the Nightly email ⋯ menu until this is fixed.' });
      }
    };
    void run();
    const hourly = window.setInterval(run, 60 * 60 * 1000);
    window.addEventListener('focus', run);
    return () => { window.clearInterval(hourly); window.removeEventListener('focus', run); };
  }, []);
  return null;
}
