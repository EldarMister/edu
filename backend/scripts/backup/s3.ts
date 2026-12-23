import { createHash } from 'crypto';
import { createReadStream } from 'fs';
import * as fs from 'fs/promises';
import {
  DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import type { Destination } from './destination';
import type { StoredCopy } from './retention';

export type S3Access = { endpoint: string; accessKeyId: string; secretAccessKey: string; region?: string; pathStyle?: boolean };

export function s3Client({ endpoint, accessKeyId, secretAccessKey, region, pathStyle }: S3Access) {
  return new S3Client({
    endpoint,
    region: region || 'auto',
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: pathStyle,
    // Newer checksums are unknown to some storages that speak S3; the file is read back and compared instead.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

/**
 * An S3-compatible storage: a Railway bucket, Cloudflare R2 and the like. Its keys do not expire and its room is not
 * shared with anyone's photos, so it is the main place. Null when it is not set up.
 */
export function s3Destination(env: NodeJS.ProcessEnv, prefix: string): Destination | null {
  const { BACKUP_S3_ENDPOINT: endpoint, BACKUP_S3_BUCKET: bucket, BACKUP_S3_ACCESS_KEY_ID: accessKeyId, BACKUP_S3_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!endpoint && !bucket && !accessKeyId && !secretAccessKey) return null;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY must all be set');
  }
  const client = s3Client({
    endpoint, accessKeyId, secretAccessKey, region: env.BACKUP_S3_REGION, pathStyle: env.BACKUP_S3_PATH_STYLE === '1',
  });

  return {
    name: 'Хранилище Railway',
    async save(filePath, fileName) {
      const { size } = await fs.stat(filePath);
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: fileName, Body: createReadStream(filePath), ContentLength: size, ContentType: 'application/octet-stream',
      }));
      const stored = await client.send(new GetObjectCommand({ Bucket: bucket, Key: fileName }));
      const [sent, kept] = await Promise.all([
        hashOf(createReadStream(filePath)), hashOf(stored.Body as unknown as AsyncIterable<Uint8Array>),
      ]);
      if (sent !== kept) throw new Error('the stored copy differs from the file');
    },
    list: () => listCopies(client, bucket, prefix),
    async remove({ id }) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: id }));
    },
    permanent: (error) => ['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'AccessDenied', 'NoSuchBucket'].includes((error as Error)?.name),
    hint: () => 'Проверьте хранилище (bucket) в проекте Railway и ключи BACKUP_S3_… в секретах GitHub.',
  };
}

export async function listCopies(client: S3Client, bucket: string, prefix = '') {
  const copies: StoredCopy[] = [];
  let next: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: next }));
    for (const { Key, LastModified } of page.Contents ?? []) {
      if (Key && LastModified) copies.push({ id: Key, name: Key, createdAt: LastModified.toISOString() });
    }
    next = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (next);
  return copies;
}

async function hashOf(stream: AsyncIterable<Uint8Array | string>) {
  const hash = createHash('sha256');
  for await (const part of stream) hash.update(part);
  return hash.digest('hex');
}
