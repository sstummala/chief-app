import { NextRequest } from 'next/server';

/** Returns true only for a real Anthropic key (not a placeholder) */
function isValidKey(key: string | null | undefined): boolean {
  return !!key && key.startsWith('sk-') && key.length > 20;
}

/**
 * Resolve the Anthropic API key from multiple sources, in priority order:
 *   1. ANTHROPIC_API_KEY env var (only if it's a real key, not a placeholder)
 *   2. X-Api-Key request header (set by the browser from localStorage)
 *
 * Returns the first valid key found, or '' if none is configured.
 */
export function resolveApiKey(request: NextRequest): string {
  const envKey = process.env.ANTHROPIC_API_KEY;
  if (isValidKey(envKey)) return envKey!;

  const headerKey = request.headers.get('x-api-key');
  if (isValidKey(headerKey)) return headerKey!;

  return '';
}

export const KEY_MISSING_RESPONSE = Response.json(
  { error: 'Anthropic API key not configured. Add it in Settings or set ANTHROPIC_API_KEY in .env.local.' },
  { status: 503 }
);
