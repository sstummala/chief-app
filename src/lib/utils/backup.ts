/**
 * Backup files. Same format as the case conference app's "Download backup"
 * (exportVersion + data: key → raw localStorage string), so its file can be
 * loaded here: only the nightly-plan keys and this app's own keys are taken,
 * and nothing else from that file is kept.
 */

const KEEP_PREFIXES = ['obgyn-schedule-', 'chief-'];

export interface BackupFile {
  exportVersion: number;
  exportedAt: string;
  exportedFrom: string;
  appVersion: string;
  data: Record<string, string>;
}

// Patient initials and MRNs from an OR paste never leave this browser, not even in a backup.
export const keepKey = (key: string) => KEEP_PREFIXES.some((p) => key.startsWith(p)) && !/phi/i.test(key);

/** The keys of a backup this app would load, or an error message. */
export function backupEntries(json: unknown): { entries: [string, string][] } | { error: string } {
  const file = json as Partial<BackupFile> | null;
  if (!file || typeof file !== 'object' || !file.data || typeof file.data !== 'object') {
    return { error: 'That file is not a backup from the case conference app or this app.' };
  }
  const entries = Object.entries(file.data).filter(([k, v]) => keepKey(k) && typeof v === 'string') as [string, string][];
  if (!entries.length) return { error: 'The backup has no nightly plan data in it.' };
  return { entries };
}

export function makeBackup(storage: Pick<Storage, 'length' | 'key' | 'getItem'>, origin: string): BackupFile {
  const data: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && keepKey(key)) data[key] = storage.getItem(key) ?? '';
  }
  return { exportVersion: 1, exportedAt: new Date().toISOString(), exportedFrom: origin, appVersion: 'chief-app', data };
}
