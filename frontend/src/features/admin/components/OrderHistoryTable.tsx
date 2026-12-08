import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { financeDateTime } from '../pages/finance/finance-format';
import { QueryState } from '../pages/warehouse/WarehouseUi';

type OrderHistoryEvent = {
  id: string;
  at: string;
  action: string;
  actor: string | null;
  detail?: string | null;
};

export function OrderHistoryTable({ orderId }: { orderId: string }) {
  const t = useT();
  const query = useQuery({
    queryKey: ['admin', 'orders', 'history', orderId],
    queryFn: async ({ signal }) => (await api.get<{ events: OrderHistoryEvent[] }>(
      `/admin/orders/${encodeURIComponent(orderId)}/history`, { signal },
    )).data.events,
  });

  return <div className="overflow-hidden rounded-xl border border-border">
    <QueryState pending={query.isPending} error={query.error}>
      {query.data?.length ? <table className="w-full text-sm">
        <caption className="sr-only">{t('История заказа')}</caption>
        <thead className="border-b border-border bg-background/50 text-xs text-text-muted"><tr>
          <th scope="col" className="w-36 px-3 py-2.5 text-left font-medium sm:w-44 sm:px-4">{t('Время')}</th>
          <th scope="col" className="px-3 py-2.5 text-left font-medium sm:px-4">{t('Действие')}</th>
        </tr></thead>
        <tbody className="divide-y divide-border">
          {query.data.map(({ id, at, action, actor, detail }) => <tr key={id} className="align-top">
            <td className="px-3 py-3 tabular-nums text-text-secondary sm:whitespace-nowrap sm:px-4">
              <time dateTime={at}>{financeDateTime(at)}</time>
            </td>
            <td className="px-3 py-3 text-text-primary [overflow-wrap:anywhere] sm:px-4">
              <span className="font-medium">{t(action)}</span>
              {detail && <span className="ml-1.5">{detail}</span>}
              {actor && <p className="mt-1 text-xs text-text-muted">{actor}</p>}
            </td>
          </tr>)}
        </tbody>
      </table> : <p className="px-4 py-5 text-sm text-text-muted">{t('В истории пока нет записей')}</p>}
    </QueryState>
    {query.isError && <button className="btn-secondary btn-md mx-4 mb-3" type="button" onClick={() => void query.refetch()}>
      {t('Повторить загрузку')}
    </button>}
  </div>;
}
