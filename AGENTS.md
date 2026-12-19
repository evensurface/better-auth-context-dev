# Repository Guidelines

## Project Overview

This repository contains `@evensurface/better-auth-context-dev`, a Better Auth integration for Context.dev. Its primary goal is to let applications make API calls through the official Context.dev SDK using credits from a workspace the user authorizes. The integration is intended to support signing in with Context.dev and linking a Context.dev account to an existing application account.

Follow Better Auth's native plugin APIs and conventions. Keep the plugin lightweight, type-safe, and compatible with database adapters and npm package exports. Separate server behavior, client integration, and shared utilities. Avoid plugin-specific business logic in reusable infrastructure, unnecessary abstractions or dependencies, and compatibility layers for authentication providers other than Better Auth.

- [Context.dev OAuth apps](https://docs.context.dev/oauth-apps)
- [Context.dev OAuth reference](https://docs.context.dev/oauth-apps/reference)
- [Better Auth Generic OAuth](https://better-auth.com/docs/plugins/generic-oauth)

## Project Structure & Module Organization

Source lives in `src/`. Assemble the public API in `src/index.ts`, keep the server entry point in `src/server.ts`, and put shared code beside it. Tests live in `tests/`. Never hand-edit generated `dist/` output. Release metadata belongs in `.changeset/`, CI in `.github/`, and contributor notes in `docs/`.

## Build, Test, and Development Commands

Use Node.js 22.18.0 or newer and the pnpm version pinned in `package.json`.

- `pnpm install --frozen-lockfile` installs the exact locked dependency set.
- `pnpm dev` runs tsdown in watch mode.
- `pnpm build` creates the distributable package in `dist/`.
- `pnpm test` runs the Vitest suite once; `pnpm test:watch` reruns affected tests.
- `pnpm lint` checks Biome rules; `pnpm typecheck` and `pnpm typecheck:test` validate types.
- `pnpm check` runs linting, type checks, tests, and the build; run it before a PR.
- `pnpm publish:check` also validates exports and the packed artifact.

## Coding Style & Naming Conventions

Write strict TypeScript using ESM and Bundler resolution. Use extensionless relative imports that point to specific source files, such as `./server` or `../src/index`. Omit `.js` extensions and directory imports in TypeScript source and tests. Biome enforces two-space indentation, double quotes, organized imports, and 100-character lines. Use `camelCase` for values, `PascalCase` for types, and `UPPER_SNAKE_CASE` for public error constants. Keep exports explicit in `src/index.ts`.

## Testing Guidelines

Vitest discovers `tests/**/*.test.ts`. Name tests after observable behavior and group related cases with `describe`. Cover success, rejection, schema, adapter-relevant behavior, and the public API. No numeric coverage threshold is configured; every behavior change should include a regression test.

## Commit & Pull Request Guidelines

Only when preparing a commit, follow [`docs/git-convention.md`](docs/git-convention.md); do not load or apply it for unrelated work. Publishable changes require `pnpm changeset`. PRs should explain what changed and why, link relevant issues, list verification commands, and call out API changes, risks, or follow-ups. Screenshots are only needed for user-visible documentation or UI changes.
