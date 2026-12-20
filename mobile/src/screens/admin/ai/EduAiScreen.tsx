// Port of PWA features/admin/pages/ai/EduAiPage.tsx (+ ai.css): the «EDU AI» section — a chat with dialogue history and
// attachments. The server prepares the answer and reports what it is doing; changes come as previews saved only after
// «Подтвердить».
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, radius, spacing, useThemeColor } from '@/theme';
import { aiFileSize, aiRichText, aiUsageShare, parseAiLink } from '@/utils/eduAi';
import {
  aiClientKey, isRunning, useAiChatMutations, useAiConversation, useAiConversations, useAiStatus,
  type AiConversation, type AiFile, type AiLink, type AiMessage, type AiStatus,
} from '@/services/api/ai';
import type { RootStackParamList } from '@/navigation/types';
import type { AdminSection } from '@/navigation/adminWorkspaceNavigation';
import { pickDocumentFiles } from '../WarehouseWriteoffFileImport';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AiProposalCard } from './AiProposalCard';
import { AiReportView } from './AiReportView';
import { AiUsagePage } from './AiUsagePage';
import { AiButton, AiLinkContext, AiMark } from './aiUi';

const REPORT_EXAMPLES = [
  'Что принесло больше всего выручки за прошлую неделю?',
  'Покажи выручку по дням за этот месяц',
  'Покажи блюда с фудкостом выше 30%',
  'Какие остатки заканчиваются?',
  'Покажи поставки за этот месяц',
];
/** PWA accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png". */
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

