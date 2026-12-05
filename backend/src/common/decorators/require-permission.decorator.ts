import { SetMetadata } from '@nestjs/common';

export const PERMISSION_KEY = 'required_permission';
export const READ_ONLY_EXPORT_KEY = 'read_only_export';
/** A POST that accepts report criteria and only returns a generated file. */
export const ReadOnlyExport = () => SetMetadata(READ_ONLY_EXPORT_KEY, true);

/**
 * Требует у сотрудника право доступа (строка вида "sections.warehouse").
 * Владелец проходит всегда; остальные — по сохранённым/дефолтным правам.
 */
export const RequirePermission = (...permissions: string[]) => SetMetadata(PERMISSION_KEY, permissions);
