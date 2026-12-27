import React from 'react';
import type { StatisticsView } from '@/navigation/adminWorkspaceNavigation';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import type { ReportPeriodPreset } from './reportPeriod';
import { resolveStatsPeriod, type StatsPeriodChoice } from './statsPeriod';

/** The product «Товары» is narrowed to (PWA statsProductId/statsProductName), opened from ABC. */
export type StatsProductFocus = { id: string; name: string };

type StatsContext = {
  choice: StatsPeriodChoice;
  setChoice: (choice: StatsPeriodChoice) => void;
  product: StatsProductFocus | null;
  clearProduct: () => void;
  openProduct: (product: StatsProductFocus, range: { from: string | null; to: string }) => void;
  /** «Расходы» over the same period, from the overview; the page's own default is another one. */
  openExpenses: (period: StatsPeriodChoice) => void;
};

const Context = React.createContext<StatsContext | null>(null);

/**
 * Keeps the statistics period while the reports are switched (PWA setStatsView carries statsPeriod/From/To) and
 * forgets it when «Статистика» is left. The ABC drill-down opens «Товары» for one product over ABC's period.
 */
export function StatisticsPeriodProvider({ view, onView, children }: {
  view: StatisticsView; onView: (view: StatisticsView) => void; children: React.ReactNode;
}) {
  const [choice, setChoice] = React.useState<StatsPeriodChoice>({});
  const [product, setProduct] = React.useState<StatsProductFocus | null>(null);
  // Another report drops the product, as the PWA's report links leave statsProductId out.
  React.useEffect(() => { if (view !== 'products') setProduct(null); }, [view]);
  const onViewRef = React.useRef(onView);
  onViewRef.current = onView;
  const value = React.useMemo<StatsContext>(() => ({
    choice, setChoice, product,
    clearProduct: () => setProduct(null),
    openProduct: (next, range) => {
      setChoice(range.from ? { preset: 'custom', from: range.from, to: range.to } : { preset: 'all' });
      setProduct(next);
      onViewRef.current('products');
    },
    openExpenses: (period) => {
      setChoice(period);
      onViewRef.current('expenses');
    },
  }), [choice, product]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/**
 * PWA useListPeriod('stats', defaultPreset, …): the shared period, or the report's own default when nothing was
 * chosen. Outside the provider the period is the screen's own.
 */
export function useStatsPeriod(defaultPreset: ReportPeriodPreset, defaultFrom?: (today: string) => string) {
  const shared = React.useContext(Context);
  const [local, setLocal] = React.useState<StatsPeriodChoice>({});
  const today = React.useMemo(() => warehouseLocalTime().date, []);
  const choice = shared ? shared.choice : local;
  const set = shared ? shared.setChoice : setLocal;
  const { preset, range } = resolveStatsPeriod(choice, defaultPreset, today, defaultFrom);
  return {
    preset, range, today,
    onPreset: (next: Exclude<ReportPeriodPreset, 'custom'>) => set({ preset: next }),
    onRange: (from: string, to: string) => set({ preset: 'custom', from, to }),
  };
}

/** The links between the reports: ABC to «Товары» of one product, the overview to «Расходы»; null outside the statistics section. */
export function useStatsProduct() {
  return React.useContext(Context);
}
