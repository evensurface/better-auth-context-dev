import type { BetterAuthPlugin } from "better-auth";

declare module "@better-auth/core" {
  interface BetterAuthPluginRegistry<AuthOptions, Options> {
    "context-dev": {
      creator: typeof contextDev;
    };
  }
}

/** Placeholder for Context.dev OAuth and authorized workspace access. */
export function contextDev() {
  return { id: "context-dev" } satisfies BetterAuthPlugin;
}
