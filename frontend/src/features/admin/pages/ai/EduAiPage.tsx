import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { useDialogEscape } from '@/components/useDialogEscape';
import { apiError } from '@/lib/api';
import { clientId } from '@/lib/id';
import { useT, type TFunc } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import {
  AI_CARDS, AI_MODES, aiPercentText, aiUsedPercent, isRunning, useAiChatMutations, useAiConversation, useAiConversations, useAiStatus,
  type AiCapability, type AiConversation, type AiConversationRow, type AiFile, type AiMessage, type AiMode, type AiStatus,
} from './ai-api';
import { AiComposer, FileChip, Icon, modeName, useSaved } from './AiComposer';
import { AbilitiesModal, canUse, Insights, MemoryModal } from './AiHome';
import { AiProposalCard } from './AiProposalCard';
import { AiReportView, reportCell } from './AiReportView';
import { AiRichText } from './AiRichText';
import { AiUsagePage } from './AiUsagePage';
import './ai.css';

/** Примеры на главной: каждый виден, только если пользователю открыты нужные данные. */
const EXAMPLES: { text: string; needs: AiCapability[] }[] = [
  { text: 'Покажи все транзакции за сегодня', needs: ['financeRead'] },
  { text: 'Почему изменилась выручка за неделю?', needs: ['reportSales', 'reportOrders'] },
  { text: 'Сколько сырья закупить на следующую неделю?', needs: ['reportStock', 'recipeContent'] },
  { text: 'Есть ли подозрительные отмены и возвраты?', needs: ['reportOrders'] },
  { text: 'Кто из официантов продаёт лучше?', needs: ['reportSales'] },
  { text: 'Какие остатки заканчиваются?', needs: ['reportStock'] },
];

function Sparkle({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M11 3c.5 4.2 3.8 7.5 8 8-4.2.5-7.5 3.8-8 8-.5-4.2-3.8-7.5-8-8 4.2-.5 7.5-3.8 8-8Z" />
      <path d="M19 2c.2 1.6 1.4 2.8 3 3-1.6.2-2.8 1.4-3 3-.2-1.6-1.4-2.8-3-3 1.6-.2 2.8-1.4 3-3Z" opacity=".7" />
    </svg>
  );
}

/** Сколько секунд готовится ответ: по часам клиента с момента, когда он увидел статус. */
function useElapsed(active: boolean) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return;
    const started = performance.now();
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return seconds;
}

/** Ответ текстом для «Скопировать» и «Поделиться»: таблицы — через табуляцию, их можно вставить в Excel. */
function plainText(message: AiMessage, t: TFunc) {
  const tables = message.blocks.flatMap((block) => {
    if (block.type !== 'report') return [];
    const { report } = block;
    return [[[t(report.title), report.period].filter(Boolean).join(' · '), report.columns.map((column) => t(column.label)).join('\t'),
      ...report.rows.map((row) => report.columns.map((column) => reportCell(row[column.key], column.kind)).join('\t'))].join('\n')];
  });
  return [message.text.replace(/\*\*/g, '').replace(/^#+\s*/gm, ''), ...tables].filter(Boolean).join('\n\n');
}

function MessageActions({ message, onError }: { message: AiMessage; onError: (message: string) => void }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(false), 1600); return () => window.clearTimeout(timer); }, [copied]);
  const canShare = typeof navigator.share === 'function';
  async function copy() {
    try { await navigator.clipboard.writeText(plainText(message, t)); setCopied(true); } catch { onError(t('Не удалось скопировать')); }
  }
  return (
    <div className="ai-actions">
      <button type="button" aria-label={t(copied ? 'Скопировано' : 'Скопировать')} title={t(copied ? 'Скопировано' : 'Скопировать')} onClick={() => void copy()}>
        {copied ? <Icon size={18} width={2.2}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon> : <Icon size={18}><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5" /></Icon>}
      </button>
      {canShare && (
        <button type="button" aria-label={t('Поделиться')} title={t('Поделиться')} onClick={() => void navigator.share({ text: plainText(message, t) }).catch(() => undefined)}>
          <Icon size={18}><path d="M12 15V4M8 7.5 12 3.5l4 4M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></Icon>
        </button>
      )}
      <span aria-live="polite" className="sr-only">{copied ? t('Скопировано') : ''}</span>
    </div>
  );
}

