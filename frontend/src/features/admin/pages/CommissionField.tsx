import { useId, type ReactNode } from 'react';
import { InfoHint } from '@/components/InfoHint';

export type CommissionKey = 'personalPercent' | 'shiftPercent';

/** Чем проценты отличаются: с чьих продаж считаются. Правила — в backend/src/finance/payroll.ts. */
const HINTS: Record<CommissionKey, { rule: string; example: string; note: string }> = {
  personalPercent: {
    rule: 'Только с заказов, которые открыл сам сотрудник, даже если стол потом передали другому.',
    example: 'Сотрудник продал на 15 000 с, ставка 5% — получит 750 с.',
    note: 'Обычная схема для официантов: второй процент оставьте 0. Выдавать можно каждый день: «Финансы → Зарплата» начисляет только то, что заработано после прошлого раза.',
  },
  shiftPercent: {
    rule: 'Со всех заказов кафе, оплаченных за время смены сотрудника, кто бы их ни открыл.',
    example: 'Кафе продало на 50 000 с, ставка 2% — получит 1 000 с.',
    note: 'Между сотрудниками не делится: каждый получает свой процент целиком. Попадает в зарплату после закрытия смены. Если заполнен и личный процент, со своих заказов начислятся оба.',
  },
};

export function isCommission(key: string): key is CommissionKey {
  return key in HINTS;
}

/** Поле процента с кнопкой «?». Кнопка стоит вне <label>, иначе нажатие на название попадало бы на неё, а не в поле. */
export function CommissionField({ kind, label, children }: { kind: CommissionKey; label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const { rule, example, note } = HINTS[kind];
  return (
    <div className="grid gap-1 text-sm">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id}>{label}</label>
        <InfoHint label={`${label}: подробнее`}>
          <p>{rule}</p>
          <p className="mt-2"><b className="font-semibold">Пример.</b> {example}</p>
          <p className="mt-2">{note}</p>
          <p className="mt-2 text-text-muted">Возвраты, доставка и обслуживание не входят.</p>
        </InfoHint>
      </div>
      {children(id)}
    </div>
  );
}
