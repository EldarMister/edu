import type { OnboardingStepId } from './model';

export type OnboardingStepContent = {
  id: OnboardingStepId;
  icon: 'bell' | 'microphone' | 'battery';
  /** Name of the setting in the card. */
  setting: string;
  /** Russian line breaks follow the reference; translations wrap on their own. */
  title: readonly string[];
  text: readonly string[];
  action: string;
  /** The switch in the picture shows the state the step asks for. */
  switchOn: boolean;
};

export const ONBOARDING_CONTENT: Record<OnboardingStepId, OnboardingStepContent> = {
  notifications: {
    id: 'notifications',
    icon: 'bell',
    setting: 'Уведомления',
    title: ['Разрешите', 'уведомления'],
    text: ['Будьте в курсе новых заказов', 'и сообщений.'],
    action: 'Включить уведомления',
    switchOn: true,
  },
  microphone: {
    id: 'microphone',
    icon: 'microphone',
    setting: 'Микрофон',
    title: ['Разрешите доступ', 'к микрофону'],
    text: ['Чтобы записывать и отправлять', 'голосовые сообщения.'],
    action: 'Разрешить доступ',
    switchOn: true,
  },
  battery: {
    id: 'battery',
    icon: 'battery',
    setting: 'Энергосбережение',
    title: ['Отключите', 'энергосбережение'],
    text: ['Чтобы приложение могло работать', 'в фоне и сообщать о новых заказах.'],
    action: 'Открыть настройки',
    switchOn: false,
  },
};
