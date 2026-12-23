<p align="center">
  <img alt="Cherry blossom tree rendered in ASCII art" src="https://raw.githubusercontent.com/evensurface/better-auth-context-dev/refs/heads/main/cherry-blossom-ascii-large.png" />
</p>

# Better Auth Context.dev

Add Context.dev sign-in and account linking to your Better Auth app, then call the Context.dev API using the credits of the workspace the user authorizes.

```ts
await authClient.signIn.social({
  provider: "context-dev",
  callbackURL: "/dashboard",
});
```

## Installation

Run `node -v` to check your Node.js version. You need `v22.18.0` or newer.

Install the package in your Better Auth app.

```sh
pnpm add @evensurface/better-auth-context-dev
```

The examples use Better Auth 1.7. Keep `better-auth` and `@better-auth/core` on matching versions.

## Setup

Create a Context.dev **Server app** and register its exact OAuth redirect URL. With the default Better Auth base path, that’s `https://app.example.com/api/auth/callback/context-dev`. Use your app’s origin and auth base path. [Context.dev OAuth app registration](https://docs.context.dev/oauth-apps#register-an-app)

Set `CONTEXT_DEV_CLIENT_ID` and `CONTEXT_DEV_CLIENT_SECRET` in your server environment. Add the plugin to your Better Auth configuration.

```ts
import { contextDevOAuth } from "@evensurface/better-auth-context-dev";
import { betterAuth } from "better-auth";

export const auth = betterAuth({
  // Keep your existing database adapter and auth options here.
  plugins: [
    contextDevOAuth({
      clientId: process.env.CONTEXT_DEV_CLIENT_ID!,
      clientSecret: process.env.CONTEXT_DEV_CLIENT_SECRET!,
      scopes: {
        "data:execute": true,
        "logs:read": true,
      },
    }),
  ],
});
```

### Encrypt stored OAuth tokens

To encrypt access and refresh tokens at rest, set `account: { encryptOAuthTokens: true }` in your app’s `betterAuth()` options. This applies to all OAuth providers and defaults to `false` in [Better Auth 1.6](https://better-auth.com/docs/1.6/reference/options#encryptoauthtokens) and [1.7](https://better-auth.com/docs/reference/options#encryptoauthtokens).

Keep your Better Auth secret secure and consistent across servers. Better Auth handles encryption, decryption, and refresh. `getContextDevOAuthAccessToken` still returns a usable token on the server. Enabling the option alone does not rewrite existing account rows.

### Use this plugin with Better Auth 1.6

On Better Auth `1.6.23` or a newer `1.6.x` release, use the same `contextDevOAuth()` server setup shown above. Better Auth 1.6 connects to Context.dev through its Generic OAuth API. [Better Auth 1.7 upgrade guide](https://better-auth.com/docs/guides/1-7-upgrade-guide#generic-oauth-is-rebuilt-on-the-social-provider-path)

- Register `/api/auth/oauth2/callback/context-dev` in Context.dev using your app's origin and auth base path.
- Add Better Auth's built-in `genericOAuthClient()` from `better-auth/client/plugins` to the `plugins` array in `createAuthClient()`.
- Use `authClient.signIn.oauth2()` to sign in and `authClient.oauth2.link()` to link an account. Pass `providerId: "context-dev"` and a `callbackURL` to either call. [Better Auth 1.6 Generic OAuth](https://better-auth.com/docs/1.6/plugins/generic-oauth)

## Link a Context.dev account

Call `linkSocial` from your account settings while the user is signed in. By default, Better Auth requires the Context.dev email to match the signed-in user’s email. [Better Auth account linking](https://better-auth.com/docs/concepts/users-accounts#manually-linking-accounts)

```ts
await authClient.linkSocial({
  provider: "context-dev",
  callbackURL: "/settings/connections",
});
```

## Call Context.dev with workspace credits

Use `getContextDevOAuthAccessToken` in a server route, action, or hook that has authenticated request headers and runs after Better Auth saves the Context.dev account. After a new sign-in, a dashboard request is one place to call it. `getContextDevWorkspaceUsage` can also run in a background job that already has a valid access token with `logs:read`.

Install the official SDK and request `data:execute` for API calls such as scraping or search. [Context.dev TypeScript SDK](https://docs.context.dev/sdks/typescript)

```sh
pnpm add context.dev
```

On the server, pass the current request's headers to `getContextDevOAuthAccessToken` and use the returned token as the SDK's `apiKey`. [Calling the Context.dev API with an OAuth token](https://docs.context.dev/oauth-apps/connect#3-call-the-api)

```ts
import { getContextDevOAuthAccessToken } from "@evensurface/better-auth-context-dev";
import ContextDev from "context.dev";
import { auth } from "./auth";

export async function scrapeExample(request: Request) {
  const accessToken = await getContextDevOAuthAccessToken(auth.api, request.headers);
  if (!accessToken) {
    return null;
  }

  const client = new ContextDev({ apiKey: accessToken });
  return client.web.scrape({
    url: "https://example.com",
    formats: { markdown: true },
  });
}
```

Both token helpers use the first linked Context.dev account. Keep access tokens on the server. The existing `getContextDevOAuthAccessToken` returns `null` if there’s no linked account, token retrieval fails, or the token is missing. Errors from listing accounts, such as a missing session, still throw.

### Handle token retrieval errors

Use `getContextDevOAuthAccessTokenResult` when your app needs to decide whether to prompt for sign-in, offer account linking, or report a token problem.

```ts
import { getContextDevOAuthAccessTokenResult } from "@evensurface/better-auth-context-dev";
import ContextDev from "context.dev";
import { auth } from "./auth";

export async function scrapeExample(request: Request) {
  const result = await getContextDevOAuthAccessTokenResult(auth.api, request.headers);
  if (result.accessToken === null) {
    switch (result.error) {
      case "AUTHENTICATION_REQUIRED":
        return new Response("Sign in first.", { status: 401 });
      case "ACCOUNT_NOT_LINKED":
        return new Response("Link your Context.dev account.", { status: 409 });
      default:
        return new Response("Context.dev access is unavailable.", { status: 502 });
    }
  }

  const client = new ContextDev({ apiKey: result.accessToken });
  return Response.json(await client.web.scrape({ url: "https://example.com" }));
}
```

The exported `ContextDevOAuthAccessTokenResult` contains only `accessToken` on success. On failure, `accessToken` is `null`, `error` is one of the codes below, and `status` is Better Auth’s HTTP error status when available or `null` otherwise. The result omits raw errors, provider responses, and refresh tokens.

| `error`                      | When it happens                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `AUTHENTICATION_REQUIRED`    | Better Auth requires a session while listing accounts or fetching the token.                      |
| `ACCOUNT_NOT_LINKED`         | The signed-in user’s account list has no Context.dev account.                                     |
| `ACCOUNT_NOT_FOUND`          | Better Auth couldn’t find the account selected from the list.                                     |
| `PROVIDER_NOT_SUPPORTED`     | Better Auth couldn’t resolve the configured provider.                                             |
| `VALIDATION_ERROR`           | Better Auth rejected the selector and the 1.6 fallback was unavailable or also failed validation. |
| `FAILED_TO_GET_ACCESS_TOKEN` | Better Auth couldn’t retrieve or refresh the token.                                               |
| `MISSING_ACCESS_TOKEN`       | Better Auth returned successfully with an absent or empty token.                                  |
| `UNEXPECTED_ERROR`           | Another error occurred while listing accounts or fetching the token.                              |

Better Auth manages refresh and revocation. A retrieval failure alone doesn’t establish that the connection expired or was revoked. The helpers try the Better Auth 1.6 selector only after a validation error and never retry a failed refresh.

## Read workspace usage

Request `logs:read` and call `getContextDevWorkspaceUsage` with a token from the linked account.

```ts
import { getContextDevWorkspaceUsage } from "@evensurface/better-auth-context-dev";

const { usage, needsConsent, error, status } = await getContextDevWorkspaceUsage(accessToken);
```

On success, `usage` includes `creditsRemaining` and `nextRefill`, plus `creditsUsed` for the current period and `plan` when available. `nextRefill` is either `null` or `{ at, credits }`, where `credits` is the balance the workspace will reset to. The result omits `error` and `status`. [Context.dev usage and logs](https://docs.context.dev/optimization/usage-and-logs#check-credits-and-usage-history)

On failure, `usage` is `null`. The exported `ContextDevWorkspaceUsageResult` type lets you switch on `error`. The `status` field holds the HTTP status or `null` if no response arrived. The usage helper never refreshes or retries a token. [Context.dev OAuth API responses](https://docs.context.dev/oauth-apps/reference#api-responses)

**HTTP 401 now returns `needsConsent: false`.** If you previously checked `needsConsent` for both 401 and 403, handle `AUTHENTICATION_REQUIRED` separately to recover access. Only HTTP 403 sets `needsConsent` to `true`.

| `error`                    | When it happens                                           | What to do                                                             |
| -------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------- |
| `AUTHENTICATION_REQUIRED`  | 401                                                       | Obtain a fresh token through Better Auth or ask the user to reconnect. |
| `INSUFFICIENT_CREDITS`     | 402                                                       | Check the workspace credit balance.                                    |
| `INSUFFICIENT_PERMISSIONS` | 403                                                       | Check `logs:read` and request consent if missing.                      |
| `RATE_LIMITED`             | 429                                                       | Back off before retrying.                                              |
| `PROVIDER_ERROR`           | 5xx                                                       | Retry later.                                                           |
| `HTTP_ERROR`               | Other unsuccessful HTTP response                          | Inspect `status`.                                                      |
| `NETWORK_ERROR`            | Request or response stream failed                         | Check connectivity.                                                    |
| `TIMEOUT`                  | The three-second deadline elapsed                         | Retry later.                                                           |
| `INVALID_RESPONSE`         | Invalid JSON or missing or nonnumeric `credits_remaining` | Treat the balance as unavailable.                                      |

## Configuration

| Option             | Description                                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clientId`         | Required OAuth client ID from your Context.dev Server app.                                                                                                                                                      |
| `clientSecret`     | Required OAuth client secret. Keep it on the server.                                                                                                                                                            |
| `scopes`           | Optional permissions. Set each scope you need to `true`. The plugin always requests `profile`.                                                                                                                  |
| `mapProfileToUser` | Optional Better Auth callback for mapping the Context.dev profile to your user model.                                                                                                                           |
| `onOAuthContext`   | Optional callback that receives `{ profile, organizationId }` after profile validation. `organizationId` is `null` when absent. The callback runs during OAuth, before Better Auth finishes sign-in or linking. |

For sign-in alone, omit `scopes`. Enable `data:execute` for data API calls and `logs:read` for usage. The `scopes` option also accepts `monitors:read`, `monitors:write`, `batches:read`, `batches:write`, `access_policies:read`, and `access_policies:write`. [Context.dev OAuth scopes](https://docs.context.dev/oauth-apps/reference#scopes)

If you already use `genericOAuth()`, add `contextDevOAuthConfig(options)` to its `config` array. The provider ID is `"context-dev"`, exported as `contextDevOAuthProviderId`.

## Known limitations

- **Concurrent token refresh.** OAuth providers that replace refresh tokens can reject a second refresh using the old token. This helper relies on Better Auth for refreshing, so concurrent calls to `getContextDevOAuthAccessToken()` for the same linked account can return `null` for one caller even when another refresh succeeds. [Context.dev token lifetimes](https://docs.context.dev/oauth-apps/reference#lifetimes)

- **Linked profile lookup.** Better Auth's `accountInfo()` is unsupported for Context.dev. The profile arrives in the OAuth token response, and Context.dev has no documented profile endpoint that accepts an existing access token. If your dashboard displays the linked name or email, capture it during the OAuth flow and associate it with the account after linking succeeds. [Context.dev sign-in](https://docs.context.dev/oauth-apps/sign-in)

## License

[MIT](LICENSE)
