import Anthropic from '@anthropic-ai/sdk';

/**
 * Shared pieces for every server-side Claude call: which model each tier
 * means, how a client is built, how the system prompt is cached, and how a
 * reply is read. Routes keep their own prompts and request shape.
 */

/**
 * Model per tier. Routes name a tier, never a model id, so a model change is
 * made here once. Moving a tier to a newer model generation is not only an id
 * swap — newer models reject `temperature` and forced `tool_choice`, which
 * several routes send — so test the routes on that tier when changing one.
 */
export const MODELS = {
  /** Tagging, routing, templated lists. */
  fast: 'claude-haiku-4-5-20251001',
  /** Default for clinical drafting and extraction. */
  standard: 'claude-sonnet-4-6',
  /** Grading and long structured drafts. */
  deep: 'claude-opus-5-5',
} as const;

export function claudeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey });
}

/**
 * A system prompt as cached blocks, one cache breakpoint per part. Pass the
 * part shared by every request first; keep per-request text out of it.
 */
export function cachedSystem(...parts: string[]): Anthropic.TextBlockParam[] {
  return parts.map((text) => ({ type: 'text', text, cache_control: { type: 'ephemeral' } }));
}

/** The reply's text, or '' when the reply has no text block. */
export function textOf(message: Anthropic.Message): string {
  for (const block of message.content) {
    if (block.type === 'text') return block.text;
  }
  return '';
}

/** The input of the reply's tool call, or null when the model made none. */
export function toolInputOf<T>(message: Anthropic.Message): T | null {
  for (const block of message.content) {
    if (block.type === 'tool_use') return block.input as T;
  }
  return null;
}

/**
 * Escape literal newlines, tabs and carriage returns inside JSON string
 * values. Claude sometimes emits these raw, which makes JSON.parse throw.
 * Characters that are already escaped are left alone.
 */
function escapeControlCharsInStrings(s: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of s) {
    if (escaped) {
      out += ch;
      escaped = false;
    } else if (ch === '\\' && inString) {
      out += ch;
      escaped = true;
    } else if (ch === '"') {
      inString = !inString;
      out += ch;
    } else if (inString && ch === '\n') {
      out += '\\n';
    } else if (inString && ch === '\r') {
      out += '\\r';
    } else if (inString && ch === '\t') {
      out += '\\t';
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Parse JSON from a free-text reply: drops code fences, repairs raw control
 * characters, and falls back to the outermost {...} or [...] in the text when
 * the model wrapped the JSON in prose. Throws when nothing parses.
 */
export function parseJsonReply<T>(raw: string): T {
  const stripped = raw.replace(/^```(?:json)?\s*/im, '').replace(/\s*```\s*$/m, '').trim();
  const embedded = [raw.match(/\{[\s\S]*\}/), raw.match(/\[[\s\S]*\]/)]
    .filter((m): m is RegExpMatchArray => m !== null)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((m) => m[0]);

  for (const candidate of [stripped, ...embedded]) {
    try {
      return JSON.parse(escapeControlCharsInStrings(candidate)) as T;
    } catch {
      // try the next candidate
    }
  }
  throw new Error('Claude did not return valid JSON');
}

/** `{ error }` response for a failed Claude call: 401 for a bad key, else 500. */
export function claudeErrorResponse(err: unknown, fallback: string): Response {
  const msg = err instanceof Error ? err.message : fallback;
  const unauthorized =
    err instanceof Anthropic.AuthenticationError || msg.includes('401') || msg.includes('authentication');
  return Response.json({ error: msg }, { status: unauthorized ? 401 : 500 });
}
