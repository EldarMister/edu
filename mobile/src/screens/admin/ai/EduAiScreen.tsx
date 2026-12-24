// Port of PWA features/admin/pages/ai/EduAiPage.tsx (+ ai.css): the «EDU AI» section — a chat with dialogue history and
// attachments. The server prepares the answer and reports what it is doing; changes come as previews saved only after
// «Подтвердить».
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Clipboard, KeyboardAvoidingView, Platform, Share, StyleSheet, useWindowDimensions } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useReducedMotion } from 'react-native-reanimated';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text, type TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useRadioFloatingBottom } from '@/features/ptt/radioVisibility';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useLocale } from '@/store/locale';
import { useNotifications } from '@/store/notifications';
import { colors, radius, spacing, useThemeColors, useThemeMode } from '@/theme';
import {
  AI_USED_HIGH, aiExamples, aiGreeting, aiModeName, aiPercentText, aiPlainText, aiShimmer, aiTookSeconds, aiUsedPercent, mixHex, parseAiLink,
} from '@/utils/eduAi';
import {
  AI_CARDS, AI_MODES, aiClientKey, isRunning, useAiChatMutations, useAiConversation, useAiConversations, useAiStatus,
  type AiConversation, type AiFile, type AiLink, type AiMessage, type AiMode, type AiStatus,
} from '@/services/api/ai';
import type { RootStackParamList } from '@/navigation/types';
import type { AdminSection } from '@/navigation/adminWorkspaceNavigation';
import { pickFiles, type PickedFile } from '../WarehouseWriteoffFileImport';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AiComposer, FileChip, useSaved } from './AiComposer';
import { aiAttachLabel, aiCanUse, aiFilesProblem, aiFileTypes, aiMostFiles, aiUploadParts } from './aiBatch';
import { AiHistoryDrawer } from './AiHistoryDrawer';
import { AbilitiesModal, Insights, MemoryModal } from './AiHome';
import { AiProposalCard } from './AiProposalCard';
import { AiReportView } from './AiReportView';
import { AiRichText } from './AiRichText';
import { AiUsagePage } from './AiUsagePage';
import { AI_ICON, AiButton, AiIcon, AiLinkContext, AiMark, Choices, Sparkle } from './aiUi';

/** «с»: the PWA translates it as «сек», but here the same key is also the «с» of «с 12.12.2026» on the platform. */
function useSecondsLabel() {
  return useLocale((state) => state.locale) === 'ky' ? 'сек' : 'с';
}

/** PWA useElapsed: how long the answer is being prepared, by this device's clock since it saw the status. */
function useElapsed(active: boolean) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const started = Date.now();
    setSeconds(0);
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return seconds;
}

/** .ai-status: a light runs along the text, letter by letter (the browser moves a gradient behind it). */
function Shimmer({ children }: { children: string }) {
  const palette = useThemeColors();
  const still = useReducedMotion();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (still) return undefined;
    const started = Date.now();
    const timer = setInterval(() => setPhase(((Date.now() - started) % 1800) / 1800), 66);
    return () => clearInterval(timer);
  }, [still]);
  if (still) return <Text style={[styles.status, styles.statusStill]} accessibilityLiveRegion="polite">{children}</Text>;
  const letters = [...children];
  return <Text style={styles.status} accessibilityLiveRegion="polite" accessibilityLabel={children}>
    {letters.map((letter, index) => <Text key={index} style={{ color: mixHex(palette.textLight, palette.textPrimary, aiShimmer(index / Math.max(1, letters.length - 1), phase)) }}>{letter}</Text>)}
  </Text>;
}

/** .ai-actions: copy the answer or hand it to another app. */
function MessageActions({ message, onError }: { message: AiMessage; onError: (message: string) => void }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    try { Clipboard.setString(aiPlainText(message, t)); setCopied(true); } catch { onError(t('Не удалось скопировать')); }
  };
  return <View style={styles.actions}>
    <FastPressable accessibilityRole="button" accessibilityLabel={t(copied ? 'Скопировано' : 'Скопировать')} onPress={copy} style={styles.action}>
      <AiIcon d={copied ? AI_ICON.done : AI_ICON.copy} size={18} width={copied ? 2.2 : 1.9} color={colors.textMuted} />
    </FastPressable>
    <FastPressable accessibilityRole="button" accessibilityLabel={t('Поделиться')} onPress={() => void Share.share({ message: aiPlainText(message, t) }).catch(() => undefined)}
      style={styles.action}>
      <AiIcon d={AI_ICON.share} size={18} color={colors.textMuted} />
    </FastPressable>
  </View>;
}

