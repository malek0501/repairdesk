export const ACCESS_COOKIE = 'rd_access';
export const REFRESH_COOKIE = 'rd_refresh';
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export const cookieBase = {
  httpOnly: true,
  sameSite: 'lax' as const,
  // Set COOKIE_SECURE=false only when serving over plain http (local Docker). Keep it on behind HTTPS.
  secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production',
  path: '/',
};