function Message({ message, conversation, last, busy, onChoice, onRetry, onError }: {
  message: AiMessage; conversation: AiConversation; last: boolean; busy: boolean; onChoice: (text: string) => void; onRetry: () => void; onError: (message: string) => void;
}) {
  const t = useT();
  const elapsed = useElapsed(message.status === 'running');
  const attachments = message.blocks.flatMap((block) => (block.type === 'attachments' ? block.files : []));
  if (message.role === 'user') {
    return (
      <div id={`ai-${message.id}`} className="ai-msg ai-msg--user">
        <div className="ai-bubble">
          {message.text && <p>{message.text}</p>}
          {attachments.length > 0 && <div className="ai-files">{attachments.map((file) => <FileChip key={file.id} file={file} />)}</div>}
        </div>
      </div>
    );
  }
  const seconds = message.durationMs == null ? null : Math.max(1, Math.round(message.durationMs / 1000));
  return (
    <div className="ai-msg ai-msg--assistant">
      {message.status === 'running' && (
        <div className="ai-status"><span role="status" aria-live="polite">{t(message.statusText ?? 'Думаю')}…</span>{elapsed >= 4 && <time>{elapsed} {t('с')}</time>}</div>
      )}
      {message.status === 'done' && seconds != null && (
        <p className="ai-took">{t('Обработка заняла')} {seconds} {t('с')}{message.meta ? ` · ${message.meta.model} ${t(modeName(message.meta.mode))}` : ''}</p>
      )}
      {message.text && <AiRichText text={message.text} />}
      {message.blocks.map((block, index) => {
        if (block.type === 'report') return <AiReportView key={index} report={block.report} />;
        if (block.type === 'proposal') {
          const proposal = conversation.proposals.find((item) => item.id === block.proposalId);
          return proposal ? <AiProposalCard key={proposal.id} proposal={proposal} conversationId={conversation.id} onAsk={busy ? undefined : onChoice} /> : null;
        }
        if (block.type === 'memory') {
          return <p key={index} className="ai-memo"><Icon size={16}><path d="M6 4h12v16l-6-4-6 4z" /></Icon><span>{t(block.action === 'saved' ? 'Запомнено' : 'Забыто')}: {block.text}</span></p>;
        }
        return null;
      })}
      {message.status === 'failed' && (
        <div className="ai-failed" role="alert">
          <p>{message.error ?? t('Не удалось получить ответ. Попробуйте ещё раз.')}</p>
          {last && <button type="button" className="btn-secondary btn-md" disabled={busy} onClick={onRetry}>{t('Повторить')}</button>}
        </div>
      )}
      {message.status === 'done' && <MessageActions message={message} onError={onError} />}
      {last && message.status === 'done' && message.blocks.map((block, index) => block.type === 'choices' && (
        <div key={index} className="ai-choices">
          {block.options.map((option) => <button key={option} type="button" disabled={busy} onClick={() => onChoice(option)}>{option}</button>)}
        </div>
      ))}
    </div>
  );
}

/** Приветствие по времени суток, как в мессенджере: первая строка — пользователю, вторая — приглашение. */
function Greeting({ name }: { name: string }) {
  const t = useT();
  const hour = new Date().getHours();
  const hello = hour >= 5 && hour < 12 ? 'Доброе утро' : hour >= 12 && hour < 18 ? 'Добрый день' : 'Добрый вечер';
  return <h2 className="ai-greeting">{t(hello)}{name ? `, ${name}` : ''}!<span>{t('Что посчитать или сделать?')}</span></h2>;
}

