# ADR 0003: Verified accounts and revocable sessions

- Status: Accepted
- Date: 2026-12-07

## Context

Shop Keeper stores private organization records. Accounts must prove ownership
of an email address, sessions must be revocable, and refresh-token replay must
not silently create additional sessions. Web and native clients have different
secure-storage capabilities.

## Decision

- Hash passwords with Argon2id.
- Require a one-time email verification token before account login.
- Issue short-lived HS256 access JWTs and rotate random refresh tokens.
- Store refresh/reset/verification token hashes, never the raw tokens.
- Put web refresh tokens in HttpOnly, SameSite=Strict cookies; enable Secure in
  production. Store native refresh tokens using Expo SecureStore.
- Check server-side session state during authenticated requests and revoke the
  session if a previously rotated refresh token is replayed.
- Use owner/admin/member/viewer organization roles and scope organization
  queries by authenticated membership.

## Consequences

- SMTP and a securely generated JWT secret are required to use account flows.
- Access-token authentication performs a session lookup in PostgreSQL.
- Email invitations, MFA, ownership transfer, and shared/distributed rate
  limiting remain future work.
