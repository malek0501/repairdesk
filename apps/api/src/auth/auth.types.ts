import { Role } from '@repairdesk/shared';

export interface AuthUser {
  userId: string;
  shopId: string;
  role: Role;
  /** false only for a newly registered owner who has not typed the code sent to their email yet. */
  emailVerified: boolean;
}

export interface AccessTokenPayload {
  sub: string;
  shop: string;
  role: Role;
  /** Present (false) only while the email is unverified; absent = verified, so tokens issued before this existed stay valid. */
  ev?: false;
}
