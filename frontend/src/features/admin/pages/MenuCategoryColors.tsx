const colors = {
  '#a1a1a1': 'Серый', '#e24747': 'Красный', '#f8a832': 'Оранжевый', '#f4d81d': 'Жёлтый',
  '#0bb73b': 'Зелёный', '#2981e4': 'Синий', '#2448bf': 'Тёмно-синий', '#9d1d9b': 'Фиолетовый',
  '#333333': 'Чёрный', '#3bb990': 'Мятный', '#47d41b': 'Салатовый', '#ff8b9d': 'Розовый',
};
export function CategoryColors({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return <fieldset><legend className="mb-2 text-sm">Цвет обложки</legend>
    <div className="flex flex-wrap gap-2">{Object.entries(colors).map(([color, label]) => <button key={color} type="button"
      aria-label={label} aria-pressed={color === value} title={label} style={{ backgroundColor: color }} onClick={() => onChange(color)}
      className="h-8 w-8 rounded border border-border aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2" />)}</div>
  </fieldset>;
}
