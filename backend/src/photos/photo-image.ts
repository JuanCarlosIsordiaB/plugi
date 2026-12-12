import sharp, { type Sharp } from 'sharp';

export type PhotoContentType =
  'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic';

const heicBrands = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']);

/** Identifies the image type from its leading bytes; undefined for anything else. */
export function sniffImage(bytes: Buffer): PhotoContentType | undefined {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  )
    return 'image/jpeg';
  if (
    bytes.length >= 8 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    bytes.length >= 12 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  if (
    bytes.length >= 12 &&
    bytes.toString('latin1', 4, 8) === 'ftyp' &&
    heicBrands.has(bytes.toString('latin1', 8, 12))
  )
    return 'image/heic';
}

/**
 * HEIC (HEVC) decoding needs a libheif build with an HEVC decoder. The prebuilt
 * sharp/libvips binaries only decode AVIF, so HEIC is rejected unless supported.
 */
export const heicSupported =
  sharp.format.heif.input.fileSuffix?.includes('.heic') ?? false;

export interface Derivative {
  data: Buffer;
  width: number;
  height: number;
}

export class InvalidImage extends Error {}

function derivative(source: Sharp, size: number): Promise<Derivative> {
  return source
    .clone()
    .resize({
      width: size,
      height: size,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) => ({
      data,
      width: info.width,
      height: info.height,
    }));
}

// Image work is CPU and memory heavy; cap concurrent completions per process.
const maxConcurrentDecodes = 2;
let activeDecodes = 0;
const waiting: (() => void)[] = [];

async function withDecodeSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activeDecodes >= maxConcurrentDecodes)
    await new Promise<void>((resolve) => waiting.push(resolve));
  else activeDecodes++;
  try {
    return await work();
  } finally {
    // Hand the slot directly to the next waiter, or release it.
    const next = waiting.shift();
    if (next) next();
    else activeDecodes--;
  }
}

/** Decodes once, orients, strips metadata, and produces the 1600px and 400px WebP derivatives. */
export function photoDerivatives(
  bytes: Buffer,
): Promise<{ large: Derivative; thumbnail: Derivative }> {
  return withDecodeSlot(async () => {
    // sharp drops EXIF, GPS, ICC and XMP metadata unless asked to keep it.
    const source = sharp(bytes, {
      failOn: 'error',
      limitInputPixels: 50_000_000,
    }).rotate();
    try {
      const [large, thumbnail] = await Promise.all([
        derivative(source, 1600),
        derivative(source, 400),
      ]);
      return { large, thumbnail };
    } catch {
      throw new InvalidImage();
    }
  });
}
