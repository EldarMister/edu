import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { clientId } from '@/lib/id';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import {
  isRunning, useAiChatMutations, useAiConversation, useAiConversations, useAiStatus,
  type AiConversation, type AiFile, type AiMessage, type AiStatus,
} from './ai-api';
import { AiProposalCard } from './AiProposalCard';
import { AiReportView } from './AiReportView';
import { AiUsagePage } from './AiUsagePage';
import './ai.css';

const REPORT_EXAMPLES = [
  'Что принесло больше всего выручки за прошлую неделю?',
  'Покажи выручку по дням за этот месяц',
  'Покажи блюда с фудкостом выше 30%',
  'Какие остатки заканчиваются?',
  'Покажи поставки за этот месяц',
];

function Sparkle({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M11 3c.5 4.2 3.8 7.5 8 8-4.2.5-7.5 3.8-8 8-.5-4.2-3.8-7.5-8-8 4.2-.5 7.5-3.8 8-8Z" />
      <path d="M19 2c.2 1.6 1.4 2.8 3 3-1.6.2-2.8 1.4-3 3-.2-1.6-1.4-2.8-3-3 1.6-.2 2.8-1.4 3-3Z" opacity=".7" />
    </svg>
  );
}

/** Текст ответа: абзацы, списки «- …» и **выделение**. Разметка из ответа не исполняется. */
function RichText({ text }: { text: string }) {
  const bold = (line: string): ReactNode[] => line.split('**').map((part, index) => (index % 2 === 1 ? <b key={index}>{part}</b> : part));
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    blocks.push(<ul key={`list-${blocks.length}`}>{list.map((item, index) => <li key={index}>{bold(item)}</li>)}</ul>);
    list = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const item = /^(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) { list.push(item[1]); continue; }
    flush();
    if (line) blocks.push(<p key={`p-${blocks.length}`}>{bold(line.replace(/^#+\s*/, ''))}</p>);
  }
  flush();
  return <div className="ai-rich">{blocks}</div>;
}

function fileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

function FileChip({ file, onRemove }: { file: AiFile; onRemove?: () => void }) {
  const t = useT();
  return (
    <span className="ai-file">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" />
      </svg>
      <span className="ai-file-name">{file.name}</span>
      <small>{fileSize(file.size)}</small>
      {onRemove && (
        <button type="button" aria-label={`${t('Убрать файл')}: ${file.name}`} onClick={onRemove}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      )}
    </span>
  );
}

function Message({ message, conversation, last, busy, onChoice, onRetry }: {
  message: AiMessage; conversation: AiConversation; last: boolean; busy: boolean; onChoice: (text: string) => void; onRetry: () => void;
}) {
  const t = useT();
  const attachments = message.blocks.flatMap((block) => (block.type === 'attachments' ? block.files : []));
  if (message.role === 'user') {
    return (
      <div className="ai-msg ai-msg--user">
        <div className="ai-bubble">
          {message.text && <p>{message.text}</p>}
          {attachments.length > 0 && <div className="ai-files">{attachments.map((file) => <FileChip key={file.id} file={file} />)}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="ai-msg ai-msg--assistant">
      <span className="ai-avatar"><Sparkle size={18} /></span>
      <div className="ai-msg-body">
        {message.status === 'running' && (
          <div className="ai-status" role="status" aria-live="polite"><Spinner className="!h-4 !w-4" />{t(message.statusText ?? 'Думаю')}…</div>
        )}
        {message.text && <RichText text={message.text} />}
        {message.blocks.map((block, index) => {
          if (block.type === 'report') return <AiReportView key={index} report={block.report} />;
          if (block.type === 'proposal') {
            const proposal = conversation.proposals.find((item) => item.id === block.proposalId);
            return proposal ? <AiProposalCard key={proposal.id} proposal={proposal} conversationId={conversation.id} /> : null;
          }
          return null;
        })}
        {message.status === 'failed' && (
          <div className="ai-failed" role="alert">
            <p>{message.error ?? t('Не удалось получить ответ. Попробуйте ещё раз.')}</p>
            {last && <button type="button" className="btn-secondary btn-md" disabled={busy} onClick={onRetry}>{t('Повторить')}</button>}
          </div>
        )}
        {last && message.status === 'done' && message.blocks.map((block, index) => block.type === 'choices' && (
          <div key={index} className="ai-choices">
            {block.options.map((option) => <button key={option} type="button" disabled={busy} onClick={() => onChoice(option)}>{option}</button>)}
          </div>
        ))}
      </div>
    </div>
  );
}

function Composer({ status, busy, files, uploading, value, autoFocus, onChange, onSend, onPick, onRemoveFile }: {
  status: AiStatus; busy: boolean; files: AiFile[]; uploading: boolean; value: string; autoFocus?: boolean;
  onChange: (value: string) => void; onSend: () => void; onPick: () => void; onRemoveFile: (id: string) => void;
}) {
  const t = useT();
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 180)}px`;
  }, [value]);
  const canSend = status.allowed && !busy && !uploading && (value.trim().length > 0 || files.length > 0);
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) onSend();
  }
  return (
    <div className="ai-composer">
      {files.length > 0 && <div className="ai-files">{files.map((file) => <FileChip key={file.id} file={file} onRemove={() => onRemoveFile(file.id)} />)}</div>}
      <div className="ai-composer-row">
        {status.capabilities.invoiceImport && (
          <button type="button" className="ai-icon-btn" disabled={!status.allowed || uploading || files.length >= status.limits.maxFiles}
            aria-label={t('Прикрепить фото или PDF накладной')} title={t('Прикрепить фото или PDF накладной')} onClick={onPick}>
            {uploading ? <Spinner className="!h-4 !w-4" /> : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" />
              </svg>
            )}
          </button>
        )}
        <textarea ref={area} rows={1} value={value} autoFocus={autoFocus} disabled={!status.allowed} maxLength={status.limits.maxMessageChars}
          placeholder={t(status.allowed ? 'Спросите EDU AI…' : 'Отправка недоступна')} aria-label={t('Сообщение для EDU AI')}
          onChange={(event) => onChange(event.target.value)} onKeyDown={onKey} />
        <button type="button" className="ai-send" disabled={!canSend} aria-label={t('Отправить')} title={t('Отправить')} onClick={onSend}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      </div>
    </div>
  );
}

/** Почему сейчас нельзя отправить запрос и что с этим делать. */
function LimitBanner({ status, onUsage }: { status: AiStatus; onUsage: () => void }) {
  const t = useT();
  if (status.allowed) return null;
  return (
    <div className="ai-banner" role="status">
      <p>{status.reason ?? t('EDU AI сейчас недоступен.')}</p>
      <button type="button" className="btn-secondary btn-md" onClick={onUsage}>{t('Использование и оплата')}</button>
    </div>
  );
}

/**
 * Раздел «EDU AI»: чат с историей диалогов и вложениями. Ответ готовит сервер; в чате виден его фактический статус,
 * а изменения показываются как превью — они сохраняются только после «Подтвердить».
 */
export function EduAiPage({ onOpenApp }: { onOpenApp: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const push = useNotifications((state) => state.push);
  const fail = (error: unknown) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
  const [route, setRoute] = useSearchParams();
  const usage = route.get('view') === 'usage';
  const chatId = route.get('chat');
  const status = useAiStatus();
  const open = !!status.data?.enabled && !!status.data.connected && status.data.state !== 'blocked';
  const list = useAiConversations(open);
  const conversation = useAiConversation(open && !usage ? chatId : null);
  const { send, upload, remove } = useAiChatMutations();
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<AiFile[]>([]);
  const [reports, setReports] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; title: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** «Распознать накладную»: после выбора файла запрос уходит сразу. */
  const sendAfterUpload = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const running = isRunning(conversation.data);
  const busy = send.isPending || running;
  const messages = conversation.data?.messages ?? [];
  const lastMessage = messages[messages.length - 1];

  // Новое сообщение и смена статуса прокручивают чат вниз.
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length, lastMessage?.status, lastMessage?.statusText, chatId]);
  // Ответ готов: действие списано, обновляем счётчик и список диалогов.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) {
      void qc.invalidateQueries({ queryKey: ['edu-ai', 'status'] });
      void qc.invalidateQueries({ queryKey: ['edu-ai', 'conversations'] });
    }
    wasRunning.current = running;
  }, [running, qc]);
  useEffect(() => { setDraft(''); setFiles([]); setReports(false); }, [chatId]);

  const openChat = (id: string | null) => setRoute(id ? { section: 'ai', chat: id } : { section: 'ai' });
  const openUsage = () => setRoute({ section: 'ai', view: 'usage' });

  function submit(text: string, attachments: AiFile[] = files) {
    if (send.isPending) return;
    send.mutate({ conversationId: chatId ?? undefined, text: text.trim(), attachmentIds: attachments.map((file) => file.id), clientKey: clientId() }, {
      onSuccess: (data) => {
        setDraft('');
        setFiles([]);
        if (data.conversationId !== chatId) openChat(data.conversationId);
      },
      onError: (error) => {
        fail(error);
        void qc.invalidateQueries({ queryKey: ['edu-ai', 'status'] });
      },
    });
  }

  function pick(andSend = false) {
    sendAfterUpload.current = andSend;
    picker.current?.click();
  }

  function onFiles(selected: FileList | null) {
    const chosen = [...(selected ?? [])];
    if (picker.current) picker.current.value = '';
    const limits = status.data?.limits;
    if (!chosen.length || !limits) return;
    if (files.length + chosen.length > limits.maxFiles) {
      push({ message: `${t('Можно прикрепить не больше')} ${limits.maxFiles} ${t('файлов')}`, type: 'error', at: new Date().toISOString() });
      return;
    }
    if (chosen.some((file) => file.size > limits.maxFileMb * 1024 * 1024)) {
      push({ message: `${t('Файл больше')} ${limits.maxFileMb} ${t('МБ')}`, type: 'error', at: new Date().toISOString() });
      return;
    }
    upload.mutate(chosen, {
      onSuccess: (saved) => {
        const next = [...files, ...saved];
        if (sendAfterUpload.current && !draft.trim()) submit(t('Распознай накладную'), next);
        else setFiles(next);
      },
      onError: fail,
    });
  }

  if (status.isPending) return <div className="ai-center"><Spinner /></div>;
  if (status.isError || !status.data) {
    return <div className="ai-center"><p className="ai-muted">{t('Не удалось открыть EDU AI.')}</p><button type="button" className="btn-secondary btn-md" onClick={() => void status.refetch()}>{t('Повторить')}</button></div>;
  }
  const info = status.data;
  if (!open) {
    return (
      <div className="ai-center">
        <span className="ai-hero-mark"><Sparkle size={30} /></span>
        <h2>EDU AI</h2>
        <p className="ai-muted">
          {!info.enabled ? t('Раздел EDU AI пока выключен.')
            : info.state === 'blocked' ? info.reason ?? t('EDU AI отключён.')
              : t(info.canManage ? 'Подключите EDU AI в разделе «Приложения», чтобы начать.' : 'EDU AI не подключён. Подключить приложение может владелец.')}
        </p>
        {info.enabled && info.state !== 'blocked' && info.canManage && <button type="button" className="btn-primary btn-md" onClick={onOpenApp}>{t('Открыть в «Приложениях»')}</button>}
      </div>
    );
  }

  const headerActions = (
    <WorkspaceHeaderActions>
      <button type="button" className="ai-usage-pill" onClick={openUsage} title={t('Использование и оплата')}>
        <span>{t('Использовано')} <b>{info.used} {t('из')} {info.limit}</b> {t('действий')}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 5 7 7-7 7" /></svg>
        <i aria-hidden><i style={{ width: `${Math.min(100, info.limit ? (info.used / info.limit) * 100 : 0)}%` }} /></i>
      </button>
    </WorkspaceHeaderActions>
  );

  if (usage) return <>{headerActions}<AiUsagePage status={info} onBack={() => openChat(chatId)} /></>;

  const fileInput = <input ref={picker} type="file" hidden multiple accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" onChange={(event) => onFiles(event.target.files)} />;
  const composer = (
    <Composer status={info} busy={busy} files={files} uploading={upload.isPending} value={draft} autoFocus={!chatId} onChange={setDraft}
      onSend={() => submit(draft)} onPick={() => pick(false)} onRemoveFile={(id) => setFiles(files.filter((file) => file.id !== id))} />
  );

  if (!chatId) {
    return (
      <div className="ai-home">
        {headerActions}
        {fileInput}
        <span className="ai-hero-mark"><Sparkle size={30} /></span>
        <h2>{t('Чем помочь?')}</h2>
        <p className="ai-muted">{t('Добавлю блюдо и техкарту, распознаю накладную, покажу отчёт. Изменения сохраняются только после вашего подтверждения.')}</p>
        <LimitBanner status={info} onUsage={openUsage} />
        {composer}
        <div className="ai-quick">
          {info.capabilities.menuWrite && (
            <button type="button" disabled={!info.allowed} onClick={() => { setReports(false); setDraft(t('Добавь блюдо ')); document.querySelector<HTMLTextAreaElement>('.ai-composer textarea')?.focus(); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
              {t('Добавить блюдо')}
            </button>
          )}
          {info.capabilities.invoiceImport && (
            <button type="button" disabled={!info.allowed || upload.isPending} onClick={() => pick(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4" /></svg>
              {t('Распознать накладную')}
            </button>
          )}
          {(info.capabilities.reportSales || info.capabilities.reportStock || info.capabilities.reportFoodCost || info.capabilities.reportPurchases) && (
            <button type="button" disabled={!info.allowed} aria-expanded={reports} onClick={() => setReports(!reports)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M5 20V10M12 20V4M19 20v-7" /></svg>
              {t('Показать отчёт')}
            </button>
          )}
        </div>
        {reports && (
          <div className="ai-choices ai-choices--center">
            {REPORT_EXAMPLES.map((example) => <button key={example} type="button" disabled={busy || !info.allowed} onClick={() => submit(t(example), [])}>{t(example)}</button>)}
          </div>
        )}

        {(list.data?.length ?? 0) > 0 && (
          <section className="ai-history" aria-label={t('Предыдущие диалоги')}>
            <h3>{t('Предыдущие диалоги')}</h3>
            <ul>
              {list.data!.map((row) => (
                <li key={row.id}>
                  <button type="button" className="ai-history-open" onClick={() => openChat(row.id)}>
                    <span>{row.title}</span>
                    <small>{new Date(row.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</small>
                  </button>
                  <button type="button" className="ai-icon-btn" aria-label={`${t('Удалить диалог')}: ${row.title}`} title={t('Удалить диалог')} onClick={() => setRemoving(row)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {removing && (
          <Modal open onClose={() => setRemoving(null)} title={t('Удалить диалог?')} manageFocus
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-secondary btn-md" onClick={() => setRemoving(null)}>{t('Отмена')}</button>
                <button type="button" className="btn-danger btn-md" disabled={remove.isPending}
                  onClick={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null), onError: fail })}>{t('Удалить')}</button>
              </div>
            }>
            <p className="text-sm leading-6 text-text-secondary">
              «{removing.title}» {t('исчезнет из списка вместе с вложениями. То, что уже сохранено в меню и на складе, останется.')}
            </p>
          </Modal>
        )}
      </div>
    );
  }

  const previousUserText = [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
  return (
    <div className="ai-chat">
      {headerActions}
      {fileInput}
      <WorkspaceHeaderTitle>
        <div className="ai-head">
          <button type="button" aria-label={t('Все диалоги')} title={t('Все диалоги')} onClick={() => openChat(null)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 5-7 7 7 7" /></svg>
          </button>
          <h1>{conversation.data?.title ?? 'EDU AI'}</h1>
        </div>
      </WorkspaceHeaderTitle>
      {conversation.isPending ? <div className="ai-center"><Spinner /></div>
        : conversation.isError || !conversation.data ? (
          <div className="ai-center">
            <p className="ai-muted">{apiError(conversation.error)}</p>
            <button type="button" className="btn-secondary btn-md" onClick={() => openChat(null)}>{t('К списку диалогов')}</button>
          </div>
        ) : (
          <div className="ai-thread">
            {messages.map((message, index) => (
              <Message key={message.id} message={message} conversation={conversation.data} last={index === messages.length - 1} busy={busy || !info.allowed}
                onChoice={(option) => submit(option, [])} onRetry={() => submit(previousUserText || t('Повтори'), [])} />
            ))}
            <div ref={end} />
          </div>
        )}
      <div className="ai-dock">
        <LimitBanner status={info} onUsage={openUsage} />
        {composer}
        <p className="ai-disclaimer">{t('EDU AI может ошибаться. Проверяйте превью перед подтверждением.')}</p>
      </div>
    </div>
  );
}
