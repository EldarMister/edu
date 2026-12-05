import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';

export const recipeNameKey = (name: string) => name.trim().toLocaleLowerCase('ru');
export const duplicateRecipeName = (name: string) =>
  `Тех. карта с названием ${name.trim()} уже существует. Чтобы тех. карты не дублировались, проверьте и измените их названия.`;

// All catalogue writers call this inside the same café's recipe graph lock.
// Case folding in JS also works for Cyrillic on databases using the C locale.
export async function activeRecipeNames(tx: Prisma.TransactionClient) {
  const rows = await tx.dish.findMany({
    where: { cafeId: getCafeId() ?? null, catalogKind: 'recipe', isSet: false, archivedAt: null },
    select: { name: true },
  });
  return new Set(rows.map(({ name }) => recipeNameKey(name)));
}

export async function reserveRecipeName(tx: Prisma.TransactionClient, name: string, previousName?: string, batchNames?: Set<string>) {
  const key = recipeNameKey(name);
  if (previousName !== undefined && key === recipeNameKey(previousName)) return;
  if (!key) throw new BadRequestException('Укажите название');
  const names = batchNames ?? await activeRecipeNames(tx);
  if (names.has(key)) throw new ConflictException(duplicateRecipeName(name));
  names.add(key);
}
