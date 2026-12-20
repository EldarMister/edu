import type { ReactNode } from 'react';
import './switch.css';

/**
 * Тумблер для независимых настроек «включено / выключено» (36 × 20 px), слева от подписи.
 * Это настоящий чекбокс с role="switch": пробел переключает, фокус и disabled работают сами,
 * а в disabled-fieldset он блокируется вместе с остальной формой.
 * Для выбора нескольких элементов из списка, фильтров и согласий остаётся обычная галочка.
 */
export function Switch({ checked, onChange, disabled, ariaLabel, className, children }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  /** Подпись справа от тумблера. */
  children?: ReactNode;
}) {
  return <label className={className ? `edu-switch ${className}` : 'edu-switch'}>
    <input type="checkbox" role="switch" className="edu-switch__input" checked={checked} disabled={disabled}
      aria-label={ariaLabel} onChange={(event) => onChange(event.target.checked)} />
    <span className="edu-switch__track" aria-hidden="true"><span className="edu-switch__thumb" /></span>
    {children !== undefined && children !== null && <span className="edu-switch__text">{children}</span>}
  </label>;
}
