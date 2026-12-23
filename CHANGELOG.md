# @evensurface/better-auth-context-dev

## 0.0.5

### Patch Changes

- 955d525: Document and verify Better Auth's opt-in OAuth token encryption for sign-in, account linking, and refresh on 1.6 and 1.7.
- cef268d: Return typed workspace usage failures with an HTTP status when available. HTTP 401 now returns `AUTHENTICATION_REQUIRED` with `needsConsent: false`. Handle it by obtaining a fresh token or reconnecting. Only HTTP 403 sets `needsConsent: true`.
- 37e3e79: Add `getContextDevOAuthAccessTokenResult` and `ContextDevOAuthAccessTokenResult` for typed session, account, and token failures. Preserve the return and rejection behavior of `getContextDevOAuthAccessToken`.
- 598317f: Add repository, README, and issue links to the npm package, clarify its description and keywords, and let the publishing environment determine provenance.

## 0.0.4

### Patch Changes

- Remove local checkout instructions from the README now that the package is published on npm.

## 0.0.3

### Patch Changes

- Use a public image URL so the README banner can load on npm.

## 0.0.2

### Patch Changes

- Clarify how to check the Node.js version and configure Context.dev sign-in and account linking with Better Auth 1.6.

## 0.0.1

### Patch Changes

- a83d763: Replace the placeholder `contextDev()` export with `contextDevOAuth()` and add helpers for Context.dev token lookup and workspace credit usage. Token lookup supports Better Auth 1.6 and 1.7.

  Import the plugin and server helpers from `@evensurface/better-auth-context-dev`.
