import type { AuthUser as SharedAuthUser } from "@shop-keeper/shared-types";

export type AuthUser = SharedAuthUser;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
}
