import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Spinner } from '@/components/Spinner';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';
import type { PinStaff } from '@/features/waiter/lockTerminal';
import type { LoginResponse } from '@/types';
import './terminal-lock.css';

const PIN_LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * The screen of a locked register: an employee picks their own tile and enters their PIN, and the register opens
 * under their account. The phone and the password stay one tap away.
 */
export function TerminalLockScreen({ deviceToken, onPassword }: { deviceToken: string; onPassword: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<PinStaff | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const lightTheme = useTerminalLock((s) => s.lightTheme);
  const register = useTerminalLock((s) => s.register);

  const staff = useQuery({
    queryKey: ['terminal-lock-staff', deviceToken], retry: false,
    queryFn: async () => (await api.post<PinStaff[]>('/auth/terminal/staff', { deviceToken })).data,
  });
  // The device token ran out or the cafe took every PIN away: only the password is left.
  const expired = axios.isAxiosError(staff.error) && staff.error.response?.status === 401;
  useEffect(() => {
    if (!expired) return;
    useTerminalLock.getState().clearDevice();
    onPassword();
  }, [expired, onPassword]);

  const enter = useCallback(async (employee: PinStaff, code: string) => {
    setChecking(true);
    setError('');
    try {
      const { data } = await api.post<LoginResponse & { deviceToken: string }>(
        '/auth/terminal/pin', { deviceToken, userId: employee.id, pin: code });
      const lock = useTerminalLock.getState();
      lock.setDevice(data.deviceToken);
      lock.setPinUser(data.user.id);
      useAuth.getState().setSession(data);
      navigate('/waiter', { replace: true });
    } catch (err) {
      setError(apiError(err));
      setPin('');
      setChecking(false);
    }
  }, [deviceToken, navigate]);

  const press = useCallback((digit: string) => {
    if (!selected || checking || pin.length >= PIN_LENGTH) return;
    const next = pin + digit;
    setError('');
    setPin(next);
    if (next.length === PIN_LENGTH) void enter(selected, next);
  }, [selected, checking, pin, enter]);
  const erase = useCallback(() => { if (!checking) setPin((value) => value.slice(0, -1)); }, [checking]);
  const back = useCallback(() => { setSelected(null); setPin(''); setError(''); }, []);

  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === 'Backspace') erase();
      else if (event.key === 'Escape') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, press, erase, back]);

  return (
    <div className="terminal-lock" data-light={lightTheme || undefined}>
      <header className="terminal-lock-head">
        <LockIcon />
        {register && <span className="terminal-lock-register">{register.name}</span>}
        <h1>{t('Касса заблокирована')}</h1>
        <p>{selected ? t('Введите ПИН-код') : t('Выберите себя')}</p>
      </header>

      {selected ? (
        <div className="terminal-lock-pin">
          <p className="terminal-lock-name">{selected.name}</p>
          <div className="terminal-lock-dots" role="status" aria-label={`${t('Введено цифр')}: ${pin.length}`}>
            {Array.from({ length: PIN_LENGTH }, (_, index) => <span key={index} data-on={index < pin.length} />)}
          </div>
          <p className="terminal-lock-error" role="alert">{checking ? <Spinner /> : t(error)}</p>
          <div className="terminal-lock-pad">
            {KEYS.map((digit) => <button key={digit} type="button" disabled={checking} onClick={() => press(digit)}>{digit}</button>)}
            <button type="button" className="terminal-lock-pad-text" disabled={checking} onClick={back}>{t('Назад')}</button>
            <button type="button" disabled={checking} onClick={() => press('0')}>0</button>
            <button type="button" disabled={checking || !pin} aria-label={t('Стереть')} onClick={erase}>⌫</button>
          </div>
        </div>
      ) : staff.isLoading ? (
        <div className="terminal-lock-note"><Spinner /></div>
      ) : staff.isError && !expired ? (
        <div className="terminal-lock-note" role="alert">
          <p>{t(apiError(staff.error))}</p>
          <button type="button" className="terminal-lock-link" onClick={() => void staff.refetch()}>{t('Повторить')}</button>
        </div>
      ) : staff.data?.length ? (
        <div className="terminal-lock-staff">
          {staff.data.map((employee) => (
            <button key={employee.id} type="button" onClick={() => { setSelected(employee); setPin(''); setError(''); }}>
              <b>{employee.name}</b>
              {employee.positionName && <span>{t(employee.positionName)}</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="terminal-lock-note"><p>{t('Ни у кого из сотрудников кассы нет ПИН-кода. Задайте его в карточке сотрудника')}</p></div>
      )}

      <button type="button" className="terminal-lock-link" onClick={onPassword}>{t('Войти по телефону и паролю')}</button>
    </div>
  );
}

function LockIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
