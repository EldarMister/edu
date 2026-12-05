import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useLocale, type Locale } from '@/store/locale';
import { useT } from '@/lib/i18n';
import { homeForUser } from '@/lib/workspaces';
import {
  LOGIN_COUNTRIES, formatLoginPhone, loginPhoneValue, parseLoginPhone, type LoginCountry,
} from '@/lib/loginPhone';
import { Spinner } from '@/components/Spinner';
import { BrandLogo } from '@/components/BrandLogo';
import { AppVersion } from '@/components/AppVersion';
import { CountryFlag } from '@/components/CountryFlag';
import { Modal } from '@/components/Modal';
import type { LoginResponse } from '@/types';
import './login.css';

// Each language in its own name, as the picker shows it.
const LANGUAGES: { key: Locale; label: string }[] = [
  { key: 'ru', label: 'Русский' },
  { key: 'ky', label: 'Кыргызча' },
];

// The consent line around the link; the words go in a different order in Kyrgyz.
const CONSENT: Record<Locale, { before: string; link: string; after: string }> = {
  ru: { before: 'Нажимая «Войти», вы соглашаетесь с ', link: 'Политикой конфиденциальности', after: '' },
  ky: { before: '«Кирүү» баскычын басуу менен сиз ', link: 'Купуялык саясатына', after: ' макул болосуз' },
};

