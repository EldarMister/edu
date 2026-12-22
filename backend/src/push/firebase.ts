import { Logger } from '@nestjs/common';
import { cert, getApps, initializeApp, ServiceAccount } from 'firebase-admin/app';
import { getMessaging, Messaging } from 'firebase-admin/messaging';

/** Firebase from its key: the JSON of a service account, as it is or in base64. Null — there is no key, or it is broken. */
export function firebaseMessaging(logger: Logger, base64?: string, json?: string, name = '[DEFAULT]'): Messaging | null {
  if (!base64 && !json) return null;
  try {
    const raw = base64 ? Buffer.from(base64, 'base64').toString('utf8') : json!;
    const parsed = JSON.parse(raw) as Record<string, string>;
    const account: ServiceAccount = {
      projectId: parsed.project_id ?? parsed.projectId,
      clientEmail: parsed.client_email ?? parsed.clientEmail,
      privateKey: (parsed.private_key ?? parsed.privateKey)?.replace(/\\n/g, '\n'),
    };
    return getMessaging(getApps().find((app) => app.name === name) ?? initializeApp({ credential: cert(account) }, name));
  } catch (err) {
    logger.error(`FCM initialization failed: ${(err as Error).message}`);
    return null;
  }
}
