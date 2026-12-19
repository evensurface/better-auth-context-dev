# @evensurface/better-auth-context-dev

A Better Auth integration in development for Context.dev. Its primary goal is to let applications call the Context.dev API through the official SDK using credits from a workspace the user authorizes.

## Planned features

- Make Context.dev API calls using the authorized workspace's credits.
- Sign in with a Context.dev account.
- Link a Context.dev account to an existing application account.

## Known limitations

- **Concurrent token refresh.** OAuth providers that replace refresh tokens can reject a second refresh using the old token. This helper relies on Better Auth for refreshing, so concurrent calls to `getContextDevOAuthAccessToken()` for the same linked account can return `null` for one caller even when another refresh succeeds. [Context.dev token lifetimes](https://docs.context.dev/oauth-apps/reference#lifetimes)

- **Linked profile lookup.** Better Auth's `accountInfo()` is unsupported for Context.dev. The profile arrives in the OAuth token response, and Context.dev has no documented profile endpoint that accepts an existing access token. If your dashboard displays the linked name or email, capture it during the OAuth flow and associate it with the account after linking succeeds. [Context.dev sign-in](https://docs.context.dev/oauth-apps/sign-in)

## License

[MIT](LICENSE)
