import type { CashRegister, Prisma } from '@prisma/client';
import { ensureFinanceAccounts } from '../finance/finance-ledger';

type Db = Prisma.TransactionClient;

/** The till that works when a device names none: the cafe's first active one. A cafe without tills gets «Касса 1». */
export async function mainRegister(db: Db, cafeId: string): Promise<CashRegister> {
  const found = await db.cashRegister.findFirst({ where: { cafeId, archivedAt: null }, orderBy: { number: 'asc' } });
  if (found) return found;
  const last = await db.cashRegister.findFirst({ where: { cafeId }, orderBy: { number: 'desc' }, select: { number: true } });
  const number = (last?.number ?? 0) + 1;
  return db.cashRegister.create({ data: { cafeId, number, name: 'Касса ' + number } });
}

/**
 * The till a request works at: the one the device is bound to, otherwise the main one. A till of another cafe or a
 * deleted one (it can be deleted only with its shift closed) leaves the device at the main till.
 */
export async function resolveRegister(db: Db, cafeId: string, registerId?: string | null): Promise<CashRegister> {
  const register = registerId ? await db.cashRegister.findFirst({ where: { cafeId, id: registerId, archivedAt: null } }) : null;
  return register ?? mainRegister(db, cafeId);
}

/** The drawer of a till: its own cash account, or the cafe's default one for a till that has none. */
export async function registerAccount(db: Db, cafeId: string, register: Pick<CashRegister, 'cashAccountId'>) {
  if (register.cashAccountId) {
    const account = await db.financeAccount.findFirst({ where: { cafeId, id: register.cashAccountId } });
    if (account) return account;
  }
  return (await ensureFinanceAccounts(db, cafeId)).cash;
}

/** The open cash shift of the till a request works at. */
export async function openShiftAt(db: Db, cafeId: string, registerId?: string | null) {
  const register = await resolveRegister(db, cafeId, registerId);
  return db.cashShift.findFirst({ where: { cafeId, registerId: register.id, closedAt: null } });
}

export function registerLabel(register: Pick<CashRegister, 'number' | 'name'>) {
  return register.name.trim() || 'Касса ' + register.number;
}
