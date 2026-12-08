import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AppPlatform } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const APP_PLATFORMS = ['ios', 'android'] as const;
const IOS_APP_ID = process.env.APP_STORE_APP_ID || '6843497085';
const IOS_BUNDLE_ID = process.env.APP_STORE_BUNDLE_ID || 'edu.pos';
const ANDROID_PACKAGE = process.env.GOOGLE_PLAY_PACKAGE || 'edu.pos';
const DEFAULT_STORE_URL: Record<AppPlatform, string> = {
  ios: `https://apps.apple.com/app/id${IOS_APP_ID}`,
  android: `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`,
};
const VERSION = /^\d{1,4}(\.\d{1,4}){0,3}$/;
/** Версии идут счётчиком из трёх цифр: 2.0.1 … 2.0.9 → 2.1.0 … 2.9.9 → 3.0.0. */
const RELEASE_VERSION = /^[1-9]\d?\.\d\.\d$/;
const STORE_CACHE_MS = 60 * 60 * 1000;

/** 2.0.10 > 2.0.9; недостающие части считаются нулями (2.1 == 2.1.0). */
export function compareVersions(left: string, right: string) {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

type StoreInfo = { version: string; url: string | null; notes: string | null; checkedAt: string } | null;

@Injectable()
export class AppReleaseService {
  private readonly logger = new Logger(AppReleaseService.name);
  private appStore: { at: number; info: StoreInfo } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** То, что видит приложение: последняя и минимальная версия, ссылка на стор и «что нового». */
  async current(platform: AppPlatform) {
    const row = await this.prisma.appRelease.findUnique({ where: { platform } });
    let latestVersion = row?.latestVersion ?? null;
    let notes = row?.notes ?? null;
    let storeUrl = row?.storeUrl || DEFAULT_STORE_URL[platform];
    if (platform === 'ios') {
      // Вышедшую в App Store версию узнаём сами, чтобы не ждать, пока её впишут в панель.
      const store = await this.appStoreInfo();
      if (store && (!latestVersion || compareVersions(store.version, latestVersion) > 0)) {
        latestVersion = store.version;
        notes = store.notes ?? notes;
        if (!row?.storeUrl && store.url) storeUrl = store.url;
      }
    }
    return { platform, latestVersion, minVersion: row?.minVersion ?? null, storeUrl, notes };
  }

  async list() {
    const rows = await this.prisma.appRelease.findMany();
    const byPlatform = new Map(rows.map((row) => [row.platform, row]));
    const appStore = await this.appStoreInfo();
    return APP_PLATFORMS.map((platform) => {
      const row = byPlatform.get(platform);
      return {
        platform,
        latestVersion: row?.latestVersion ?? null,
        minVersion: row?.minVersion ?? null,
        storeUrl: row?.storeUrl ?? null,
        notes: row?.notes ?? null,
        updatedAt: row?.updatedAt ?? null,
        updatedBy: row?.updatedBy ?? null,
        defaultStoreUrl: DEFAULT_STORE_URL[platform],
        store: platform === 'ios' ? appStore : null,
      };
    });
  }

  async update(platform: AppPlatform, input: { latestVersion?: string | null; minVersion?: string | null; storeUrl?: string | null; notes?: string | null }, by: string) {
    const clean = (value?: string | null) => value?.trim() || null;
    const latestVersion = clean(input.latestVersion);
    const minVersion = clean(input.minVersion);
    const storeUrl = clean(input.storeUrl);
    const notes = clean(input.notes);
    for (const [label, value] of [['Последняя версия', latestVersion], ['Минимальная версия', minVersion]] as const) {
      if (value && !RELEASE_VERSION.test(value)) {
        throw new BadRequestException(`${label}: три цифры через точку, например 2.0.1 (после 2.0.9 идёт 2.1.0, после 2.9.9 — 3.0.0)`);
      }
    }
    if (latestVersion && minVersion && compareVersions(minVersion, latestVersion) > 0) {
      throw new BadRequestException('Минимальная версия не может быть выше последней');
    }
    if (storeUrl && !/^https:\/\/\S+$/.test(storeUrl)) throw new BadRequestException('Ссылка на стор должна начинаться с https://');
    const data = { latestVersion, minVersion, storeUrl, notes, updatedBy: by };
    await this.prisma.appRelease.upsert({ where: { platform }, create: { platform, ...data }, update: data });
    return (await this.list()).find((row) => row.platform === platform);
  }

  private async appStoreInfo(): Promise<StoreInfo> {
    if (this.appStore && Date.now() - this.appStore.at < STORE_CACHE_MS) return this.appStore.info;
    let info: StoreInfo = null;
    const countries = (process.env.APP_STORE_COUNTRIES || 'kg,us').split(',').map((code) => code.trim()).filter(Boolean);
    for (const country of countries) {
      try {
        const response = await fetch(`https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(IOS_BUNDLE_ID)}&country=${encodeURIComponent(country)}`,
          { signal: AbortSignal.timeout(5000) });
        if (!response.ok) continue;
        const body = await response.json() as { results?: { version?: string; trackViewUrl?: string; releaseNotes?: string }[] };
        const app = body.results?.[0];
        if (app?.version && VERSION.test(app.version)) {
          info = { version: app.version, url: app.trackViewUrl ?? null, notes: app.releaseNotes ?? null, checkedAt: new Date().toISOString() };
          break;
        }
      } catch (error) {
        this.logger.warn(`App Store lookup (${country}) failed: ${(error as Error).message}`);
      }
    }
    // Неудачу кэшируем на 10 минут, чтобы не дёргать Apple на каждый запуск приложения.
    this.appStore = { at: info ? Date.now() : Date.now() - STORE_CACHE_MS + 10 * 60 * 1000, info };
    return info;
  }
}
