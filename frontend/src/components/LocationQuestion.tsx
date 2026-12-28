import { useEffect } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { closeLocationQuestion, locationPermission, retryLocation, useLocationQuestion } from '@/lib/device-location';
import { deviceOf, locationSteps } from '@/lib/location-help';

/** Asks to switch the device's location on, and goes on by itself once it is: see `deviceLocation`. */
export function LocationQuestion() {
  const { problem, checking, triedAgain } = useLocationQuestion();
  const open = problem !== null;

  useEffect(() => closeLocationQuestion, []);

  useEffect(() => {
    if (!open) return;
    // Back from the settings: look again. The system's own question can hide the page as well, but only while we are
    // checking, and it must not start the next check.
    let left = false;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') left = !useLocationQuestion.getState().checking;
      else if (left) { left = false; void retryLocation(); }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let permission: PermissionStatus | null = null;
    let closed = false;
    const onPermission = () => { if (permission?.state === 'granted') void retryLocation(); };
    void locationPermission().then((status) => {
      if (closed) return;
      permission = status;
      permission?.addEventListener('change', onPermission);
    });
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      permission?.removeEventListener('change', onPermission);
    };
  }, [open]);

  if (!problem) return null;
  const steps = locationSteps(problem, deviceOf(navigator.userAgent, navigator.maxTouchPoints), window.location.host);
  return <ConfirmDialog danger={false} disabled={checking}
    title={problem === 'off' ? 'Включите геолокацию' : 'Разрешите доступ к геолокации'}
    action={checking ? 'Проверяем…' : problem === 'ask' ? 'Разрешить' : 'Проверить снова'}
    error={triedAgain && !checking ? 'Местоположение пока недоступно.' : undefined}
    onConfirm={() => void retryLocation()} onClose={closeLocationQuestion}>
    <p>Смену можно начать только в заведении, поэтому нужно знать, где вы находитесь.</p>
    {problem === 'ask' && <p>Нажмите «Разрешить» и согласитесь в запросе браузера.</p>}
    {steps.length > 0 && <ol className="list-decimal space-y-1.5 pl-5">{steps.map((step) => <li key={step}>{step}</li>)}</ol>}
    {problem === 'off' && <p>Геолокация уже включена? Включите Wi-Fi и подойдите ближе к окну.</p>}
  </ConfirmDialog>;
}
