import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { EmployeePermissions } from '../permissions';
import type { Workspace, WorkspaceAccess } from '../workspace-access';

export interface AuthUser {
  id: string;
  role: string;
  identityRole?: string;
  workspace?: Workspace;
  access?: WorkspaceAccess;
  name: string;
  phone: string;
  cafeId: string | null;
  prepStation?: string | null;
  positionId?: string | null;
  /** Итоговые права доступа (дефолты по роли + сохранённые). */
  permissions: EmployeePermissions;
  /** The till the device works at (header X-EDU-Register); empty means the cafe's main till. Checked where it is used. */
  registerId?: string | null;
}

/** Достаёт пользователя, положенного в request JwtStrategy. */
export const CurrentUser = createParamDecorator(
  (data: keyof AuthUser | undefined, ctx: ExecutionContext): AuthUser | AuthUser[keyof AuthUser] | null => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as AuthUser;
    return data ? user?.[data] : user;
  },
);
