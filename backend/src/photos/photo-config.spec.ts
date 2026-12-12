import { readPhotoConfig } from './photo-config.js';

const production = {
  NODE_ENV: 'production',
  R2_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  R2_BUCKET: 'plugi-photos',
  R2_PRIVATE_BUCKET: 'plugi-private',
  R2_ACCESS_KEY_ID: 'key',
  R2_SECRET_ACCESS_KEY: 'secret',
  PHOTOS_PUBLIC_BASE_URL: 'https://photos.example.com/',
  PHOTO_FILTER: 'google',
  GOOGLE_VISION_API_KEY: 'vision-key',
};

describe('readPhotoConfig', () => {
  it('uses the local MinIO and stub filter outside production', () => {
    expect(readPhotoConfig({})).toEqual({
      storage: {
        endpoint: 'http://127.0.0.1:9000',
        bucket: 'plugi-photos',
        privateBucket: 'plugi-photos',
        accessKeyId: 'plugi-dev',
        secretAccessKey: 'plugi-dev-secret',
        publicBaseUrl: 'http://127.0.0.1:9000/plugi-photos',
      },
      filter: { kind: 'stub' },
    });
  });

  it('accepts a complete production configuration and trims the public base URL', () => {
    const config = readPhotoConfig(production);
    expect(config.storage.publicBaseUrl).toBe('https://photos.example.com');
    expect(config.filter).toEqual({ kind: 'google', apiKey: 'vision-key' });
  });

  it.each([
    'R2_ENDPOINT',
    'R2_BUCKET',
    'R2_PRIVATE_BUCKET',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'PHOTOS_PUBLIC_BASE_URL',
    'PHOTO_FILTER',
  ])('fails fast in production without %s', (name) => {
    expect(() => readPhotoConfig({ ...production, [name]: '' })).toThrow(
      `Missing photo configuration: ${name}.`,
    );
  });

  it('refuses the stub filter, a missing Vision key, and plain HTTP in production', () => {
    expect(() =>
      readPhotoConfig({ ...production, PHOTO_FILTER: 'stub' }),
    ).toThrow('PHOTO_FILTER must be google in production.');
    expect(() =>
      readPhotoConfig({ ...production, GOOGLE_VISION_API_KEY: '' }),
    ).toThrow('Missing photo configuration: GOOGLE_VISION_API_KEY.');
    expect(() =>
      readPhotoConfig({ ...production, R2_ENDPOINT: 'http://r2.example.com' }),
    ).toThrow(/R2_ENDPOINT must be an absolute HTTPS URL/);
  });

  it('refuses to keep private photos in the public bucket in production', () => {
    expect(() =>
      readPhotoConfig({ ...production, R2_PRIVATE_BUCKET: 'plugi-photos' }),
    ).toThrow('R2_PRIVATE_BUCKET must differ from R2_BUCKET.');
  });

  it('rejects unknown filters and invalid bucket names', () => {
    expect(() => readPhotoConfig({ PHOTO_FILTER: 'none' })).toThrow(
      'PHOTO_FILTER must be google or stub.',
    );
    expect(() => readPhotoConfig({ R2_BUCKET: 'Bad_Bucket' })).toThrow(
      'R2_BUCKET must be a valid bucket name.',
    );
  });
});
