import { useRef, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { downscaleToDataUrl } from '@/lib/image';
import { useNotifications } from '@/store/notifications';
import type { Settings } from './api';
import {
  SettingsSwitch, SettingsChecks, SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft,
} from './SettingsLayout';

function generalForm(data: Settings) {
  return {
    cafeName: data.cafeName,
    logoData: data.logoData ?? '',
    address: data.address,
    phone: data.phone,
    phone2: data.phone2,
    instagram: data.instagram ?? '',
    website: data.website ?? '',
    roundOrderTotal: data.roundOrderTotal ?? false,
    taxesEnabled: data.taxesEnabled ?? false,
    workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
  };
}

/** «Общие» → «Настройки компании»: реквизиты кафе, общие правила кассы и рабочие смены. */
export function GeneralSettingsPage() {
  const t = useT();
  const draft = useSettingsDraft({ read: generalForm });
  const { form, set } = draft;
  const push = useNotifications((state) => state.push);
  const logoInput = useRef<HTMLInputElement>(null);
  async function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      set('logoData', await downscaleToDataUrl(file, 480, 0.9, '#fff'));
    } catch (failure) {
      push({ message: apiError(failure), type: 'error', at: new Date().toISOString() });
    }
  }
  const receiptHint = <>
    {t('Название, адрес и телефоны печатаются на чеке, если это включено в')} <Link to="?section=settings&view=receipt">{t('настройках чека')}</Link>.
  </>;
  return <SettingsGate query={draft.settings}>{() => form && <SettingsForm className="settings-page--general" editable={draft.editable}
    dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    <SettingsSection>
      <SettingsRow label="Название кафе" hint={receiptHint}>
        <input className="input" value={form.cafeName} placeholder="EDU CAFE"
          onChange={(event) => set('cafeName', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Логотип" hint={t('Квадратная картинка PNG, JPG или WebP. Название, логотип и контакты отсюда берут чек, QR-меню, онлайн-меню, ordo + и Atlas, пока в них не указаны свои.')}>
        <div className="flex flex-wrap items-center gap-3">
          {form.logoData && <img src={form.logoData} alt={t('Логотип')} className="h-14 w-14 rounded-full border border-border bg-[#fff] object-cover" />}
          <input ref={logoInput} type="file" aria-label={t('Загрузить логотип')} className="hidden" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} />
          {draft.editable && <>
            <button type="button" className="btn-secondary btn-md" onClick={() => logoInput.current?.click()}>{t(form.logoData ? 'Заменить' : 'Загрузить')}</button>
            {form.logoData && <button type="button" className="btn-ghost btn-md text-danger" onClick={() => set('logoData', '')}>{t('Убрать')}</button>}
          </>}
        </div>
      </SettingsRow>
      <SettingsRow label="Адрес">
        <input className="input" value={form.address} placeholder="г. Бишкек, ул. Киевская 120"
          onChange={(event) => set('address', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Номер телефона">
        <input className="input" value={form.phone} placeholder="+996 500 123 456" inputMode="tel"
          onChange={(event) => set('phone', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Доп. номер">
        <input className="input" value={form.phone2} placeholder="+996 700 123 456" inputMode="tel"
          onChange={(event) => set('phone2', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Instagram">
        <input className="input" value={form.instagram} placeholder="@edu_cafe"
          onChange={(event) => set('instagram', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Сайт">
        <input className="input" value={form.website} placeholder="edu-cafe.kg"
          onChange={(event) => set('website', event.target.value)} />
      </SettingsRow>
    </SettingsSection>

    <SettingsSection title="Общие настройки">
      <SettingsRow label="Касса">
        <SettingsChecks>
          <SettingsSwitch label="Округлять сумму заказа" checked={form.roundOrderTotal}
            hint={t('Итог новых заказов округляется вниз до целого сома, например 10,60 → 10.')}
            onChange={(value) => set('roundOrderTotal', value)} />
          <SettingsSwitch label="Учитывать налоги" checked={form.taxesEnabled} disabled={draft.saving}
            hint={<>
              {t('Настройте ставки в разделе')} <Link className="settings-link" to="?section=settings&view=taxes">{t('«Налоги»')}</Link>{' '}
              {t('и назначьте их позициям или категориям меню.')}
            </>}
            onChange={(value) => set('taxesEnabled', value)} />
        </SettingsChecks>
      </SettingsRow>
    </SettingsSection>

    <SettingsSection title="Рабочие смены">
      <SettingsRow>
        <SettingsChecks>
          <SettingsSwitch label="Требовать подтверждения начала рабочей смены" checked={form.workShiftApprovalRequired}
            hint={t('Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены».')}
            onChange={(value) => set('workShiftApprovalRequired', value)} />
        </SettingsChecks>
      </SettingsRow>
    </SettingsSection>
  </SettingsForm>}</SettingsGate>;
}
