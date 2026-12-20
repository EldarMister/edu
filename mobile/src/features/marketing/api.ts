// Port of the hooks of PWA features/admin/pages/marketing/promotions.ts («Маркетинг → Скидки и акции»).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { promotionBody, type Access, type Catalog, type Rule } from './promotionRules';

const url = '/admin/promotions';
export const promotionsKey = ['admin', 'promotions'] as const;

export function usePromotions(enabled = true) {
  return useQuery({ queryKey: promotionsKey, enabled, queryFn: async () => (await api.get<Catalog>(url)).data });
}

export type PromotionChange = { rule: Rule; id?: string } | { remove: string } | { access: Access };

export function useChangePromotion() {
  const client = useQueryClient();
  const push = useNotifications((state) => state.push);
  const t = useT();
  return useMutation({
    mutationFn: async (change: PromotionChange) => {
      if ('remove' in change) await api.delete(url + '/' + change.remove);
      else if ('access' in change) await api.put(url + '/menu-access', change);
      else if (change.id) await api.put(url + '/' + change.id, promotionBody(change.rule));
      else await api.post(url, promotionBody(change.rule));
    },
    onSuccess: async (_, change) => {
      await client.invalidateQueries({ queryKey: promotionsKey });
      push({ type: 'success', at: new Date().toISOString(),
        message: t('remove' in change ? 'Акция удалена' : 'access' in change ? 'Права сохранены' : 'Акция сохранена') });
    },
  });
}
