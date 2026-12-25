import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { downloadProgram, type WindowsProgram } from './program';

/** The download button of a Windows program: on any other system there is nothing to download, the page gives its address instead. */
export function useProgramDownload(program: WindowsProgram) {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      await downloadProgram(program);
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'Error' ? t(cause.message) : t('Не удалось скачать: проверьте интернет и попробуйте ещё раз'));
    } finally {
      setLoading(false);
    }
  }

  return { onWindows: /Windows/.test(navigator.userAgent), loading, error, download };
}