function Icon({ d, size = 20, color, width = 1.9 }: { d: string; size?: number; color: string; width?: number }) {
  const mapColor = useThemeColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={mapColor(color)} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
    <Path d={d} />
  </Svg>;
}
const ICON = {
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  close: 'M6 6l12 12M18 6 6 18',
  clip: 'm20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7',
  send: 'M12 19V5M6 11l6-6 6 6',
  chevronRight: 'm9 5 7 7-7 7',
  back: 'm15 5-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  invoice: 'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4',
  report: 'M5 20V10M12 20V4M19 20v-7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};

/** Текст ответа: абзацы, списки «- …» и **выделение**. Разметка из ответа не исполняется. */
function RichText({ text }: { text: string }) {
  const blocks = aiRichText(text);
  const parts = (items: { text: string; bold: boolean }[]) => items.map((part, index) => part.bold
    ? <Text key={index} style={styles.bold}>{part.text}</Text> : part.text);
  return <View style={styles.rich}>
    {blocks.map((block, index) => block.type === 'p'
      ? <Text key={index} style={styles.richText}>{parts(block.parts)}</Text>
      : <View key={index} style={styles.list}>
        {block.items.map((item, itemIndex) => <View key={itemIndex} style={styles.listItem}>
          <Text style={styles.richText}>{'•'}</Text>
          <Text style={[styles.richText, styles.listText]}>{parts(item)}</Text>
        </View>)}
      </View>)}
  </View>;
}

function FileChip({ file, onRemove, onCard }: { file: AiFile; onRemove?: () => void; onCard?: boolean }) {
  const t = useT();
  return <View style={[styles.file, onCard && styles.fileOnCard]}>
    <Icon d={ICON.file} size={16} color={colors.textPrimary} />
    <Text style={styles.fileName} numberOfLines={1}>{file.name}</Text>
    <Text style={styles.fileSize}>{aiFileSize(file.size)}</Text>
    {onRemove ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Убрать файл')}: ${file.name}`} onPress={onRemove} hitSlop={6} style={styles.fileRemove}>
      <Icon d={ICON.close} size={14} color={colors.textMuted} width={2.4} />
    </FastPressable> : null}
  </View>;
}

/** .ai-choices: the answers the assistant offers. */
function Choices({ options, disabled, center, onChoose }: { options: string[]; disabled: boolean; center?: boolean; onChoose: (option: string) => void }) {
  return <View style={[styles.choices, center && styles.choicesCenter]}>
    {options.map((option) => <FastPressable key={option} accessibilityRole="button" disabled={disabled} onPress={() => onChoose(option)}
      style={[styles.choice, disabled && styles.disabled]}>
      <Text style={styles.choiceText}>{option}</Text>
    </FastPressable>)}
  </View>;
}

function Message({ message, conversation, last, busy, phone, onChoice, onRetry }: {
  message: AiMessage; conversation: AiConversation; last: boolean; busy: boolean; phone: boolean; onChoice: (text: string) => void; onRetry: () => void;
}) {
  const t = useT();
  const attachments = message.blocks.flatMap((block) => (block.type === 'attachments' ? block.files : []));
  if (message.role === 'user') {
    return <View style={styles.userRow}>
      <View style={[styles.bubble, { maxWidth: phone ? '88%' : '78%' }]}>
        {message.text ? <Text style={styles.bubbleText}>{message.text}</Text> : null}
        {attachments.length > 0 && <View style={[styles.files, styles.bubbleFiles]}>
          {attachments.map((file) => <FileChip key={file.id} file={file} onCard />)}
        </View>}
      </View>
    </View>;
  }
  return <View style={styles.assistantRow}>
    {!phone ? <View style={styles.avatar}><AiMark size={30} icon={18} /></View> : null}
    <View style={styles.messageBody}>
      {message.status === 'running' && <View style={styles.status} accessibilityRole="progressbar" accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.textMuted} />
        <Text style={styles.statusText}>{t(message.statusText ?? 'Думаю')}…</Text>
      </View>}
      {message.text ? <RichText text={message.text} /> : null}
      {message.blocks.map((block, index) => {
        if (block.type === 'report') return <AiReportView key={index} report={block.report} />;
        if (block.type === 'proposal') {
          const proposal = conversation.proposals.find((item) => item.id === block.proposalId);
          return proposal ? <AiProposalCard key={proposal.id} proposal={proposal} conversationId={conversation.id} /> : null;
        }
        return null;
      })}
      {message.status === 'failed' && <View style={styles.failed} accessibilityRole="alert">
        <Text style={styles.failedText}>{message.error ?? t('Не удалось получить ответ. Попробуйте ещё раз.')}</Text>
        {last ? <AiButton title="Повторить" disabled={busy} onPress={onRetry} /> : null}
      </View>}
      {last && message.status === 'done' && message.blocks.map((block, index) => block.type === 'choices'
        ? <Choices key={index} options={block.options} disabled={busy} onChoose={onChoice} /> : null)}
    </View>
  </View>;
}

