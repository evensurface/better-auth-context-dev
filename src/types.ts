import type { GenericOAuthConfig } from "better-auth/plugins/generic-oauth";

export type ContextDevAuthApi = {
  listUserAccounts(input: {
    headers: Headers;
  }): Promise<{ id: string; providerId: string; accountId?: string }[]>;
  getAccessToken(input: {
    headers?: HeadersInit | undefined;
    body:
      | { accountId: string; userId?: string | undefined }
      | { useAccountCookie: true; userId?: string | undefined }
      | { providerId: string; accountId?: string | undefined; userId?: string | undefined };
  }): Promise<{ accessToken?: string | null | undefined }>;
};

export type ContextDevOAuthAccessTokenResult =
  | { accessToken: string; error?: never; status?: never }
  | { accessToken: null; error: "ACCOUNT_NOT_LINKED" | "MISSING_ACCESS_TOKEN"; status: null }
  | {
      accessToken: null;
      error:
        | "AUTHENTICATION_REQUIRED"
        | "ACCOUNT_NOT_FOUND"
        | "PROVIDER_NOT_SUPPORTED"
        | "VALIDATION_ERROR"
        | "FAILED_TO_GET_ACCESS_TOKEN"
        | "UNEXPECTED_ERROR";
      status: number | null;
    };

export type ContextDevWorkspaceUsage = {
  creditsRemaining: number;
  creditsUsed?: number;
  nextRefill: { at: string; credits: number } | null;
  plan?: string;
};

export type ContextDevWorkspaceUsageResult =
  | { usage: ContextDevWorkspaceUsage; needsConsent: false; error?: never; status?: never }
  | { usage: null; needsConsent: true; error: "INSUFFICIENT_PERMISSIONS"; status: 403 }
  | {
      usage: null;
      needsConsent: false;
      error:
        | "AUTHENTICATION_REQUIRED"
        | "INSUFFICIENT_CREDITS"
        | "RATE_LIMITED"
        | "PROVIDER_ERROR"
        | "HTTP_ERROR"
        | "INVALID_RESPONSE";
      status: number;
    }
  | { usage: null; needsConsent: false; error: "NETWORK_ERROR" | "TIMEOUT"; status: number | null };

export type ContextDevOAuthProfile = {
  id: string;
  email: string;
  email_verified: boolean;
  name?: string;
};

export type ContextDevOAuthContext = {
  profile: ContextDevOAuthProfile;
  organizationId: string | null;
};

type ContextDevOAuthScopes = {
  /**
   * Scrape websites, search the web, and enrich data
   * using the workspace's credits.
   *
   * @see https://docs.context.dev/oauth-apps/reference#scopes
   */
  "data:execute"?: boolean;

  /**
   * View credit balances, subscription details,
   * usage history, and API request logs.
   *
   * @see https://docs.context.dev/optimization/usage-and-logs
   */
  "logs:read"?: boolean;

  /**
   * View monitors, execution history, and detected changes.
   *
   * @see https://docs.context.dev/monitor
   */
  "monitors:read"?: boolean;

  /**
   * Create, update, run, and delete monitors.
   * Manage webhook URLs and signing secrets.
   * Includes "monitors:read".
   *
   * @see https://docs.context.dev/monitor
   */
  "monitors:write"?: boolean;

  /**
   * View batches, their status, and results.
   *
   * @see https://docs.context.dev/batch
   */
  "batches:read"?: boolean;

  /**
   * Submit and cancel batch jobs.
   * Includes "batches:read".
   *
   * @see https://docs.context.dev/batch
   */
  "batches:write"?: boolean;

  /**
   * View access policies that control which websites
   * the workspace can access.
   *
   * @see https://docs.context.dev/optimization/access-policies
   */
  "access_policies:read"?: boolean;

  /**
   * Create, update, and delete website access policies.
   * Includes "access_policies:read".
   *
   * @see https://docs.context.dev/optimization/access-policies
   */
  "access_policies:write"?: boolean;
};

export type ContextDevOAuthScope = "profile" | keyof ContextDevOAuthScopes;

export type ContextDevOAuthOptions = {
  clientId: string;
  clientSecret: string;
  /** Set optional scopes to true to request them alongside the always-included profile scope. */
  scopes?: ContextDevOAuthScopes;
  /** Maps the normalized Context.dev profile to the Better Auth user model. */
  mapProfileToUser?: GenericOAuthConfig["mapProfileToUser"];
  /** Receives the validated profile and selected workspace from the provider's token response. */
  onOAuthContext?: (context: ContextDevOAuthContext) => void | Promise<void>;
};
