/**
 * PWA hand-control/session.ts user-facing errors, mapped onto the native camera flow.
 * The bundled WebView tracker reports its own short messages; native UI shows the PWA wording.
 */
export const HAND_ERRORS = {
  permission: 'Нет доступа к камере. Разрешите камеру в настройках приложения и включите управление снова.',
  notFound: 'Камера не найдена. Управление касанием доступно.',
  busy: 'Камера занята или недоступна. Закройте использующее её приложение и повторите.',
  generic: 'Не удалось включить управление рукой. Управление касанием доступно.',
  noTrack: 'Камера не предоставила видеопоток.',
  ended: 'Поток камеры прерван. Включите управление снова.',
  loadingTimeout: 'Камера или загрузка модели не отвечают. Включите управление снова.',
  model: 'Ошибка модели управления рукой. Попробуйте снова.',
  recognitionTimeout: 'Распознавание не отвечает. Включите управление снова.',
  modelLoad: 'Не удалось загрузить модель. Проверьте подключение и повторите.',
} as const;

/** Tracker phase: before its «ready» message the camera and the model are still starting. */
export type TrackerPhase = 'loading' | 'running';

export function trackerErrorMessage(message: unknown, phase: TrackerPhase): string {
  const text = typeof message === 'string' ? message.trim() : '';
  if (text.startsWith('Нет доступа к камере')) return HAND_ERRORS.permission;
  if (text.startsWith('Камера не найдена')) return HAND_ERRORS.notFound;
  if (text.startsWith('Камера занята')) return HAND_ERRORS.busy;
  if (text.startsWith('Камера отключена')) return HAND_ERRORS.ended;
  if (text.startsWith('Камера или модель не отвечает')) return phase === 'loading' ? HAND_ERRORS.loadingTimeout : HAND_ERRORS.recognitionTimeout;
  if (text === 'Ошибка модели') return HAND_ERRORS.model;
  if (/getVideoTracks|onended/.test(text)) return HAND_ERRORS.noTrack;
  // Other tracker messages are already user-facing (WebView support) or come from the recognizer itself.
  if (/[А-Яа-яЁё]/.test(text)) return text;
  if (phase === 'running') return text ? `Не удалось распознать руку. ${text}` : HAND_ERRORS.generic;
  return text || HAND_ERRORS.generic;
}
