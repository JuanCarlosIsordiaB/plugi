import sharp from 'sharp';
import { InvalidImage, photoDerivatives, sniffImage } from './photo-image.js';

function solid(width: number, height: number) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 10, g: 120, b: 40 },
    },
  });
}

describe('sniffImage', () => {
  it('identifies supported formats by their bytes', async () => {
    expect(sniffImage(await solid(4, 4).jpeg().toBuffer())).toBe('image/jpeg');
    expect(sniffImage(await solid(4, 4).png().toBuffer())).toBe('image/png');
    expect(sniffImage(await solid(4, 4).webp().toBuffer())).toBe('image/webp');
    const heic = Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypheic', 'latin1'),
      Buffer.alloc(12),
    ]);
    expect(sniffImage(heic)).toBe('image/heic');
  });

  it('rejects other content', async () => {
    expect(
      sniffImage(Buffer.from('<html>not an image</html>')),
    ).toBeUndefined();
    expect(sniffImage(await solid(4, 4).gif().toBuffer())).toBeUndefined();
    expect(sniffImage(Buffer.alloc(0))).toBeUndefined();
  });
});

describe('photoDerivatives', () => {
  it('applies EXIF orientation, bounds both sizes, and strips metadata', async () => {
    // 3000x1000 stored landscape with orientation 6 (rotate 90 degrees) displays as 1000x3000.
    const input = await solid(3000, 1000)
      .withExif({ IFD0: { Copyright: 'private', Artist: 'someone' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const { large, thumbnail } = await photoDerivatives(input);
    expect([large.width, large.height]).toEqual([533, 1600]);
    expect([thumbnail.width, thumbnail.height]).toEqual([133, 400]);
    for (const output of [large, thumbnail]) {
      const metadata = await sharp(output.data).metadata();
      expect(metadata.format).toBe('webp');
      expect(metadata.exif).toBeUndefined();
      expect(metadata.xmp).toBeUndefined();
      expect(metadata.orientation).toBeUndefined();
    }
  });

  it('does not enlarge small images', async () => {
    const { large, thumbnail } = await photoDerivatives(
      await solid(300, 200).png().toBuffer(),
    );
    expect([large.width, large.height]).toEqual([300, 200]);
    expect([thumbnail.width, thumbnail.height]).toEqual([300, 200]);
  });

  it('rejects truncated or corrupt image bytes', async () => {
    const jpeg = await solid(64, 64).jpeg().toBuffer();
    await expect(photoDerivatives(jpeg.subarray(0, 40))).rejects.toBeInstanceOf(
      InvalidImage,
    );
  });
});

describe('photoDerivatives concurrency', () => {
  it('processes at most two images at a time and completes every request', async () => {
    const pipeline = sharp.prototype as unknown as {
      toBuffer: (...args: unknown[]) => Promise<unknown>;
    };
    const original = pipeline.toBuffer;
    let active = 0;
    let peak = 0;
    const spy = vi
      .spyOn(pipeline, 'toBuffer')
      .mockImplementation(async function (this: unknown, ...args: unknown[]) {
        active++;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        try {
          return await original.apply(this, args);
        } finally {
          active--;
        }
      });
    try {
      const input = await sharp({
        create: { width: 64, height: 64, channels: 3, background: '#2a6' },
      })
        .jpeg()
        .toBuffer();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => photoDerivatives(input)),
      );
      expect(results).toHaveLength(5);
      // Two images in flight, each producing two derivatives.
      expect(peak).toBeLessThanOrEqual(4);
    } finally {
      spy.mockRestore();
    }
  });
});
