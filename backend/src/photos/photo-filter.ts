import { Logger } from '@nestjs/common';
import sharp from 'sharp';

/** Content filter outcome; `held` means no decision (error or timeout). */
export type FilterDecision = 'published' | 'blocked' | 'held';

export abstract class PhotoFilter {
  abstract classify(webp: Buffer): Promise<FilterDecision>;
}

const flagged = new Set(['LIKELY', 'VERY_LIKELY']);

/** Maps a SafeSearch annotation to a decision; malformed responses are held. */
export function safeSearchDecision(annotation: unknown): FilterDecision {
  if (!annotation || typeof annotation !== 'object') return 'held';
  const values = annotation as Record<string, unknown>;
  const categories = ['adult', 'violence', 'racy'];
  if (categories.some((name) => typeof values[name] !== 'string'))
    return 'held';
  return categories.some((name) => flagged.has(values[name] as string))
    ? 'blocked'
    : 'published';
}

/** Google Cloud Vision SafeSearch over REST. */
export class GoogleVisionFilter extends PhotoFilter {
  private readonly logger = new Logger(GoogleVisionFilter.name);

  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs = 8_000,
  ) {
    super();
  }

  async classify(webp: Buffer): Promise<FilterDecision> {
    try {
      const response = await fetch(
        'https://vision.googleapis.com/v1/images:annotate',
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(this.timeoutMs),
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify({
            requests: [
              {
                image: { content: webp.toString('base64') },
                features: [{ type: 'SAFE_SEARCH_DETECTION' }],
              },
            ],
          }),
        },
      );
      if (!response.ok) throw new Error('status ' + response.status);
      const body = (await response.json()) as {
        responses?: { safeSearchAnnotation?: unknown; error?: unknown }[];
      };
      const result = body.responses?.[0];
      if (!result || result.error) throw new Error('annotation error');
      return safeSearchDecision(result.safeSearchAnnotation);
    } catch {
      this.logger.warn('Content filter unavailable; holding photo for review.');
      return 'held';
    }
  }
}

/**
 * Deterministic development and test filter. A predominantly red image is
 * blocked, a predominantly blue image simulates a filter outage (held), and
 * anything else is published.
 */
export class StubPhotoFilter extends PhotoFilter {
  async classify(webp: Buffer): Promise<FilterDecision> {
    const { channels } = await sharp(webp).stats();
    const [red, green, blue] = channels.map((channel) => channel.mean);
    if (red > 200 && green < 60 && blue < 60) return 'blocked';
    if (blue > 200 && red < 60 && green < 60) return 'held';
    return 'published';
  }
}
