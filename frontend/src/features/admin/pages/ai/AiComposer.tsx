import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useLocale } from '@/store/locale';
import { transcribeVoice, type AiFile, type AiMode, type AiStatus, type AiVoiceLanguage } from './ai-api';
import { useVoiceRecorder, voiceSupported, type VoiceProblem } from './useVoiceRecorder';

const MODES: Record<AiMode, { name: string; about: string }> = {
  auto: { name: 'Авто', about: 'Сам решает: простое — быстро, сложное — умной моделью' },
  fast: { name: 'Быстрый', about: 'Короткие вопросы и простые действия' },
  smart: { name: 'Умный', about: 'Анализ, сравнения и расчёты' },
  deep: { name: 'Максимум', about: 'Прогнозы, поиск потерь и сложные задачи. Отвечает дольше и расходует больше лимита' },
};
export const modeName = (mode: AiMode) => MODES[mode]?.name ?? mode;

const LANGUAGES: { key: AiVoiceLanguage; label: string }[] = [{ key: 'auto', label: 'Авто' }, { key: 'ky', label: 'Кыргызча' }, { key: 'ru', label: 'Русский' }];
const PROBLEMS: Record<VoiceProblem, string> = {
  denied: 'Нет доступа к микрофону. Разрешите его в настройках браузера.',
  missing: 'Микрофон не найден.',
  unsupported: 'Этот браузер не умеет записывать голос.',
  short: 'Запись слишком короткая. Нажмите на микрофон и говорите.',
  failed: 'Не удалось включить микрофон. Попробуйте ещё раз.',
};

/** Выбор запоминается на устройстве. В приватном окне хранилище может быть закрыто — тогда он живёт до перезагрузки. */
export function useSaved<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try { const saved = localStorage.getItem(key) as T | null; return saved && allowed.includes(saved) ? saved : fallback; } catch { return fallback; }
  });
  return [value, (next: T) => { setValue(next); try { localStorage.setItem(key, next); } catch { /* не сохранилось — не страшно */ } }] as const;
}

export function Icon({ children, size = 20, width = 1.9 }: { children: ReactNode; size?: number; width?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;
}
const MIC = <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>;

function fileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

export function FileChip({ file, onRemove }: { file: AiFile; onRemove?: () => void }) {
  const t = useT();
  return (
    <span className="ai-file">
      <Icon size={16}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></Icon>
      <span className="ai-file-name">{file.name}</span>
      <small>{fileSize(file.size)}</small>
      {onRemove && <button type="button" aria-label={`${t('Убрать файл')}: ${file.name}`} onClick={onRemove}><Icon size={14} width={2.4}><path d="M6 6l12 12M18 6 6 18" /></Icon></button>}
    </span>
  );
}

/** Какая модель отвечает: подпись в поле ввода и ползунок над ней. По умолчанию — «Авто». */
function ModelPicker({ modes, value, disabled, open, setOpen, onChange }: {
  modes: NonNullable<AiStatus['modes']>; value: AiMode; disabled: boolean; open: boolean; setOpen: (open: boolean) => void; onChange: (mode: AiMode) => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false); } };
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', escape, true); };
  }, [open, setOpen]);
  const at = Math.max(0, modes.findIndex(({ mode }) => mode === value));
  const current = modes[at];
  const title = (mode: (typeof modes)[number]) => mode.model
    ? <><b>{mode.model}</b> {t(modeName(mode.mode))}</> : <b>{t(modeName(mode.mode))}</b>;
  const share = modes.length > 1 ? at / (modes.length - 1) : 0;
  return (
    <div ref={root} className="ai-model">
      <button type="button" className="ai-model-label" disabled={disabled} aria-expanded={open} aria-controls={id} aria-label={`${t('Модель')}: ${current.model ?? ''} ${t(modeName(current.mode))}`} onClick={() => setOpen(!open)}>
        <span>{title(current)}</span>
      </button>
      {open && (
        <div id={id} className="ai-model-pop" role="group" aria-label={t('Модель')}>
          <p className="ai-model-title">{title(current)}</p>
          <div className="ai-slider" style={{ '--ai-share': share } as React.CSSProperties}>
            <span className="ai-slider-fill" aria-hidden />
            {modes.map(({ mode }, index) => <i key={mode} aria-hidden style={{ '--ai-dot': modes.length > 1 ? index / (modes.length - 1) : 0 } as React.CSSProperties} className={index <= at ? 'is-on' : undefined} />)}
            <span className="ai-slider-knob" aria-hidden />
            <input type="range" min={0} max={modes.length - 1} step={1} value={at} aria-label={t('Модель')} aria-valuetext={`${current.model ?? ''} ${t(modeName(current.mode))}`.trim()}
              onChange={(event) => onChange(modes[Number(event.target.value)].mode)} />
          </div>
          <div className="ai-slider-names" aria-hidden>
            {modes.map(({ mode }) => <button key={mode} type="button" tabIndex={-1} className={mode === value ? 'is-on' : undefined} onClick={() => onChange(mode)}>{t(modeName(mode))}</button>)}
          </div>
          <p className="ai-muted">{t(MODES[current.mode]?.about ?? '')}</p>
        </div>
      )}
    </div>
  );
}

