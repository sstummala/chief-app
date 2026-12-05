export const API_KEY_STORAGE_KEY = 'obgyn-api-key';

export function getStoredApiKey(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(API_KEY_STORAGE_KEY) || '';
}

export function saveApiKey(key: string) {
  if (key.trim()) {
    localStorage.setItem(API_KEY_STORAGE_KEY, key.trim());
  } else {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
  }
}

/** Headers to attach to every internal AI API call */
export function apiKeyHeaders(): Record<string, string> {
  const key = getStoredApiKey();
  return key ? { 'X-Api-Key': key } : {};
}

// ── OpenAI key (Realtime voice examiner only) ──────────────────────────────────

export const OPENAI_KEY_STORAGE_KEY = 'obgyn-openai-key';

export function getStoredOpenAiKey(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(OPENAI_KEY_STORAGE_KEY) || '';
}

export function saveOpenAiKey(key: string) {
  if (key.trim()) localStorage.setItem(OPENAI_KEY_STORAGE_KEY, key.trim());
  else localStorage.removeItem(OPENAI_KEY_STORAGE_KEY);
}

/** Headers for the realtime-token call; lets the user supply a key without env. */
export function openAiKeyHeaders(): Record<string, string> {
  const key = getStoredOpenAiKey();
  return key ? { 'X-OpenAI-Key': key } : {};
}
