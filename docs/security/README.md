# Security baseline

Phases 2 and 3 implement account authentication, organization membership, and
a basic business network, but the platform is not yet production-ready for
real business data. MFA, email-provider configuration, production rate
limiting, credential encryption, webhook verification, and secure document
access are not yet complete.

Implemented in Phase 2:

- Passwords are hashed with Argon2id; login responses do not disclose whether
  an email exists or a password was wrong.
- Registration requires email verification. Verification and password-reset
  links are random, time-limited, one-time tokens stored as SHA-256 hashes.
- Access tokens are short-lived HS256 JWTs. Refresh tokens rotate on use, are
  stored hashed, and replay of an old token revokes its session.
- Web refresh tokens are in `HttpOnly`, `SameSite=Strict` cookies; production
  cookies use `Secure`. Native refresh tokens are stored with Expo SecureStore.
- Web deployments must use same-site client/API origins (such as sibling
  subdomains) for the strict refresh cookie to work.
- Requests are scoped to active authenticated sessions and organization
  membership. Only owners can manage members or their roles; owners cannot be
  removed or assigned through member-management endpoints.
- Authentication endpoints have a per-process request throttle.
- Registration and password-reset responses avoid disclosing email-account
  existence; email delivery failures are logged and token failures are handled
  without returning secret tokens.

Implemented in Phase 3:

- Business discovery is opt-in and exposes only organization name, industry,
  and website. Only organization owners can change discoverability.
- Owners and admins can manage connection requests; unauthorized members
  cannot accept, disconnect, or post announcements.
- Announcements are plain text, restricted to accepted connections, and
  visible only to members of the two organizations in that connection.
- Network events and profile updates are scoped to organizations with an
  accepted or previously accepted connection.

Before production, configure managed SMTP and a 32-byte random token signing
secret, add MFA, replace per-process throttling with a shared store, add
security event/audit logging and operational monitoring, review deployment
trust-proxy settings, and test the database migration and recovery process.
Do not expose private business data until these items are reviewed.

Never commit secrets. Use managed secret storage in deployed environments.
