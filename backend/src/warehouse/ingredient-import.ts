import { BadRequestException, ConflictException } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { lockWarehouseCatalog } from './stock-lock';
import { lockIngredientCategories } from './ingredient-categories';
import { normalizeUnit, unitType, type UnitCode } from './units';

class ImportRow {
  @IsString() @MaxLength(120) name: string;
  @IsString() @MaxLength(120) category: string;
  // The general conversion pipe would turn the JSON value true into category #1.
  @IsOptional() @Transform(({ obj, key }) => obj[key]) @IsInt() @Min(1) @Max(2147483647) categoryNumber?: number;
  @IsString() @MaxLength(32) unit: string;
}
export class IngredientImportDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ImportRow)
  rows: ImportRow[];
  @IsBoolean() apply: boolean;
}

export async function importCatalogue(db: Prisma.TransactionClient, dto: IngredientImportDto) {
  if (dto.apply) {
    await lockIngredientCategories(db);
    await lockWarehouseCatalog(db);
  }
  const cafeId = getCafeId();
  if (!cafeId) throw new BadRequestException('Кафе не выбрано');
  const names = [...new Set(dto.rows.map(row => row.category.trim()).filter(Boolean))];
  const numbers = [...new Set(dto.rows.flatMap(row => row.categoryNumber == null ? [] : [row.categoryNumber]))];
  const [existing, saved] = await Promise.all([
    db.ingredient.findMany({ where: { cafeId, kind: { in: ['raw', 'consumable', 'packaging'] }, isActive: true },
      select: { name: true, category: true, categoryId: true, displayUnit: true } }),
    db.ingredientCategory.findMany({ where: { cafeId, OR: [{ name: { in: names } }, { number: { in: numbers } }] },
      select: { name: true, id: true, number: true } }),
  ]);
  const categoryIds = new Map<string, string>();
  const categoryByNumber = new Map(saved.map(row => [row.number, row]));
  const ambiguous = new Set<string>();
  for (const { id, name } of saved) {
    if (categoryIds.has(name)) ambiguous.add(name);
    categoryIds.set(name, id);
  }
  let ambiguousInput = false;
  const catalogue = new Map(existing.map((item) => [item.name.trim().toLocaleLowerCase('ru'), item]));
  const fresh: Prisma.IngredientCreateManyInput[] = [];
  const rows = dto.rows.map((row) => {
    const name = row.name.trim();
    let category = row.category.trim() || null;
    let categoryId = category ? categoryIds.get(category) ?? null : null;
    if (!name) return { status: 'error', message: 'Укажите название.' };
    if (row.categoryNumber != null) {
      const matched = categoryByNumber.get(row.categoryNumber);
      if (!matched) return { status: 'error', message: 'Категория с таким номером не найдена в этом кафе.' };
      if (category && matched.name !== category) return { status: 'error', message: 'Название категории не совпадает с указанным номером.' };
      category = matched.name;
      categoryId = matched.id;
    } else if (category && ambiguous.has(category)) {
      ambiguousInput = true;
      return { status: 'error', message: 'Есть несколько категорий с этим названием. Укажите номер категории.' };
    }
    let unit: UnitCode;
    try {
      unit = normalizeUnit(row.unit.trim().toLowerCase().replace(/\.$/, ''));
      if (!['g', 'kg', 'l', 'ml', 'pcs'].includes(unit)) throw new Error();
    } catch { return { status: 'error', message: 'Допустимые единицы: кг, г, л, мл, шт.' }; }
    const key = name.toLocaleLowerCase('ru');
    const prior = catalogue.get(key);
    if (prior) return prior.displayUnit === unit && prior.category === category && prior.categoryId === categoryId
      ? { status: 'skip', message: 'Уже в каталоге или таблице' }
      : { status: 'error', message: 'Это название уже используется с другой единицей или категорией.' };
    catalogue.set(key, { name, category, categoryId, displayUnit: unit });
    fresh.push({ cafeId, name, category, categoryId, kind: 'raw', displayUnit: unit, unitType: unitType(unit) });
    return { status: 'new', message: 'К добавлению' };
  });
  if (dto.apply && ambiguousInput) throw new ConflictException('Есть одноимённые категории. Укажите их номера и проверьте таблицу ещё раз.');
  if (dto.apply && rows.some((row) => row.status === 'error')) throw new BadRequestException('Исправьте строки с ошибками и проверьте таблицу ещё раз.');
  if (dto.apply && fresh.length) {
    const missing = [...new Set(fresh.flatMap(({ category, categoryId }) => category && !categoryId ? [category] : []))];
    if (missing.length) {
      await db.ingredientCategory.createMany({ data: missing.map(name => ({ cafeId, name })) });
      const created = await db.ingredientCategory.findMany({ where: { cafeId, name: { in: missing } }, select: { id: true, name: true } });
      for (const { id, name } of created) categoryIds.set(name, id);
    }
    for (const row of fresh) if (row.category && !row.categoryId) row.categoryId = categoryIds.get(row.category);
    await db.ingredient.createMany({ data: fresh });
  }
  return { rows, count: fresh.length };
}
