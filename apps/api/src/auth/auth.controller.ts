import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerShopSchema,
  resetWithCodeSchema,
  shopPhoneSchema,
  verifyEmailSchema,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterShopInput,
  type ResetWithCodeInput,
} from '@repairdesk/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod.pipe';
import { AuthService } from './auth.service';
import { AuthUser } from './auth.types';
import { AllowWhenReadOnly } from '../billing/billing.guard';
import { AllowUnverified, CurrentUser, Public, RequirePermissions } from './decorators';

// Auth endpoints get a much tighter rate limit than the rest of the API.
// Tunable for automated browser tests (AUTH_RATE_LIMIT_PER_MIN); the default stays 10 per minute per client IP.
const strict = { default: { limit: Number(process.env.AUTH_RATE_LIMIT_PER_MIN) || 10, ttl: 60_000 } };
// The web app tells which language the person is using, so the email matches the screen.
const withLocale = <T extends z.ZodRawShape>(s: z.ZodObject<T>) => s.extend({ locale: z.enum(['fr', 'ar', 'en']).optional() });
const forgotBody = withLocale(forgotPasswordSchema);
const resetBody = withLocale(resetWithCodeSchema);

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

  /** Signed in but email not confirmed yet: type the 6-digit code. Returns new tokens that unlock the app. */
  @AllowUnverified()
  @Throttle(strict)
  @HttpCode(200)
  @Post('verify-email')
  verifyEmail(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(verifyEmailSchema)) body: { code: string }) {
    return this.auth.verifyEmail(user, body.code);
  }

  @AllowUnverified()
  @Throttle(strict)
  @HttpCode(200)
  @Post('verify-email/resend')
  resendVerification(@CurrentUser() user: AuthUser) {
    return this.auth.resendVerification(user);
  }

  /** Same answer whether the email exists or not. */
  @Public()
  @Throttle(strict)
  @HttpCode(200)
  @Post('forgot-password')
  forgotPassword(@Body(new ZodValidationPipe(forgotBody)) body: z.infer<typeof forgotBody>) {
    return this.auth.forgotPassword(body.email, body.locale);
  }

  @Public()
  @Throttle(strict)
  @HttpCode(200)
  @Post('reset-password')
  resetPassword(@Body(new ZodValidationPipe(resetBody)) body: ResetWithCodeInput & { locale?: string }) {
    return this.auth.resetPassword(body.email, body.code, body.password, body.locale);
  }

  @Throttle(strict)
  @HttpCode(200)
  @Post('change-password')
  changePassword(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordInput) {
    return this.auth.changePassword(user, body.currentPassword, body.newPassword);
  }

  @AllowUnverified()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.shopId, user.userId);
  }

  /** The owner's phone number, used by the operator to reach the shop. */
  @RequirePermissions('users:manage')
  @Put('shop-phone')
  setShopPhone(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(shopPhoneSchema)) body: { phone: string }) {
    return this.auth.setShopPhone(user, body.phone);
  }

  @AllowUnverified()
  @HttpCode(204)
  @Post('logout')
  async logout(@CurrentUser() user: AuthUser) {
    await this.auth.logout(user.shopId, user.userId);
  }
}
