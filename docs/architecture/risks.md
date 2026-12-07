# Initial architectural risks

- **Tenant isolation is foundational but needs review.** Organization and
  network endpoints enforce membership in the API; review every new route and
  migration before exposing it to production traffic.
- **Business discovery is opt-in.** Keep directory results limited to
  explicitly public fields; do not expose legal names, registration numbers,
  member lists, or contact details through search.
- **Network announcements are shared externally.** They are visible to the
  connected organization; add moderation, retention, and audit policy before
  using this feature for sensitive business communications.
- **Authentication requires operational configuration.** Registration and
  password recovery need SMTP; JWT signing needs a randomly generated secret.
  MFA is not implemented.
- **Rate limiting is per process.** Production deployments with multiple
  replicas need a shared backing store and correct trusted-proxy settings.
- **Offline synchronization is platform-dependent.** Do not make PowerSync or
  any other sync service mandatory until compatibility and conflict behavior
  have been tested on web, desktop, and mobile.
- **Tauri security needs continued review.** Keep the content security policy
  and capability allowlist narrow; do not add broad filesystem, shell, or
  credential permissions.
- **Business integrations have different trust models.** Store credentials
  only server-side, encrypt them with managed keys, verify webhook signatures,
  and keep external payload retention policy explicit.
- **Retries can duplicate financial effects.** Future transaction paths need
  idempotency, database constraints, audit records, an outbox, and explicit
  reconciliation procedures.
- **Operational maturity is not included.** Production deployment requires
  secret management, monitoring, backups, disaster recovery, rate limiting,
  dependency scanning, and incident response.
