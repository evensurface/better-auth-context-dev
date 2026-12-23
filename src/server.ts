import { contextDevOAuthProviderId } from "./oauth";
import type {
  ContextDevAuthApi,
  ContextDevWorkspaceUsage,
  ContextDevWorkspaceUsageResult,
} from "./types";

export async function getContextDevOAuthAccessToken(
  auth: ContextDevAuthApi,
  headers: Headers,
): Promise<string | null> {
  const accounts = await auth.listUserAccounts({ headers });
  const account = accounts.find(({ providerId }) => providerId === contextDevOAuthProviderId);
  if (!account) {
    return null;
  }

  try {
    const tokens = await auth.getAccessToken({ body: { accountId: account.id }, headers });
    return tokens.accessToken || null;
  } catch (error) {
    // Better Auth 1.6 rejects a missing providerId before attempting a token refresh.
    if (
      !account.accountId ||
      !isRecord(error) ||
      !isRecord(error.body) ||
      error.body.code !== "VALIDATION_ERROR"
    ) {
      return null;
    }
  }

  const tokens = await auth
    .getAccessToken({
      body: { providerId: account.providerId, accountId: account.accountId },
      headers,
    })
    .catch(() => null);
  return tokens?.accessToken || null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function getContextDevWorkspaceUsage(
  accessToken: string,
): Promise<ContextDevWorkspaceUsageResult> {
  const signal = AbortSignal.timeout(3000);
  let status: number | null = null;
  try {
    const response = await fetch("https://api.context.dev/v1/org/usage", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      redirect: "error",
      signal,
    });
    status = response.status;
    if (!response.ok) {
      switch (status) {
        case 401:
          return { usage: null, needsConsent: false, error: "AUTHENTICATION_REQUIRED", status };
        case 402:
          return { usage: null, needsConsent: false, error: "INSUFFICIENT_CREDITS", status };
        case 403:
          return { usage: null, needsConsent: true, error: "INSUFFICIENT_PERMISSIONS", status };
        case 429:
          return { usage: null, needsConsent: false, error: "RATE_LIMITED", status };
        default:
          return {
            usage: null,
            needsConsent: false,
            error: status >= 500 && status < 600 ? "PROVIDER_ERROR" : "HTTP_ERROR",
            status,
          };
      }
    }

    const payload: unknown = await response.json();
    if (!isRecord(payload) || !isFiniteNumber(payload.credits_remaining)) {
      return { usage: null, needsConsent: false, error: "INVALID_RESPONSE", status };
    }

    const { period, next_refill: nextRefill, plan } = payload;
    const usage: ContextDevWorkspaceUsage = {
      creditsRemaining: payload.credits_remaining,
      nextRefill: null,
    };
    if (isRecord(period) && isFiniteNumber(period.credits_used)) {
      usage.creditsUsed = period.credits_used;
    }
    if (
      isRecord(nextRefill) &&
      typeof nextRefill.at === "string" &&
      isFiniteNumber(nextRefill.credits)
    ) {
      usage.nextRefill = { at: nextRefill.at, credits: nextRefill.credits };
    }
    if (isRecord(plan) && typeof plan.name === "string") {
      usage.plan = plan.name;
    }

    return { usage, needsConsent: false };
  } catch (error) {
    if (status !== null && error instanceof SyntaxError) {
      return { usage: null, needsConsent: false, error: "INVALID_RESPONSE", status };
    }
    const timedOut =
      signal.aborted ||
      (isRecord(error) && (error.name === "TimeoutError" || error.name === "AbortError"));
    return {
      usage: null,
      needsConsent: false,
      error: timedOut ? "TIMEOUT" : "NETWORK_ERROR",
      status,
    };
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
