/** The running build's id, or null when the server is restarting or has none (dev). */
export async function fetchVersion(get: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await get('/api/version', { cache: 'no-store' });
    if (!res.ok) return null;
    const { version } = (await res.json()) as { version?: unknown };
    return typeof version === 'string' && version ? version : null;
  } catch {
    return null;
  }
}

/** True only when both builds are known and differ: a failed check never asks her to reload. */
export function isNewVersion(opened: string | null, running: string | null): boolean {
  return opened !== null && running !== null && opened !== running;
}
