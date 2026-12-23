import { execSync } from 'child_process';
import { createWriteStream } from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { listCopies, s3Client } from './backup/s3';

/**
 * Takes a copy of the database out of the Railway bucket for a restore:
 *   npm run backup:download               lists the copies
 *   npm run backup:download -- latest     downloads the newest one, or the one named
 * The keys come from the Railway CLI of whoever runs it (`railway link --project edu-pos-backups` first).
 */
async function main() {
  const wanted = process.argv[2];
  const access = JSON.parse(execSync('railway bucket credentials --bucket backups --json', { encoding: 'utf8' }));
  const client = s3Client({ ...access, pathStyle: access.urlStyle === 'path' });
  const copies = (await listCopies(client, access.bucketName)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!wanted) {
    for (const { name, createdAt } of copies) console.log(`${createdAt}  ${name}`);
    return;
  }
  const copy = wanted === 'latest' ? copies[0] : copies.find(({ name }) => name === wanted);
  if (!copy) throw new Error('There is no such copy');
  const file = path.resolve(path.basename(copy.name));
  const { Body } = await client.send(new GetObjectCommand({ Bucket: access.bucketName, Key: copy.id }));
  await pipeline(Body as NodeJS.ReadableStream, createWriteStream(file, { flags: 'wx' }));
  console.log(file);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
