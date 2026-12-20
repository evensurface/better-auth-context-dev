import { betterAuth } from "better-auth-1-6";
import { memoryAdapter } from "better-auth-1-6/adapters/memory";
import type { genericOAuth } from "better-auth-1-6/plugins/generic-oauth";
import { afterEach, expect, it, vi } from "vitest";
import { contextDevOAuth, getContextDevOAuthAccessToken } from "../src/index";

vi.mock("better-auth/plugins/generic-oauth", () => import("better-auth-1-6/plugins/generic-oauth"));

const origin = "http://localhost:3000";
const callbackURL = `${origin}/api/auth/oauth2/callback/context-dev`;
const profile = { id: "context-user", email: "person@example.com", email_verified: true };

function setup() {
  const onOAuthContext = vi.fn();
  // The module mock supplies the real 1.6 plugin, while source types resolve to 1.7.
  const plugin = contextDevOAuth({
    clientId: "test-client",
    clientSecret: "test-secret",
    scopes: { "data:execute": true },
    onOAuthContext,
  }) as unknown as ReturnType<typeof genericOAuth>;
  const auth = betterAuth({
    baseURL: origin,
    secret: "better-auth-1.6-integration-test-secret",
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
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

  return { auth, post, finishOAuth, tokenRequest };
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

it("signs in through Better Auth 1.6 and retrieves the authorized workspace token", async () => {
  const { auth, post, finishOAuth } = setup();
  const start = await post("/sign-in/oauth2", {
    providerId: "context-dev",
    callbackURL: `${origin}/dashboard`,
  });
  const callback = await finishOAuth(start);
  const headers = new Headers({ cookie: responseCookies(callback) });

  const session = await auth.api.getSession({ headers });
  expect(session?.user.email).toBe(profile.email);
  await expect(getContextDevOAuthAccessToken(auth.api, headers)).resolves.toBe("workspace-token");
});

it("links Context.dev to an existing Better Auth 1.6 account and refreshes its token", async () => {
  const { auth, post, finishOAuth, tokenRequest } = setup();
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

  const start = await post(
    "/oauth2/link",
    { providerId: "context-dev", callbackURL: `${origin}/dashboard` },
    cookie,
  );
  await finishOAuth(start, cookie);

  expect(await auth.api.listUserAccounts({ headers })).toEqual(
    expect.arrayContaining([expect.objectContaining({ providerId: "context-dev" })]),
  );
  expect((await auth.api.getSession({ headers }))?.user.id).toBe(originalSession?.user.id);
  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
  await expect(getContextDevOAuthAccessToken(auth.api, headers)).resolves.toBe(
    "refreshed-workspace-token",
  );
  await expect(getContextDevOAuthAccessToken(auth.api, headers)).resolves.toBe(
    "refreshed-workspace-token",
  );
  expect(tokenRequest).toHaveBeenCalledTimes(2);
});
