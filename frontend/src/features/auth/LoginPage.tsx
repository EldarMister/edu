import { FormEvent, useCallback, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useTerminalLock, type TerminalRegister } from '@/store/terminalLock';
import { homeForUser } from '@/lib/workspaces';
import { Spinner } from '@/components/Spinner';
import { BrandLogo } from '@/components/BrandLogo';
import { AppVersion } from '@/components/AppVersion';
import type { LoginResponse } from '@/types';
import { TerminalLockScreen } from './TerminalLockScreen';

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuth((s) => s.setSession);
  const phoneId = useId();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // A register that was locked asks for a PIN first; the password stays a tap away.
  const deviceToken = useTerminalLock((s) => s.deviceToken);
  const register = useTerminalLock((s) => s.register);
  const [byPassword, setByPassword] = useState(false);
  const usePassword = useCallback(() => setByPassword(true), []);
  // A device signs in as a till with the till's login («Персонал → Кассы»), and the PIN screen of its cafe opens.
  const [byRegister, setByRegister] = useState(false);
  const [registerLogin, setRegisterLogin] = useState('');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    const loginPhone = phone.trim();
    if (!loginPhone) {
      setError('Укажите номер телефона');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post<LoginResponse>('/auth/login', { phone: loginPhone, password });
      // Entered with the password: the rule of own cash shifts is for those who take turns with a PIN.
      useTerminalLock.getState().setPinUser(null);
      setSession(data);
      navigate(homeForUser(data.user), { replace: true });
    } catch (err) {
      setError(apiError(err));
    } finally {
      setLoading(false);
    }
  }

  async function onRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    const login = registerLogin.trim().toLowerCase();
    if (!login) {
      setError('Укажите логин кассы');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post<{ deviceToken: string; register: TerminalRegister }>(
        '/auth/terminal/register', { login, password });
      const lock = useTerminalLock.getState();
      lock.setRegister(data.register);
      lock.setDevice(data.deviceToken);
      setPassword('');
      setByRegister(false);
      setByPassword(false);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setLoading(false);
    }
  }

  if (deviceToken && !byPassword) return <TerminalLockScreen deviceToken={deviceToken} onPassword={usePassword} />;

  const switchMode = (next: boolean) => {
    setByRegister(next);
    setError('');
    setPassword('');
  };
  const passwordField = <div>
    <label className="mb-1.5 block text-sm font-medium text-text-secondary">{byRegister ? 'Пароль кассы' : 'Пароль'}</label>
    <div className="relative">
      <input
        className="input pr-11"
        type={showPassword ? 'text' : 'password'}
        autoComplete={byRegister ? 'off' : 'current-password'}
        placeholder="Введите пароль"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      <button
        type="button"
        onClick={() => setShowPassword((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-text-light hover:text-text-secondary"
        tabIndex={-1}
        aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
      >
        {showPassword ? <EyeOff /> : <Eye />}
      </button>
    </div>
  </div>;
  const boundRegister = register && <p className="text-center text-xs leading-5 text-text-muted">
    Это устройство — «{register.name}».{' '}
    <button type="button" className="font-medium text-primary hover:underline"
      onClick={() => useTerminalLock.getState().setRegister(null)}>Отвязать</button>
  </p>;

  if (byRegister) return (
    <div className="flex min-h-full flex-col items-center justify-center bg-background px-4">
      <div className="mb-8 text-center">
        <BrandLogo size="login" className="mx-auto" />
        <p className="mt-1 text-sm text-text-muted">Система управления рестораном</p>
      </div>
      <div className="card w-full max-w-[400px] p-7 sm:p-8">
        <div className="mb-6 text-center">
          <h2 className="text-xl font-semibold text-text-primary">Вход для кассы</h2>
          <p className="mt-1 text-sm text-text-muted">Логин и пароль кассы задаёт владелец в «Персонал → Кассы»</p>
        </div>
        <form onSubmit={onRegisterSubmit} className="space-y-4">
          <div>
            <label htmlFor={phoneId} className="mb-1.5 block text-sm font-medium text-text-secondary">Логин кассы</label>
            <input id={phoneId} name="register-login" className="input" autoComplete="off" autoCapitalize="none" spellCheck={false}
              value={registerLogin} onChange={(e) => setRegisterLogin(e.target.value)} disabled={loading} required />
          </div>
          {passwordField}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" className="btn-primary btn-lg w-full font-semibold" disabled={loading}>
            {loading ? <Spinner /> : 'Войти'}
          </button>
          <button type="button" className="btn-secondary btn-lg w-full" disabled={loading} onClick={() => switchMode(false)}>
            Войти по телефону
          </button>
          {boundRegister}
        </form>
      </div>
      <AppVersion className="mt-6" />
    </div>
  );

  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-background px-4">
      {/* Логотип */}
      <div className="mb-8 text-center">
        <BrandLogo size="login" className="mx-auto" />
        <p className="mt-1 text-sm text-text-muted">Система управления рестораном</p>
      </div>

      {/* Карточка входа */}
      <div className="card w-full max-w-[400px] p-7 sm:p-8">
        <div className="mb-6 text-center">
          <h2 className="text-xl font-semibold text-text-primary">Вход в систему</h2>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor={phoneId} className="mb-1.5 block text-sm font-medium text-text-secondary">
              Номер телефона
            </label>
            <input
              id={phoneId}
              name="phone"
              className="input"
              type="tel"
              autoComplete="username"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={loading}
              required
            />
          </div>

          {passwordField}

          {error && <p role="alert" className="text-sm text-danger">{error}</p>}

          <button type="submit" className="btn-primary btn-lg w-full font-semibold" disabled={loading}>
            {loading ? <Spinner /> : 'Войти'}
          </button>

          {deviceToken && <button type="button" className="btn-secondary btn-lg w-full" onClick={() => setByPassword(false)}>
            Войти по ПИН-коду
          </button>}
          <button type="button" className="btn-secondary btn-lg w-full" disabled={loading} onClick={() => switchMode(true)}>
            Вход для кассы
          </button>
          {boundRegister}

          <p className="text-center text-xs leading-5 text-text-muted">
            Нажимая «Войти», вы соглашаетесь с{' '}
            <a
              className="font-medium text-primary hover:underline"
              href="/privacy.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              политикой конфиденциальности
            </a>
          </p>
        </form>
      </div>

      <AppVersion className="mt-6" />
    </div>
  );
}

function Eye() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function EyeOff() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.4M6.6 6.6A13.3 13.3 0 0 0 2 11s3.5 7 10 7a9 9 0 0 0 4.2-1M1 1l22 22" />
    </svg>
  );
}
