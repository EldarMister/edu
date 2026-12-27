import { useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Select } from '@/components/Select';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { readAsDataUrl } from '@/lib/image';
import { DEFAULT_RECEIPT_TEXT, formatReceiptPhones, receiptFooterText, receiptPrintSettings } from '@/lib/receipt';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import type { ReceiptPrintSettings } from '@/types';
import { WorkspacePending } from '../admin/components/WorkspacePending';
import { useCashRegisters } from '../admin/pages/CashRegistersPage';
import { PRINT_PROGRAM_PATH, TILL_PROGRAM_PATH } from '../print-station/PrintProgramPage';
import { useAdminSettings, useTestFiscalConnection, useUpdateSettings, type Settings } from './api';
import { SettingsSwitch, SettingsChecks, SettingsForm, SettingsRow, SettingsSection } from './SettingsLayout';

const RECEIPT_LIMIT = 120;
const logoTypes = ['image/png', 'image/jpeg', 'image/webp'];
const logoLimit = 500 * 1024;

function receiptForm(settings: Settings) {
  return {
    ...receiptPrintSettings(settings),
    receiptAutoPrint: settings.receiptAutoPrint ?? false,
    receiptPrintComment: settings.receiptPrintComment ?? false,
    receiptPrintTaxTotals: settings.receiptPrintTaxTotals ?? false,
    receiptText: settings.receiptText ?? DEFAULT_RECEIPT_TEXT,
    receiptLogoData: settings.receiptLogoData ?? '',
    receiptPrintLogo: settings.receiptPrintLogo ?? true,
    receiptPrintRequestsOnly: settings.receiptPrintRequestsOnly ?? false,
    receiptPrintRegisterId: settings.receiptPrintRegisterId ?? '',
    fiscalProvider: settings.fiscalProvider ?? '',
  };
}

type ReceiptForm = ReturnType<typeof receiptForm>;
type HeaderFlag = Exclude<keyof ReceiptPrintSettings, 'receiptLanguage'>;

