import { useCallback, useEffect, useState, type CSSProperties } from 'react';

/** Акцент по умолчанию — основной синий EDU POS. */
export const DEFAULT_QR_ACCENT = '#2664d8';

/** Готовые акцентные цвета для кабинета (как наборы в Poster QR). */
export const QR_ACCENT_PRESETS = ['#2664d8', '#16a34a', '#e11d48', '#f59e0b', '#7c3aed', '#0f766e', '#111827'];

const HEX_RE = /^#([0-9a-f]{6})$/i;

export function normalizeAccent(value: string | null | undefined): string {
  return value && HEX_RE.test(value.trim()) ? value.trim().toLowerCase() : DEFAULT_QR_ACCENT;
}

/** Цвет текста на акцентной кнопке: белый на тёмных акцентах, тёмный на светлых. */
export function accentInk(accent: string): string {
  const hex = normalizeAccent(accent).slice(1);
  const channel = (index: number) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  // Контраст с белым ниже 3:1 — берём тёмный текст (жёлтые, салатовые акценты).
  return 1.05 / (luminance + 0.05) < 3 ? '#1c1c1e' : '#ffffff';
}

/** CSS-переменные акцента для корня гостевой страницы. */
export function accentStyle(accent: string | null | undefined): CSSProperties {
  const color = normalizeAccent(accent);
  return { '--qr-accent': color, '--qr-accent-ink': accentInk(color) } as CSSProperties;
}

export type QrTheme = 'light' | 'dark';
const THEME_KEY = 'edu_menu_theme';

function readTheme(): QrTheme {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Хранилище недоступно — берём системную тему.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Тема гостевой страницы: выбор гостя, по умолчанию — как в системе. */
export function useQrTheme() {
  const [theme, setTheme] = useState<QrTheme>(readTheme);

  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const previous = meta?.getAttribute('content') ?? null;
    meta?.setAttribute('content', theme === 'dark' ? '#111111' : '#ffffff');
    // Фон страницы под цвет меню — чтобы при «резиновой» прокрутке не мелькал чужой цвет.
    const body = document.body.style;
    const previousBackground = body.backgroundColor;
    body.backgroundColor = theme === 'dark' ? '#050505' : '#f5f4f2';
    return () => {
      if (meta && previous) meta.setAttribute('content', previous);
      body.backgroundColor = previousBackground;
    };
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // Тема действует до закрытия вкладки.
      }
      return next;
    });
  }, []);

  return { theme, toggle };
}
