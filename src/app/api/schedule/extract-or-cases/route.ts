import { NextRequest } from 'next/server';
import { resolveApiKey, KEY_MISSING_RESPONSE } from '@/lib/utils/resolve-api-key';
import { extractOrCasesFromImage, type SupportedImageMediaType } from '@/lib/claude/extract-or-board';

const SUPPORTED_MEDIA_TYPES: SupportedImageMediaType[] = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const maxDuration = 60;

/**
 * Extracts OR case-list info from a photo. The image is a data URL sent in
 * the JSON body — processed in memory only, never written to disk or logged,
 * and never returned back to the browser. Only the structured, identifier-
 * free case list leaves this route.
 */
export async function POST(request: NextRequest) {

  const apiKey = resolveApiKey(request);
  if (!apiKey) return KEY_MISSING_RESPONSE;

  const body = await request.json().catch(() => null);
  if (!body || typeof body.image !== 'string' || !body.image.startsWith('data:image/')) {
    return Response.json({ error: 'image field (data URL) is required' }, { status: 400 });
  }

  const match = body.image.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
  if (!match) {
    return Response.json({ error: 'Could not read that image data' }, { status: 400 });
  }
  const [, mediaTypeRaw, imageBase64] = match;
  const mediaType = SUPPORTED_MEDIA_TYPES.includes(mediaTypeRaw as SupportedImageMediaType)
    ? (mediaTypeRaw as SupportedImageMediaType)
    : null;
  if (!mediaType) {
    return Response.json({ error: `Unsupported image type: ${mediaTypeRaw}` }, { status: 400 });
  }

  try {
    const result = await extractOrCasesFromImage(imageBase64, mediaType, apiKey);
    return Response.json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'OR board extraction failed';
    return Response.json({ error: msg }, { status: 500 });
  }
}
