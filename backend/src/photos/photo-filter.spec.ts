import sharp from 'sharp';
import {
  GoogleVisionFilter,
  safeSearchDecision,
  StubPhotoFilter,
} from './photo-filter.js';

const neutral = {
  adult: 'VERY_UNLIKELY',
  spoof: 'LIKELY',
  medical: 'POSSIBLE',
  violence: 'UNLIKELY',
  racy: 'POSSIBLE',
};

describe('safeSearchDecision', () => {
  it('publishes when adult, violence, and racy are below LIKELY', () => {
    expect(safeSearchDecision(neutral)).toBe('published');
  });

  it.each(['adult', 'violence', 'racy'])(
    'blocks LIKELY or VERY_LIKELY %s content',
    (category) => {
      expect(safeSearchDecision({ ...neutral, [category]: 'LIKELY' })).toBe(
        'blocked',
      );
      expect(
        safeSearchDecision({ ...neutral, [category]: 'VERY_LIKELY' }),
      ).toBe('blocked');
    },
  );

  it('holds malformed annotations', () => {
    expect(safeSearchDecision(undefined)).toBe('held');
    expect(safeSearchDecision({ adult: 'UNLIKELY' })).toBe('held');
  });
});

describe('GoogleVisionFilter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the image with the API key header and maps the annotation', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        responses: [{ safeSearchAnnotation: { ...neutral, racy: 'LIKELY' } }],
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(
      new GoogleVisionFilter('key').classify(Buffer.from('img')),
    ).resolves.toBe('blocked');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://vision.googleapis.com/v1/images:annotate');
    expect(init.headers).toMatchObject({ 'x-goog-api-key': 'key' });
    expect(JSON.parse(init.body as string)).toEqual({
      requests: [
        {
          image: { content: Buffer.from('img').toString('base64') },
          features: [{ type: 'SAFE_SEARCH_DETECTION' }],
        },
      ],
    });
  });

  it.each([
    ['an HTTP error', () => Promise.resolve(new Response('', { status: 500 }))],
    [
      'a per-image error',
      () =>
        Promise.resolve(Response.json({ responses: [{ error: { code: 3 } }] })),
    ],
    ['a network failure', () => Promise.reject(new Error('offline'))],
  ])('holds the photo on %s', async (_name, response) => {
    vi.stubGlobal('fetch', vi.fn(response));
    await expect(
      new GoogleVisionFilter('key').classify(Buffer.from('img')),
    ).resolves.toBe('held');
  });

  it('holds the photo when the request times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) =>
            init.signal?.addEventListener('abort', () =>
              reject(new Error('aborted')),
            ),
          ),
      ),
    );
    await expect(
      new GoogleVisionFilter('key', 20).classify(Buffer.from('img')),
    ).resolves.toBe('held');
  });
});

describe('StubPhotoFilter', () => {
  const image = (r: number, g: number, b: number) =>
    sharp({
      create: { width: 32, height: 32, channels: 3, background: { r, g, b } },
    })
      .webp()
      .toBuffer();

  it('is deterministic: red is blocked, blue is held, anything else is published', async () => {
    const filter = new StubPhotoFilter();
    expect(await filter.classify(await image(255, 0, 0))).toBe('blocked');
    expect(await filter.classify(await image(0, 0, 255))).toBe('held');
    expect(await filter.classify(await image(10, 120, 40))).toBe('published');
  });
});