/** «Чек и ККМ»: настройки печати чека, режим ККМ и подключение фискальной кассы. Отправляются только изменённые поля. */
export function ReceiptSettingsPage() {
  const t = useT();
  const { isOwner, canEditSection } = usePermissions();
  const editable = canEditSection('settings');
  const { data, isPending, error } = useAdminSettings();
  const update = useUpdateSettings();
  const test = useTestFiscalConnection();
  const registers = useCashRegisters(isOwner);
  const push = useNotifications((state) => state.push);
  const [changes, setChanges] = useState<Partial<ReceiptForm>>({});
  const [saveError, setSaveError] = useState('');
  const [readingLogo, setReadingLogo] = useState(false);
  const [tested, setTested] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const dirty = Object.keys(changes).length > 0;
  const { markSaved } = useEditorDirty(editable && dirty, save);
  const busy = update.isPending || readingLogo || test.isPending;

  if (isPending) return <WorkspacePending />;
  if (error || !data) return <p role="alert" className="text-sm text-danger">{apiError(error)}</p>;

  const saved = receiptForm(data);
  const form = { ...saved, ...changes };
  const logo = form.receiptLogoData || data.logoData;
  const footerText = receiptFooterText(form.receiptText, form.receiptLanguage);
  const headerFields: { key: HeaderFlag; label: string; value: string }[] = [
    { key: 'receiptPrintCafeName', label: 'Печатать название заведения', value: data.cafeName },
    { key: 'receiptPrintAddress', label: 'Печатать адрес', value: data.address },
    { key: 'receiptPrintPhone', label: 'Печатать телефон для связи', value: formatReceiptPhones(data.phone, data.phone2) },
  ];

  function set<K extends keyof ReceiptForm>(key: K, value: ReceiptForm[K]) {
    setSaveError('');
    if (key === 'fiscalProvider') setTested(false);
    setChanges((current) => {
      const next = { ...current };
      if (value === saved[key]) delete next[key];
      else next[key] = value;
      return next;
    });
  }

  async function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!logoTypes.includes(file.type) || file.size > logoLimit) {
      setSaveError(t('Загрузите PNG, JPG или WEBP размером до 500 КБ.'));
      return;
    }
    setReadingLogo(true);
    try {
      set('receiptLogoData', await readAsDataUrl(file));
    } catch (failure) {
      setSaveError(apiError(failure));
    } finally {
      setReadingLogo(false);
    }
  }

  async function runTest() {
    setSaveError('');
    setTested(false);
    try {
      const result = await test.mutateAsync();
      if (result.ok) setTested(true);
      else setSaveError(t('Проверка эмуляции не прошла'));
    } catch (failure) {
      setSaveError(apiError(failure));
    }
  }

  async function save() {
    if (!editable || busy || !dirty) return false;
    setSaveError('');
    try {
      const { receiptPrintRegisterId, ...rest } = changes;
      await update.mutateAsync(receiptPrintRegisterId === undefined ? rest : { ...rest, receiptPrintRegisterId: receiptPrintRegisterId || null });
      markSaved();
      setChanges({});
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (failure) {
      setSaveError(apiError(failure));
      return false;
    }
  }

  return (
    <SettingsForm editable={editable} dirty={dirty} saving={busy} onSave={save} error={saveError}>
      <fieldset disabled={busy} className="min-w-0">
        <SettingsSection title="Чек">
          <SettingsRow label="Язык чека">
            <Select className="w-full" value={form.receiptLanguage} ariaLabel={t('Язык чека')}
              disabled={!editable || busy}
              options={[
                { value: 'ru', label: 'Русский' },
                { value: 'ky', label: 'Кыргызча' },
              ]}
              onChange={(value) => set('receiptLanguage', value === 'ky' ? 'ky' : 'ru')} />
          </SettingsRow>

          <SettingsRow label="Товарный чек">
            <SettingsChecks>
              <SettingsSwitch label="Автоматически печатать чек при закрытии заказа" checked={form.receiptAutoPrint}
                onChange={value => set('receiptAutoPrint', value)} />
              <SettingsSwitch label="Печатать комментарий к чеку" checked={form.receiptPrintComment}
                onChange={value => set('receiptPrintComment', value)} />
              <SettingsSwitch label="Печатать итоговые суммы по налогам" checked={form.receiptPrintTaxTotals}
                onChange={value => set('receiptPrintTaxTotals', value)} />
            </SettingsChecks>
          </SettingsRow>

          <SettingsRow label="Реквизиты для товарного чека и счёта"
            hint={editable ? <Link to="?section=settings&view=general">{t('Заполнить реквизиты')}</Link> : undefined}>
            <SettingsChecks>
              {headerFields.map(({ key, label, value }) => <SettingsSwitch key={key} label={label} checked={form[key]}
                hint={value || t('Не указано')} onChange={(checked) => set(key, checked)} />)}
            </SettingsChecks>
          </SettingsRow>

          <SettingsRow label="Логотип на чеке" hint={form.receiptPrintLogo ? <>
            {t('Без своего логотипа печатается логотип из общих настроек.')} {t('PNG, JPG или WEBP размером до 500 КБ.')}
          </> : undefined}>
            <SettingsChecks>
              <SettingsSwitch label="Печатать логотип" checked={form.receiptPrintLogo} onChange={(value) => set('receiptPrintLogo', value)} />
            </SettingsChecks>
            {form.receiptPrintLogo && logo && <img className="my-2 max-h-20 max-w-full rounded-md bg-[#fff] p-2 object-contain"
              src={logo} alt={t('Логотип на чеке')} />}
            <input ref={logoInput} type="file" aria-label={t('Загрузить логотип')} className="hidden"
              accept={logoTypes.join(',')} onChange={chooseLogo} />
            {editable && form.receiptPrintLogo && <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn-secondary btn-md" onClick={() => logoInput.current?.click()}>
                {t(form.receiptLogoData ? 'Заменить' : 'Загрузить другой')}
              </button>
              {form.receiptLogoData && <button type="button" className="btn-ghost btn-md" onClick={() => set('receiptLogoData', '')}>
                {t('Удалить логотип')}
              </button>}
            </div>}
          </SettingsRow>

          <SettingsRow label="Текст в чеке" hint={`${footerText.length}/${RECEIPT_LIMIT}`}>
            <textarea className="input min-h-20 w-full resize-y" maxLength={RECEIPT_LIMIT}
              value={footerText} onChange={(event) => set('receiptText', event.target.value)} aria-label={t('Текст в чеке')} />
          </SettingsRow>

          {isOwner && <SettingsRow label="Список печати счетов и чеков">
            <Select className="w-full" value={form.receiptPrintRequestsOnly ? 'requests' : 'all'}
              ariaLabel={t('Список печати счетов и чеков')} disabled={!editable || busy}
              options={[
                { value: 'all', label: t('Все доступные счета и чеки') },
                { value: 'requests', label: t('Только по заявкам официантов') },
              ]}
              onChange={(value) => set('receiptPrintRequestsOnly', value === 'requests')} />
          </SettingsRow>}

          {isOwner && <SettingsRow label="Автопечать заявок официантов"
            hint={form.receiptPrintRegisterId
              ? t('Счёт или чек сразу выходит на принтере этой кассы, даже если она закрыта ПИН-кодом. Сама печатает касса для Windows; если кассир работает в браузере, установите на этот компьютер программу печати. Что не напечаталось, остаётся заявкой кассиру.')
              : t('Кассир видит заявку на экране кассы, слышит сигнал и нажимает «Напечатать».')}>
            <Select className="w-full" value={form.receiptPrintRegisterId}
              ariaLabel={t('Автопечать заявок официантов')} disabled={!editable || busy || registers.isPending}
              options={[
                { value: '', label: t('Выключена: заявкой кассиру') },
                ...(registers.data ?? []).map((register) => ({ value: register.id, label: register.name })),
              ]}
              onChange={(value) => set('receiptPrintRegisterId', value)} />
            {form.receiptPrintRegisterId && <div className="mt-2 flex flex-wrap gap-2">
              <a className="btn-secondary btn-md" href={TILL_PROGRAM_PATH} target="_blank" rel="noreferrer">
                {t('Касса для Windows')}
              </a>
              <a className="btn-secondary btn-md" href={PRINT_PROGRAM_PATH} target="_blank" rel="noreferrer">
                {t('Программа печати')}
              </a>
            </div>}
          </SettingsRow>}
        </SettingsSection>

        <SettingsSection title="ККМ">
          <SettingsRow label="Режим ККМ"
            hint={form.fiscalProvider === 'mock' ? t('Эмуляция формирует тестовый чек для проверки печати.') : undefined}>
            <select className="input" value={form.fiscalProvider} disabled={!editable || busy}
              onChange={(event) => set('fiscalProvider', event.target.value === 'mock' ? 'mock' : '')}>
              <option value="">{t('Выключена')}</option>
              <option value="mock">{t('Эмуляция')}</option>
              {saved.fiscalProvider === 'ekassa' && <option value="ekassa" disabled>eKassa · {t('Ожидает подключения')}</option>}
              {saved.fiscalProvider === 'yakassa' && <option value="yakassa" disabled>YaKassa · {t('Ожидает подключения')}</option>}
            </select>
          </SettingsRow>
          {editable && isOwner && saved.fiscalProvider === 'mock' && changes.fiscalProvider === undefined && <SettingsRow label="Проверка"
            hint={tested ? <span role="status">{t('Эмуляция работает')}</span> : undefined} hintTone="success">
            <button type="button" className="btn-secondary btn-md" disabled={test.isPending} onClick={() => void runTest()}>
              {test.isPending ? t('Проверка…') : t('Проверить эмуляцию')}
            </button>
          </SettingsRow>}
        </SettingsSection>

        <SettingsSection title="Подключение кассы">
          <SettingsRow label="NewCas" hint={<a href="https://support.goodoo.kg/knowledgebase.php?article=8" target="_blank" rel="noreferrer">
            NewCas · {t('Установка FiscalCore для Windows')}
          </a>}>
            <p className="pt-2 text-text-secondary">
              {t('Для смарт-карты NewCas использует FiscalCore на кассовом компьютере. Для подключения к EDU POS нужны модель считывателя и версия фискального сервиса.')}
            </p>
          </SettingsRow>
          <SettingsRow label="eKassa и YaKassa" hint={<span className="flex flex-wrap gap-3">
            <a href="https://ekassa.kg/api/" target="_blank" rel="noreferrer">eKassa API</a>
            <a href="https://yakassa.kg/blog/integracziya-onlajn-kassy-s-vashej-sistemoj-uchyota-kak-eto-rabotaeta/" target="_blank" rel="noreferrer">YaKassa API</a>
          </span>}>
            <p className="pt-2 text-text-secondary">{t('Для подключения eKassa или YaKassa нужны спецификация API и тестовый доступ к кассе.')}</p>
          </SettingsRow>
        </SettingsSection>
      </fieldset>
    </SettingsForm>
  );
}
