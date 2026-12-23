import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { symmetricDecrypt } from "better-auth/crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  contextDevOAuth,
  getContextDevOAuthAccessToken,
  getContextDevOAuthAccessTokenResult,
} from "../src/index";

const origin = "http://localhost:3000";
const secret = "better-auth-context-dev-integration-test-secret";
const profile = { id: "context-user", email: "person@example.com", email_verified: true };

function setup(callbackURL: string, encryptOAuthTokens: boolean) {
  const db = { user: [], session: [], account: [] as Record<string, unknown>[], verification: [] };
  const onOAuthContext = vi.fn();
  const plugin = contextDevOAuth({
    clientId: "test-client",
    clientSecret: "test-secret",
    scopes: { "data:execute": true },
    onOAuthContext,
  });
  const auth = betterAuth({
    baseURL: origin,
    secret,
    database: memoryAdapter(db),
    account: { encryptOAuthTokens },
    emailAndPassword: { enabled: true },
    plugins: [plugin],
  });

  const tokenRequest = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(request.url).toBe("https://www.context.dev/oauth2/token");
    expect(request.method).toBe("POST");
    const body = new URLSearchParams(await request.text());

    if (body.get("grant_type") === "refresh_token") {
      expect(body.get("refresh_token")).toBe("workspace-refresh-token");
      return Response.json({
        access_token: "refreshed-workspace-token",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "rotated-workspace-refresh-token",
        scope: "profile data:execute",
      });
    }

    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("context-code");
    expect(body.get("redirect_uri")).toBe(callbackURL);
    expect(body.get("code_verifier")).toBeTruthy();
    return Response.json({
      access_token: "workspace-token",
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: "workspace-refresh-token",
      scope: "profile data:execute",
      organization_id: "workspace",
      user: profile,
    });
  });
  vi.stubGlobal("fetch", tokenRequest);

  function post(path: string, body: object, cookie = "") {
    return auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: "POST",
        headers: { origin, "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      }),
    );
  }

  async function finishOAuth(start: Response, sessionCookie = "") {
    expect(start.status).toBe(200);
    const { url } = await start.json();
    const authorize = new URL(url);
    expect(`${authorize.origin}${authorize.pathname}`).toBe(
      "https://www.context.dev/oauth2/authorize",
    );
    expect(authorize.searchParams.get("redirect_uri")).toBe(callbackURL);
    expect(authorize.searchParams.get("scope")).toBe("profile data:execute");
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    const state = authorize.searchParams.get("state");
    expect(state).toBeTruthy();

    const callback = new URL(callbackURL);
    callback.searchParams.set("code", "context-code");
    callback.searchParams.set("state", state ?? "");
    const cookie = [sessionCookie, responseCookies(start)].filter(Boolean).join("; ");
    const response = await auth.handler(new Request(callback, { headers: { cookie } }));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${origin}/dashboard`);
    expect(onOAuthContext).toHaveBeenCalledWith({ profile, organizationId: "workspace" });
    return response;
  }

  async function expectStoredTokens(accessToken: string, refreshToken: string) {
    const account = db.account.find((row) => row.providerId === "context-dev");
    expect.assert(account, "Missing stored Context.dev account");
    for (const [field, token] of Object.entries({ accessToken, refreshToken })) {
      const stored = account[field];
      expect.assert(typeof stored === "string", `Missing stored ${field}`);
      if (encryptOAuthTokens) {
        expect(stored).not.toContain(token);
        await expect(symmetricDecrypt({ key: secret, data: stored })).resolves.toBe(token);
      } else {
        expect(stored).toBe(token);
      }
    }
  }

  async function verifyTokenLifecycle(headers: Headers) {
    await expectStoredTokens("workspace-token", "workspace-refresh-token");
    await expect(getContextDevOAuthAccessToken(auth.api, headers)).resolves.toBe("workspace-token");
    expect(tokenRequest).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    await expect(getContextDevOAuthAccessTokenResult(auth.api, headers)).resolves.toStrictEqual({
      accessToken: "refreshed-workspace-token",
    });
    await expectStoredTokens("refreshed-workspace-token", "rotated-workspace-refresh-token");
    await expect(getContextDevOAuthAccessToken(auth.api, headers)).resolves.toBe(
      "refreshed-workspace-token",
    );
    expect(tokenRequest).toHaveBeenCalledTimes(2);
  }

  return { auth, post, finishOAuth, verifyTokenLifecycle, tokenRequest };
}

function responseCookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";", 1)[0])
    .join("; ");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

export function testOAuthFlows(version: "1.6" | "1.7") {
  const legacy = version === "1.6";
  const callbackURL = `${origin}/api/auth/${legacy ? "oauth2/" : ""}callback/context-dev`;
  const options = {
    ...(legacy ? { providerId: "context-dev" } : { provider: "context-dev" }),
    callbackURL: `${origin}/dashboard`,
  };

  it(`reports a missing Better Auth ${version} session`, async () => {
    const { auth } = setup(callbackURL, false);
    await expect(
      getContextDevOAuthAccessTokenResult(auth.api, new Headers()),
    ).resolves.toStrictEqual({
      accessToken: null,
      error: "AUTHENTICATION_REQUIRED",
      status: 401,
    });
  });

  it(`reports a failed Better Auth ${version} refresh after one provider request`, async () => {
    const { auth, post, finishOAuth, tokenRequest } = setup(callbackURL, false);
    const start = await post(legacy ? "/sign-in/oauth2" : "/sign-in/social", options);
    const callback = await finishOAuth(start);
    const headers = new Headers({ cookie: responseCookies(callback) });
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    tokenRequest
      .mockClear()
      .mockResolvedValue(
        Response.json({ error: "invalid_grant", error_description: "private" }, { status: 400 }),
      );

    await expect(getContextDevOAuthAccessTokenResult(auth.api, headers)).resolves.toStrictEqual({
      accessToken: null,
      error: "FAILED_TO_GET_ACCESS_TOKEN",
      status: 400,
    });
    expect(tokenRequest).toHaveBeenCalledTimes(1);
  });

  describe.each([false, true])(`Better Auth ${version} with encryptOAuthTokens=%s`, (encrypted) => {
    it("signs in, retrieves the authorized workspace token and refreshes it", async () => {
      const { auth, post, finishOAuth, verifyTokenLifecycle } = setup(callbackURL, encrypted);
      const start = await post(legacy ? "/sign-in/oauth2" : "/sign-in/social", options);
      const callback = await finishOAuth(start);
      const headers = new Headers({ cookie: responseCookies(callback) });

      const session = await auth.api.getSession({ headers });
      expect(session?.user.email).toBe(profile.email);
      await verifyTokenLifecycle(headers);
    });

    it("links Context.dev to an existing account and refreshes its token", async () => {
      const { auth, post, finishOAuth, verifyTokenLifecycle } = setup(callbackURL, encrypted);
      const signup = await post("/sign-up/email", {
        name: "Existing user",
        email: profile.email,
        password: "test-password-for-existing-user",
      });
      expect(signup.status).toBe(200);
      const cookie = responseCookies(signup);
      const headers = new Headers({ cookie });
      const originalSession = await auth.api.getSession({ headers });
      expect(originalSession?.user.email).toBe(profile.email);
      await expect(getContextDevOAuthAccessTokenResult(auth.api, headers)).resolves.toStrictEqual({
        accessToken: null,
        error: "ACCOUNT_NOT_LINKED",
        status: null,
      });

      const start = await post(legacy ? "/oauth2/link" : "/link-social", options, cookie);
      await finishOAuth(start, cookie);

      expect(await auth.api.listUserAccounts({ headers })).toEqual(
        expect.arrayContaining([expect.objectContaining({ providerId: "context-dev" })]),
      );
      expect((await auth.api.getSession({ headers }))?.user.id).toBe(originalSession?.user.id);
      await verifyTokenLifecycle(headers);
    });
  });
}
