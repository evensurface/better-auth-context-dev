import type { betterAuth } from "better-auth";
import type { betterAuth as betterAuth16 } from "better-auth-1-6";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  type ContextDevAuthApi,
  type ContextDevOAuthContext,
  type ContextDevWorkspaceUsage,
  type ContextDevWorkspaceUsageResult,
  contextDevOAuth,
  contextDevOAuthConfig,
  contextDevOAuthProviderId,
  getContextDevOAuthAccessToken,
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

it("uses the linked Context.dev account's Better Auth ID to retrieve its token", async () => {
  expectTypeOf<ReturnType<typeof betterAuth>["api"]>().toExtend<ContextDevAuthApi>();
  expectTypeOf<ReturnType<typeof betterAuth16>["api"]>().toExtend<ContextDevAuthApi>();
  const headers = new Headers();
  const auth = {
    listUserAccounts: vi.fn().mockResolvedValue([
      { id: "other-account", providerId: "other" },
      { id: "linked-account", providerId: "context-dev", accountId: "context-user" },
    ]),
    getAccessToken: vi.fn().mockResolvedValue({ accessToken: "context-token" }),
  };

  await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBe("context-token");
  expect(auth.getAccessToken).toHaveBeenCalledWith({
    body: { accountId: "linked-account" },
    headers,
  });
});

it("uses the provider-issued ID when Better Auth 1.6 requires a provider selector", async () => {
  const headers = new Headers();
  const auth = {
    listUserAccounts: vi
      .fn()
      .mockResolvedValue([
        { id: "linked-account", providerId: "context-dev", accountId: "context-user" },
      ]),
    getAccessToken: vi.fn(
      async ({ body }: { headers: Headers; body: { providerId: string; accountId?: string } }) => {
        if (!body.providerId) {
          throw { body: { code: "VALIDATION_ERROR" } };
        }
        return { accessToken: "context-token" };
      },
    ),
  };

  await expect(getContextDevOAuthAccessToken(auth, headers)).resolves.toBe("context-token");
  expect(auth.getAccessToken.mock.calls).toEqual([
    [{ body: { accountId: "linked-account" }, headers }],
    [{ body: { providerId: "context-dev", accountId: "context-user" }, headers }],
  ]);
});

it("does not retry a failed token refresh with the legacy selector", async () => {
  const auth = {
    listUserAccounts: vi
      .fn()
      .mockResolvedValue([
        { id: "linked-account", providerId: "context-dev", accountId: "context-user" },
      ]),
    getAccessToken: vi.fn().mockRejectedValue({ body: { code: "FAILED_TO_GET_ACCESS_TOKEN" } }),
  };

  await expect(getContextDevOAuthAccessToken(auth, new Headers())).resolves.toBeNull();
  expect(auth.getAccessToken).toHaveBeenCalledTimes(1);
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
