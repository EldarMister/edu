import { useState } from 'react';
import { Select } from '@/components/Select';
import { PROCESSING_METHODS, type Ingredient, type ProcessingBasis, type ProcessingMethod, type ProcessingStage, type RecipeRowInput } from './api';
import { MAX_PROCESSING_STAGES, MIN_STAGE_LOSS, displayedProcessingStages, recipeQuantity } from './recipe-draft-values';

const methodOptions = PROCESSING_METHODS.map(({ value, label }) => ({ value, label }));
const basisOptions = [
  { value: 'gross', label: 'Расчёт от брутто' },
  { value: 'net', label: 'Расчёт от нетто' },
  { value: 'manual', label: 'Брутто и нетто вручную' },
];

export function recipeProcessingLabel(item: Pick<RecipeRowInput, 'processingStages' | 'processingMethod' | 'lossPercent'>) {
  const stages = displayedProcessingStages(item);
  return stages.map(({ method }) => PROCESSING_METHODS.find(({ value }) => value === method)?.label ?? method).join(' → ');
}

export function RecipeProcessingChoices({ methods, rowName, stages, defaults, disabled, onChange }: {
  methods: typeof PROCESSING_METHODS;
  rowName: string;
  stages: readonly ProcessingStage[];
  defaults?: Ingredient['processingLosses'];
  disabled?: boolean;
  onChange: (stages: ProcessingStage[]) => void;
}) {
  return methods.map(({ value, label }) => {
    const active = stages.filter(({ method }) => method === value);
    const lossPercent = defaults?.[value];
    const canToggle = active.length === 1 || (!active.length && lossPercent != null && stages.length < MAX_PROCESSING_STAGES);
    return <label key={value} className="inline-flex items-center gap-1 text-xs">
      <input type="checkbox" checked={active.length > 0} disabled={disabled || !canToggle}
        aria-label={label + ': ' + rowName} className="size-3.5 accent-primary"
        onChange={() => onChange(active.length
          ? stages.filter(({ method }) => method !== value)
          : [...stages, { method: value, lossPercent: lossPercent ?? 0 }])} />
      <span>{label}</span>
    </label>;
  });
}

function StagePercent({ stage, label, disabled, onChange }: {
  stage: ProcessingStage; label: string; disabled?: boolean; onChange: (loss: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const invalid = stage.lossPercent < MIN_STAGE_LOSS || stage.lossPercent > 100;
  return <div className="relative w-20 shrink-0">
    <input aria-label={label} aria-invalid={invalid || undefined} disabled={disabled}
      className={`input h-9 w-full pl-2 pr-6 tabular-nums ${invalid ? '!border-danger' : ''}`}
      value={draft ?? stage.lossPercent} onBlur={() => setDraft(undefined)} onChange={(event) => {
        const text = event.target.value;
        if (!/^-?\d{0,3}([,.]\d{0,2})?$/.test(text)) return;
        setDraft(text);
        if (text === '') onChange(0);
        else if (Number.isFinite(Number(text.replace(',', '.')))) onChange(Number(text.replace(',', '.')));
      }} />
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-text-muted">%</span>
  </div>;
}

export function RecipeProcessingFields({ label, basis, automatic, stages, gross, unit, defaults, disabled, onBasis, onStages }: {
  label: string;
  basis: ProcessingBasis;
  automatic?: boolean;
  stages: readonly ProcessingStage[];
  gross: number;
  unit: string;
  defaults?: Ingredient['processingLosses'];
  disabled?: boolean;
  onBasis?: (basis: ProcessingBasis) => void;
  onStages: (stages: ProcessingStage[]) => void;
}) {
  function selectStage(method: ProcessingMethod): ProcessingStage {
    return { method, lossPercent: defaults?.[method] ?? 0 };
  }
  let input = gross;
  return <div className="min-w-0 space-y-1.5 xl:min-w-40">
    {stages.map((stage, index) => {
      const output = input * (1 - stage.lossPercent / 100);
      const previous = input;
      input = output;
      return <div key={index} className="space-y-1">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <Select ariaLabel={`${label}, этап ${index + 1}`} value={stage.method} disabled={disabled} className="h-9 w-full"
              options={methodOptions}
              onChange={(value) => onStages(stages.map((item, position) => position === index
                ? selectStage(value as ProcessingMethod) : item))} />
          </div>
          <StagePercent stage={stage} label={`${label}, потери этапа ${index + 1}, %`} disabled={disabled}
            onChange={(lossPercent) => onStages(stages.map((item, position) => position === index ? { ...item, lossPercent } : item))} />
          <button type="button" className="btn-ghost h-9 shrink-0 px-1 text-danger" disabled={disabled}
            aria-label={`${label}, удалить этап ${index + 1}`} onClick={() => onStages(stages.filter((_, position) => position !== index))}>×</button>
        </div>
        {previous > 0 && output >= 0 && <p className="text-xs text-text-muted">{recipeQuantity(previous, unit)} → {recipeQuantity(output, unit)}</p>}
      </div>;
    })}
    {stages.length < MAX_PROCESSING_STAGES && <Select ariaLabel={stages.length ? `${label}, добавить этап` : label}
      className="h-9 w-full" disabled={disabled} value="" placeholder={stages.length ? 'Добавить этап…' : 'Без обработки'}
      options={methodOptions}
      onChange={(value) => { if (value) onStages([...stages, selectStage(value as ProcessingMethod)]); }} />}
    {stages.length > 0 && <p className="text-xs text-text-muted">Потери, %. Отрицательное значение увеличивает вес.</p>}
    {onBasis && <Select ariaLabel={`Основа расчёта: ${label}`} className="h-9 w-full" value={automatic ? '' : basis} placeholder="По введённому весу" disabled={disabled}
      options={basisOptions} onChange={(value) => onBasis(value as ProcessingBasis)} />}
  </div>;
}
