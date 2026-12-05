import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { mainMenuCategoryId } from './main-menu-category';

export const categoryNameConflict = 'У вас уже создана категория с таким названием. Переименуйте или удалите одноименную во вкладке Меню → Категории товаров и тех. карт.';

function key(name: string) {
  return name.trim().toLocaleLowerCase('ru');
}

// All category writers hold the café station-routing lock, including catalogue imports.
export async function categoriesMatchingNames(tx: Prisma.TransactionClient, names: string[], includeArchived = false) {
  const requested = new Set(names.map(key));
  const rows = await tx.category.findMany({
    where: { cafeId: getCafeId() ?? null, id: { not: mainMenuCategoryId() }, ...(includeArchived ? {} : { archivedAt: null }) },
    select: { id: true, name: true, archivedAt: true },
    orderBy: [{ archivedAt: { sort: 'desc', nulls: 'first' } }, { id: 'asc' }],
  });
  return rows.filter((row) => requested.has(key(row.name)));
}

export async function assertCategoryName(tx: Prisma.TransactionClient, name: string, current?: string) {
  if (!name.trim()) throw new BadRequestException('Поле «Название» обязательно для заполнения.');
  if (current !== undefined && key(current) === key(name)) return;
  if ((await categoriesMatchingNames(tx, [name])).length) throw new ConflictException(categoryNameConflict);
}
