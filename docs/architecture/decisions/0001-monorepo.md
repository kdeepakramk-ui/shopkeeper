# ADR 0001: pnpm and Turborepo monorepo

- Status: Accepted
- Date: 2026-12-06

## Context

The product has shared TypeScript contracts and several applications that
should evolve together, while retaining clear deployment and responsibility
boundaries.

## Decision

Use pnpm workspaces for dependency management and Turborepo for task
orchestration. Keep client, server, desktop, workers, and reusable packages
as separate workspace projects.

## Consequences

- Shared package changes can be built and checked in dependency order.
- Applications remain independently deployable.
- Native mobile and desktop builds still require their platform toolchains.
- Workspace scripts must not imply that deferred features are implemented.
