import { createReadStream } from 'fs';
import * as fs from 'fs/promises';
import { google } from 'googleapis';
import type { Destination } from './destination';
import type { StoredCopy } from './retention';

const isFull = (error: unknown) => /storage ?quota/i.test((error as Error)?.message ?? '');

/** A folder in Google Drive, the second place: away from Railway, but its key and room depend on a personal account. */
export function googleDriveDestination(env: NodeJS.ProcessEnv, prefix: string): Destination | null {
  const {
    GOOGLE_DRIVE_FOLDER_ID: folderId, GOOGLE_DRIVE_CLIENT_ID: clientId, GOOGLE_DRIVE_CLIENT_SECRET: clientSecret,
    GOOGLE_DRIVE_REFRESH_TOKEN: refreshToken, GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: serviceAccount,
  } = env;
  const personal = clientId || clientSecret || refreshToken;
  if (!folderId || (!personal && !serviceAccount)) return null;
  if (personal && !(clientId && clientSecret && refreshToken)) {
    throw new Error('GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET and GOOGLE_DRIVE_REFRESH_TOKEN must all be set');
  }
  const drive = google.drive({ version: 'v3', auth: personal ? personalAccess(clientId!, clientSecret!, refreshToken!) : serviceAccess(serviceAccount!) });
  const shared = { supportsAllDrives: true };
  const quoted = (text: string) => text.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  return {
    name: 'Google Диск',
    async save(filePath, fileName) {
      const { size } = await fs.stat(filePath);
      const { data } = await drive.files.create({
        requestBody: { name: fileName, parents: [folderId] },
        media: { mimeType: 'application/octet-stream', body: createReadStream(filePath) },
        fields: 'id,size',
        ...shared,
      });
      if (Number(data.size) !== size) throw new Error('the stored copy differs from the file');
    },
    async list() {
      const copies: StoredCopy[] = [];
      let pageToken: string | undefined;
      do {
        const { data } = await drive.files.list({
          q: `'${quoted(folderId)}' in parents and name contains '${quoted(prefix)}' and trashed = false`,
          fields: 'nextPageToken,files(id,name,createdTime)',
          pageSize: 1000,
          pageToken,
          includeItemsFromAllDrives: true,
          ...shared,
        });
        for (const { id, name, createdTime } of data.files ?? []) {
          if (id && name && createdTime) copies.push({ id, name, createdAt: createdTime });
        }
        pageToken = data.nextPageToken ?? undefined;
      } while (pageToken);
      return copies;
    },
    async remove({ id }) {
      await drive.files.delete({ fileId: id, ...shared });
    },
    isFull,
    permanent: (error) => isFull(error) || /invalid_(grant|client)|unauthorized_client|File not found/i.test((error as Error)?.message ?? ''),
    hint(message) {
      if (/invalid_grant/i.test(message)) {
        return 'Ключ Google истёк или отозван. Если приложение в Google Cloud ещё в статусе «Testing», ключ живёт 7 дней: '
          + 'нажмите «Publish app», затем выпустите новый ключ (docs/production-db-backups.md).';
      }
      if (/storage ?quota/i.test(message)) return 'На Google Диске кончилось место: освободите его, копия занимает несколько мегабайт.';
      return '';
    },
  };
}

function personalAccess(clientId: string, clientSecret: string, refreshToken: string) {
  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return auth;
}

function serviceAccess(raw: string) {
  const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const key = JSON.parse(json) as { client_email?: string; private_key?: string };
  if (!key.client_email || !key.private_key) {
    throw new Error('GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON must contain client_email and private_key');
  }
  return new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: ['https://www.googleapis.com/auth/drive'] });
}
