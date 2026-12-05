import type { RefObject } from 'react';
import { IconX } from '@/features/admin/components/icons';
import { useT } from '@/lib/i18n';

/** «×» on the right of a waiter search field: shown only while there is text, clears it and keeps the focus. */
export function SearchClearButton({ value, onClear, inputRef }: {
  value: string;
  onClear: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const t = useT();
  if (!value) return null;
  return (
    <button
      type="button"
      aria-label={t('Очистить поиск')}
      onClick={() => {
        onClear();
        inputRef.current?.focus();
      }}
      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-light transition-colors hover:bg-background hover:text-text-secondary active:scale-95"
    >
      <IconX className="h-[18px] w-[18px]" aria-hidden="true" />
    </button>
  );
}
