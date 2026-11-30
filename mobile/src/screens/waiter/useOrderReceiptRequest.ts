import React from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { fetchReceipt, useCreateReceiptPrintRequest } from '@/services/api/waiter';
import { useNotifications } from '@/store/notifications';
import { useReceiptPrint } from '@/store/receiptPrint';
import type { ReceiptPrintType } from '@/types';
import { useReceiptPrinter } from './useReceiptPrinter';

/**
 * PWA WaiterApp.requestOrderReceipt: с правом печати чек печатается сразу,
 * иначе создаётся заявка на печать и открывается лист ожидания.
 */
export function useOrderReceiptRequest() {
  const { canAction } = usePermissions();
  const canPrint = canAction('printReceipts');
  const canRequest = canAction('requestReceiptPrints');
  const printReceipt = useReceiptPrinter();
  const createRequest = useCreateReceiptPrintRequest();
  const beginPrint = useReceiptPrint((state) => state.begin);
  const push = useNotifications((state) => state.push);
  const [printing, setPrinting] = React.useState(false);

  const request = async (orderId: string, type: ReceiptPrintType) => {
    if (canPrint) {
      setPrinting(true);
      try {
        await printReceipt(orderId, { preliminary: type === 'preliminary' });
      } catch (error) {
        push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
      } finally {
        setPrinting(false);
      }
      return;
    }
    if (!canRequest) return;
    try {
      const [printRequest, receipt] = await Promise.all([
        createRequest.mutateAsync({ orderId, type }),
        fetchReceipt(orderId),
      ]);
      beginPrint(printRequest, receipt);
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    }
  };

  return { available: canPrint || canRequest, pending: printing || createRequest.isPending, request };
}