function Message({ message, conversation, last, busy, phone, onChoice, onRetry, onError }: {
  message: AiMessage; conversation: AiConversation; last: boolean; busy: boolean; phone: boolean;
  onChoice: (text: string) => void; onRetry: () => void; onError: (message: string) => void;
}) {
  const t = useT();
  const secondsLabel = useSecondsLabel();
  const dark = useThemeMode() === 'dark';
  const elapsed = useElapsed(message.status === 'running');
  const attachments = message.blocks.flatMap((block) => (block.type === 'attachments' ? block.files : []));
  if (message.role === 'user') {
    return <View style={styles.userRow}>
      {/* max-width: min(78%, 620px); 88% on a phone. */}
      <View style={[styles.bubbleBox, phone && styles.bubbleBoxPhone]}>
        <View style={[styles.bubble, { backgroundColor: dark ? '#252525' : '#EEF2F7' }]}>
          {message.text ? <Text style={styles.bubbleText}>{message.text}</Text> : null}
          {attachments.length > 0 && <View style={[styles.files, !!message.text && styles.bubbleFiles]}>
            {attachments.map((file) => <FileChip key={file.id} file={file} onCard />)}
          </View>}
        </View>
      </View>
    </View>;
  }
  const seconds = aiTookSeconds(message.durationMs);
  return <View style={styles.assistant}>
    {message.status === 'running' && <View style={styles.statusRow}>
      <Shimmer>{`${t(message.statusText ?? 'Думаю')}…`}</Shimmer>
      {elapsed >= 4 ? <Text style={styles.elapsed} numberOfLines={1}>{elapsed} {secondsLabel}</Text> : null}
    </View>}
    {message.status === 'done' && seconds != null && <Text style={styles.took}>
      {t('Обработка заняла')} {seconds} {secondsLabel}{message.meta ? ` · ${message.meta.model} ${t(aiModeName(message.meta.mode))}` : ''}
    </Text>}
    {message.text ? <AiRichText text={message.text} /> : null}
    {message.blocks.map((block, index) => {
      if (block.type === 'report') return <AiReportView key={index} report={block.report} />;
      if (block.type === 'proposal') {
        const proposal = conversation.proposals.find((item) => item.id === block.proposalId);
        return proposal ? <AiProposalCard key={proposal.id} proposal={proposal} conversationId={conversation.id} onAsk={busy ? undefined : onChoice} /> : null;
      }
      if (block.type === 'memory') {
        return <View key={index} style={styles.memo}>
          <View style={styles.memoIcon}><AiIcon d={AI_ICON.bookmark} size={16} color={colors.textMuted} /></View>
          <Text style={styles.memoText}>{t(block.action === 'saved' ? 'Запомнено' : 'Забыто')}: {block.text}</Text>
        </View>;
      }
      return null;
    })}
    {message.status === 'failed' && <View style={styles.failed} accessibilityRole="alert">
      <Text style={styles.failedText}>{message.error ?? t('Не удалось получить ответ. Попробуйте ещё раз.')}</Text>
      {last ? <AiButton title="Повторить" disabled={busy} onPress={onRetry} /> : null}
    </View>}
    {message.status === 'done' && <MessageActions message={message} onError={onError} />}
    {last && message.status === 'done' && message.blocks.map((block, index) => block.type === 'choices'
      ? <Choices key={index} options={block.options} disabled={busy} onPick={onChoice} /> : null)}
  </View>;
}

