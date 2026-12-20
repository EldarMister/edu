// The «Приложения» catalog and the app pages use the hooks of the Atlas cabinet and of EDU AI themselves:
// one cache and one request per status, as PWA apps/atlas-api.ts and ai/ai-api.ts.
import { useAtlasMutations } from './atlas';

export { useAtlasStatus as useAtlasLinkStatus, type AtlasStatus as AtlasLinkStatus } from './atlas';
export { useAiStatus as useAiAppStatus, useAiAppMutations, type AiStatus as AiAppStatus, type AiPlan as AiAppPlan } from './ai';

/** Подключить Atlas ключом кафе и отключить. */
export function useAtlasLinkMutations() {
  const { connect, disconnect } = useAtlasMutations();
  return { connect, disconnect };
}

/** «660.00» → «660», «1234.5» → «1 234,5». */
export function aiNumber(value: number | string | null | undefined, digits = 2) {
  if (value == null || value === '') return '—';
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('ru-RU', { maximumFractionDigits: digits });
}