function Composer({ status, busy, files, uploading, value, autoFocus, inputRef, onChange, onSend, onPick, onRemoveFile }: {
  status: AiStatus; busy: boolean; files: AiFile[]; uploading: boolean; value: string; autoFocus?: boolean; inputRef: React.RefObject<TextInput | null>;
  onChange: (value: string) => void; onSend: () => void; onPick: () => void; onRemoveFile: (id: string) => void;
}) {
  const t = useT();
  const [focused, setFocused] = useState(false);
  const canSend = status.allowed && !busy && !uploading && (value.trim().length > 0 || files.length > 0);
  const attachDisabled = !status.allowed || uploading || files.length >= status.limits.maxFiles;
  return <View style={[styles.composer, focused && styles.composerFocused]}>
    {files.length > 0 && <View style={[styles.files, styles.composerFiles]}>
      {files.map((file) => <FileChip key={file.id} file={file} onRemove={() => onRemoveFile(file.id)} />)}
    </View>}
    <View style={styles.composerRow}>
      {status.capabilities.invoiceImport && <FastPressable accessibilityRole="button" accessibilityLabel={t('Прикрепить фото или PDF накладной')}
        disabled={attachDisabled} onPress={onPick} style={[styles.iconButton, attachDisabled && styles.iconDisabled]}>
        {uploading ? <ActivityIndicator size="small" color={colors.textMuted} /> : <Icon d={ICON.clip} color={colors.textMuted} />}
      </FastPressable>}
      <TextInput ref={inputRef} value={value} autoFocus={autoFocus} editable={status.allowed} maxLength={status.limits.maxMessageChars} multiline
        placeholder={t(status.allowed ? 'Спросите EDU AI…' : 'Отправка недоступна')} accessibilityLabel={t('Сообщение для EDU AI')}
        submitBehavior="submit" returnKeyType="send" onSubmitEditing={() => { if (canSend) onSend(); }}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChangeText={onChange} style={styles.textarea} />
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Отправить')} disabled={!canSend} onPress={onSend}
        style={[styles.send, !canSend && styles.sendDisabled]}>
        <Icon d={ICON.send} size={18} color={colors.white} width={2.4} />
      </FastPressable>
    </View>
  </View>;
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

/** .ai-usage-pill: «Использовано N из M действий» with a meter, in the workspace header. */
function UsagePill({ status, onPress }: { status: AiStatus; onPress: () => void }) {
  const t = useT();
  return <FastPressable accessibilityRole="button" accessibilityLabel={t('Использование и оплата')} onPress={onPress} style={styles.pill}>
    <View style={styles.pillBody}>
      <Text style={styles.pillText} numberOfLines={1}>
        {t('Использовано')} <Text style={styles.pillStrong}>{status.used} {t('из')} {status.limit}</Text> {t('действий')}
      </Text>
      <View style={styles.pillMeter}><View style={[styles.pillFill, { width: `${aiUsageShare(status.used, status.limit)}%` }]} /></View>
    </View>
    <Icon d={ICON.chevronRight} size={16} color={colors.textMuted} width={2} />
  </FastPressable>;
}

/** «Чем помочь?» quick actions: pill buttons with a primary icon. */
function QuickButton({ icon, label, disabled, expanded, onPress }: { icon: string; label: string; disabled?: boolean; expanded?: boolean; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled, expanded }} disabled={disabled} onPress={onPress}
    style={[styles.quick, expanded && styles.quickExpanded, disabled && styles.disabled]}>
    <Icon d={icon} size={18} color={colors.primary} width={2} />
    <Text style={styles.quickText}>{label}</Text>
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
  const push = useNotifications((state) => state.push);
  const fail = (error: unknown) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
  const [chatId, setChatId] = useState<string | null>(null);
  const status = useAiStatus();
  const open = !!status.data?.enabled && !!status.data.connected && status.data.state !== 'blocked';
  const list = useAiConversations(open);
  const conversation = useAiConversation(open && !usage ? chatId : null);
  const { send, upload, remove } = useAiChatMutations();
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<AiFile[]>([]);
  const [reports, setReports] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; title: string } | null>(null);
  const input = useRef<TextInput>(null);
  const thread = useRef<React.ElementRef<typeof ScrollView>>(null);
  /** Until when a growing thread (tables lay out after the first pass) is kept scrolled to the end. */
  const scrollUntil = useRef(0);

  const running = isRunning(conversation.data);
  const busy = send.isPending || running;
  const messages = conversation.data?.messages ?? [];
  const lastMessage = messages[messages.length - 1];

  // Новое сообщение и смена статуса прокручивают чат вниз.
  useEffect(() => {
    scrollUntil.current = Date.now() + 800;
    thread.current?.scrollToEnd({ animated: false });
  }, [messages.length, lastMessage?.status, lastMessage?.statusText, chatId]);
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

  const openChat = (id: string | null) => { setChatId(id); onUsage(false); };
  const openUsage = () => onUsage(true);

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
    send.mutate({ conversationId: chatId ?? undefined, text: text.trim(), attachmentIds: attachments.map((file) => file.id), clientKey: aiClientKey() }, {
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

  /** «Распознать накладную»: после выбора файла запрос уходит сразу. */
  async function pick(andSend = false) {
    const limits = status.data?.limits;
    const chosen = await pickDocumentFiles(FILE_TYPES);
    if (!chosen.length || !limits) return;
    if (files.length + chosen.length > limits.maxFiles) {
      push({ message: `${t('Можно прикрепить не больше')} ${limits.maxFiles} ${t('файлов')}`, type: 'error', at: new Date().toISOString() });
      return;
    }
    if (chosen.some((file) => (file.size ?? 0) > limits.maxFileMb * 1024 * 1024)) {
      push({ message: `${t('Файл больше')} ${limits.maxFileMb} ${t('МБ')}`, type: 'error', at: new Date().toISOString() });
      return;
    }
    upload.mutate(chosen, {
      onSuccess: (saved) => {
        const next = [...files, ...saved];
        if (andSend && !draft.trim()) submit(t('Распознай накладную'), next);
        else setFiles(next);
      },
      onError: fail,
    });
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

  const headerActions = <WorkspaceHeaderActions><UsagePill status={info} onPress={openUsage} /></WorkspaceHeaderActions>;

  if (usage) return <AiLinkContext.Provider value={openLink}>{headerActions}<AiUsagePage status={info} onBack={() => openChat(chatId)} /></AiLinkContext.Provider>;

  const composer = <Composer status={info} busy={busy} files={files} uploading={upload.isPending} value={draft} autoFocus={!chatId && width >= 768}
    inputRef={input} onChange={setDraft} onSend={() => submit(draft)} onPick={() => void pick(false)}
    onRemoveFile={(id) => setFiles(files.filter((file) => file.id !== id))} />;

  if (!chatId) {
    const anyReport = info.capabilities.reportSales || info.capabilities.reportStock || info.capabilities.reportFoodCost || info.capabilities.reportPurchases;
    return <AiLinkContext.Provider value={openLink}>
      {headerActions}
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.flex} contentContainerStyle={[styles.home, { paddingTop: Math.max(16, Math.min(72, 0.07 * height)) }]}
          keyboardShouldPersistTaps="handled">
          <AiMark size={56} icon={30} />
          <Text style={[styles.homeTitle, phone && styles.homeTitlePhone]}>{t('Чем помочь?')}</Text>
          <Text style={styles.homeMuted}>{t('Добавлю блюдо и техкарту, распознаю накладную, покажу отчёт. Изменения сохраняются только после вашего подтверждения.')}</Text>
          {!info.allowed ? <View style={styles.homeWide}><LimitBanner status={info} onUsage={openUsage} /></View> : null}
          <View style={styles.homeWide}>{composer}</View>
          <View style={styles.quickRow}>
            {info.capabilities.menuWrite && <QuickButton icon={ICON.plus} label={t('Добавить блюдо')} disabled={!info.allowed}
              onPress={() => { setReports(false); setDraft(t('Добавь блюдо ')); input.current?.focus(); }} />}
            {info.capabilities.invoiceImport && <QuickButton icon={ICON.invoice} label={t('Распознать накладную')} disabled={!info.allowed || upload.isPending}
              onPress={() => void pick(true)} />}
            {anyReport && <QuickButton icon={ICON.report} label={t('Показать отчёт')} disabled={!info.allowed} expanded={reports} onPress={() => setReports(!reports)} />}
          </View>
          {reports && <View style={styles.reportExamples}>
            <Choices center options={REPORT_EXAMPLES.map((example) => t(example))} disabled={busy || !info.allowed} onChoose={(example) => submit(example, [])} />
          </View>}

          {(list.data?.length ?? 0) > 0 && <View style={styles.history} accessibilityLabel={t('Предыдущие диалоги')}>
            <Text style={styles.historyTitle}>{t('Предыдущие диалоги')}</Text>
            <View style={styles.historyList}>
              {list.data!.map((row, index) => <View key={row.id} style={[styles.historyRow, index > 0 && styles.historyRowNext]}>
                <FastPressable accessibilityRole="button" onPress={() => openChat(row.id)} style={styles.historyOpen}>
                  <Text style={styles.historyName} numberOfLines={1}>{row.title}</Text>
                  <Text style={styles.historyDate}>{new Date(row.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</Text>
                </FastPressable>
                <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Удалить диалог')}: ${row.title}`} onPress={() => setRemoving(row)} style={styles.iconButton}>
                  <Icon d={ICON.trash} size={16} color={colors.textMuted} />
                </FastPressable>
              </View>)}
            </View>
          </View>}
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomSheet modal={448} visible={!!removing} onClose={() => setRemoving(null)} title={t('Удалить диалог?')} dismissible={!remove.isPending}
        footer={<View style={styles.dialogButtons}>
          <AiButton title="Отмена" onPress={() => setRemoving(null)} />
          <AiButton variant="danger" title="Удалить" disabled={remove.isPending}
            onPress={() => removing && remove.mutate(removing.id, { onSuccess: () => setRemoving(null), onError: fail })} />
        </View>}>
        <Text style={styles.dialogText}>«{removing?.title}» {t('исчезнет из списка вместе с вложениями. То, что уже сохранено в меню и на складе, останется.')}</Text>
      </BottomSheet>
    </AiLinkContext.Provider>;
  }

  const previousUserText = [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
  return <AiLinkContext.Provider value={openLink}>
    {headerActions}
    <WorkspaceHeaderTitle>
      <View style={styles.head}>
        <FastPressable accessibilityRole="button" accessibilityLabel={t('Все диалоги')} onPress={() => openChat(null)} style={styles.headBack}>
          <Icon d={ICON.back} size={22} color={colors.primary} width={2.2} />
        </FastPressable>
        <Text style={styles.headTitle} numberOfLines={1}>{conversation.data?.title ?? 'EDU AI'}</Text>
      </View>
    </WorkspaceHeaderTitle>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {conversation.isPending ? <Center><ActivityIndicator color={colors.primary} /></Center>
        : conversation.isError || !conversation.data ? <Center>
          <Text style={styles.centerMuted}>{apiError(conversation.error)}</Text>
          <AiButton title="К списку диалогов" onPress={() => openChat(null)} />
        </Center> : <ScrollView ref={thread} style={styles.flex} contentContainerStyle={styles.thread} keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (Date.now() > scrollUntil.current) return;
            thread.current?.scrollToEnd({ animated: false });
          }}>
          {messages.map((message, index) => <Message key={message.id} message={message} conversation={conversation.data} last={index === messages.length - 1}
            busy={busy || !info.allowed} phone={phone} onChoice={(option) => submit(option, [])} onRetry={() => submit(previousUserText || t('Повтори'), [])} />)}
        </ScrollView>}
      <View style={styles.dock}>
        <View style={styles.dockInner}>
          <LimitBanner status={info} onUsage={openUsage} />
          {composer}
          <Text style={styles.disclaimer}>{t('EDU AI может ошибаться. Проверяйте превью перед подтверждением.')}</Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  </AiLinkContext.Provider>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  disabled: { opacity: 0.5 },
  center: { flex: 1, minHeight: 320, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  centerTitle: { fontSize: 22, lineHeight: 28, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  centerMuted: { maxWidth: 420, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },

  home: { width: '100%', maxWidth: 920, alignSelf: 'center', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  homeTitle: { fontSize: 26, lineHeight: 32, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  homeTitlePhone: { fontSize: 22, lineHeight: 28 },
  homeMuted: { maxWidth: 520, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },
  homeWide: { width: '100%', maxWidth: 720 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  quick: { height: 38, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.pill, backgroundColor: colors.card },
  quickExpanded: { borderColor: 'rgba(0, 91, 255, 0.5)', backgroundColor: 'rgba(0, 91, 255, 0.06)' },
  quickText: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  reportExamples: { width: '100%', maxWidth: 720 },

  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: 4 },
  choicesCenter: { justifyContent: 'center' },
  choice: { paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1, borderColor: 'rgba(0, 91, 255, 0.35)', borderRadius: radius.pill,
    backgroundColor: 'rgba(0, 91, 255, 0.06)' },
  choiceText: { fontSize: 14, lineHeight: 20, color: colors.primary },

  history: { width: '100%', maxWidth: 720, marginTop: 18 },
  historyTitle: { marginBottom: 6, fontSize: 13, lineHeight: 20, fontWeight: '500', color: colors.textMuted },
  historyList: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, overflow: 'hidden' },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 6 },
  historyRowNext: { borderTopWidth: 1, borderTopColor: colors.border },
  historyOpen: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: 14, paddingVertical: 11 },
  historyName: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  historyDate: { flexShrink: 0, fontSize: 12, lineHeight: 16, color: colors.textLight },

  composer: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.card, padding: spacing.sm },
  composerFocused: { borderColor: colors.primary },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  composerFiles: { paddingHorizontal: 4, paddingTop: 2, paddingBottom: spacing.sm },
  textarea: { flex: 1, minWidth: 0, minHeight: 36, maxHeight: 180, paddingHorizontal: 6, paddingVertical: 7, fontSize: 15, lineHeight: 22,
    color: colors.textPrimary, textAlignVertical: 'top' },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  sendDisabled: { opacity: 0.35 },
  iconButton: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  iconDisabled: { opacity: 0.4 },

  files: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  file: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm, paddingVertical: 4, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.background },
  fileOnCard: { backgroundColor: colors.card },
  fileName: { flexShrink: 1, maxWidth: 260, fontSize: 13, lineHeight: 20, color: colors.textPrimary },
  fileSize: { flexShrink: 0, fontSize: 13, lineHeight: 20, color: colors.textLight },
  fileRemove: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  banner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: spacing.sm,
    paddingVertical: 10, paddingLeft: 14, paddingRight: spacing.md, borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.45)', borderRadius: radius.md,
    backgroundColor: 'rgba(245, 158, 11, 0.1)' },
  bannerText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, fontSize: 14, lineHeight: 20, color: colors.textPrimary },

  pill: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 7, paddingLeft: spacing.md, paddingRight: spacing.sm, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card },
  pillBody: { gap: 5, flexShrink: 1 },
  pillText: { fontSize: 14, lineHeight: 18, color: colors.textMuted },
  pillStrong: { fontWeight: '600', color: colors.textPrimary },
  pillMeter: { height: 4, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  pillFill: { minWidth: 4, height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },

  head: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0, flexShrink: 1 },
  headBack: { width: 36, height: 36, marginLeft: -8, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  headTitle: { flexShrink: 1, fontSize: 20, lineHeight: 28, fontWeight: '600', color: colors.textPrimary },

  thread: { width: '100%', maxWidth: 920, alignSelf: 'center', gap: 18, padding: spacing.lg, paddingBottom: 20 },
  userRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomLeftRadius: 16, borderBottomRightRadius: 4,
    backgroundColor: '#F1F5F9' },
  bubbleText: { fontSize: 15, lineHeight: 22, color: colors.textPrimary },
  bubbleFiles: { marginTop: 6 },
  assistantRow: { flexDirection: 'row', gap: 10 },
  avatar: { marginTop: 1 },
  messageBody: { flex: 1, minWidth: 0, gap: 10, paddingTop: 4 },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusText: { fontSize: 14, lineHeight: 22, color: colors.textMuted },
  rich: { gap: spacing.sm },
  richText: { fontSize: 15, lineHeight: 23, color: colors.textPrimary },
  bold: { fontWeight: '700' },
  list: { gap: 3, paddingLeft: 6 },
  listItem: { flexDirection: 'row', gap: 8 },
  listText: { flex: 1 },
  failed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)', borderRadius: radius.md, backgroundColor: 'rgba(239, 68, 68, 0.06)' },
  failedText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, fontSize: 14, lineHeight: 20, color: colors.textPrimary },

  dock: { backgroundColor: colors.card, paddingHorizontal: spacing.lg, paddingTop: 10, paddingBottom: spacing.sm },
  dockInner: { width: '100%', maxWidth: 920, alignSelf: 'center' },
  disclaimer: { paddingTop: 6, paddingBottom: 2, fontSize: 12, lineHeight: 16, color: colors.textLight, textAlign: 'center' },

  dialogButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  dialogText: { fontSize: 14, lineHeight: 24, color: colors.textSecondary },
});

