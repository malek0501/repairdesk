import { Role } from '@repairdesk/shared';

export interface AuthUser {
  userId: string;
  shopId: string;
  role: Role;
}

export interface AccessTokenPayload {
  sub: string;
  shop: string;
  role: Role;
}
