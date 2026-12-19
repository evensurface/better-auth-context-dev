import { type GenericOAuthConfig, genericOAuth } from "better-auth/plugins/generic-oauth";
import type { ContextDevOAuthOptions, ContextDevOAuthProfile } from "./types";

export const contextDevOAuthProviderId = "context-dev";

type ContextDevProviderConfig = Omit<GenericOAuthConfig, "providerId" | "getUserInfo"> & {
  providerId: typeof contextDevOAuthProviderId;
  getUserInfo: NonNullable<GenericOAuthConfig["getUserInfo"]>;
};

function isContextDevOAuthProfile(profile: unknown): profile is ContextDevOAuthProfile {
  if (!profile || typeof profile !== "object") {
    return false;
  }

  return (
    "id" in profile &&
    typeof profile.id === "string" &&
    profile.id.trim().length > 0 &&
    "email" in profile &&
    typeof profile.email === "string" &&
    profile.email.trim().length > 0 &&
    "email_verified" in profile &&
    profile.email_verified === true &&
    (!("name" in profile) || profile.name === undefined || typeof profile.name === "string")
  );
}

export function contextDevOAuthConfig({
  clientId,
  clientSecret,
  scopes = {},
  mapProfileToUser,
  onOAuthContext,
}: ContextDevOAuthOptions): ContextDevProviderConfig {
  const optionalScopes = Object.entries(scopes)
    .filter(([, enabled]) => enabled === true)
    .map(([scope]) => scope);

  return {
    providerId: contextDevOAuthProviderId,
    clientId,
    clientSecret,
    authorizationUrl: "https://www.context.dev/oauth2/authorize",
    tokenUrl: "https://www.context.dev/oauth2/token",
    authentication: "post",
    pkce: true,
    scopes: ["profile", ...optionalScopes],
    async getUserInfo({ raw }) {
      const profile = raw?.user;
      if (!isContextDevOAuthProfile(profile)) {
        return null;
      }

      const user = {
        id: profile.id,
        email: profile.email,
        emailVerified: profile.email_verified,
        name: profile.name?.trim() || profile.email,
      };
      const organizationId = raw?.organization_id;
      await onOAuthContext?.({
        profile,
        organizationId: typeof organizationId === "string" ? organizationId : null,
      });

      return user;
    },
    mapProfileToUser,
  };
}

export function contextDevOAuth(options: ContextDevOAuthOptions): ReturnType<
  typeof genericOAuth
> & {
  options: { config: { providerId: typeof contextDevOAuthProviderId }[] };
} {
  return genericOAuth({ config: [contextDevOAuthConfig(options)] });
}
