# ADR 0004: Opt-in business discovery and scoped connections

- Status: Accepted
- Date: 2026-12-07

## Context

Organizations need to discover potential business partners and share
announcements without making private business data or unrelated activity
public.

## Decision

- Organizations are hidden from discovery until their owner opts in.
- Discovery returns only organization name, industry, and website.
- Owners and admins can request or manage connections; recipients must accept
  before a connection is active.
- The requester chooses a shared supplier, customer, partner, or other label.
- Activity is visible to members of the connected organizations. Announcements
  are plain text and target one accepted connection at a time.

## Consequences

- Discovery does not reveal legal names, registration numbers, or member lists.
- Each active organization pair can have only one pending or accepted
  connection; declined or disconnected pairs can connect again.
- Announcements are not private messaging and must not be used for sensitive
  data until retention, moderation, and audit requirements are defined.
- The schema migration and authorization paths require production review before
  handling real business data.
