---
"@evensurface/better-auth-context-dev": patch
---

Return typed workspace usage failures with an HTTP status when available. HTTP 401 now returns `AUTHENTICATION_REQUIRED` with `needsConsent: false`. Handle it by obtaining a fresh token or reconnecting. Only HTTP 403 sets `needsConsent: true`.
