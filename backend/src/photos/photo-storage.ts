import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ServiceUnavailableException } from '@nestjs/common';
import type { PhotoStorageConfig } from './photo-config.js';

export const uploadUrlSeconds = 5 * 60;
export const viewUrlSeconds = 15 * 60;
// Short public caching keeps moderation takedowns effective without a CDN purge.
const publicCacheControl = 'public, max-age=600';

export function storageUnavailable(): never {
  throw new ServiceUnavailableException('Photo storage is unavailable.');
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    (error.$metadata.httpStatusCode === 404 ||
      error.name === 'NotFound' ||
      error.name === 'NoSuchKey')
  );
}

export class ObjectTooLarge extends Error {}

/** S3-compatible object storage (Cloudflare R2 in production, MinIO locally). */
export class PhotoStorage {
  private readonly client: S3Client;

  constructor(private readonly config: PhotoStorageConfig) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      // R2 aliases us-east-1 to its automatic region; MinIO accepts it by default.
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      // Presigned uploads must not require client-computed checksum headers.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 2,
    });
  }

  /** Only published derivatives live in the public bucket. */
  private bucket(key: string): string {
    return key.startsWith('photos/')
      ? this.config.bucket
      : this.config.privateBucket;
  }

  publicUrl(key: string): string {
    return this.config.publicBaseUrl + '/' + key;
  }

  /** Presigned PUT bound to the exact content type and length. */
  async presignUpload(key: string, contentType: string, bytes: number) {
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket(key),
        Key: key,
        ContentType: contentType,
        ContentLength: bytes,
      }),
      {
        expiresIn: uploadUrlSeconds,
        signableHeaders: new Set(['content-type', 'content-length']),
        unhoistableHeaders: new Set(['content-type', 'content-length']),
      },
    ).catch(storageUnavailable);
    return {
      url,
      headers: { 'Content-Type': contentType, 'Content-Length': String(bytes) },
    };
  }

  signedViewUrl(key: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket(key), Key: key }),
      { expiresIn: viewUrlSeconds },
    ).catch(storageUnavailable);
  }

  async head(
    key: string,
  ): Promise<{ size: number; contentType?: string } | undefined> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket(key), Key: key }),
      );
      return { size: head.ContentLength ?? 0, contentType: head.ContentType };
    } catch (error) {
      if (isMissing(error)) return undefined;
      storageUnavailable();
    }
  }

  /** Reads an object, refusing to buffer more than maxBytes. */
  async read(key: string, maxBytes: number): Promise<Buffer | undefined> {
    let body;
    try {
      ({ Body: body } = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket(key), Key: key }),
      ));
    } catch (error) {
      if (isMissing(error)) return undefined;
      storageUnavailable();
    }
    if (!body) storageUnavailable();
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of body as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength;
        if (total > maxBytes) throw new ObjectTooLarge();
        chunks.push(Buffer.from(chunk));
      }
    } catch (error) {
      if (error instanceof ObjectTooLarge) throw error;
      storageUnavailable();
    }
    return Buffer.concat(chunks);
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client
      .send(
        new PutObjectCommand({
          Bucket: this.bucket(key),
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: publicCacheControl,
        }),
      )
      .catch(storageUnavailable);
  }

  async copy(from: string, to: string): Promise<void> {
    await this.client
      .send(
        new CopyObjectCommand({
          Bucket: this.bucket(to),
          CopySource: this.bucket(from) + '/' + from,
          Key: to,
        }),
      )
      .catch(storageUnavailable);
  }

  /** Deleting a missing key succeeds, so retries are idempotent. */
  async delete(key: string): Promise<void> {
    await this.client
      .send(new DeleteObjectCommand({ Bucket: this.bucket(key), Key: key }))
      .catch(storageUnavailable);
  }
}
