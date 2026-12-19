import { contextDevOAuthProviderId } from "./oauth";
import type { ContextDevAuthApi, ContextDevWorkspaceUsage } from "./types";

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
): Promise<{ usage: ContextDevWorkspaceUsage | null; needsConsent: boolean }> {
  try {
    const response = await fetch("https://api.context.dev/v1/org/usage", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      return { usage: null, needsConsent: response.status === 401 || response.status === 403 };
    }

    const payload: unknown = await response.json();
    if (!isRecord(payload) || typeof payload.credits_remaining !== "number") {
      return { usage: null, needsConsent: false };
    }

    const { period, next_refill: nextRefill, plan } = payload;
    const usage: ContextDevWorkspaceUsage = {
      creditsRemaining: payload.credits_remaining,
      nextRefill: null,
    };
    if (isRecord(period) && typeof period.credits_used === "number") {
      usage.creditsUsed = period.credits_used;
    }
    if (
      isRecord(nextRefill) &&
      typeof nextRefill.at === "string" &&
      typeof nextRefill.credits === "number"
    ) {
      usage.nextRefill = { at: nextRefill.at, credits: nextRefill.credits };
    }
    if (isRecord(plan) && typeof plan.name === "string") {
      usage.plan = plan.name;
    }

    return { usage, needsConsent: false };
  } catch {
    return { usage: null, needsConsent: false };
  }
}
