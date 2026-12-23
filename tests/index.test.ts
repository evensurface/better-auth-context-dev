import type { betterAuth } from "better-auth";
import type { betterAuth as betterAuth16 } from "better-auth-1-6";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  type ContextDevAuthApi,
  type ContextDevOAuthAccessTokenResult,
  type ContextDevOAuthContext,
  type ContextDevWorkspaceUsage,
  type ContextDevWorkspaceUsageResult,
  contextDevOAuth,
  contextDevOAuthConfig,
  contextDevOAuthProviderId,
  getContextDevOAuthAccessToken,
  getContextDevOAuthAccessTokenResult,
  getContextDevWorkspaceUsage,
} from "../src/index";

const credentials = { clientId: "client", clientSecret: "secret" };

it("resolves the package root and rejects the former server subpath", () => {
  expect(import.meta.resolve("@evensurface/better-auth-context-dev")).toMatch(/\/dist\/index\.js$/);
  expect(() => import.meta.resolve("@evensurface/better-auth-context-dev/server")).toThrow(
    expect.objectContaining({ code: "ERR_PACKAGE_PATH_NOT_EXPORTED" }),
  );
});

describe("Context.dev OAuth configuration", () => {
  it("registers the public provider ID through Better Auth's Generic OAuth plugin", () => {
    const plugin = contextDevOAuth(credentials);

    expect(plugin.id).toBe("generic-oauth");
    expect(contextDevOAuthProviderId).toBe("context-dev");
    expect(plugin.options.config[0]?.providerId).toBe(contextDevOAuthProviderId);
  });

  it("requests the profile and enabled scopes", () => {
    const config = contextDevOAuthConfig({
      ...credentials,
      scopes: { "logs:read": true, "data:execute": false },
    });

    expect(config.scopes).toEqual(["profile", "logs:read"]);
  });

  it("preserves the validated identity when delivering workspace metadata", async () => {
    const profile = {
      id: "context-user",
      email: "person@example.com",
      email_verified: true,
    };
    const onOAuthContext = vi.fn(({ profile: providerProfile }: ContextDevOAuthContext) => {
      providerProfile.id = "changed-by-callback";
    });
    const config = contextDevOAuthConfig({ ...credentials, onOAuthContext });

    await expect(
      config.getUserInfo({ raw: { user: profile, organization_id: "workspace" } }),
    ).resolves.toEqual({
      id: "context-user",
      email: "person@example.com",
      emailVerified: true,
      name: "person@example.com",
    });
    expect(onOAuthContext).toHaveBeenCalledWith({ profile, organizationId: "workspace" });
  });

  it("rejects unverified profiles before delivering workspace metadata", async () => {
    const onOAuthContext = vi.fn();
    const config = contextDevOAuthConfig({ ...credentials, onOAuthContext });
    const user = { id: "context-user", email: "person@example.com", email_verified: false };

    await expect(config.getUserInfo({ raw: { user } })).resolves.toBeNull();
    expect(onOAuthContext.mock.calls).toHaveLength(0);
  });
});

