import { useRef, useState } from 'react';
import { IconBackspace, IconShift } from './PosParts';

const LAYOUTS = {
  ru: ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'],
  en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  digits: ['1234567890', '-/:;()№%&', '.,?!\'"'],
  symbols: ['[]{}#^*+=', '_\\|~<>$@', '.,?!\'"'],
} as const;
type Layout = keyof typeof LAYOUTS;

/** On-screen keyboard of the terminal: Russian by default, as the cash desk has no hardware keyboard. */
export function PosKeyboard({ onKey, onBackspace, initial = 'ru' }: {
  onKey: (text: string) => void;
  onBackspace: () => void;
  initial?: Layout;
}) {
  const [layout, setLayout] = useState<Layout>(initial);
  const [letters, setLetters] = useState<'ru' | 'en'>(initial === 'en' ? 'en' : 'ru');
  // One tap: the next letter is a capital. A second tap locks capitals until the key is tapped again.
  const [shift, setShift] = useState<'off' | 'once' | 'lock'>('off');
  const rows = LAYOUTS[layout];
  const alphabetic = layout === 'ru' || layout === 'en';
  const type = (key: string) => {
    onKey(shift !== 'off' && alphabetic ? key.toUpperCase() : key);
    if (shift === 'once') setShift('off');
  };
  const key = (value: string) => (
    <button key={value} type="button" className="pos-tile pos-key" onClick={() => type(value)}>
      {alphabetic && shift !== 'off' ? value.toUpperCase() : value}
    </button>
  );
  const switchLetters = () => {
    const next = alphabetic ? (letters === 'ru' ? 'en' : 'ru') : letters;
    setLetters(next);
    setLayout(next);
  };

  return (
    <div className="pos-keyboard" role="group" aria-label="Экранная клавиатура">
      <div className="pos-keyboard-row">{[...rows[0]].map(key)}</div>
      <div className="pos-keyboard-row pos-keyboard-row--inset">{[...rows[1]].map(key)}</div>
      <div className="pos-keyboard-row">
        <button type="button" className={`pos-tile pos-key pos-key--wide${shift !== 'off' ? ' pos-tile--accent' : ''}${shift === 'lock' ? ' pos-key--lock' : ''}`}
          aria-label={shift === 'lock' ? 'Заглавные буквы закреплены' : 'Верхний регистр'} aria-pressed={shift !== 'off'} disabled={!alphabetic}
          onClick={() => setShift(shift === 'off' ? 'once' : shift === 'once' ? 'lock' : 'off')}>
          <IconShift />
        </button>
        {[...rows[2]].map(key)}
        <button type="button" className="pos-tile pos-key pos-key--wide" aria-label="Стереть символ" onClick={onBackspace}>
          <IconBackspace size={24} />
        </button>
      </div>
      <div className="pos-keyboard-row">
        <button type="button" className="pos-tile pos-key pos-key--wide" onClick={() => setLayout(layout === 'digits' ? letters : 'digits')}>
          {layout === 'digits' ? 'АБВ' : '123'}
        </button>
        <button type="button" className="pos-tile pos-key" onClick={switchLetters}>
          {alphabetic ? (letters === 'ru' ? 'EN' : 'RU') : letters.toUpperCase()}
        </button>
        <button type="button" className="pos-tile pos-key" onClick={() => setLayout(layout === 'symbols' ? letters : 'symbols')}>#@!</button>
        <button type="button" className="pos-tile pos-key pos-key--space" onClick={() => type(' ')}>Пробел</button>
        <button type="button" className="pos-tile pos-key" onClick={() => type(',')}>,</button>
        <button type="button" className="pos-tile pos-key" onClick={() => type('.')}>.</button>
      </div>
    </div>
  );
}

/** Number pad with a large display above it. */
export function PosNumberPad({ value, onChange, decimal = false, maxLength = 4 }: {
  value: string;
  onChange: (value: string) => void;
  decimal?: boolean;
  maxLength?: number;
}) {
  // The number shown on opening is the current one: the first key replaces it, as on a cash register.
  const untouched = useRef(true);
  const press = (digit: string) => {
    const current = untouched.current ? '' : value;
    untouched.current = false;
    if (digit === ',' ? current.includes(',') : current.replace(',', '').length >= maxLength) return;
    onChange(current === '0' && digit !== ',' ? digit : (current || (digit === ',' ? '0' : '')) + digit);
  };
  return (
    <>
      <div className="pos-display" aria-live="polite">{value || '0'}</div>
      <div className="pos-pad">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3', '0'].map((digit) => (
          <button key={digit} type="button" className="pos-tile pos-tile--dark" onClick={() => press(digit)}>{digit}</button>
        ))}
        {decimal
          ? <button type="button" className="pos-tile pos-tile--dark" aria-label="Запятая" onClick={() => press(',')}>,</button>
          : <button type="button" className="pos-tile pos-tile--dark" aria-label="Стереть всё" onClick={() => { untouched.current = false; onChange(''); }}>C</button>}
        <button type="button" className="pos-tile pos-tile--dark" aria-label="Стереть цифру"
          onClick={() => { untouched.current = false; onChange(value.slice(0, -1)); }}>
          <IconBackspace />
        </button>
      </div>
    </>
  );
}
