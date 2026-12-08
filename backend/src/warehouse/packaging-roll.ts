import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Упаковка, которая приходит рулоном: пакеты (1800 шт в рулоне) или фольга/плёнка в метрах.
 * Склад ведёт её в штуках: метры — отрезами по cutCm см (рулон 80 м при отрезе 30 см = 266 отрезов,
 * короткий хвост рулона не считается). Рулон становится закупочной единицей «Рулон» для приёмки.
 */
export type PackagingRoll = { quantity: number; unit: 'pcs' | 'm'; cutCm?: number };
export const ROLL_UNIT_NAME = 'Рулон';

export function packagingRollOf(value: Prisma.JsonValue | null | undefined): PackagingRoll | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const quantity = Number(row.quantity), cutCm = row.cutCm == null ? undefined : Number(row.cutCm);
  if (!Number.isFinite(quantity) || quantity <= 0 || (row.unit !== 'pcs' && row.unit !== 'm')) return null;
  if (row.unit === 'm' && !(cutCm && Number.isFinite(cutCm) && cutCm > 0)) return null;
  return row.unit === 'm' ? { quantity, unit: 'm', cutCm } : { quantity, unit: 'pcs' };
}

/** Сколько штук (или отрезов) даёт один рулон. */
export function rollPieces(roll: PackagingRoll) {
  return roll.unit === 'pcs' ? Math.floor(roll.quantity) : Math.floor((roll.quantity * 100) / roll.cutCm! + 1e-9);
}

export function validatePackagingRoll(input: unknown): PackagingRoll | null {
  if (input === null) return null;
  const roll = packagingRollOf(input as Prisma.JsonValue);
  if (!roll) throw new BadRequestException('Укажите, сколько в рулоне: штук или метров (и длину отреза)');
  if (roll.unit === 'pcs' && (!Number.isInteger(roll.quantity) || roll.quantity > 1_000_000)) throw new BadRequestException('В рулоне — целое число штук до 1 000 000');
  if (roll.unit === 'm' && (roll.quantity > 100_000 || roll.cutCm! > 10_000)) throw new BadRequestException('Проверьте длину рулона и отреза');
  if (rollPieces(roll) < 1) throw new BadRequestException('Отрез длиннее рулона');
  return roll;
}

/** Подпись единицы для официанта: метры — отрезами. */
export function packagingUnitLabel(roll: Prisma.JsonValue | null | undefined, fallback: string) {
  return packagingRollOf(roll)?.unit === 'm' ? 'отр.' : fallback;
}