const BARS = 40;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * Поле ввода. Пустое на главной — одна строка: «+», подсказка, модель и микрофон; при вводе и в диалоге
 * текст поднимается над кнопками. Во время записи вместо текста идёт волна.
 */
export function AiComposer({ status, busy, files, uploading, value, compact = false, mode, onMode, onChange, onSend, onPick, onFiles, onRemoveFile, onError }: {
  status: AiStatus; busy: boolean; files: AiFile[]; uploading: boolean; value: string; compact?: boolean; mode: AiMode; onMode: (mode: AiMode) => void;
  onChange: (value: string) => void; onSend: () => void; onPick: () => void; onFiles: (files: File[]) => void; onRemoveFile: (id: string) => void; onError: (message: string) => void;
}) {
  const t = useT();
  const locale = useLocale((state) => state.locale);
  const area = useRef<HTMLTextAreaElement>(null);
  const draft = useRef(value);
  draft.current = value;
  const [focused, setFocused] = useState(false);
  const [picking, setPicking] = useState(false);
  // Пока открыт выбор модели, поле не меняет высоту под пальцем.
  useEffect(() => { if (!picking) setFocused(!!area.current && document.activeElement === area.current); }, [picking]);
  const [language, setLanguage] = useSaved<AiVoiceLanguage>('edu-ai:voice', ['auto', 'ky', 'ru'], locale === 'ky' ? 'ky' : 'auto');
  const [transcribing, setTranscribing] = useState(false);
  const wave = useRef<HTMLDivElement>(null);
  const levels = useRef<number[]>(Array(BARS).fill(0));
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const voice = useVoiceRecorder({
    maxSeconds: status.voice?.maxSeconds ?? 120,
    onProblem: (problem) => onError(t(PROBLEMS[problem])),
    onLevel: (level) => {
      levels.current = [...levels.current.slice(1), level];
      const bars = wave.current?.children;
      if (bars) levels.current.forEach((item, index) => { (bars[index] as HTMLElement).style.transform = `scaleY(${0.08 + item * 0.92})`; });
    },
    onDone: async (recording) => {
      setTranscribing(true);
      try {
        const { text } = await transcribeVoice(recording, language);
        if (!mounted.current) return;
        // Распознанный текст попадает в поле, а не уходит сразу: его можно поправить.
        const before = draft.current.trimEnd();
        onChange((before ? `${before} ${text}` : text).slice(0, status.limits.maxMessageChars));
        requestAnimationFrame(() => { const node = area.current; if (node) { node.focus(); node.setSelectionRange(node.value.length, node.value.length); } });
      } catch (error) {
        if (mounted.current) onError(apiError(error));
      } finally {
        if (mounted.current) setTranscribing(false);
      }
    },
  });
  const recording = voice.state !== 'idle';

  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 200)}px`;
  }, [value, focused, recording]);

  const canSend = status.allowed && !busy && !uploading && !transcribing && (value.trim().length > 0 || files.length > 0);
  const canSpeak = !!status.voice?.enabled && voiceSupported();
  const oneLine = compact && !focused && !value && !files.length && !recording && !transcribing;
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) onSend();
  }
  // Прежний сервер принимает только накладные, новый сам перечисляет виды файлов.
  const canAttach = status.attachments ? status.attachments.length > 0 : status.capabilities.invoiceImport;
  const attachLabel = t(status.attachments ? 'Прикрепить фото, PDF или таблицу' : 'Прикрепить фото или PDF накладной');
  const room = status.allowed && !uploading && files.length < (status.limits.maxFilesPerMessage ?? status.limits.maxFiles);
  const take = (list: FileList) => { if (!canAttach || !room || !list.length) return false; onFiles([...list]); return true; };
  // Нажатие на кнопку поля не должно сворачивать его до того, как она сработает.
  const keepFocus = (event: React.MouseEvent) => { if (focused && !(event.target instanceof HTMLInputElement)) event.preventDefault(); };

  if (recording) {
    return (
      <div className="ai-composer ai-composer--voice">
        <div className="ai-voice-top">
          <span role="status">{voice.state === 'starting' ? t('Включаю микрофон…') : t('Говорите…')}</span>
          <div className="ai-voice-languages" role="radiogroup" aria-label={t('Язык речи')}>
            {LANGUAGES.map(({ key, label }) => <button key={key} type="button" role="radio" aria-checked={language === key} onClick={() => setLanguage(key)}>{key === 'auto' ? t(label) : label}</button>)}
          </div>
        </div>
        <div className="ai-voice-row">
          <button type="button" className="ai-round ai-round--quiet" aria-label={t('Отменить запись')} title={t('Отменить запись')} onClick={voice.cancel}><Icon width={2.2}><path d="M6 6l12 12M18 6 6 18" /></Icon></button>
          <div ref={wave} className="ai-wave" aria-hidden>{Array.from({ length: BARS }, (_, index) => <i key={index} />)}</div>
          <time>{clock(voice.seconds)}</time>
          <button type="button" className="ai-round ai-round--send" disabled={voice.state !== 'recording'} aria-label={t('Закончить и распознать')} title={t('Закончить и распознать')} onClick={voice.stop}><Icon width={2.4}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon></button>
        </div>
      </div>
    );
  }

  return (
    <div className={`ai-composer ${oneLine ? 'ai-composer--line' : ''}`} onDragOver={(event) => { if (canAttach && event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); take(event.dataTransfer.files); } }} onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); area.current?.focus(); } }}>
      {files.length > 0 && <div className="ai-files">{files.map((file) => <FileChip key={file.id} file={file} onRemove={() => onRemoveFile(file.id)} />)}</div>}
      <textarea ref={area} rows={1} value={value} disabled={!status.allowed || transcribing} maxLength={status.limits.maxMessageChars}
        placeholder={transcribing ? t('Распознаю речь…') : t(status.allowed ? 'Спросить EDU AI' : 'Отправка недоступна')} aria-label={t('Сообщение для EDU AI')}
        onFocus={() => setFocused(true)} onBlur={() => { if (!picking) setFocused(false); }} onChange={(event) => onChange(event.target.value)} onKeyDown={onKey}
        onPaste={(event) => { if (take(event.clipboardData.files)) event.preventDefault(); }} />
      {canAttach ? (
        <button type="button" className="ai-round ai-composer-plus" disabled={!room} onMouseDown={keepFocus} aria-label={attachLabel} title={attachLabel} onClick={onPick}>
          {uploading ? <Spinner className="!h-4 !w-4" /> : <Icon size={24}><path d="M12 5v14M5 12h14" /></Icon>}
        </button>
      ) : <span className="ai-composer-plus" />}
      <div className="ai-composer-end" onMouseDown={keepFocus}>
        {status.modes && status.modes.length > 1 && <ModelPicker modes={status.modes} value={mode} disabled={!status.allowed} open={picking} setOpen={setPicking} onChange={onMode} />}
        {canSpeak && (
          <button type="button" className="ai-round" disabled={!status.allowed || transcribing} aria-label={t('Сказать голосом')} title={t('Сказать голосом')} onClick={() => { levels.current = Array(BARS).fill(0); void voice.start(); }}>
            {transcribing ? <Spinner className="!h-4 !w-4" /> : <Icon size={22}>{MIC}</Icon>}
          </button>
        )}
        {(!canSpeak || value.trim() || files.length > 0) && (
          <button type="button" className="ai-round ai-round--send" disabled={!canSend} aria-label={t('Отправить')} title={t('Отправить')} onClick={onSend}><Icon width={2.4}><path d="M12 19V5M6 11l6-6 6 6" /></Icon></button>
        )}
      </div>
    </div>
  );
}
