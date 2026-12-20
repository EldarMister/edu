import { BrandLogo } from '@/components/BrandLogo';
import { useState } from 'react';
import { usePlatformAuth } from './auth';
import { PlatformLogin } from './PlatformLogin';
import { CafesPage } from './CafesPage';
import { MonitoringPage } from './MonitoringPage';
import { AppReleasesPage } from './AppReleasesPage';
import { BillingCatalogPage } from './BillingCatalogPage';
import { PlatformAiPage } from './PlatformAiPage';
import { ThemeSwitch } from '@/components/ThemeSwitch';

type Tab = 'cafes' | 'billing' | 'ai' | 'monitoring' | 'app' | 'settings';

export function PlatformApp() {
  const { token, admin, logout } = usePlatformAuth();
  const [tab, setTab] = useState<Tab>('cafes');

  if (!token) return <PlatformLogin />;

  return (
    // Страница целиком не прокручивается (body заблокирован ради кассы), поэтому панель прокручивается сама.
    <div className="h-full overflow-y-auto overscroll-contain bg-background">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          <span className="flex items-center gap-2"><BrandLogo /><span className="text-[15px] font-bold text-text-primary">Платформа</span></span>
          <nav className="flex rounded-lg bg-background p-1">
            <TabButton active={tab === 'cafes'} onClick={() => setTab('cafes')}>Кафе</TabButton>
            <TabButton active={tab === 'billing'} onClick={() => setTab('billing')}>Оплата</TabButton>
            <TabButton active={tab === 'ai'} onClick={() => setTab('ai')}>EDU AI</TabButton>
            <TabButton active={tab === 'monitoring'} onClick={() => setTab('monitoring')}>Мониторинг</TabButton>
            <TabButton active={tab === 'app'} onClick={() => setTab('app')}>Приложение</TabButton>
            <TabButton active={tab === 'settings'} onClick={() => setTab('settings')}>Настройки</TabButton>
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-text-muted sm:inline">{admin?.name}</span>
          <button type="button" onClick={logout} className="text-sm font-medium text-text-secondary hover:text-danger">
            Выйти
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5">
        {tab === 'cafes' && <CafesPage />}
        {tab === 'billing' && <BillingCatalogPage />}
        {tab === 'ai' && <PlatformAiPage />}
        {tab === 'monitoring' && <MonitoringPage />}
        {tab === 'app' && <AppReleasesPage />}
        {tab === 'settings' && <section aria-label="Внешний вид" className="card p-5"><ThemeSwitch /></section>}
      </main>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
        active ? 'bg-white text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'
      }`}
    >
      {children}
    </button>
  );
}
