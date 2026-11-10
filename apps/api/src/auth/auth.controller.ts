import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { changePasswordSchema, loginSchema, refreshSchema, registerShopSchema, type ChangePasswordInput, type LoginInput, type RegisterShopInput } from '@repairdesk/shared';
import { ZodValidationPipe } from '../common/zod.pipe';
import { AuthService } from './auth.service';
import { AuthUser } from './auth.types';
import { AllowWhenReadOnly } from '../billing/billing.guard';
import { CurrentUser, Public } from './decorators';

// Auth endpoints get a much tighter rate limit than the rest of the API.
// Tunable for automated browser tests (AUTH_RATE_LIMIT_PER_MIN); the default stays 10 per minute per client IP.
const strict = { default: { limit: Number(process.env.AUTH_RATE_LIMIT_PER_MIN) || 10, ttl: 60_000 } };

// Signing in/out, refreshing and changing the password must keep working when a shop is read-only.
@AllowWhenReadOnly()
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(strict)
  @Post('register')
  register(@Body(new ZodValidationPipe(registerShopSchema)) body: RegisterShopInput) {
    return this.auth.registerShop(body);
  }

  @Public()
  @Get('registration')
  registration() {
    return { mode: this.auth.registrationMode };
  }

  @Public()
  @Throttle(strict)
  @HttpCode(200)
  @Post('login')
  login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput) {
    return this.auth.login(body.email, body.password);
  }

  @Public()
  @Throttle(strict)
  @HttpCode(200)
  @Post('refresh')
  refresh(@Body(new ZodValidationPipe(refreshSchema)) body: { refreshToken: string }) {
    return this.auth.refresh(body.refreshToken);
  }

  @Throttle(strict)
  @HttpCode(200)
  @Post('change-password')
  changePassword(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordInput) {
    return this.auth.changePassword(user, body.currentPassword, body.newPassword);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.shopId, user.userId);
  }

  @HttpCode(204)
  @Post('logout')
  async logout(@CurrentUser() user: AuthUser) {
    await this.auth.logout(user.shopId, user.userId);
  }
}
