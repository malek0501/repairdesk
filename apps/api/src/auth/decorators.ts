import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Permission } from '@repairdesk/shared';
import { AuthUser } from './auth.types';

export const IS_PUBLIC = 'isPublic';
export const PERMISSIONS_KEY = 'permissions';

/** Routes are private by default; opt out explicitly. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const RequirePermissions = (...p: Permission[]) => SetMetadata(PERMISSIONS_KEY, p);

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
