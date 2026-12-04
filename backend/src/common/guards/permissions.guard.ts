import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { PERMISSION_KEY, READ_ONLY_EXPORT_KEY } from '../decorators/require-permission.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { EmployeePermissions, hasPermission, resolvePermissions } from '../permissions';

/**
 * Проверка прав доступа к разделам/действиям поверх ролей.
 * Срабатывает только если на маршруте есть @RequirePermission(...).
 * Владелец проходит всегда. Запрет — 403 «У вас нет доступа к этому разделу».
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = [
      this.reflector.get<string | string[] | undefined>(PERMISSION_KEY, context.getHandler()),
      this.reflector.get<string | string[] | undefined>(PERMISSION_KEY, context.getClass()),
    ].flatMap((permission) => permission ? (Array.isArray(permission) ? permission : [permission]) : []);
    if (!required.length) return true;

    const { user, method } = context.switchToHttp().getRequest();
    if (!user) {
      throw new ForbiddenException('У вас нет доступа к этому разделу');
    }
    if (user.role === Role.OWNER) return true;

    const perms: EmployeePermissions =
      user.permissions ?? resolvePermissions(user.role, null);
    if (!required.every((permission) => hasPermission(perms, permission))) {
      throw new ForbiddenException('У вас нет доступа к этому разделу');
    }
    const readOnlyExport = method === 'POST' && required.includes('actions.exportReports') &&
      this.reflector.get<boolean>(READ_ONLY_EXPORT_KEY, context.getHandler());
    if (method && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) && !readOnlyExport && required.some((permission) =>
      permission.startsWith('sections.') && perms.readOnlySections?.includes(permission.slice(9) as keyof typeof perms.sections))) {
      throw new ForbiddenException('Для этого раздела разрешён только просмотр');
    }
    return true;
  }
}