/**
 * Sign-in, the same screen as the mobile app: the phone with its country (Kyrgyzstan or Russia) and the
 * password on a card at the top, the consent line and the language at the bottom, the button under them.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuth((s) => s.setSession);
  const { locale, setLocale } = useLocale();
  const t = useT();
  const formId = useId();
  const passwordRef = useRef<HTMLInputElement>(null);

  const [country, setCountry] = useState<LoginCountry>(LOGIN_COUNTRIES[0]);
  const [digits, setDigits] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [countriesOpen, setCountriesOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [languagesOpen, setLanguagesOpen] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    if (!digits) {
      setError('Укажите номер телефона');
      return;
    }
    if (!password) {
      setError('Введите пароль');
      passwordRef.current?.focus();
      return;
    }
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post<LoginResponse>('/auth/login', { phone: loginPhoneValue(digits, country), password });
      setSession(data);
      navigate(homeForUser(data.user), { replace: true });
    } catch (err) {
      setError(apiError(err));
    } finally {
      setLoading(false);
    }
  }

  function onPhone(text: string) {
    const next = parseLoginPhone(text, country);
    if (next.country.id !== country.id) setCountry(next.country);
    setDigits(next.digits);
  }

  function pickCountry(next: LoginCountry) {
    setCountry(next);
    setDigits((current) => current.slice(0, next.digits));
    setCountriesOpen(false);
  }

  const consent = CONSENT[locale] ?? CONSENT.ru;
  const language = LANGUAGES.find((item) => item.key === locale) ?? LANGUAGES[0];

  return (
    <div className="login-page flex flex-col sm:items-center sm:justify-center sm:gap-4 sm:py-10">
      <div className="login-card flex justify-center rounded-b-[28px] px-5 pb-5 pt-11 sm:w-full sm:max-w-[480px] sm:rounded-[28px] sm:pt-10">
        <form id={formId} onSubmit={onSubmit} noValidate className="flex w-full max-w-[440px] flex-col gap-3.5">
          <BrandLogo size="login" className="mx-auto mb-2.5" />
          <h1 className="mb-3.5 px-2 text-center text-[27px] font-bold leading-[34px] tracking-[-0.3px] text-text-primary">
            {t('Введите номер телефона и пароль')}
          </h1>

          <div className="login-field flex h-[62px] items-stretch overflow-hidden rounded-2xl">
            <button
              type="button"
              className="flex shrink-0 items-center gap-2 pl-4 pr-3"
              onClick={() => setCountriesOpen(true)}
              aria-label={t('Код страны')}
              aria-haspopup="dialog"
              disabled={loading}
            >
              <CountryFlag country={country.id} />
              <span className="text-[17px] font-medium text-text-primary">{country.code}</span>
              <Chevron className="text-text-light" />
            </button>
            <span className="login-divider w-0.5 shrink-0" aria-hidden="true" />
            <input
              name="phone"
              className="flex-1 px-3.5"
              type="tel"
              inputMode="tel"
              autoComplete="username"
              aria-label={t('Номер телефона')}
              placeholder={country.mask}
              value={formatLoginPhone(digits, country)}
              onChange={(e) => onPhone(e.target.value)}
              disabled={loading}
            />
          </div>

          <div className="login-field flex h-[62px] items-stretch overflow-hidden rounded-2xl">
            <input
              ref={passwordRef}
              name="password"
              className="flex-1 pl-[18px] pr-2"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              aria-label={t('Пароль')}
              placeholder={t('Пароль')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="flex w-14 shrink-0 items-center justify-center text-text-light hover:text-text-secondary"
              aria-label={t(showPassword ? 'Скрыть пароль' : 'Показать пароль')}
            >
              {showPassword ? <EyeOff /> : <Eye />}
            </button>
          </div>

          {error && <p role="alert" className="px-1 text-sm text-danger">{t(error)}</p>}

          <button
            type="button"
            className="login-fill mx-auto mt-2 min-h-[50px] rounded-full px-[26px] text-base font-semibold text-text-secondary"
            onClick={() => setForgotOpen(true)}
          >
            {t('Забыли пароль?')}
          </button>
        </form>
      </div>

      <div className="flex flex-1 flex-col items-center justify-end gap-3.5 px-7 pb-3.5 pt-7 sm:flex-none sm:pb-0 sm:pt-2">
        <p className="max-w-[360px] text-center text-[13px] leading-[19px] text-text-muted">
          {consent.before}
          <a className="text-text-primary underline" href="/privacy.html" target="_blank" rel="noopener">{consent.link}</a>
          {consent.after}
        </p>
        <LanguageButton current={language} open={languagesOpen} onToggle={setLanguagesOpen}
          onPick={(next) => { setLocale(next); setLanguagesOpen(false); }} />
        <AppVersion />
      </div>

      <div className="login-card sticky bottom-0 flex justify-center rounded-t-[28px] px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 sm:static sm:w-full sm:max-w-[480px] sm:rounded-[28px] sm:pb-4">
        <button
          type="submit"
          form={formId}
          className="flex h-14 w-full max-w-[440px] items-center justify-center rounded-full bg-primary text-[17px] font-semibold text-white hover:bg-primary-hover disabled:opacity-80"
          disabled={loading}
        >
          {loading ? <Spinner /> : t('Войти')}
        </button>
      </div>

      <Modal open={countriesOpen} onClose={() => setCountriesOpen(false)} title={t('Выберите страну')} bottomSheet>
        <div className="flex flex-col gap-2.5 pb-2">
          {LOGIN_COUNTRIES.map((item) => {
            const active = item.id === country.id;
            return (
              <button
                key={item.id}
                type="button"
                className="login-fill flex h-[60px] items-center gap-3 rounded-2xl px-4 text-left"
                aria-pressed={active}
                onClick={() => pickCountry(item)}
              >
                <CountryFlag country={item.id} width={27} />
                <span className="flex-1 text-base font-medium text-text-primary">{t(item.name)}</span>
                <span className="text-base text-text-muted">{item.code}</span>
                <span className="flex w-[22px] justify-end text-primary">{active ? <Check /> : null}</span>
              </button>
            );
          })}
        </div>
      </Modal>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title={t('Забыли пароль?')}
        bottomSheet
        footer={(
          <button type="button" className="h-14 w-full rounded-full bg-primary text-[17px] font-semibold text-white hover:bg-primary-hover"
            onClick={() => setForgotOpen(false)}>
            {t('Понятно')}
          </button>
        )}
      >
        <div className="flex flex-col gap-3 pb-2 text-[15px] leading-[22px] text-text-secondary">
          <p>{t('Пароль сотрудника задаёт владелец или администратор заведения в разделе «Сотрудники». Попросите его установить новый пароль и войдите с ним.')}</p>
          <p>{t('Если вы владелец заведения, обратитесь в поддержку edupos.')}</p>
          <a className="self-start py-2 font-semibold text-primary" href="/support.html" target="_blank" rel="noopener">
            {t('Открыть страницу поддержки')}
          </a>
        </div>
      </Modal>
    </div>
  );
}

/** The language at the bottom of the screen; its list opens upwards over the consent line. */
function LanguageButton({ current, open, onToggle, onPick }: {
  current: { key: Locale; label: string };
  open: boolean;
  onToggle: (open: boolean) => void;
  onPick: (locale: Locale) => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onToggle(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onToggle(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, onToggle]);
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="flex min-h-[44px] items-center gap-2.5 px-3 text-base font-medium text-text-primary"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('Язык')}
        onClick={() => onToggle(!open)}
      >
        <Globe />
        <span>{current.label}</span>
        <Chevron className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div role="listbox" className="login-popover absolute bottom-[calc(100%+6px)] left-1/2 z-20 w-[220px] -translate-x-1/2 rounded-2xl py-1.5">
          {LANGUAGES.map((item) => {
            const active = item.key === current.key;
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={active}
                className={`flex h-[50px] w-full items-center justify-between px-[18px] text-base ${active ? 'font-semibold text-text-primary' : 'text-text-secondary'}`}
                onClick={() => onPick(item.key)}
              >
                {item.label}
                {active ? <Check /> : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Chevron({ className = '' }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" className={`transition-transform ${className}`}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
function Globe() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
    </svg>
  );
}
function Check() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
function Eye() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function EyeOff() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.4M6.6 6.6A13.3 13.3 0 0 0 2 11s3.5 7 10 7a9 9 0 0 0 4.2-1M1 1l22 22" />
    </svg>
  );
}