/** Приветствие по времени суток, как в мессенджере: первая строка — пользователю, вторая — приглашение. */
function Greeting({ name, phone }: { name: string; phone: boolean }) {
  const t = useT();
  return <Text style={[styles.greeting, phone && styles.greetingPhone]} accessibilityRole="header">
    {t(aiGreeting(new Date().getHours()))}{name ? `, ${name}` : ''}!{'\n'}<Text style={styles.greetingAsk}>{t('Что посчитать или сделать?')}</Text>
  </Text>;
}

/** .ai-quick: a pill that starts something; the actions have a primary icon, «Все возможности» — the EDU AI mark. */
function QuickButton({ icon, iconWidth, sparkle, label, phone, disabled, onPress }: {
  icon?: string; iconWidth?: number; sparkle?: boolean; label: string; phone: boolean; disabled?: boolean; onPress: () => void;
}) {
  const palette = useThemeColors();
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={[styles.quick, disabled && styles.disabled]}>
    {icon ? <AiIcon d={icon} size={18} color={colors.primary} width={iconWidth} /> : null}
    {sparkle ? <Sparkle size={16} color={palette.primary} /> : null}
    <Text style={[styles.quickText, phone && styles.quickTextPhone]}>{label}</Text>
  </FastPressable>;
}

/** Почему сейчас нельзя отправить запрос и что с этим делать. */
function LimitBanner({ status, onUsage }: { status: AiStatus; onUsage: () => void }) {
  const t = useT();
  if (status.allowed) return null;
  return <View style={styles.banner} accessibilityRole="summary">
    <Text style={styles.bannerText}>{status.reason ?? t('EDU AI сейчас недоступен.')}</Text>
    <AiButton title="Использование и оплата" onPress={onUsage} />
  </View>;
}

/** .ai-usage-pill: «Использовано N%» with a meter, in the workspace header; a phone shows the percent alone. */
function UsagePill({ status, phone, onPress }: { status: AiStatus; phone: boolean; onPress: () => void }) {
  const t = useT();
  const palette = useThemeColors();
  const used = aiUsedPercent(status);
  return <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Использование и оплата')}. ${t('Использовано')} ${aiPercentText(used)}`} onPress={onPress}
    style={[styles.pill, phone && styles.pillPhone]}>
    <View style={styles.pillBody}>
      <Text style={[styles.pillText, phone && styles.pillTextPhone]} numberOfLines={1}>
        {phone ? '' : `${t('Использовано')} `}<Text style={styles.pillStrong}>{aiPercentText(used)}</Text>
      </Text>
      <View style={[styles.pillMeter, { backgroundColor: palette.border }]}>
        <View style={[styles.pillFill, { width: `${used}%`, backgroundColor: used >= AI_USED_HIGH ? palette.warning : palette.primary }]} />
      </View>
    </View>
    <AiIcon d={AI_ICON.chevronRight} size={16} color={colors.textMuted} width={2} />
  </FastPressable>;
}

/** .ai-head-menu, .ai-new: round buttons of the header. */
function HeadButton({ icon, label, phone, onPress }: { icon: string; label: string; phone: boolean; onPress: () => void }) {
  const dark = useThemeMode() === 'dark';
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={[styles.headButton, phone && styles.headButtonPhone, { backgroundColor: dark ? '#2B2B2B' : '#F1F3F6' }]}>
    <AiIcon d={icon} />
  </FastPressable>;
}

function Center({ children }: { children: React.ReactNode }) {
  return <View style={styles.center}>{children}</View>;
}

/**
 * Раздел «EDU AI»: чат с историей диалогов и вложениями. Ответ готовит сервер; в чате виден его фактический статус,
 * а изменения показываются как превью — они сохраняются только после «Подтвердить».
 */