/** История диалогов: выезжает слева по кнопке в шапке. */
function HistoryDrawer({ rows, loading, current, onOpen, onNew, onRemove, onMemory, onClose }: {
  rows: AiConversationRow[]; loading: boolean; current: string | null; onOpen: (id: string) => void; onNew: () => void; onRemove: (row: AiConversationRow) => void; onMemory?: () => void; onClose: () => void;
}) {
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  useDialogEscape(panel, true, onClose);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);
  const found = search.trim() ? rows.filter((row) => row.title.toLowerCase().includes(search.trim().toLowerCase())) : rows;
  return createPortal(
    <div className="ai-drawer" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={panel} data-modal-panel role="dialog" aria-modal="true" aria-label={t('Диалоги')} tabIndex={-1} className="ai-drawer-panel">
        <header>
          <h2>{t('Диалоги')}</h2>
          <button type="button" className="ai-icon-btn" aria-label={t('Закрыть')} onClick={onClose}><Icon width={2.2}><path d="M6 6l12 12M18 6 6 18" /></Icon></button>
        </header>
        <button type="button" className="ai-drawer-new" onClick={onNew}><Icon><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M18.4 2.9a1.9 1.9 0 0 1 2.7 2.7L13 13.7 9.5 14.5l.8-3.5z" /></Icon>{t('Новый диалог')}</button>
        {rows.length > 8 && <input type="search" className="input ai-drawer-search" value={search} placeholder={t('Поиск по диалогам')} aria-label={t('Поиск по диалогам')} onChange={(event) => setSearch(event.target.value)} />}
        {loading ? <div className="ai-drawer-empty"><Spinner /></div> : found.length === 0 ? <p className="ai-drawer-empty ai-muted">{t(rows.length ? 'Ничего не найдено' : 'Диалогов пока нет')}</p> : (
          <ul className="app-scrollbar-subtle">
            {found.map((row) => (
              <li key={row.id} className={row.id === current ? 'is-current' : undefined}>
                <button type="button" aria-current={row.id === current ? 'page' : undefined} onClick={() => onOpen(row.id)}>
                  <span>{row.title}</span>
                  <small>{new Date(row.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</small>
                </button>
                <button type="button" className="ai-icon-btn" aria-label={`${t('Удалить диалог')}: ${row.title}`} title={t('Удалить диалог')} onClick={() => onRemove(row)}><Icon size={16}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Icon></button>
              </li>
            ))}
          </ul>
        )}
        {onMemory && <button type="button" className="ai-drawer-new ai-drawer-memory" onClick={onMemory}><Icon><path d="M6 4h12v16l-6-4-6 4z" /></Icon>{t('Память')}</button>}
      </div>
    </div>,
    document.body,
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
  const complain = (message: string) => push({ message, type: 'error', at: new Date().toISOString() });
  const fail = (error: unknown) => complain(apiError(error));
  const userName = useAuth((state) => state.user?.name ?? '');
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
  const [history, setHistory] = useState(false);
  const [memory, setMemory] = useState(false);
  const [abilities, setAbilities] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useSaved<AiMode>('edu-ai:mode', AI_MODES, 'auto');
  const [removing, setRemoving] = useState<{ id: string; title: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** «Меню с фото», «Распознать накладную»: просьба, которая уходит сразу после выбора файлов. */
  const sendAfterUpload = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const running = isRunning(conversation.data);
  const busy = send.isPending || running;
  const messages = conversation.data?.messages ?? [];
  const lastMessage = messages[messages.length - 1];

  // Пока ответ готовится, чат держится внизу; готовый ответ открывается с начала — с вопроса, а не с хвоста длинной таблицы.
  const lastAsked = messages.filter((message) => message.role === 'user').pop()?.id;
  useEffect(() => {
    // scrollIntoView сдвинул бы и саму страницу вместе с шапкой: двигаем только область раздела.
    const area = end.current?.closest('.workspace-main');
    if (!area) return;
    const question = lastMessage?.status === 'done' && lastAsked ? document.getElementById(`ai-${lastAsked}`) : null;
    area.scrollTop = question ? area.scrollTop + question.getBoundingClientRect().top - area.getBoundingClientRect().top - 16 : area.scrollHeight;
  }, [lastAsked, lastMessage?.id, lastMessage?.status, lastMessage?.statusText]);
  // Ответ готов: обновляем израсходованный лимит и список диалогов.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) {
      void qc.invalidateQueries({ queryKey: ['edu-ai', 'status'] });
      void qc.invalidateQueries({ queryKey: ['edu-ai', 'conversations'] });
    }
    wasRunning.current = running;
  }, [running, qc]);
  useEffect(() => { setDraft(''); setFiles([]); setHistory(false); }, [chatId]);

  const openChat = (id: string | null) => setRoute(id ? { section: 'ai', chat: id } : { section: 'ai' });
  const openUsage = () => setRoute({ section: 'ai', view: 'usage' });

  function submit(text: string, attachments: AiFile[] = files) {
    if (send.isPending) return;
    send.mutate({ conversationId: chatId ?? undefined, text: text.trim(), attachmentIds: attachments.map((file) => file.id), clientKey: clientId(),
      // Сервер прежней версии незнакомых полей не принимает: режим уходит, только если он о нём сообщил.
      ...(status.data?.modes ? { mode } : {}), ...(status.data?.cards ? { cards: AI_CARDS.filter((card) => status.data.cards?.includes(card)) } : {}) }, {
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

  function pick(prompt: string | null = null) {
    sendAfterUpload.current = prompt;
    picker.current?.click();
  }

  async function onFiles(chosen: File[]) {
    if (picker.current) picker.current.value = '';
    const prompt = sendAfterUpload.current;
    sendAfterUpload.current = null;
    const limits = status.data?.limits;
    if (!chosen.length || !limits || uploading) return;
    const most = limits.maxFilesPerMessage ?? limits.maxFiles;
    if (files.length + chosen.length > most) {
      complain(`${t('Можно прикрепить не больше')} ${most} ${t('файлов')}`);
      return;
    }
    if (chosen.some((file) => file.size > limits.maxFileMb * 1024 * 1024)) {
      complain(`${t('Файл больше')} ${limits.maxFileMb} ${t('МБ')}`);
      return;
    }
    // Страницы меню уходят частями: сервер принимает за раз не больше limits.maxFiles файлов.
    const saved: AiFile[] = [];
    let complete = true;
    setUploading(true);
    try {
      for (let at = 0; at < chosen.length; at += limits.maxFiles) saved.push(...await upload.mutateAsync(chosen.slice(at, at + limits.maxFiles)));
    } catch (error) {
      complete = false;
      fail(error);
    }
    setUploading(false);
    if (complete && prompt && !draft.trim()) submit(prompt, [...files, ...saved]);
    else {
      setFiles((own) => [...own, ...saved]);
      if (prompt && saved.length) setDraft((own) => own || prompt);
    }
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

  const used = aiUsedPercent(info);
  const headerActions = (
    <WorkspaceHeaderActions>
      {chatId && !usage && <button type="button" className="ai-new" aria-label={t('Новый диалог')} title={t('Новый диалог')} onClick={() => openChat(null)}><Icon><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M18.4 2.9a1.9 1.9 0 0 1 2.7 2.7L13 13.7 9.5 14.5l.8-3.5z" /></Icon></button>}
      <button type="button" className="ai-usage-pill" onClick={openUsage} title={t('Использование и оплата')}>
        <span><span className="ai-wide">{t('Использовано')} </span><b>{aiPercentText(used)}</b></span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 5 7 7-7 7" /></svg>
        <i aria-hidden><i style={{ width: `${used}%` }} data-high={used >= 80 || undefined} /></i>
      </button>
    </WorkspaceHeaderActions>
  );

  if (usage) return <>{headerActions}<AiUsagePage status={info} onBack={() => openChat(chatId)} /></>;

  const accept = info.attachments?.length ? ['image/jpeg', 'image/png', 'application/pdf', ...info.attachments].join(',') : 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';
  const fileInput = <input ref={picker} type="file" hidden multiple accept={accept} onChange={(event) => void onFiles([...(event.target.files ?? [])])} />;
  const composer = (
    <AiComposer status={info} busy={busy} files={files} uploading={uploading} value={draft} compact={!chatId} mode={mode} onMode={setMode} onChange={setDraft} onError={complain}
      onSend={() => submit(draft)} onPick={() => pick()} onFiles={(chosen) => void onFiles(chosen)} onRemoveFile={(id) => setFiles(files.filter((file) => file.id !== id))} />
  );
  const header = (
    <WorkspaceHeaderTitle>
      <div className="ai-head">
        <button type="button" className="ai-head-menu" aria-label={t('Диалоги')} title={t('Диалоги')} aria-haspopup="dialog" onClick={() => setHistory(true)}><Icon><path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2L3.5 8.5M3.5 4v4.5H8M12 7.5V12l3.2 2" /></Icon></button>
        <h1>{chatId ? conversation.data?.title ?? 'EDU AI' : 'EDU AI'}</h1>
      </div>
    </WorkspaceHeaderTitle>
  );
  const overlays = (
    <>
      {history && <HistoryDrawer rows={list.data ?? []} loading={list.isPending} current={chatId} onClose={() => setHistory(false)} onRemove={setRemoving}
        onOpen={(id) => { setHistory(false); openChat(id); }} onNew={() => { setHistory(false); openChat(null); }} onMemory={info.cards ? () => { setHistory(false); setMemory(true); } : undefined} />}
      {memory && <MemoryModal onError={complain} onClose={() => setMemory(false)} />}
      {removing && (
        <Modal open kind="dialog" onClose={() => setRemoving(null)} title={t('Удалить диалог?')} manageFocus
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary btn-md" onClick={() => setRemoving(null)}>{t('Отмена')}</button>
              <button type="button" className="btn-danger btn-md" disabled={remove.isPending}
                onClick={() => remove.mutate(removing.id, { onSuccess: () => { if (removing.id === chatId) openChat(null); setRemoving(null); }, onError: fail })}>{t('Удалить')}</button>
            </div>
          }>
          <p className="text-sm leading-6 text-text-secondary">
            «{removing.title}» {t('исчезнет из списка вместе с вложениями. То, что уже сохранено в меню и на складе, останется.')}
          </p>
        </Modal>
      )}
    </>
  );

  if (!chatId) {
    // Когда помощнику есть что подсказать по данным, общих примеров меньше.
    const examples = EXAMPLES.filter((example) => canUse(info, example)).slice(0, info.cards ? 2 : 4);
    const compose = (text: string) => { setDraft(text); document.querySelector<HTMLTextAreaElement>('.ai-composer textarea')?.focus(); };
    return (
      <div className="ai-home">
        {headerActions}
        {header}
        {fileInput}
        {overlays}
        <div className="ai-home-top">
          <Greeting name={userName.trim().split(/\s+/)[0] ?? ''} />
          <div className="ai-quick">
            {canUse(info, { needs: ['menuWrite'], card: 'menu_import' }) && (
              <button type="button" disabled={!info.allowed || uploading} onClick={() => pick(t('Добавь блюда из этого меню и распредели по категориям'))}>
                <Icon size={18}><path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></Icon>{t('Меню с фото')}
              </button>
            )}
            {info.capabilities.menuWrite && (
              <button type="button" disabled={!info.allowed} onClick={() => compose(t('Добавь блюдо '))}>
                <Icon size={18} width={2}><path d="M12 5v14M5 12h14" /></Icon>{t('Добавить блюдо')}
              </button>
            )}
            {info.capabilities.invoiceImport && (
              <button type="button" disabled={!info.allowed || uploading} onClick={() => pick(t('Распознай накладную'))}>
                <Icon size={18}><path d="M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4" /></Icon>{t('Распознать накладную')}
              </button>
            )}
            {examples.map(({ text }) => <button key={text} type="button" disabled={busy || !info.allowed} onClick={() => submit(t(text), [])}>{t(text)}</button>)}
            {info.cards && <button type="button" aria-haspopup="dialog" onClick={() => setAbilities(true)}><Sparkle size={16} />{t('Все возможности')}</button>}
          </div>
          <Insights enabled={!!info.cards} disabled={busy || uploading || !info.allowed} onAsk={(item) => (item.attach ? pick(t(item.prompt)) : submit(t(item.prompt), []))} />
        </div>
        {abilities && <AbilitiesModal status={info} onClose={() => setAbilities(false)} onPick={(text, attach) => { setAbilities(false); if (attach) pick(text); else compose(text); }} />}
        <div className="ai-dock">
          <LimitBanner status={info} onUsage={openUsage} />
          {composer}
          <p className="ai-disclaimer">{t('EDU AI может ошибаться. Изменения сохраняются только после вашего подтверждения.')}</p>
        </div>
      </div>
    );
  }

  const previousUserText = [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
  return (
    <div className="ai-chat">
      {headerActions}
      {fileInput}
      {header}
      {overlays}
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
                onChoice={(option) => submit(option, [])} onRetry={() => submit(previousUserText || t('Повтори'), [])} onError={complain} />
            ))}
            <div ref={end} />
          </div>
        )}
      <div className="ai-dock">
        <LimitBanner status={info} onUsage={openUsage} />
        {composer}
        <p className="ai-disclaimer">{t('EDU AI может ошибаться. Изменения сохраняются только после вашего подтверждения.')}</p>
      </div>
    </div>
  );
}
