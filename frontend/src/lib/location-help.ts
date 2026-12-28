/**
 * Why the browser did not tell where the device is:
 * - `ask`: it has not been allowed yet, and the browser can still show its own question;
 * - `blocked`: it is forbidden for the site, and only the person can allow it, in the settings;
 * - `off`: allowed, but the device itself does not know where it is — most often its location is switched off.
 */
export type LocationProblem = 'ask' | 'blocked' | 'off';

const PERMISSION_DENIED = 1;

/** `before`: what the previous try ended with. A question that brought no answer once is not going to appear again. */
export function locationProblem(code: number, permission: PermissionState | null, before: LocationProblem | null): LocationProblem {
  if (code !== PERMISSION_DENIED || permission === 'granted') return 'off';
  return permission === 'prompt' && before === null ? 'ask' : 'blocked';
}

type Device = 'ios' | 'android' | 'windows' | 'other';

export function deviceOf(userAgent: string, touchPoints = 0): Device {
  // An iPad calls itself a Mac.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return /Windows/.test(userAgent) ? 'windows' : 'other';
}

const IOS = [
  'Откройте «Настройки» → «Конфиденциальность и безопасность» → «Службы геолокации» и включите их.',
  'Ниже в списке выберите свой браузер (Safari) и отметьте «При использовании приложения».',
  'Вернитесь сюда. Если не помогло, закройте приложение и откройте его снова.',
];

/** What to switch on and where, in the order to do it. */
export function locationSteps(problem: LocationProblem, device: Device, site: string): string[] {
  if (problem === 'ask') return [];
  if (device === 'ios') return IOS;
  if (problem === 'blocked') return device === 'android' ? [
    'Откройте Chrome → «⋮» → «Настройки» → «Настройки сайтов» → «Геоданные».',
    `Выберите ${site} и нажмите «Разрешить».`,
    'Проверьте, что на телефоне включена геолокация, и вернитесь сюда.',
  ] : [
    'Нажмите на значок слева от адреса сайта и разрешите доступ к геоданным.',
    'Проверьте, что геолокация включена и в настройках самого компьютера.',
  ];
  if (device === 'android') return [
    'Проведите пальцем по экрану сверху вниз и включите «Геолокацию» («Местоположение»).',
    'Вернитесь сюда.',
  ];
  return device === 'windows' ? [
    'Откройте «Пуск» → «Параметры» → «Конфиденциальность и защита» → «Расположение».',
    'Включите службы определения местоположения и доступ приложений к местоположению.',
    'Вернитесь сюда.',
  ] : ['Включите геолокацию в настройках устройства и разрешите её браузеру.', 'Вернитесь сюда.'];
}