export function EduAiScreen({ usage, onUsage, onOpenApp, onOpenPurchase }: {
  /** PWA ?view=usage — the page title follows it. */
  usage: boolean;
  onUsage: (open: boolean) => void;
  onOpenApp: () => void;
  /** «Открыть поставку № …» opens the supply itself where the workspace can. */
  onOpenPurchase?: (id: string) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { width, height } = useWindowDimensions();
  const phone = width <= 640;
  /** PWA .poster-workspace .workspace-main: 12 beside the page on a phone, 20 from 640. */
  const gutter = { paddingHorizontal: width < 640 ? 12 : 20 };
  const push = useNotifications((state) => state.push);
  const complain = (message: string) => push({ message, type: 'error', at: new Date().toISOString() });
  const fail = (error: unknown) => complain(apiError(error));
  const userName = useAuth((state) => state.user?.name ?? '');
  const [chatId, setChatId] = useState<string | null>(null);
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
  const typed = useRef(draft);
  typed.current = draft;
  const [mode, setMode] = useSaved<AiMode>('edu-ai:mode', AI_MODES, 'auto');
  const input = useRef<TextInput>(null);
  const thread = useRef<React.ElementRef<typeof ScrollView>>(null);
  /** Where the thread stands: a growing one (tables lay out after the first pass) is placed again until `until`. */
  const place = useRef({ until: 0, view: 0, content: 0, question: 0, toQuestion: false });

  const running = isRunning(conversation.data);
  const busy = send.isPending || running;
  const messages = conversation.data?.messages ?? [];
  const lastMessage = messages[messages.length - 1];

  // Пока ответ готовится, чат держится внизу; готовый ответ открывается с начала — с вопроса, а не с хвоста длинной таблицы.
  const lastAsked = messages.filter((message) => message.role === 'user').pop()?.id;
  const settle = useCallback(() => {
    const at = place.current;
    if (Date.now() > at.until || !at.view) return;
    const bottom = Math.max(0, at.content - at.view);
    thread.current?.scrollTo({ y: at.toQuestion ? Math.min(bottom, Math.max(0, at.question - 16)) : bottom, animated: false });
  }, []);
  // Карточка на сотни позиций рисуется частями: место в чате держится, пока она растёт.
  const grown = useCallback((content: number) => {
    const at = place.current;
    at.content = content;
    if (Date.now() <= at.until) at.until = Date.now() + 800;
    settle();
  }, [settle]);
  useEffect(() => {
    place.current.until = Date.now() + 800;
    place.current.toQuestion = lastMessage?.status === 'done' && !!lastAsked;
    settle();
  }, [settle, lastAsked, lastMessage?.id, lastMessage?.status, lastMessage?.statusText]);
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

  const openChat = (id: string | null) => { setChatId(id); onUsage(false); };
  const openUsage = () => onUsage(true);
  // PWA --edu-ptt-floating-bottom: the radio button stands above the field, not on its microphone; on a big screen the
  // field of the home page is in the middle and the button stays in the corner.
  const docked = open && !usage && (!!chatId || width < 768 || height < 700);
  useRadioFloatingBottom(docked ? 176 : null);

  // The phone's «Назад» (the browser's in the PWA) leaves the usage page for the dialogue and the dialogue for the list.
  useEffect(() => {
    if (!open || (!chatId && !usage)) return undefined;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!usage) setChatId(null);
      onUsage(false);
      return true;
    });
    return () => back.remove();
  }, [open, chatId, usage, onUsage]);

  // PWA <Link to="?section=…">: the link opens that screen of this workspace.
  const openLink = useCallback((link: AiLink) => {
    const target = parseAiLink(link.href);
    if (target.section === 'warehouse' && target.editor === 'purchase' && target.id && onOpenPurchase) {
      onOpenPurchase(target.id);
      return;
    }
    if (!target.section) return;
    navigation.navigate('Admin', { section: target.section as AdminSection, view: (target.view ?? undefined) as never });
  }, [navigation, onOpenPurchase]);

  function submit(text: string, attachments: AiFile[] = files) {
    if (send.isPending) return;
    send.mutate({ conversationId: chatId ?? undefined, text: text.trim(), attachmentIds: attachments.map((file) => file.id), clientKey: aiClientKey(),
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

  /** `prompt` — «Меню с фото», «Распознать накладную»: просьба, которая уходит сразу после выбора файлов. */
  async function pick(prompt: string | null = null) {
    const limits = status.data?.limits;
    if (!limits || uploading) return;
    let chosen: PickedFile[];
    try {
      chosen = await pickFiles(aiFileTypes(status.data?.attachments), aiAttachLabel(status.data), Math.max(1, aiMostFiles(limits) - files.length));
    } catch (error) { fail(error); return; }
    if (!chosen.length) return;
    const problem = aiFilesProblem(chosen, files.length, limits);
    if (problem) {
      complain(problem === 'count' ? `${t('Можно прикрепить не больше')} ${aiMostFiles(limits)} ${t('файлов')}` : `${t('Файл больше')} ${limits.maxFileMb} ${t('МБ')}`);
      return;
    }
    // Страницы меню уходят частями: сервер принимает за раз не больше limits.maxFiles файлов.
    const saved: AiFile[] = [];
    let complete = true;
    setUploading(true);
    try {
      for (const part of aiUploadParts(chosen, limits.maxFiles)) saved.push(...await upload.mutateAsync(part));
    } catch (error) {
      complete = false;
      fail(error);
    }
    setUploading(false);
    if (complete && prompt && !typed.current.trim()) submit(prompt, [...files, ...saved]);
    else {
      setFiles((own) => [...own, ...saved]);
      if (prompt && saved.length) setDraft((own) => own || prompt);
    }
  }

  if (status.isPending) return <Center><ActivityIndicator color={colors.primary} /></Center>;
  if (status.isError || !status.data) {
    return <Center>
      <Text style={styles.centerMuted}>{t('Не удалось открыть EDU AI.')}</Text>
      <AiButton title="Повторить" onPress={() => void status.refetch()} />
    </Center>;
  }
  const info = status.data;
  if (!open) {
    return <Center>
      <AiMark size={56} icon={30} />
      <Text style={styles.centerTitle}>EDU AI</Text>
      <Text style={styles.centerMuted}>
        {!info.enabled ? t('Раздел EDU AI пока выключен.')
          : info.state === 'blocked' ? info.reason ?? t('EDU AI отключён.')
            : t(info.canManage ? 'Подключите EDU AI в разделе «Приложения», чтобы начать.' : 'EDU AI не подключён. Подключить приложение может владелец.')}
      </Text>
      {info.enabled && info.state !== 'blocked' && info.canManage ? <AiButton variant="primary" title="Открыть в «Приложениях»" onPress={onOpenApp} /> : null}
    </Center>;
  }

  const headerActions = <WorkspaceHeaderActions oneRow>
    {chatId && !usage ? <HeadButton icon={AI_ICON.compose} label={t('Новый диалог')} phone={phone} onPress={() => openChat(null)} /> : null}
    <UsagePill status={info} phone={phone} onPress={openUsage} />
  </WorkspaceHeaderActions>;

  if (usage) return <AiLinkContext.Provider value={openLink}>{headerActions}<AiUsagePage status={info} onBack={() => openChat(chatId)} /></AiLinkContext.Provider>;

  const header = <WorkspaceHeaderTitle title={chatId ? conversation.data?.title ?? 'EDU AI' : 'EDU AI'} compact={phone}
    leading={<HeadButton icon={AI_ICON.history} label={t('Диалоги')} phone={phone} onPress={() => setHistory(true)} />} />;
  const drawer = history ? <AiHistoryDrawer rows={list.data ?? []} loading={list.isPending} current={chatId} removing={remove.isPending} onClose={() => setHistory(false)}
    onOpen={(id) => { setHistory(false); openChat(id); }} onNew={() => { setHistory(false); openChat(null); }}
    onRemove={(row, done) => remove.mutate(row.id, { onSuccess: () => { done(); if (row.id === chatId) openChat(null); }, onError: fail })}
    // iOS does not open a second window until the first one has gone.
    onMemory={info.cards ? () => { setHistory(false); setTimeout(() => setMemory(true), 100); } : undefined} /> : null;
  const overlays = <>
    {drawer}
    <MemoryModal visible={memory} onError={complain} onClose={() => setMemory(false)} />
  </>;
  const dock = <View style={styles.dock}>
    <LimitBanner status={info} onUsage={openUsage} />
    <AiComposer status={info} busy={busy} files={files} uploading={uploading} value={draft} compact={!chatId} mode={mode} inputRef={input}
      onMode={setMode} onChange={setDraft} onError={complain} onSend={() => submit(draft)} onPick={() => void pick()}
      onRemoveFile={(id) => setFiles(files.filter((file) => file.id !== id))} />
    <Text style={styles.disclaimer}>{t('EDU AI может ошибаться. Изменения сохраняются только после вашего подтверждения.')}</Text>
  </View>;

  if (!chatId) {
    const compose = (text: string) => { setDraft(text); input.current?.focus(); };
    // Когда помощнику есть что подсказать по данным, общих примеров меньше.
    const examples = aiExamples(info.capabilities).slice(0, info.cards ? 2 : 4);
    const top = <View style={[styles.homeTop, phone && styles.homeTopPhone]}>
      <Greeting name={userName.trim().split(/\s+/)[0] ?? ''} phone={phone} />
      <View style={styles.quickRow}>
        {aiCanUse(info, { needs: ['menuWrite'], card: 'menu_import' }) && <QuickButton icon={AI_ICON.camera} label={t('Меню с фото')} phone={phone} disabled={!info.allowed || uploading}
          onPress={() => void pick(t('Добавь блюда из этого меню и распредели по категориям'))} />}
        {info.capabilities.menuWrite && <QuickButton icon={AI_ICON.plus} iconWidth={2} label={t('Добавить блюдо')} phone={phone} disabled={!info.allowed}
          onPress={() => compose(t('Добавь блюдо '))} />}
        {info.capabilities.invoiceImport && <QuickButton icon={AI_ICON.invoice} label={t('Распознать накладную')} phone={phone} disabled={!info.allowed || uploading}
          onPress={() => void pick(t('Распознай накладную'))} />}
        {examples.map((text) => <QuickButton key={text} label={t(text)} phone={phone} disabled={busy || !info.allowed} onPress={() => submit(t(text), [])} />)}
        {info.cards && <QuickButton sparkle label={t('Все возможности')} phone={phone} onPress={() => setAbilities(true)} />}
      </View>
      <Insights enabled={!!info.cards} disabled={busy || uploading || !info.allowed} onAsk={(item) => (item.attach ? void pick(t(item.prompt)) : submit(t(item.prompt), []))} />
    </View>;
    return <AiLinkContext.Provider value={openLink}>
      {headerActions}
      {header}
      {overlays}
      <AbilitiesModal visible={abilities} status={info} onClose={() => setAbilities(false)} onPick={(text, attach) => (attach ? void pick(text) : compose(text))} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* На телефоне поле прижато к низу, на широком экране стоит под приветствием посередине. */}
        <ScrollView style={styles.flex} contentContainerStyle={[styles.home, gutter]} keyboardShouldPersistTaps="handled">
          <View style={[styles.homeInner, phone && styles.homeInnerPhone]}>
            {top}
            {phone ? null : dock}
          </View>
        </ScrollView>
        {phone ? <View style={gutter}>{dock}</View> : null}
      </KeyboardAvoidingView>
    </AiLinkContext.Provider>;
  }

  const previousUserText = [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
  return <AiLinkContext.Provider value={openLink}>
    {headerActions}
    {header}
    {overlays}
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {conversation.isPending ? <Center><ActivityIndicator color={colors.primary} /></Center>
        : conversation.isError || !conversation.data ? <Center>
          <Text style={styles.centerMuted}>{apiError(conversation.error)}</Text>
          <AiButton title="К списку диалогов" onPress={() => openChat(null)} />
        </Center> : <ScrollView key={chatId} ref={thread} style={styles.flex} contentContainerStyle={[styles.threadPage, gutter]} keyboardShouldPersistTaps="handled"
          onLayout={(event) => { place.current.view = event.nativeEvent.layout.height; settle(); }}
          onContentSizeChange={(_, contentHeight) => grown(contentHeight)}
          onTouchStart={() => { place.current.until = 0; }} onScrollBeginDrag={() => { place.current.until = 0; }}>
          {messages.map((message, index) => <View key={message.id} style={styles.threadItem}
            onLayout={message.id === lastAsked ? (event) => { place.current.question = event.nativeEvent.layout.y; settle(); } : undefined}>
            <Message message={message} conversation={conversation.data} last={index === messages.length - 1} busy={busy || !info.allowed} phone={phone}
              onChoice={(option) => submit(option, [])} onRetry={() => submit(previousUserText || t('Повтори'), [])} onError={complain} />
          </View>)}
        </ScrollView>}
      <View style={[styles.dockPage, gutter]}>{dock}</View>
    </KeyboardAvoidingView>
  </AiLinkContext.Provider>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  disabled: { opacity: 0.5 },
  center: { flex: 1, minHeight: 320, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  centerTitle: { fontSize: 22, lineHeight: 28, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  centerMuted: { maxWidth: 420, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },

  home: { flexGrow: 1, alignItems: 'center', paddingTop: 16 },
  homeInner: { flexGrow: 1, width: '100%', maxWidth: 760, justifyContent: 'center', gap: 28 },
  homeInnerPhone: { gap: 0 },
  homeTop: { alignItems: 'center', gap: 22 },
  homeTopPhone: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  greeting: { fontSize: 32, lineHeight: 40, fontWeight: '600', letterSpacing: -0.32, color: colors.textPrimary, textAlign: 'center' },
  greetingPhone: { fontSize: 28, lineHeight: 36, letterSpacing: -0.28 },
  greetingAsk: { color: colors.textLight },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  quick: { maxWidth: '100%', minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.pill, backgroundColor: colors.card },
  quickText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  quickTextPhone: { fontSize: 13 },

  memo: { flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'flex-start', gap: 7 },
  memoIcon: { marginTop: 2 },
  memoText: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.textMuted },

  banner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: spacing.sm,
    paddingVertical: 10, paddingLeft: 14, paddingRight: spacing.md, borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.45)', borderRadius: radius.md,
    backgroundColor: 'rgba(245, 158, 11, 0.1)' },
  bannerText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, fontSize: 14, lineHeight: 20, color: colors.textPrimary },

  pill: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 7, paddingLeft: spacing.md, paddingRight: spacing.sm, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card },
  pillPhone: { gap: 4, paddingVertical: 6, paddingLeft: 10, paddingRight: 6 },
  pillBody: { gap: 5, flexShrink: 1 },
  pillText: { fontSize: 14, lineHeight: 18, color: colors.textMuted },
  pillTextPhone: { fontSize: 13 },
  pillStrong: { fontWeight: '600', color: colors.textPrimary },
  pillMeter: { height: 4, borderRadius: radius.pill, overflow: 'hidden' },
  pillFill: { minWidth: 4, height: '100%', borderRadius: radius.pill },
  headButton: { width: 40, height: 40, flexShrink: 0, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  headButtonPhone: { width: 36, height: 36, borderRadius: 18 },

  threadPage: { flexGrow: 1, alignItems: 'center', gap: 26, paddingTop: 16, paddingBottom: 24 },
  threadItem: { width: '100%', maxWidth: 920 },
  userRow: { alignItems: 'flex-end' },
  bubbleBox: { maxWidth: '78%', alignItems: 'flex-end' },
  bubbleBoxPhone: { maxWidth: '88%' },
  bubble: { maxWidth: 620, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 22 },
  bubbleText: { fontSize: 16, lineHeight: 24, color: colors.textPrimary },
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bubbleFiles: { marginTop: 6 },
  assistant: { minWidth: 0, gap: 10 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  status: { flexShrink: 1, fontSize: 16, lineHeight: 26, color: colors.textLight },
  statusStill: { color: colors.textMuted },
  elapsed: { flexShrink: 0, fontSize: 14, lineHeight: 26, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  took: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: 2, marginTop: -4, marginLeft: -8 },
  action: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  failed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)', borderRadius: radius.md, backgroundColor: 'rgba(239, 68, 68, 0.06)' },
  failedText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, fontSize: 14, lineHeight: 20, color: colors.textPrimary },

  dockPage: { alignItems: 'center' },
  dock: { width: '100%', maxWidth: 920, paddingTop: 10, paddingBottom: spacing.sm, backgroundColor: colors.card },
  disclaimer: { paddingTop: 6, paddingBottom: 2, fontSize: 12, lineHeight: 16, color: colors.textLight, textAlign: 'center' },
});
