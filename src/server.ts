import { contextDevOAuthProviderId } from "./oauth";
import type {
  ContextDevAuthApi,
  ContextDevOAuthAccessTokenResult,
  ContextDevWorkspaceUsage,
  ContextDevWorkspaceUsageResult,
} from "./types";

export async function getContextDevOAuthAccessToken(
  auth: ContextDevAuthApi,
  headers: Headers,
): Promise<string | null> {
  // Preserve the original helper's rejection when listing accounts fails.
  return (await retrieveAccessToken(auth, headers)).accessToken;
}

export async function getContextDevOAuthAccessTokenResult(
  auth: ContextDevAuthApi,
  headers: Headers,
): Promise<ContextDevOAuthAccessTokenResult> {
  return retrieveAccessToken(auth, headers).catch(tokenFailure);
}

async function retrieveAccessToken(
  auth: ContextDevAuthApi,
  headers: Headers,
): Promise<ContextDevOAuthAccessTokenResult> {
  const accounts = await auth.listUserAccounts({ headers });
  const account = accounts.find(({ providerId }) => providerId === contextDevOAuthProviderId);
  if (!account) {
    return { accessToken: null, error: "ACCOUNT_NOT_LINKED", status: null };
  }

  try {
    let tokens: Awaited<ReturnType<ContextDevAuthApi["getAccessToken"]>>;
    try {
      tokens = await auth.getAccessToken({ body: { accountId: account.id }, headers });
    } catch (error) {
      // Better Auth 1.6 validates the required providerId before attempting a refresh.
      if (!account.accountId || betterAuthCode(error) !== "VALIDATION_ERROR") {
        throw error;
      }
      tokens = await auth.getAccessToken({
        body: { providerId: account.providerId, accountId: account.accountId },
        headers,
      });
    }
    const { accessToken } = tokens;
    return typeof accessToken === "string" && accessToken
      ? { accessToken }
      : { accessToken: null, error: "MISSING_ACCESS_TOKEN", status: null };
  } catch (error) {
    return tokenFailure(error);
  }
}

function betterAuthCode(error: unknown): unknown {
  return isRecord(error) && isRecord(error.body) ? error.body.code : undefined;
}

function tokenFailure(error: unknown): ContextDevOAuthAccessTokenResult {
  const code = betterAuthCode(error);
  const value = isRecord(error) ? (error.statusCode ?? error.status) : undefined;
  const status =
    typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599
      ? value
      : null;

  switch (code) {
    case "UNAUTHORIZED":
    case "USER_ID_OR_SESSION_REQUIRED":
      return { accessToken: null, error: "AUTHENTICATION_REQUIRED", status };
    case "ACCOUNT_NOT_FOUND":
    case "PROVIDER_NOT_SUPPORTED":
    case "VALIDATION_ERROR":
    case "FAILED_TO_GET_ACCESS_TOKEN":
      return { accessToken: null, error: code, status };
    default:
      // getAccessToken can reject a missing session with a bare 401.
      if (code === undefined && (status === 401 || value === "UNAUTHORIZED")) {
        return { accessToken: null, error: "AUTHENTICATION_REQUIRED", status: 401 };
      }
      return { accessToken: null, error: "UNEXPECTED_ERROR", status };
  }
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