describe("Context.dev OAuth access tokens", () => {
  const headers = new Headers();
  const linked = { id: "linked-account", providerId: "context-dev", accountId: "context-user" };
  const other = { id: "other-account", providerId: "other" };
  const validationError = { body: { code: "VALIDATION_ERROR" }, statusCode: 400 };

  function setup() {
    return {
      listUserAccounts: vi.fn<ContextDevAuthApi["listUserAccounts"]>().mockResolvedValue([linked]),
      getAccessToken: vi.fn<ContextDevAuthApi["getAccessToken"]>(),
    };
  }

  it("accepts both Better Auth APIs and narrows the public result by accessToken", () => {
    expectTypeOf<ReturnType<typeof betterAuth>["api"]>().toExtend<ContextDevAuthApi>();
    expectTypeOf<ReturnType<typeof betterAuth16>["api"]>().toExtend<ContextDevAuthApi>();
    expectTypeOf(getContextDevOAuthAccessToken).returns.toEqualTypeOf<Promise<string | null>>();
    type Result = Awaited<ReturnType<typeof getContextDevOAuthAccessTokenResult>>;
    expectTypeOf<Result>().toEqualTypeOf<ContextDevOAuthAccessTokenResult>();
    expectTypeOf<Extract<Result, { accessToken: string }>["error"]>().toBeUndefined();
    expectTypeOf<Extract<Result, { accessToken: null }>["error"]>().toBeString();
  });

  it("returns only the first linked Context.dev account's token using its Better Auth ID", async () => {
    const auth = setup();
    auth.listUserAccounts.mockResolvedValue([other, linked, { ...linked, id: "second" }]);
    const tokens = { accessToken: "context-token", refreshToken: "private", idToken: "private" };
    auth.getAccessToken.mockResolvedValue(tokens);

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: "context-token",
    });
    expect(auth.listUserAccounts).toHaveBeenCalledWith({ headers });
    expect(auth.getAccessToken.mock.calls).toEqual([[{ body: { accountId: linked.id }, headers }]]);
    await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBe("context-token");
  });

  it("skips token lookup when no Context.dev account is linked", async () => {
    const auth = setup();
    auth.listUserAccounts.mockResolvedValue([other]);

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: null,
      error: "ACCOUNT_NOT_LINKED",
      status: null,
    });
    await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBeNull();
    expect(auth.getAccessToken).not.toHaveBeenCalled();
  });

  it.each([
    [{ body: { code: "UNAUTHORIZED" }, statusCode: 401 }, "AUTHENTICATION_REQUIRED", 401],
    [new Error("private database details"), "UNEXPECTED_ERROR", null],
  ] as const)(
    "reports %s from listing accounts and preserves the original rejection",
    async (cause, error, status) => {
      const auth = setup();
      auth.listUserAccounts.mockRejectedValue(cause);

      await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
        accessToken: null,
        error,
        status,
      });
      await expect(getContextDevOAuthAccessToken(auth, headers)).rejects.toBe(cause);
      expect(auth.getAccessToken).not.toHaveBeenCalled();
    },
  );

  it.each([{}, { accessToken: null }, { accessToken: "" }])(
    "reports a missing token for %j without retrying",
    async (tokens) => {
      const auth = setup();
      auth.getAccessToken.mockResolvedValue(tokens);

      await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
        accessToken: null,
        error: "MISSING_ACCESS_TOKEN",
        status: null,
      });
      expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
      await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBeNull();
    },
  );

  it.each([
    ["FAILED_TO_GET_ACCESS_TOKEN", "FAILED_TO_GET_ACCESS_TOKEN"],
    ["PROVIDER_NOT_SUPPORTED", "PROVIDER_NOT_SUPPORTED"],
    ["ACCOUNT_NOT_FOUND", "ACCOUNT_NOT_FOUND"],
    ["USER_ID_OR_SESSION_REQUIRED", "AUTHENTICATION_REQUIRED"],
    ["private-provider-code", "UNEXPECTED_ERROR"],
  ])("handles %s without leaking details or retrying a failed refresh", async (code, error) => {
    const auth = setup();
    auth.getAccessToken.mockRejectedValue({
      body: { code, message: "private response", refreshToken: "private" },
      statusCode: 400,
      headers: { authorization: "private" },
    });

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: null,
      error,
      status: 400,
    });
    expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
    await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBeNull();
    expect(auth.getAccessToken).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ statusCode: 401 }, "AUTHENTICATION_REQUIRED", 401],
    [new Error("private provider details"), "UNEXPECTED_ERROR", null],
  ] as const)("handles token errors without a code (%s)", async (cause, error, status) => {
    const auth = setup();
    auth.getAccessToken.mockRejectedValue(cause);

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: null,
      error,
      status,
    });
    expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
    await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBeNull();
  });

  it.each(["synchronous", "asynchronous"])(
    "uses the Better Auth 1.6 selector after a %s validation error",
    async (timing) => {
      const auth = setup();
      auth.getAccessToken.mockImplementation(({ body }) => {
        if ("providerId" in body) {
          return Promise.resolve({ accessToken: "context-token" });
        }
        if (timing === "synchronous") {
          throw validationError;
        }
        return Promise.reject(validationError);
      });
      const expectedCalls = [
        [{ body: { accountId: linked.id }, headers }],
        [{ body: { providerId: linked.providerId, accountId: linked.accountId }, headers }],
      ];

      await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBe("context-token");
      expect(auth.getAccessToken.mock.calls).toEqual(expectedCalls);

      auth.getAccessToken.mockClear();
      await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
        accessToken: "context-token",
      });
      expect(auth.getAccessToken.mock.calls).toEqual(expectedCalls);
    },
  );

  it("does not retry a synchronously thrown refresh failure", async () => {
    const auth = setup();
    auth.getAccessToken.mockImplementation(() => {
      throw { body: { code: "FAILED_TO_GET_ACCESS_TOKEN" }, statusCode: 400 };
    });

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: null,
      error: "FAILED_TO_GET_ACCESS_TOKEN",
      status: 400,
    });
    expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
    await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBeNull();
    expect(auth.getAccessToken).toHaveBeenCalledTimes(2);
  });

  it("keeps the validation error when no provider-issued ID is available", async () => {
    const auth = setup();
    auth.listUserAccounts.mockResolvedValue([{ id: linked.id, providerId: linked.providerId }]);
    auth.getAccessToken.mockRejectedValue(validationError);

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: null,
      error: "VALIDATION_ERROR",
      status: 400,
    });
    expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
  });

  it("reports the final error if the legacy selector fails", async () => {
    const auth = setup();
    auth.getAccessToken.mockRejectedValueOnce(validationError).mockRejectedValue({
      body: { code: "FAILED_TO_GET_ACCESS_TOKEN" },
      statusCode: 400,
    });

    await expect(getContextDevOAuthAccessTokenResult(auth, headers)).resolves.toStrictEqual({
      accessToken: null,
      error: "FAILED_TO_GET_ACCESS_TOKEN",
      status: 400,
    });
    expect(auth.getAccessToken).toHaveBeenCalledTimes(2);
  });
});

