// Versioned localStorage with in-JSON schema version + migrator chain.
//
// PROBLEM this solves:
//   We bake schema versions into storage KEYS (e.g. 'prologs-tracker-v2').
//   Every schema change requires a new key, which silently wipes the previous
//   key's data. That was acceptable when the only stored data was placeholder
//   ratings, but now there's real curation effort (Kaiser flags, free-text
//   notes, edited titles) that mustn't be lost on the next schema tweak.
//
// SHAPE going forward:
//   Each store writes an envelope { schemaVersion: N, data: T } to its key.
//   `loadVersioned` detects this envelope, runs the user's data forward
//   through any registered migrators, and returns the data at the current
//   version. Migrators are functions (fromData → { version, data }) — adding
//   one is the entire vehicle for renaming section IDs, splitting fields,
//   etc. on the next change.
//
// BACKWARD COMPATIBILITY:
//   Existing keys hold bare records (no envelope). `detectLegacy` returns
//   those as data, treated as schemaVersion 0; migrators then promote to
//   current. Existing users lose nothing on first load.

export interface StoredEnvelope<T> {
  schemaVersion: number;
  data: T;
}

/** Migrates data FROM version `fromVersion` to whatever version the function declares. */
export type Migrator<T> = (data: T, fromVersion: number) => { version: number; data: T };

interface LoadOptions<T> {
  /** If the raw value isn't an envelope, try to interpret it as legacy and return the unwrapped data. */
  detectLegacy?: (raw: unknown) => T | null;
  /** Map from a source schema version to a function that produces the next version. */
  migrators?: Record<number, Migrator<T>>;
}

export function loadVersioned<T>(
  key: string,
  defaultData: T,
  currentVersion: number,
  options: LoadOptions<T> = {},
): T {
  if (typeof window === 'undefined') return defaultData;
  let parsed: unknown;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaultData;
    parsed = JSON.parse(raw);
  } catch {
    return defaultData;
  }

  // Envelope?
  let envelope: StoredEnvelope<T> | null = null;
  if (
    parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
    'schemaVersion' in (parsed as object) && 'data' in (parsed as object)
  ) {
    envelope = parsed as StoredEnvelope<T>;
  } else if (options.detectLegacy) {
    // Bare-record legacy format → treat as v0, let migrators promote.
    const detected = options.detectLegacy(parsed);
    if (detected !== null) envelope = { schemaVersion: 0, data: detected };
  }

  if (!envelope) return defaultData;

  // Walk migrators forward until we're at currentVersion (or no migrator
  // exists for the current step, in which case we trust the existing data —
  // it's the same schema we'd write today).
  let safety = 32; // guard against migrator-cycle bugs
  while (envelope.schemaVersion < currentVersion && safety-- > 0) {
    const m = options.migrators?.[envelope.schemaVersion];
    if (!m) break;
    const next = m(envelope.data, envelope.schemaVersion);
    if (next.version <= envelope.schemaVersion) break; // migrator forgot to advance
    envelope = { schemaVersion: next.version, data: next.data };
  }

  return envelope.data;
}

export function saveVersioned<T>(key: string, data: T, version: number): void {
  if (typeof window === 'undefined') return;
  try {
    const envelope: StoredEnvelope<T> = { schemaVersion: version, data };
    localStorage.setItem(key, JSON.stringify(envelope));
  } catch { /* quota / private-mode — fail silently */ }
}

/** True iff the raw value is a plain non-array object (the shape every bare
 *  legacy record in this codebase uses). Convenient default for `detectLegacy`. */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}
