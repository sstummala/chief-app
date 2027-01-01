/**
 * Automatic backups (2027-01-01, her pick). Everything she enters lives in
 * this browser, and "Download backup" only runs when she presses it. Once a
 * day, the first time the app is open, the same backup file is sent to this
 * app's own server on her Mac, which writes it into data/backups (git-ignored)
 * and keeps the last 30 days. It goes nowhere else. Patient initials and MRNs
 * are never in a backup (backup.ts keepKey).
 */
import { makeBackup, type BackupFile } from './backup';

/** Not a chief- key, so it is not itself in the backups. */
export const AUTO_BACKUP_STATE = 'auto-backup-state-v1';
export const KEEP_DAYS = 30;

export interface AutoBackupState { date: string; at: string; file: string }

export function loadAutoBackupState(): AutoBackupState | null {
  try {
    const s = JSON.parse(localStorage.getItem(AUTO_BACKUP_STATE) ?? 'null');
    return s && typeof s.date === 'string' ? s : null;
  } catch {
    return null;
  }
}

/** Due when nothing was saved today. */
export const backupDue = (state: AutoBackupState | null, today: string) => !state || state.date !== today;

/** The file name for a day's backup. */
export const backupName = (dateIso: string) => `chief-backup-${dateIso}.json`;

/** Backups older than the newest KEEP_DAYS, by name (names sort by date). */
export function oldBackups(names: string[], keep = KEEP_DAYS): string[] {
  const ours = names.filter((n) => /^chief-backup-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
  return ours.slice(0, Math.max(0, ours.length - keep));
}

/** Saves today's backup to the Mac when due (or when `force`). Returns what happened, for a message. */
export async function autoBackup(today: string, force = false): Promise<{ saved: boolean; file?: string; error?: string }> {
  if (!force && !backupDue(loadAutoBackupState(), today)) return { saved: false };
  const backup: BackupFile = makeBackup(localStorage, window.location.origin);
  if (!Object.keys(backup.data).length) return { saved: false };
  try {
    const res = await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: today, backup }),
      cache: 'no-store',
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.file) return { saved: false, error: out.error ?? 'The backup could not be saved.' };
    localStorage.setItem(AUTO_BACKUP_STATE, JSON.stringify({ date: today, at: new Date().toISOString(), file: out.file }));
    return { saved: true, file: out.file };
  } catch {
    return { saved: false, error: 'The backup could not be saved: the app on your Mac did not answer.' };
  }
}