describe("Context.dev workspace usage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("narrows the public result by error and preserves the previous return type", () => {
    type Result = Awaited<ReturnType<typeof getContextDevWorkspaceUsage>>;
    expectTypeOf<Result>().toEqualTypeOf<ContextDevWorkspaceUsageResult>();
    expectTypeOf<Result>().toExtend<{
      usage: ContextDevWorkspaceUsage | null;
      needsConsent: boolean;
    }>();
    expectTypeOf<Extract<Result, { usage: null }>["error"]>().toBeString();
    expectTypeOf<Extract<Result, { needsConsent: true }>["status"]>().toEqualTypeOf<403>();
  });

  it("maps valid usage fields and preserves zero values", async () => {
    const nextRefill = { at: "2027-01-01T00:00:00Z", credits: 1000 };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          credits_remaining: 0,
          period: { credits_used: 0 },
          next_refill: nextRefill,
          plan: { name: "Free" },
        }),
      ),
    );

    await expect(getContextDevWorkspaceUsage("token")).resolves.toStrictEqual({
      usage: { creditsRemaining: 0, creditsUsed: 0, nextRefill, plan: "Free" },
      needsConsent: false,
    });
  });

  it("omits invalid optional usage fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          credits_remaining: 100,
          period: { credits_used: "25" },
          next_refill: { at: false, credits: 100 },
          plan: { name: true },
        }),
      ),
    );

    await expect(getContextDevWorkspaceUsage("token")).resolves.toStrictEqual({
      usage: { creditsRemaining: 100, nextRefill: null },
      needsConsent: false,
    });
  });

  it.each([
    [401, "AUTHENTICATION_REQUIRED", false],
    [402, "INSUFFICIENT_CREDITS", false],
    [403, "INSUFFICIENT_PERMISSIONS", true],
    [429, "RATE_LIMITED", false],
    [500, "PROVIDER_ERROR", false],
    [503, "PROVIDER_ERROR", false],
    [404, "HTTP_ERROR", false],
  ] as const)(
    "classifies HTTP %i without returning provider details",
    async (status, error, needsConsent) => {
      const response = new Response("private provider message", { status });
      const fetch = vi.fn().mockResolvedValue(response);
      vi.stubGlobal("fetch", fetch);

      await expect(getContextDevWorkspaceUsage("secret-token")).resolves.toStrictEqual({
        usage: null,
        needsConsent,
        error,
        status,
      });
      expect(response.bodyUsed).toBe(false);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    "private invalid JSON",
    "null",
    "[]",
    "{}",
    '{"credits_remaining":"0"}',
    '{"credits_remaining":1e999}',
  ])("rejects a malformed usage response (%s)", async (body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    await expect(getContextDevWorkspaceUsage("token")).resolves.toStrictEqual({
      usage: null,
      needsConsent: false,
      error: "INVALID_RESPONSE",
      status: 200,
    });
  });

  it.each([
    ["NETWORK_ERROR", new TypeError("private network details")],
    ["TIMEOUT", new DOMException("private timeout details", "TimeoutError")],
  ] as const)(
    "classifies a rejected request as %s without exposing the cause",
    async (error, cause) => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(cause));
      await expect(getContextDevWorkspaceUsage("token")).resolves.toStrictEqual({
        usage: null,
        needsConsent: false,
        error,
        status: null,
      });
    },
  );

  it("preserves the HTTP status if the request times out while reading the body", async () => {
    const response = new Response();
    vi.spyOn(response, "json").mockRejectedValue(new DOMException("aborted", "AbortError"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    await expect(getContextDevWorkspaceUsage("token")).resolves.toStrictEqual({
      usage: null,
      needsConsent: false,
      error: "TIMEOUT",
      status: 200,
    });
  });
});
