import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Toggle } from '@/components/Toggle';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { Modal } from '@/components/Modal';
import { useT } from '@/lib/i18n';
import { kitchenVoice } from '@/services/kitchenVoice';
import { waiterVoice } from '@/services/waiterVoice';
import {
  KITCHEN_SPEAKERS,
  KITCHEN_SPEECH_RATES,
  getKitchenVoiceSettings,
  getWaiterVoiceSettings,
  saveKitchenVoiceSettings,
  saveWaiterVoiceSettings,
  subscribeKitchenVoiceSettings,
  type KitchenSpeechRate,
  type KitchenVoiceSettings as KitchenVoiceSettingsType,
} from '@/services/kitchenVoiceSettings';
import { KITCHEN_VOICE_TEST_SCENARIOS, WAITER_VOICE_TEST_SCENARIOS } from '@/services/kitchenVoiceScenarios';
import { WorkShiftSettingsCard } from '@/features/settings/WorkShiftBanner';
import { KitchenTapFeedbackSetting } from './KitchenTapFeedback';
import { Choice } from '@/features/waiter/pos/PosParts';
import { useAuth } from '@/store/auth';
import { disconnectSocket } from '@/lib/socket';

/** Leaving the station is in its settings: on the bar of the screen it is too easy to touch while cooking. */
export function KitchenLogoutButton() {
  const logout = useAuth((state) => state.logout);
  return (
    <button type="button" className="btn-secondary btn-lg w-full gap-2 text-danger hover:bg-danger/5"
      onClick={() => { disconnectSocket(); logout(); }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="M16 17l5-5-5-5M21 12H9" />
      </svg>
      Выйти
    </button>
  );
}

export function KitchenVoiceSettings({ handControl }: { handControl?: ReactNode }) {
  return <VoiceSettings handControl={handControl} />;
}

export function WaiterVoiceSettings({ userId, triggerClassName }: { userId: string; triggerClassName?: string }) {
  return <VoiceSettings key={userId} waiterId={userId} triggerClassName={triggerClassName} />;
}

function VoiceSettings({ handControl, waiterId, triggerClassName }: { handControl?: ReactNode; waiterId?: string; triggerClassName?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<KitchenVoiceSettingsType>(() =>
    waiterId ? getWaiterVoiceSettings(waiterId) : getKitchenVoiceSettings(),
  );
  const [testing, setTesting] = useState(false);
  const [waiterScenarioIndex, setWaiterScenarioIndex] = useState(0);
  const [testMessage, setTestMessage] = useState('');
  const title = t('Настройки озвучки');
  useEffect(() => {
    if (!waiterId) return subscribeKitchenVoiceSettings(setSettings);
  }, [waiterId]);

  function patch(next: Partial<KitchenVoiceSettingsType>) {
    setSettings(waiterId ? saveWaiterVoiceSettings(waiterId, next) : saveKitchenVoiceSettings(next));
    if (waiterId && next.voiceEnabled === false) waiterVoice.stop();
    setTestMessage('');
  }

  async function testVoice() {
    setTesting(true);
    setTestMessage('');
    const scenario = waiterId ? WAITER_VOICE_TEST_SCENARIOS[waiterScenarioIndex] : KITCHEN_VOICE_TEST_SCENARIOS[
      Math.floor(Math.random() * KITCHEN_VOICE_TEST_SCENARIOS.length)
    ];
    try {
      await kitchenVoice.testScenario(scenario, settings);
      if (waiterId) setWaiterScenarioIndex((index) => (index + 1) % WAITER_VOICE_TEST_SCENARIOS.length);
      setTestMessage('Тест озвучки завершён');
    } catch (err) {
      console.error('[kitchen-tts] тест озвучки не удался:', err);
      setTestMessage('Не удалось воспроизвести тест');
    } finally {
      setTesting(false);
    }
  }

  const controls = (
    <>
      <Section>
        <p className="mb-3 font-semibold text-text-primary">{t('Голос')}</p>
        <div className="grid grid-cols-3 gap-1.5">
          {KITCHEN_SPEAKERS.map((speaker) => (
            <button
              key={speaker.value}
              type="button"
              aria-pressed={settings.speaker === speaker.value}
              onClick={() => patch({ speaker: speaker.value })}
              className={`flex w-full items-center gap-1.5 rounded-lg px-1 py-2 text-left transition-colors ${
                settings.speaker === speaker.value
                  ? 'bg-primary/10 text-primary'
                  : 'text-text-secondary hover:bg-background'
              }`}
            >
              <Radio checked={settings.speaker === speaker.value} />
              <span className="font-medium">{speaker.label}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section>
        <div className={waiterId ? undefined : 'grid gap-x-8 sm:grid-cols-2'}>
          <SettingRow
            label={t(waiterId ? 'Звук уведомлений' : 'Уведомления')}
            checked={settings.notificationsEnabled}
            onChange={(value) => patch({ notificationsEnabled: value })}
          />
          <SettingRow
            label={t('Голосовая озвучка')}
            checked={settings.voiceEnabled}
            onChange={(value) => patch({ voiceEnabled: value })}
          />
        </div>
      </Section>

      <Section>
        <p className="mb-3 font-semibold text-text-primary">{t('Скорость озвучки')}</p>
        <SpeedSlider
          rates={KITCHEN_SPEECH_RATES}
          value={settings.speechRate}
          onChange={(rate) => patch({ speechRate: rate })}
        />
      </Section>
    </>
  );

  const preview = (
    <>
        <button
          type="button"
          onClick={testVoice}
          disabled={testing}
          className="inline-flex w-full items-center justify-center rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t(testing ? 'Тестируем...' : 'Тестировать')}
        </button>
        {testMessage && (
          <p role="status" className={`mt-2 text-center text-xs ${testMessage.includes('Не удалось') ? 'text-danger' : 'text-success'}`}>
            {t(testMessage)}
          </p>
        )}
    </>
  );

  if (!waiterId) {
    return <div className="mx-auto grid w-full max-w-6xl items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-6">
      <div className="min-w-0 space-y-4">
        <WorkShiftSettingsCard />
        {handControl && <section aria-label="Управление рукой" className="card px-4 py-3 sm:px-6">{handControl}</section>}
        <section aria-label="Внешний вид" className="card px-4 py-3 sm:px-6"><ThemeSwitch /></section>
        <KitchenTapFeedbackSetting />
        <KitchenLogoutButton />
      </div>
      <section aria-label="Озвучка" className="card min-w-0 px-4 py-4 sm:px-6">
        <h2 className="text-base font-semibold">Озвучка</h2>
        {controls}
        <Section>{preview}</Section>
      </section>
    </div>;
  }

  return (
    <div className={triggerClassName ? 'contents' : 'relative'}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={triggerClassName ?? `inline-flex shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
          open
            ? 'border-primary bg-primary/5 text-primary'
            : 'border-primary bg-white text-primary hover:bg-primary/5'
        }`}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <SpeakerIcon />
        {title}
      </button>

      {document.documentElement.hasAttribute('data-pos')
        ? <Modal open={open} kind="screen" manageFocus onClose={() => setOpen(false)} title={title} panelClassName="max-w-xl" footer={<>
          <button type="button" className="btn-primary btn-lg w-full" disabled={testing} onClick={testVoice}>{t(testing ? 'Тестируем...' : 'Тестировать')}</button>
          {testMessage && <p role="status" className={`mt-2 text-center text-sm ${testMessage.includes('Не удалось') ? 'text-danger' : 'text-success'}`}>{t(testMessage)}</p>}
        </>}>
          <TillVoiceChoices settings={settings} onChange={patch} />
        </Modal>
        : <Modal open={open} onClose={() => setOpen(false)} title={title} kind="sheet" everywhere panelClassName="max-w-xl" footer={preview}>
          {controls}
        </Modal>}
    </div>
  );
}

const SPEED_TILES = KITCHEN_SPEECH_RATES.map((rate) => ({ value: rate, label: `${rate.toFixed(1)}x` }));

/** The same settings in the tiles of the till, as in the cashier's profile (pos/PosProfile.tsx). */
function TillVoiceChoices({ settings, onChange }: { settings: KitchenVoiceSettingsType; onChange: (next: Partial<KitchenVoiceSettingsType>) => void }) {
  const t = useT();
  const part = (label: string, choice: ReactNode) => <section className="space-y-2"><h4 className="pos-menu-group">{t(label)}</h4>{choice}</section>;
  const turn = (label: string, on: boolean, onLabel: string, offLabel: string, set: (value: boolean) => void) => part(label,
    <Choice label={label} value={on ? 'on' : 'off'} onChange={(value) => set(value === 'on')} options={[{ value: 'on', label: onLabel }, { value: 'off', label: offLabel }]} />);
  return <div className="space-y-4 py-2">
    {part('Голос', <Choice label="Голос" value={settings.speaker} options={KITCHEN_SPEAKERS} onChange={(speaker) => onChange({ speaker })} />)}
    {part('Скорость озвучки', <Choice label="Скорость озвучки" value={settings.speechRate} options={SPEED_TILES} onChange={(speechRate) => onChange({ speechRate })} />)}
    <div className="grid grid-cols-2 gap-[10px]">
      {turn('Звук уведомлений', settings.notificationsEnabled, 'Включён', 'Выключен', (notificationsEnabled) => onChange({ notificationsEnabled }))}
      {turn('Голосовая озвучка', settings.voiceEnabled, 'Включена', 'Выключена', (voiceEnabled) => onChange({ voiceEnabled }))}
    </div>
  </div>;
}

function Section({ children }: { children: React.ReactNode }) {
  return <div className="mt-4 border-t border-border pt-4">{children}</div>;
}

/** Дискретный ползунок скорости озвучки: остановки распределены равномерно по индексу,
 *  поддерживает тап/перетаскивание/стрелки. Значение выбирается из переданных rates. */
function SpeedSlider({
  rates,
  value,
  onChange,
}: {
  rates: KitchenSpeechRate[];
  value: KitchenSpeechRate;
  onChange: (rate: KitchenSpeechRate) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const dotRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const previous = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const n = rates.length;
  const index = Math.max(0, rates.indexOf(value));
  const posOf = (i: number) => (n > 1 ? (i / (n - 1)) * 100 : 0);
  const pct = posOf(index);

  // Each new stop: the thumb squashes in the travel direction and bounces, and the stops it lit up flash.
  useEffect(() => {
    const from = previous.current;
    previous.current = index;
    if (from === null || from === index || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const direction = index > from ? 1 : -1;
    thumbRef.current?.animate([
      { transform: `translateX(${-6 * direction}px) scale(1.35, 0.78)` },
      { transform: `translateX(${2 * direction}px) scale(0.9, 1.14)`, offset: 0.45 },
      { transform: 'scale(1.05, 0.97)', offset: 0.75 },
      { transform: 'none' },
    ], { duration: 460, easing: 'cubic-bezier(.3,.7,.4,1)' });
    const low = Math.min(from, index);
    const high = Math.max(from, index);
    for (let i = low; i <= high; i++) {
      dotRefs.current[i]?.animate([
        { transform: 'scale(1)' },
        { transform: 'scale(2.1)', offset: 0.4 },
        { transform: 'scale(1)' },
      ], { duration: 380, delay: Math.abs(i - from) * 45, easing: 'ease-out' });
    }
  }, [index]);

  const setFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const next = rates[Math.round(ratio * (n - 1))];
    if (next !== value) onChange(next);
  };

  return (
    <div className="select-none px-2.5">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-valuemin={rates[0]}
        aria-valuemax={rates[n - 1]}
        aria-valuenow={value}
        aria-label="Скорость озвучки"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          setFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons !== 0) setFromClientX(e.clientX);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onLostPointerCapture={() => setDragging(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' && index > 0) onChange(rates[index - 1]);
          if (e.key === 'ArrowRight' && index < n - 1) onChange(rates[index + 1]);
        }}
        className="relative flex h-7 cursor-pointer touch-none items-center outline-none"
      >
        <div className="absolute inset-x-0 h-1.5 rounded-full bg-background" />
        <div className="absolute h-1.5 rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.34,1.56,.64,1)]"
          style={{ width: `${pct}%` }} />
        {rates.map((r, i) => (
          <span key={r} className="absolute -translate-x-1/2" style={{ left: `${posOf(i)}%` }}>
            <span ref={(node) => { dotRefs.current[i] = node; }}
              className={`block h-2 w-2 rounded-full motion-safe:transition-colors motion-safe:duration-300 ${i <= index ? 'bg-primary' : 'bg-slate-300'}`} />
          </span>
        ))}
        <span className="absolute -translate-x-1/2 motion-safe:transition-[left] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.34,1.56,.64,1)]"
          style={{ left: `${pct}%` }}>
          {/* Value bubble while the thumb is held. */}
          <span aria-hidden="true"
            className={`pointer-events-none absolute bottom-full left-1/2 mb-2.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white shadow-md motion-safe:transition-all motion-safe:duration-200 ${
              dragging ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-1.5 scale-75 opacity-0'}`}>
            {value.toFixed(1)}x
          </span>
          <span className={`block rounded-full motion-safe:transition-all motion-safe:duration-200 ${dragging ? 'scale-[1.3] shadow-[0_0_0_7px_rgb(var(--edu-primary)/0.18)]' : 'shadow-sm'}`}>
            <span ref={thumbRef} className="block h-5 w-5 rounded-full border-2 border-primary bg-white" />
          </span>
        </span>
      </div>
      <div className="relative mt-2 h-4">
        {rates.map((r, i) => (
          <button
            key={r}
            type="button"
            onClick={() => onChange(r)}
            className={`absolute -translate-x-1/2 text-xs font-semibold motion-safe:transition-all motion-safe:duration-300 ${
              r === value ? 'scale-[1.15] text-primary' : 'text-text-muted hover:text-text-secondary'
            }`}
            style={{ left: `${posOf(i)}%` }}
          >
            {r.toFixed(1)}x
          </button>
        ))}
      </div>
    </div>
  );
}

function SettingRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="font-medium text-text-primary">{label}</span>
      <Toggle checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  );
}

function Radio({ checked }: { checked: boolean }) {
  return (
    <span
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
        checked ? 'border-primary' : 'border-slate-300'
      }`}
    >
      {checked && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
    </span>
  );
}

function SpeakerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}
