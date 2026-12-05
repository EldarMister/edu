import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title'> & {
  icon: ReactNode;
  /** Shown as the hover hint and read by screen readers. */
  label: string;
  /** Adds the small caret of a button that opens a menu or dialog. */
  disclosure?: boolean;
};

/** Icon-only toolbar action (columns, export, print) with a hint on hover, like Poster. */
export const ToolButton = forwardRef<HTMLButtonElement, Props>(function ToolButton(
  { icon, label, disclosure, className = '', type = 'button', ...props }, ref,
) {
  return <button ref={ref} type={type} {...props} aria-label={props['aria-label'] ?? label} data-tooltip={label}
    data-disclosure={disclosure || undefined} className={`workspace-tool workspace-tool--icon ${className}`}>
    {icon}
  </button>;
});
