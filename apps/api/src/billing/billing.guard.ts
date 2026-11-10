import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthUser } from '../auth/auth.types';
import { IS_PUBLIC } from '../auth/decorators';
import { BillingService } from './billing.service';

export const ALLOW_WHEN_READ_ONLY = 'allowWhenReadOnly';
/** Mark controllers/routes that must keep working when the shop is read-only (sign out, change password, billing). */
export const AllowWhenReadOnly = () => SetMetadata(ALLOW_WHEN_READ_ONLY, true);

/**
 * Global guard, runs after authentication. When the shop's subscription has run out (after the grace period) or the
 * operator suspended it, every request that CHANGES data is refused with 402. Reading, printing and downloading keep
 * working, and nothing is ever deleted: paying again restores everything instantly.
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly billing: BillingService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_WHEN_READ_ONLY, targets)) return true;
    const user: AuthUser | undefined = req.user;
    if (!user) return true;

    const sub = await this.billing.forShop(user.shopId);
    if (sub.readOnly) {
      throw new HttpException(
        { statusCode: 402, code: 'subscription_inactive', state: sub.state, message: 'Subscription inactive: the shop is read-only until it is renewed' },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return true;
  }
}
