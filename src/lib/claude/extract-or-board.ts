import { MODELS, claudeClient, cachedSystem, textOf, parseJsonReply } from '@/lib/claude/client';

/**
 * Reads a photo of an OR case board/list and extracts case-level scheduling
 * info only — never patient identifiers. Unlike the text pipeline in
 * `deidentify.ts` (which de-identifies raw text before a separate extraction
 * call), there's no way to redact pixels before reading them, so the image
 * goes to Claude in a single call. The system prompt below is the safeguard:
 * it is explicit and non-negotiable that patient names, MRNs, dates of birth,
 * or any other identifier must never appear in the output, even if legible
 * in the photo. The image itself is never persisted — callers must discard
 * it after this call returns.
 */

export type OrCaseComplexity = 'straightforward' | 'moderate' | 'complex' | 'unknown';

export interface ExtractedOrCase {
  label: string;
  complexity: OrCaseComplexity;
  attending?: string;
}

export interface ExtractOrCasesResult {
  cases: ExtractedOrCase[];
  error?: string;
}

export type SupportedImageMediaType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

const EXTRACT_OR_BOARD_SYSTEM = `ABSOLUTE RULE — NEVER OUTPUT PATIENT IDENTIFIERS, READ THIS FIRST: You are about to read a photo that may contain patient names, initials, MRNs, or dates of birth. Do NOT include any of those — or any other patient-identifying detail — in any output field, even if it is clearly legible in the photo. If a piece of information would be a HIPAA identifier, omit it entirely rather than including or guessing at it. This rule overrides completeness: an incomplete but identifier-free extraction is correct; a complete one that leaks an identifier is not. Apply this rule to every field below without exception.

You are reading a photo of a hospital OR (operating room) case board or case list for a GYN/GYN oncology surgical service.

Extract ONLY scheduling/case information:
- label: a short description of the case — procedure type/abbreviation and any brief non-identifying clinical context (e.g. "TLH/BSO, sentinel LN mapping" or "D&C, hysteroscopy"). Do NOT include patient age unless it's the only way to distinguish two otherwise-identical case entries, and even then omit it if the board shows anything more identifying.
- complexity: your best-effort judgment of surgical complexity as exactly one of "straightforward", "moderate", "complex", or "unknown" if you can't tell. Simple/short procedures (D&C, hysteroscopy, EMB, colposcopy) are "straightforward". Standard laparoscopic/robotic/open GYN surgery (TLH, BSO, myomectomy) is "moderate". Radical, multi-organ, or oncologic debulking-type procedures (radical hysterectomy, exenteration, debulking, bowel resection) are "complex".
- attending: the attending surgeon's name if clearly shown on the board, otherwise omit this field.

Return ONLY a valid JSON array (no prose, no markdown fences) of case objects: {"label": string, "complexity": string, "attending"?: string}. One object per case visible on the board. If no cases are legible, return an empty array.`;

export async function extractOrCasesFromImage(
  imageBase64: string,
  mediaType: SupportedImageMediaType,
  apiKey: string,
): Promise<ExtractOrCasesResult> {
  const client = claudeClient(apiKey);

  let raw = '';
  try {
    const message = await client.messages.create({
      // Haiku — mechanical field extraction from a photo, not clinical judgment.
      model: MODELS.fast,
      max_tokens: 2048,
      temperature: 0,
      // Cached — identical on every call, only the photo changes.
      system: cachedSystem(EXTRACT_OR_BOARD_SYSTEM),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
            { type: 'text', text: 'Extract the OR case list from this photo, following the system instructions exactly.' },
          ],
        },
      ],
    });
    raw = textOf(message) || '[]';
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'OR board extraction failed';
    return { cases: [], error: msg };
  }

  try {
    const parsed = parseJsonReply<ExtractedOrCase | ExtractedOrCase[]>(raw);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const cases: ExtractedOrCase[] = arr
      .filter((c): c is ExtractedOrCase => c && typeof c.label === 'string' && c.label.trim().length > 0)
      .map((c) => ({
        label: c.label.trim(),
        complexity: (['straightforward', 'moderate', 'complex', 'unknown'] as const).includes(c.complexity)
          ? c.complexity
          : 'unknown',
        ...(typeof c.attending === 'string' && c.attending.trim() ? { attending: c.attending.trim() } : {}),
      }));
    return { cases };
  } catch {
    return { cases: [], error: 'Could not parse the case list from that photo. Try a clearer or closer photo.' };
  }
}
