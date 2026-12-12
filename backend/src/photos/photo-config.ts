export interface PhotoStorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
}

export interface PhotoConfig {
  storage: PhotoStorageConfig;
  filter: { kind: 'stub' } | { kind: 'google'; apiKey: string };
}

// Local MinIO from compose.yaml; never used when NODE_ENV=production.
const developmentDefaults = {
  R2_ENDPOINT: 'http://127.0.0.1:9000',
  R2_BUCKET: 'plugi-photos',
  R2_ACCESS_KEY_ID: 'plugi-dev',
  R2_SECRET_ACCESS_KEY: 'plugi-dev-secret',
  PHOTOS_PUBLIC_BASE_URL: 'http://127.0.0.1:9000/plugi-photos',
  PHOTO_FILTER: 'stub',
} as const;

function httpUrl(value: string, name: string, production: boolean): string {
  const url = URL.parse(value);
  const secure = url?.protocol === 'https:';
  if (
    !url ||
    !(secure || (!production && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      `${name} must be an absolute ${production ? 'HTTPS' : 'HTTP(S)'} URL without credentials, query, or fragment.`,
    );
  return value.replace(/\/+$/, '');
}

/**
 * Reads photo storage and content filter settings. Production requires every value
 * and the Google filter; development falls back to the local MinIO and the stub filter.
 */
export function readPhotoConfig(env: NodeJS.ProcessEnv): PhotoConfig {
  const production = env.NODE_ENV === 'production';
  const read = (name: keyof typeof developmentDefaults) => {
    const value = env[name]?.trim();
    if (value) return value;
    if (production) throw new Error(`Missing photo configuration: ${name}.`);
    return developmentDefaults[name];
  };
  const bucket = read('R2_BUCKET');
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket))
    throw new Error('R2_BUCKET must be a valid bucket name.');
  const filterKind = read('PHOTO_FILTER');
  if (filterKind !== 'google' && filterKind !== 'stub')
    throw new Error('PHOTO_FILTER must be google or stub.');
  if (production && filterKind !== 'google')
    throw new Error('PHOTO_FILTER must be google in production.');
  let filter: PhotoConfig['filter'] = { kind: 'stub' };
  if (filterKind === 'google') {
    const apiKey = env.GOOGLE_VISION_API_KEY?.trim();
    if (!apiKey)
      throw new Error('Missing photo configuration: GOOGLE_VISION_API_KEY.');
    filter = { kind: 'google', apiKey };
  }
  return {
    storage: {
      endpoint: httpUrl(read('R2_ENDPOINT'), 'R2_ENDPOINT', production),
      bucket,
      accessKeyId: read('R2_ACCESS_KEY_ID'),
      secretAccessKey: read('R2_SECRET_ACCESS_KEY'),
      publicBaseUrl: httpUrl(
        read('PHOTOS_PUBLIC_BASE_URL'),
        'PHOTOS_PUBLIC_BASE_URL',
        production,
      ),
    },
    filter,
  };
}
