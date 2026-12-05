import { IconColumns } from './icons';
import { ToolButton } from './ToolButton';
import type { MouseEventHandler } from 'react';

export function ColumnButton({ onClick, label = 'Столбцы', className = '', expanded }: {
  onClick: MouseEventHandler<HTMLButtonElement>;
  expanded?: boolean;
  label?: string;
  className?: string;
}) {
  return <ToolButton icon={<IconColumns aria-hidden="true" />} label={label} disclosure className={className}
    aria-haspopup="dialog" aria-expanded={expanded} onClick={onClick} />;
}

export function ColumnSummary({ label = 'Столбцы' }: { label?: string }) {
  return <summary className="workspace-tool workspace-tool--icon" aria-label={label} data-tooltip={label} data-disclosure>
    <IconColumns aria-hidden="true" />
  </summary>;
}
